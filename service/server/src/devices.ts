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
import { agentesChatPlugin } from "./clients/plugin";
import { db } from "./db";
import { device, user } from "./db/schema";
import { gadgetOf, sha256 } from "./gadget";
import { forgetGadgetInKeys, fromGadget, GADGET_MAX, onMessagesChange, openFor } from "./messages";
import { forgetGadgetInAgents } from "./oauth";
import { onReleaseChange, updateFor } from "./releases";
import { canTalk, onVoiceChange } from "./voice/settings";
import { talk } from "./voice/talk";

// How often the gadget sends its status, and how long without it before the dashboard shows it offline.
export const STATUS_EVERY_S = 60;
const ONLINE_FOR_MS = (STATUS_EVERY_S * 2 + 30) * 1000;
// A pairing code lives 10 minutes; the gadget gets a new one when less than a minute is left.
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_RENEW_MS = 60 * 1000;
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
// One this service does not know yet is left out, not refused: a newer gadget still works.
const Language = z.enum(["en", "pt-BR"]).optional().catch(undefined);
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
  // Notices and approvals (messages.ts): the ones the gadget holds now, the notices seen and the approvals answered.
  have: z.array(z.string().max(64)).max(16).optional(),
  seen: z.array(z.string().max(64)).max(16).optional(),
  answers: z.array(z.object({ id: z.string().max(64), choice: z.number().int().min(0).max(8) })).max(16).optional(),
});

export const gadgetApi = new Hono();

gadgetApi.post("/register", async (c) => {
  const body = Register.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Pedido inválido: falta a placa ou a versão."), 400);
  const token = randomToken();
  const id = crypto.randomUUID();
  await db.insert(device).values({ id, tokenHash: sha256(token), ...body.data });
  return c.json({ id, token, statusEvery: STATUS_EVERY_S }, 201);
});

gadgetApi.post("/status", async (c) => {
  const d = await gadgetOf(c);
  if (!d) return c.json(words("Gadget desconhecido: registre de novo.", "UNKNOWN_DEVICE"), 401);
  const woken = wakes.get(d.id);
  const body = Status.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Estado inválido."), 400);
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
    // A code is shown in full only when it is made: the database keeps its hash. The gadget keeps showing the code it
    // has until it is told it expires, so a new one is made only near the end.
    const left = d.pairCodeExpiresAt ? d.pairCodeExpiresAt.getTime() - now.getTime() : 0;
    if (left < CODE_RENEW_MS || !d.pairCodeHash) {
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
  }
  if (s.found && s.found.id === d.findId) {
    update.findId = null;
    update.findEndedHow = s.found.how;
    update.findEndedAt = now;
  }
  await db.update(device).set(update).where(eq(device.id, d.id));
  if (d.ownerId && (s.seen?.length || s.answers?.length)) await fromGadget(d.id, s.seen ?? [], s.answers ?? []);
  // The open messages differ from the ones the gadget holds: news.
  const held = [...(s.have ?? [])].sort().join(",");
  let messages = d.ownerId ? await openFor(d.id) : [];
  const changed = (m: typeof messages) => m.map((x) => x.id).sort().join(",") !== held;
  let fresh = { ...d, ...update } as typeof device.$inferSelect;
  // Nothing new for the gadget: wait for news (a find request, or its end) up to the time asked.
  const asked = (r: typeof fresh) => r.updateState === "requested" && !s.updating;
  const news = (r: typeof fresh) => (findOpen(r) ? r.findId : "") !== (s.ringing ?? "") || asked(r);
  const told = !fresh.ownerId || s.talks === undefined || s.talks === (await canTalk(fresh.ownerId));
  if (fresh.ownerId && s.wait && !code && told && !news(fresh) && !changed(messages)) {
    if (wakes.get(d.id) === woken) await waitForNews(d.id, s.wait, c.req.raw.signal);
    const [again] = await db.select().from(device).where(eq(device.id, d.id));
    if (!again) return c.json(words("Gadget desconhecido: registre de novo.", "UNKNOWN_DEVICE"), 401);
    fresh = again;
    messages = fresh.ownerId ? await openFor(d.id) : [];
  }
  const owner = fresh.ownerId
    ? (await db.select({ name: user.name }).from(user).where(eq(user.id, fresh.ownerId)))[0]?.name
    : undefined;
  return c.json({
    paired: !!fresh.ownerId,
    ...(owner ? { owner, name: fresh.name } : {}),
    ...(code ? { code, codeExpiresIn } : {}),
    ...(fresh.ownerId && findOpen(fresh) ? { find: { id: fresh.findId, by: fresh.findBy } } : {}),
    ...offer(fresh, s.version, asked(fresh)),
    ...(fresh.ownerId ? { messages: messages.slice(0, GADGET_MAX), voice: await canTalk(fresh.ownerId) } : {}),
    statusEvery: STATUS_EVERY_S,
  });
});

gadgetApi.post("/talk", talk);

// What a plugin on the gadget asks its other half here (docs/core-api.md, `ask`): bytes there, bytes back.
const PLUGINS: Record<string, (userId: string, language: string, asked: string) => Promise<string>> = {
  "agentes-chat": agentesChatPlugin,
};
const ASKED_MAX = 1024;

gadgetApi.post("/plugin/:id", async (c) => {
  const d = await gadgetOf(c);
  if (!d) return c.json(words("Gadget desconhecido: registre de novo.", "UNKNOWN_DEVICE"), 401);
  const id = c.req.param("id"), plugin = Object.hasOwn(PLUGINS, id) ? PLUGINS[id] : undefined;
  if (!plugin) return c.json(words("Este serviço não conhece esse plugin."), 404);
  if (!d.ownerId) return c.json(words("Este gadget não está ligado a uma conta."), 409);
  const asked = await c.req.text();
  if (asked.length > ASKED_MAX) return c.json(words("Pedido grande demais."), 413);
  return c.text(await plugin(d.ownerId, d.language, asked));
});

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
  if (!c.get("user")) return c.json(words("Entre para continuar."), 401);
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

dashboardApi.post("/pair", async (c) => {
  const me = c.get("user")!;
  const now = Date.now();
  const tries = wrongTries.get(me.id);
  if (tries && tries.until > now && tries.n >= PAIR_TRIES)
    return c.json(words("Muitos códigos errados. Espere alguns minutos e tente de novo.", "TOO_MANY_TRIES"), 429);
  const body = Pair.safeParse(await c.req.json().catch(() => null));
  const code = body.success ? body.data.code.replace(/\D/g, "") : "";
  if (code.length !== 6) return c.json(words("O código tem 6 números. Confira na tela do gadget.", "BAD_CODE"), 400);
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.pairCodeHash, sha256(code)), gt(device.pairCodeExpiresAt, new Date(now)), isNull(device.ownerId)));
  if (!d) {
    const t = tries && tries.until > now ? tries : { n: 0, until: now + PAIR_WINDOW_MS };
    t.n++;
    wrongTries.set(me.id, t);
    return c.json(
      words("Esse código não vale. Confira na tela do gadget: ele muda a cada 10 minutos.", "WRONG_CODE"),
      404,
    );
  }
  wrongTries.delete(me.id);
  const [paired] = await db
    .update(device)
    .set({ ownerId: me.id, name: body.data?.name || null, pairedAt: new Date(now), pairCodeHash: null, pairCodeExpiresAt: null })
    .where(and(eq(device.id, d.id), isNull(device.ownerId)))
    .returning();
  if (!paired) return c.json(words("Esse gadget acabou de ser ligado a outra conta."), 409);
  return c.json({ device: view(paired) });
});

const Rename = z.object({ name: z.string().trim().min(1).max(40) });

dashboardApi.patch("/:id", async (c) => {
  const body = Rename.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("O nome precisa ter de 1 a 40 letras."), 400);
  const [d] = await db
    .update(device)
    .set({ name: body.data.name })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning();
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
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
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
  if (!view(d).online)
    return c.json(
      words("O gadget está offline: ele só toca quando estiver ligado e com internet.", "OFFLINE"),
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
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
  const fw = updateFor(d.model, d.version);
  if (!fw) return c.json(words("Este gadget já está na versão mais nova.", "UP_TO_DATE"), 409);
  if (!view(d).online)
    return c.json(words("O gadget está offline: ele atualiza quando estiver ligado e com internet.", "OFFLINE"), 409);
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
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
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
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
  await Promise.all([forgetGadgetInKeys(c.get("user")!.id, d.id), forgetGadgetInAgents(c.get("user")!.id, d.id)]);
  wake(d.id);  // a waiting request answers at once: the gadget learns it has no owner
  return c.json({ ok: true });
});
