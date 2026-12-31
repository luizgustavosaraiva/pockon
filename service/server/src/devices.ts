import { tr, gadgetLanguage, LANGUAGE_CODE } from "./i18n";
// Gadgets: the gadget's own API (it registers, then sends its status every minute and, while it has no owner, gets
// the pairing code it shows) and the dashboard's (pairing with that code, the list, renaming, removing, finding).
//
// Finding: the dashboard asks, and the gadget hears it at once because a gadget with an owner keeps one status
// request waiting here (`wait`, up to WAIT_MAX_S seconds) and gets an answer as soon as there is news. It rings until
// a touch, a button, the dashboard's Stop or FIND_FOR_MS, and tells how it ended (`found`).
import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "./auth";
import { dayFor, DayStatus, didOnDay, wire } from "./brain/day";
import { type Told, onGadgetNews, orderFor, orderTold, worksFor } from "./brain/gadget";
import { cancelWork } from "./brain/run";
import { db } from "./db";
import { device, user } from "./db/schema";
import { gadgetOf, sha256 } from "./gadget";
import { drawnIn, forgetGadgetInKeys, fromGadget, GADGET_MAX, nameIn, onMessagesChange, openFor } from "./messages";
import { forgetGadgetInAgents } from "./oauth";
import { answering, forgetGadgetInPlugins, nextJob, onPluginsChange } from "./plugins";
import { nextEvent, onPlatformEvent } from "./plugins/platform";
import { didWithRecording, minutesFor, RECORDING_DOES } from "./recordings";
import { onReleaseChange, updateFor } from "./releases";
import { canDo, onVoiceChange } from "./voice/settings";
import { heard, read, said, talk } from "./voice/talk";

// How often the gadget sends its status, and how long without it before the dashboard shows it offline.
export const STATUS_EVERY_S = 60;
const ONLINE_FOR_MS = (STATUS_EVERY_S * 2 + 30) * 1000;
// A pairing code lives 10 minutes; the gadget gets a new one when less than a minute is left.
const CODE_TTL_MS = 10 * 60 * 1000;
// Wrong codes allowed per person in 10 minutes: a 6-digit code can't be guessed in 10 tries.
const PAIR_TRIES = 10;
const PAIR_WINDOW_MS = 10 * 60 * 1000;
// A status request waits at most this long for news. The gadget rings for FIND_FOR_MS; a request it never heard
// (it was offline) stops counting a little after that.
export const WAIT_MAX_S = 25;
export const FIND_FOR_MS = 2 * 60 * 1000;
const FIND_OPEN_MS = FIND_FOR_MS + 30 * 1000;
const FOUND_HOW = ["touch", "button", "timeout"] as const;

// Status requests waiting for news, by gadget. One process serves the dashboard and the gadgets (docs/service.md).
const waiting = new Map<string, Set<() => void>>();

// How many times each gadget was woken. News that comes after a request looked, and before it waits, finds nobody
// waiting: the request sees by this count that it has to look again.
const wakes = new Map<string, number>();

function wake(id: string) {
  wakes.set(id, (wakes.get(id) ?? 0) + 1);
  for (const go of waiting.get(id) ?? []) go();
}

// A notice or an approval for a gadget, or one that left it: its waiting request answers now.
onMessagesChange(wake);

// A plugin to install or remove.
onPluginsChange(wake);

// The brain asks the gadget for something, or a work on its screen changed.
onGadgetNews(wake);

// Something from a plugin's platform.
onPlatformEvent(wake);

// A new release: every waiting gadget answers now, with the update it is offered.
onReleaseChange(() => {
  for (const id of [...waiting.keys()]) wake(id);
});

// The owner chose who hears and answers, or took the key away: the Assistant on each gadget says so at once.
onVoiceChange(async (owner) => {
  for (const d of await db.select({ id: device.id }).from(device).where(eq(device.ownerId, owner))) wake(d.id);
});

function waitForNews(id: string, seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const set = waiting.get(id) ?? new Set();
    waiting.set(id, set);
    const go = () => {
      clearTimeout(timer);
      set.delete(go);
      if (!set.size) waiting.delete(id);
      signal.removeEventListener("abort", go);
      done();
    };
    const timer = setTimeout(go, seconds * 1000);
    set.add(go);
    signal.addEventListener("abort", go);
  });
}

const findOpen = (d: typeof device.$inferSelect, now = Date.now()) =>
  !!d.findId && !!d.findAt && now - d.findAt.getTime() < FIND_OPEN_MS;

function randomToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

function randomCode(): string {
  // Uniform over 000000-999999: values past the last whole million are drawn again.
  const max = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (n < max) return String(n % 1_000_000).padStart(6, "0");
  }
}

const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });

// ---------------------------------------------------------------- the gadget's API

const Model = z.string().regex(/^[a-z0-9-]{1,48}$/);
// One without words here is kept too: it gets English (i18n.ts, wordsIn). What is no code is left out, not refused.
const Language = z.string().regex(LANGUAGE_CODE).optional().catch(undefined);
const Register = z.object({
  board: z.string().min(1).max(80),
  version: z.string().min(1).max(40),
  model: Model.optional(),
  language: Language,
});
const Status = z.object({
  version: z.string().min(1).max(40),
  language: Language,
  battery: z.number().int().min(0).max(100).nullish(),
  charging: z.boolean().nullish(),
  ssid: z.string().max(32).nullish(),
  rssi: z.number().int().min(-127).max(0).nullish(),
  ip: z.string().max(45).nullish(),
  // True while the pairing screen is open: only then is a code made.
  wantCode: z.boolean().optional(),
  // Seconds to wait for news before answering (a gadget with an owner).
  wait: z.number().int().min(0).max(WAIT_MAX_S).optional(),
  // The find request the gadget is ringing for now, so a waiting request only answers when that changes.
  ringing: z.string().max(64).optional(),
  // A "find the gadget" that someone stopped on the gadget.
  found: z.object({ id: z.string().max(64), how: z.enum(FOUND_HOW) }).optional(),
  // The board's id, for updates; the version it started installing; an update that failed (or went back).
  model: Model.optional(),
  updating: z.string().max(40).optional(),
  updateFailed: z.object({ version: z.string().max(40), why: z.string().max(200) }).optional(),
  talks: z.boolean().optional(), // what it knows of `voice` below, so a change that it missed is told at once
  hears: z.boolean().optional(), // and of `hears`
  // The last event of a plugin's platform that it took, or "": a gadget that does not say it takes none (platform.ts).
  event: z.string().max(64).optional(),
  // The brain on the gadget (brain/gadget.ts): what it did of what was asked, the works it shows (their tag; a gadget
  // that does not say it shows none) and the one the person stopped.
  order: z.object({ id: z.string().max(64), ok: z.boolean(), now: z.number().int().optional(), state: z.enum(["idle", "running", "paused"]).optional() }).optional(),
  works: z.string().max(32).optional(),
  stop: z.number().int().positive().optional(),
  // Its agenda, lists and notes (brain/day.ts): the tag of what it has, and what the person did there.
  day: DayStatus.optional(),
  // Its recorder (recordings.ts): the tag of the minutes it has, and what the person did with a recording.
  rec: z.object({ tag: z.string().max(32), id: z.string().max(64).optional(), do: z.enum(RECORDING_DOES).optional() }).optional(),
  // Notices and approvals (messages.ts): the ones the gadget holds now, the notices seen and the approvals answered.
  have: z.array(z.string().max(64)).max(16).optional(),
  seen: z.array(z.string().max(64)).max(16).optional(),
  answers: z
    .array(z.object({ id: z.string().max(64), choice: z.number().int().min(0).max(8).default(0), picks: z.array(z.number().int().min(0).max(7)).max(8).optional(), said: z.string().max(1600).optional() }))
    .max(16)
    .optional(),
  picks: z.boolean().optional(), // it can show a question with a list of answers
});

export const gadgetApi = new Hono();

gadgetApi.post("/register", async (c) => {
  const raw = await c.req.json().catch(() => null);
  gadgetLanguage((raw as { language?: unknown } | null)?.language);
  const body = Register.safeParse(raw);
  if (!body.success) return c.json(words(tr("error.devices.invalid_request_board_or_version")), 400);
  const token = randomToken();
  const id = crypto.randomUUID();
  await db.insert(device).values({ id, tokenHash: sha256(token), ...body.data });
  return c.json({ id, token, statusEvery: STATUS_EVERY_S }, 201);
});

gadgetApi.post("/status", async (c) => {
  const d = await gadgetOf(c);
  const raw = await c.req.json().catch(() => null);
  gadgetLanguage((raw as { language?: unknown } | null)?.language);
  if (!d) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
  const woken = wakes.get(d.id);
  const body = Status.safeParse(raw);
  if (!body.success) return c.json(words(tr("error.devices.invalid_status")), 400);
  const s = body.data;
  const now = new Date();
  const update: Partial<typeof device.$inferInsert> = {
    version: s.version,
    battery: s.battery ?? null,
    charging: s.charging ?? null,
    wifiSsid: s.ssid ?? null,
    wifiRssi: s.rssi ?? null,
    ip: s.ip ?? null,
    lastSeenAt: now,
    ...(s.model ? { model: s.model } : {}),
    ...(s.language ? { language: s.language } : {}),
    picks: !!s.picks,
  };
  // Updates: started here or from the dashboard, done when the gadget comes back with the new version.
  if (s.updating) Object.assign(update, { updateTo: s.updating, updateState: "downloading", updateWhy: null, updateAt: now });
  else if (s.updateFailed)
    Object.assign(update, { updateTo: s.updateFailed.version, updateState: "failed", updateWhy: s.updateFailed.why, updateAt: now });
  else if (d.updateTo && d.updateState !== "done" && d.updateTo === s.version)
    Object.assign(update, { updateState: "done", updateWhy: null, updateAt: now });
  let code: string | null = null;
  let codeExpiresIn = 0;
  if (!d.ownerId && s.wantCode) {
    // A code is shown in full only when it is made: the database keeps its hash. The gadget asks when it has none to show
    // (it forgets the code with its screen closed) or the one it has is about to end, so each time it asks it gets a new one.
    for (let tries = 0; tries < 5 && !code; tries++) {
      const fresh = randomCode();
      const taken = await db
        .select({ id: device.id })
        .from(device)
        .where(and(eq(device.pairCodeHash, sha256(fresh)), gt(device.pairCodeExpiresAt, now)));
      if (!taken.length) code = fresh;
    }
    if (code) {
      update.pairCodeHash = sha256(code);
      update.pairCodeExpiresAt = new Date(now.getTime() + CODE_TTL_MS);
      codeExpiresIn = CODE_TTL_MS / 1000;
    }
  }
  if (s.found && s.found.id === d.findId) {
    update.findId = null;
    update.findEndedHow = s.found.how;
    update.findEndedAt = now;
  }
  await db.update(device).set(update).where(eq(device.id, d.id));
  if (d.ownerId && (s.seen?.length || s.answers?.length)) await fromGadget(d.id, s.seen ?? [], s.answers ?? []);
  if (s.order) orderTold(d.id, s.order.id, s.order satisfies Told);
  if (d.ownerId && s.stop) await cancelWork(d.ownerId, s.stop);
  let works = d.ownerId && s.works !== undefined ? await worksFor(d.id) : undefined;
  if (d.ownerId && s.rec?.id && s.rec.do) await didWithRecording(d.ownerId, d.id, s.rec.id, s.rec.do);
  if (d.ownerId && s.day?.did) await didOnDay(d.ownerId, d.id, s.day.did);
  const language = s.language ?? d.language;
  let day = d.ownerId && s.day ? (await dayFor(d.ownerId, language, s.day.said)).tag : undefined;
  let rec = d.ownerId && s.rec ? await minutesFor(d.ownerId, d.id, language) : undefined;
  const moved = () => !!orderFor(d.id) || (works && works.tag !== s.works) || (rec && rec.tag !== s.rec!.tag) || (day !== undefined && day !== s.day!.tag);
  // The open messages differ from the ones the gadget holds: news.
  const held = [...(s.have ?? [])].sort().join(",");
  let messages = d.ownerId ? await openFor(d.id, language) : [];
  const changed = (m: typeof messages) => m.map((x) => x.id).sort().join(",") !== held;
  let fresh = { ...d, ...update } as typeof device.$inferSelect;
  // Nothing new for the gadget: wait for news (a find request, or its end) up to the time asked.
  const asked = (r: typeof fresh) => r.updateState === "requested" && !s.updating;
  const news = (r: typeof fresh) => (findOpen(r) ? r.findId : "") !== (s.ringing ?? "") || asked(r);
  const can = fresh.ownerId ? await canDo(fresh.ownerId) : null;
  const told = !can || ((s.talks ?? can.talk) === can.talk && (s.hears ?? can.hear) === can.hear);
  let job = await nextJob(fresh);
  let event = s.event === undefined ? undefined : await nextEvent(fresh, s.event);
  if (fresh.ownerId && s.wait && !code && told && !job && !event && !news(fresh) && !changed(messages) && !moved()) {
    if (wakes.get(d.id) === woken) await waitForNews(d.id, (await answering(fresh)) ? Math.min(s.wait, 2) : s.wait, c.req.raw.signal);
    const [again] = await db.select().from(device).where(eq(device.id, d.id));
    if (!again) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
    fresh = again;
    messages = fresh.ownerId ? await openFor(d.id, language) : [];
    job = await nextJob(fresh);
    if (s.event !== undefined) event = await nextEvent(fresh);
    if (works) works = fresh.ownerId ? await worksFor(d.id) : { tag: "", list: [] };
    if (day !== undefined) day = fresh.ownerId ? (await dayFor(fresh.ownerId, language, s.day!.said)).tag : undefined;
    if (rec) rec = fresh.ownerId ? await minutesFor(fresh.ownerId, d.id, language) : { tag: "" };
  }
  const owner = fresh.ownerId
    ? (await db.select({ name: user.name }).from(user).where(eq(user.id, fresh.ownerId)))[0]?.name
    : undefined;
  const order = fresh.ownerId ? orderFor(d.id) : undefined;
  const able = fresh.ownerId ? await canDo(fresh.ownerId) : null;
  return c.json({
    paired: !!fresh.ownerId,
    ...(owner ? { owner: nameIn(language, owner, 32), name: fresh.name && nameIn(language, fresh.name, 40) } : {}),
    ...(code ? { code, codeExpiresIn } : {}),
    ...(fresh.ownerId && findOpen(fresh) ? { find: { id: fresh.findId, by: fresh.findBy && nameIn(language, fresh.findBy, 32) } } : {}),
    ...offer(fresh, s.version, asked(fresh)),
    ...(able ? { messages: messages.slice(0, GADGET_MAX), voice: able.talk, hears: able.hear } : {}),
    ...(job ? { plugin: job } : {}),
    ...(event ? { event } : {}),
    ...(order ? { order } : {}),
    ...(works ? { works: drawnIn(language, works) } : {}),
    ...(rec ? { rec } : {}),
    ...(day !== undefined ? { day } : {}),
    statusEvery: STATUS_EVERY_S,
  });
});

// Its agenda, lists and notes: asked for when the status brings another tag.
gadgetApi.post("/day", async (c) => {
  const d = await gadgetOf(c);
  if (!d) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
  const said = ((await c.req.json().catch(() => null)) as { said?: unknown } | null)?.said === true;
  return c.text(d.ownerId ? wire(await dayFor(d.ownerId, d.language, said)) : ".");
});
gadgetApi.post("/talk", talk);
gadgetApi.post("/read", read);
gadgetApi.post("/hear", heard);
gadgetApi.post("/say", said);

// The update for this gadget, if any; `install` when the dashboard asked for that very version.
function offer(d: typeof device.$inferSelect, running: string, asked: boolean) {
  const fw = updateFor(d.model, running);
  if (!fw) return {};
  const { version, url, size, sha256 } = fw;
  return { update: { version, url, size, sha256 }, ...(asked && d.updateTo === version ? { install: true } : {}) };
}

// ---------------------------------------------------------------- the dashboard's API

type Vars = { Variables: { user: Session["user"] | null } };
export const dashboardApi = new Hono<Vars>();

dashboardApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  await next();
});

const view = (d: typeof device.$inferSelect, now = Date.now()) => ({
  id: d.id,
  name: d.name ?? `Pockon ${d.id.slice(0, 4).toUpperCase()}`,
  board: d.board,
  version: d.version,
  battery: d.battery,
  charging: d.charging,
  wifi: d.wifiSsid ? { ssid: d.wifiSsid, rssi: d.wifiRssi } : null,
  ip: d.ip,
  online: !!d.lastSeenAt && now - d.lastSeenAt.getTime() < ONLINE_FOR_MS,
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  pairedAt: d.pairedAt?.toISOString() ?? null,
  update: (() => {
    const fw = updateFor(d.model, d.version);
    return fw ? { version: fw.version, size: fw.size } : null;
  })(),
  updating: d.updateState
    ? { state: d.updateState, version: d.updateTo, why: d.updateWhy, at: d.updateAt?.toISOString() ?? null }
    : null,
  find: findOpen(d, now)
    ? { ringing: true, since: d.findAt!.toISOString() }
    : d.findEndedHow
      ? { ringing: false, endedHow: d.findEndedHow, endedAt: d.findEndedAt?.toISOString() ?? null }
      : null,
});

dashboardApi.get("/", async (c) => {
  const rows = await db.select().from(device).where(eq(device.ownerId, c.get("user")!.id)).orderBy(device.pairedAt);
  return c.json({ devices: rows.map((d) => view(d)) });
});

const wrongTries = new Map<string, { n: number; until: number }>();

const Pair = z.object({ code: z.string(), name: z.string().trim().max(40).optional() });

/** The gadget with this code on its screen, or the answer that says why not. Wrong ones count, so a code can't be guessed. */
async function withCode(me: string, given: string | undefined) {
  const now = Date.now();
  const tries = wrongTries.get(me);
  if (tries && tries.until > now && tries.n >= PAIR_TRIES)
    return { status: 429, why: words(tr("error.devices.too_many_incorrect_codes_wait"), "TOO_MANY_TRIES") } as const;
  const code = (given ?? "").replace(/\D/g, "");
  if (code.length !== 6) return { status: 400, why: words(tr("error.devices.the_code_has_6_digits"), "BAD_CODE") } as const;
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.pairCodeHash, sha256(code)), gt(device.pairCodeExpiresAt, new Date(now)), isNull(device.ownerId)));
  if (!d) {
    const t = tries && tries.until > now ? tries : { n: 0, until: now + PAIR_WINDOW_MS };
    t.n++;
    wrongTries.set(me, t);
    return { status: 404, why: words(tr("error.devices.invalid_code_check_the_gadget"), "WRONG_CODE") } as const;
  }
  wrongTries.delete(me);
  return { d };
}

// What the QR code on a gadget's screen opens: the person sees which one it is before linking it.
dashboardApi.post("/pair/look", async (c) => {
  const body = Pair.safeParse(await c.req.json().catch(() => null));
  const found = await withCode(c.get("user")!.id, body.data?.code);
  return found.d ? c.json({ board: found.d.board }) : c.json(found.why, found.status);
});

dashboardApi.post("/pair", async (c) => {
  const me = c.get("user")!;
  const now = Date.now();
  const body = Pair.safeParse(await c.req.json().catch(() => null));
  const found = await withCode(me.id, body.data?.code);
  if (!found.d) return c.json(found.why, found.status);
  const { d } = found;
  const [paired] = await db
    .update(device)
    .set({ ownerId: me.id, name: body.data?.name || null, pairedAt: new Date(now), pairCodeHash: null, pairCodeExpiresAt: null })
    .where(and(eq(device.id, d.id), isNull(device.ownerId)))
    .returning();
  if (!paired) return c.json(words(tr("error.devices.this_gadget_was_just_linked")), 409);
  return c.json({ device: view(paired) });
});

const Rename = z.object({ name: z.string().trim().min(1).max(40) });

dashboardApi.patch("/:id", async (c) => {
  const body = Rename.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.devices.the_name_must_be_1")), 400);
  const [d] = await db
    .update(device)
    .set({ name: body.data.name })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning();
  if (!d) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  return c.json({ device: view(d) });
});

// Find the gadget: it rings at full volume until someone stops it there or here. Only while it is online: a gadget
// that is off would ring at a surprise moment later, so the dashboard says why instead.
dashboardApi.post("/:id/find", async (c) => {
  const me = c.get("user")!;
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, me.id)));
  if (!d) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  if (!view(d).online)
    return c.json(
      words(tr("error.devices.this_gadget_is_offline_it"), "OFFLINE"),
      409,
    );
  const [ringing] = await db
    .update(device)
    .set({ findId: crypto.randomUUID(), findBy: me.name, findAt: new Date(), findEndedHow: null, findEndedAt: null })
    .where(eq(device.id, d.id))
    .returning();
  wake(d.id);
  return c.json({ device: view(ringing!) });
});

// Install the update the gadget is offered: it hears it at once and shows the progress on its screen.
dashboardApi.post("/:id/update", async (c) => {
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)));
  if (!d) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  const fw = updateFor(d.model, d.version);
  if (!fw) return c.json(words(tr("error.devices.this_gadget_already_has_the"), "UP_TO_DATE"), 409);
  if (!view(d).online)
    return c.json(words(tr("error.devices.the_gadget_is_offline_it"), "OFFLINE"), 409);
  const [asked] = await db
    .update(device)
    .set({ updateTo: fw.version, updateState: "requested", updateWhy: null, updateAt: new Date() })
    .where(eq(device.id, d.id))
    .returning();
  wake(d.id);
  return c.json({ device: view(asked!) });
});

dashboardApi.delete("/:id/find", async (c) => {
  const [d] = await db
    .update(device)
    .set({ findId: null, findEndedHow: "dashboard", findEndedAt: new Date() })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning();
  if (!d) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  wake(d.id);
  return c.json({ device: view(d) });
});

// Removing a gadget from the account: it stays registered and shows a new code the next time its screen asks.
dashboardApi.delete("/:id", async (c) => {
  const [d] = await db
    .update(device)
    .set({ ownerId: null, name: null, pairedAt: null, findId: null, findEndedHow: null, findEndedAt: null })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning({ id: device.id });
  if (!d) return c.json(words(tr("error.devices.gadget_not_found_in_your")), 404);
  await Promise.all([forgetGadgetInKeys(c.get("user")!.id, d.id), forgetGadgetInAgents(c.get("user")!.id, d.id), forgetGadgetInPlugins(d.id)]);
  wake(d.id);  // a waiting request answers at once: the gadget learns it has no owner
  return c.json({ ok: true });
});
