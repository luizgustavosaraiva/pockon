import { tr, withLanguage, wordsIn } from "./i18n";
// Notices and approvals (docs/api.md): anyone with an API key, or an agent through MCP, sends them; the gadget shows
// them at once, lit and with a sound, and an approval comes back with the button tapped.
//
// A request makes one message per gadget of the account (or for the one named), sharing a group id that the API
// returns. The gadget holds the open ones: each status request says which it has (`have`), so a waiting request
// answers as soon as that set changes, and it reports what the person did (`seen`, `answers`). The first answer on
// any gadget closes the group everywhere.
import { logged } from "./calls";
import { and, asc, eq, getTableColumns, gt, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "./db";
import { apiToken, device, type Look, message, type Question, recording, type Reply, webhook, work } from "./db/schema";

// How long a notice waits for a gadget that is off, and the limits of an approval.
const NOTICE_FOR_MS = 24 * 60 * 60 * 1000;
export const ASK_DEFAULT_S = 120;
export const ASK_MAX_S = 600;
// The longest an HTTP request waits for an answer: under Bun's idle limit (index.ts). Past it the API answers
// "pending" and the caller asks again with GET /ask/:id.
export const HTTP_WAIT_MAX_S = 240;
// The gadget keeps this many open messages; older ones wait their turn.
export const GADGET_MAX = 4;

// What the gadget's fonts can draw (design/c_export.py, CHARS). Text from outside is brought to it: typographic
// quotes and dashes become plain ones, other accented letters lose the accent, anything else (emoji) goes away.
// The letters that came with French are kept here, and leave on the way to a gadget that may lack them (`drawnIn`).
const FRENCH = "ÈËÎÏÙÛŒèëîïùûœ";
const FONT = new Set(
  [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ..."ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúçü…·×°–", ...FRENCH],
);
const SWAP: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "—": "–", "\t": " ", "•": "·", "\u00a0": " ", "\u202f": " ", "«": '"', "»": '"', "−": "-", "\u2011": "-", "€": "EUR", "²": "2", "³": "3", æ: "ae", Æ: "AE" };

export function forGadget(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC").replace(/(?<=«)\s+|\s+(?=»)/g, "")) { // the quotes of French have spaces inside
    if (FONT.has(ch)) out += ch;
    else if (ch === "\n") out += "\n";
    else if (SWAP[ch]) out += SWAP[ch];
    else {
      const bare = ch.normalize("NFD").replace(/\p{M}/gu, "");
      if ([...bare].every((c) => FONT.has(c))) out += bare;
    }
  }
  return out.replace(/[ ]{2,}/g, " ").trim();
}

const BARE: Record<string, string> = Object.fromEntries([...FRENCH].map((l) => [l, l === "œ" ? "oe" : l === "Œ" ? "OE" : l.normalize("NFD")[0]!]));
/**
 * The same words, for a gadget that shows `language`. A firmware that speaks French has its letters, as both came
 * together. An older one shows "?" for them, and nothing else tells the two apart: any other language gets plain letters.
 */
export const drawnIn = <T>(language: string, words: T): T =>
  language === "fr" || words === undefined ? words : JSON.parse(JSON.stringify(words).replace(new RegExp(`[${FRENCH}]`, "g"), (l) => BARE[l]!));

/** The start of a text in at most `most` bytes, whole characters only. */
export function cutBytes(text: string, most: number): string {
  let out = "", n = 0;
  for (const ch of text) {
    if ((n += Buffer.byteLength(ch)) > most) break;
    out += ch;
  }
  return out;
}
/** The same, with "…" when it does not fit. */
export const within = (text: string, most: number) => (Buffer.byteLength(text) <= most ? text : `${cutBytes(text, most - 3).trimEnd()}…`);
// What the gadget keeps of a message (pk_msg_t in gadget/include/pockon/ui.h), in bytes: a letter with an accent takes two,
// and one cut in the middle shows as "?". The other fields have room for their longest, all in such letters.
export const ROOM = { text: 511, code: 99, note: 119, option: 39 };
/** A person's or a gadget's name, for the screen. One with no letter that it draws goes as it is. */
export const nameIn = (language: string, name: string, most: number) => within(drawnIn(language, forGadget(name) || name), most);

const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");
const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });

// ---------------------------------------------------------------- waking who waits

// Set by devices.ts: wakes the gadget's waiting status request.
let wakeGadget: (id: string) => void = () => {};
export function onMessagesChange(wake: (id: string) => void) {
  wakeGadget = wake;
}

// API requests waiting for an approval's answer, by group.
const answerWaiters = new Map<string, Set<() => void>>();
let answers = 0; // so far: one that comes while a request reads the database makes it read again

function answered(groupId: string) {
  answers++;
  for (const go of answerWaiters.get(groupId) ?? []) go();
}

function waitForAnswer(groupId: string, ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const set = answerWaiters.get(groupId) ?? new Set();
    answerWaiters.set(groupId, set);
    const go = () => {
      clearTimeout(timer);
      set.delete(go);
      if (!set.size) answerWaiters.delete(groupId);
      signal?.removeEventListener("abort", go);
      done();
    };
    const timer = setTimeout(go, Math.max(0, ms));
    set.add(go);
    signal?.addEventListener("abort", go);
  });
}

// An approval that times out leaves the gadgets at once (a timer here; after a restart, the expiry in the query).
function expireLater(groupId: string, deviceIds: string[], at: Date) {
  setTimeout(
    async () => {
      const gone = await db
        .update(message)
        .set({ state: "expired", endedAt: new Date() })
        .where(and(eq(message.groupId, groupId), eq(message.state, "open")))
        .returning({ id: message.id });
      if (gone.length) for (const id of deviceIds) wakeGadget(id);
      answered(groupId);
    },
    Math.max(0, at.getTime() - Date.now()),
  );
}

// ---------------------------------------------------------------- the gadget's side (called by devices.ts)

export type GadgetMessage = {
  id: string;
  kind: "notice" | "ask";
  from: string;
  title: string;
  text: string;
  options?: string[];
  urgent?: boolean;
  quiet?: boolean; // it shows without a sound
  whole?: boolean; // there is more to hear (POST /api/device/read)
  web?: string; // the site it came from
  watch?: boolean; // the person can ask to be told when it changes (brain/day.ts)
  minutes?: boolean; // it tells of a recording made here: its button opens the minutes
  look?: Look["how"]; // a command, or a file: the gadget shows `code` and `note`, and `text` when asked for all of it
  code?: string;
  note?: string;
  sheet?: boolean; // the file is a spreadsheet
  question?: Question; // `options` are answers, not a yes and a no
};

// The messages open on this gadget, oldest first, at most GADGET_MAX, as it can show them.
export async function openFor(deviceId: string, language: string): Promise<GadgetMessage[]> {
  const rows = await db
    .select({ ...getTableColumns(message), minutes: recording.id, web: work.source, routine: work.reminderId })
    .from(message)
    .leftJoin(work, eq(work.id, message.workId))
    .leftJoin(recording, and(eq(recording.id, message.recordingId), eq(recording.deviceId, message.deviceId)))
    .where(and(eq(message.deviceId, deviceId), eq(message.state, "open"), gt(message.expiresAt, new Date())))
    // A file may wait for a day: it never takes the place of what somebody is waiting for.
    .orderBy(sql`coalesce(${message.look} ->> 'how' in ('file', 'failed'), false)`, asc(message.createdAt))
    .limit(GADGET_MAX);
  return drawnIn(language, rows.map((m) => ({
    id: m.id,
    kind: m.kind as "notice" | "ask",
    from: m.source,
    title: m.title,
    text: m.body,
    ...(m.kind === "ask" ? { options: m.options ?? [] } : {}),
    ...(m.urgent ? { urgent: true } : {}),
    ...(m.quiet ? { quiet: true } : {}),
    ...(m.workId ? { whole: true } : {}),
    ...(m.web ? { web: forGadget(m.web).slice(0, 60), ...(m.routine ? {} : { watch: true }) } : {}),
    ...(m.minutes ? { minutes: true } : {}),
    ...(m.question ? { question: m.question } : {}),
    ...(m.look ? { look: m.look.how, code: m.look.code, note: m.look.note, ...(m.look.sheet ? { sheet: true } : {}) } : {}),
  }))).map((m) => ({
    ...m,
    text: within(m.text, ROOM.text),
    ...(m.options && !m.question ? { options: m.options.map((o) => within(o, ROOM.option)) } : {}),
    ...(m.code ? { code: within(m.code, ROOM.code) } : {}),
    ...(m.note ? { note: within(m.note, ROOM.note) } : {}),
  }));
}

// What the person did on the gadget: notices seen, approvals answered (by the option's index).
export async function fromGadget(deviceId: string, seen: string[], answers: { id: string; choice: number; picks?: number[]; said?: string }[]) {
  const now = new Date();
  if (seen.length)
    await db
      .update(message)
      .set({ state: "seen", endedAt: now })
      .where(and(eq(message.deviceId, deviceId), inArray(message.id, seen), eq(message.state, "open")));
  for (const a of answers) {
    const [m] = await db
      .select()
      .from(message)
      .where(and(eq(message.id, a.id), eq(message.deviceId, deviceId)));
    if (m?.kind === "ask") await answer(m.groupId, m.id, a.choice, now, m.question ? { picks: [...new Set(a.picks ?? [])].sort((x, y) => x - y), said: a.said?.trim() || null } : undefined);
  }
}

// An answer to a question: picked from its list, one unless it takes more, or said where that is allowed.
const fits = (q: Question, n: number, r?: Reply) =>
  !!r && r.picks.every((i) => i < n) && (r.said ? !!q.say && !r.picks.length : q.many ? r.picks.length > 0 : r.picks.length === 1);

// The first answer is the one that counts, whichever gadget or screen it comes from.
async function answer(groupId: string, id: string | null, choice: number, now: Date, reply?: Reply): Promise<boolean> {
  const leave = await db.transaction(async (tx) => {
    const rows = await tx.select().from(message).where(eq(message.groupId, groupId)).orderBy(message.id).for("update");
    const m = id ? rows.find((r) => r.id === id) : rows.find((r) => r.state === "open");
    if (!m || m.state !== "open" || m.expiresAt <= now) return null;
    const n = m.options?.length ?? 0;
    if (m.question ? !fits(m.question, n, reply) : choice < 0 || choice >= n) return null;
    await tx.update(message).set({ state: "answered", ...(m.question ? { reply } : { answer: choice }), endedAt: now }).where(eq(message.id, m.id));
    // The others of the group leave their gadgets.
    return tx.update(message).set({ state: "closed", endedAt: now }).where(and(eq(message.groupId, groupId), eq(message.state, "open"))).returning({ deviceId: message.deviceId });
  });
  if (!leave) return false;
  for (const o of leave) wakeGadget(o.deviceId);
  answered(groupId);
  return true;
}

/** Answered on the dashboard. The card leaves every gadget. */
export async function answerHere(userId: string, groupId: string, choice: number): Promise<boolean> {
  const rows = await db.select({ deviceId: message.deviceId, state: message.state }).from(message).where(and(eq(message.groupId, groupId), eq(message.userId, userId), eq(message.kind, "ask")));
  if (!rows.length || !(await answer(groupId, null, choice, new Date()))) return false;
  for (const r of rows) wakeGadget(r.deviceId);
  return true;
}

// ---------------------------------------------------------------- sending (the API and MCP)

export const SCOPES = ["notify", "ask"] as const;
export type Scope = (typeof SCOPES)[number];
// `gadgets`: the ids it reaches, or null for every gadget of the account.
export type Sender = { userId: string; name: string; keyId: string; scopes: string[]; gadgets: string[] | null };

// What one key may send, so an agent in a loop, or a key that leaked, cannot flood a person's gadget.
export const PER_MINUTE = 20;
export const OPEN_ASKS_MAX = 5;
export const sentAt = new Map<string, number[]>();

async function allow(by: Sender, scope: Scope) {
  if (!by.scopes.includes(scope))
    throw new SendError(
      scope === "ask"
        ? tr("error.messages.this_key_only_sends_notices")
        : tr("error.messages.this_key_cant_send_notices"),
      "NOT_ALLOWED",
      403,
    );
  const now = Date.now();
  const recent = (sentAt.get(by.keyId) ?? []).filter((t) => now - t < 60_000);
  sentAt.set(by.keyId, recent);
  if (recent.length >= PER_MINUTE)
    throw new SendError(tr("error.messages.too_many_requests_each_key", { value: PER_MINUTE }), "TOO_MANY", 429);
  if (scope === "ask") {
    const open = await db
      .selectDistinct({ id: message.groupId })
      .from(message)
      .where(
        and(eq(message.keyId, by.keyId), eq(message.kind, "ask"), eq(message.state, "open"), gt(message.expiresAt, new Date())),
      );
    if (open.length >= OPEN_ASKS_MAX)
      throw new SendError(tr("error.messages.this_key_already_has_pending", { value: OPEN_ASKS_MAX }), "TOO_MANY", 429);
  }
  recent.push(now);
}

const Text = (max: number) => z.string().transform(forGadget).pipe(z.string().max(max));
const Common = {
  title: Text(60).pipe(z.string().min(1)),
  text: Text(280).optional(),
  from: Text(24).optional(),
  gadget: z.string().max(64).optional(),
};
export const NoticeInput = z.object({ ...Common, urgent: z.boolean().optional() });
export const AskInput = z.object({
  ...Common,
  options: z.array(Text(12).pipe(z.string().min(1))).min(1).max(2).optional(),
  timeoutSec: z.number().int().min(10).max(ASK_MAX_S).optional(),
});
// A question with its answers. It is not an approval: what comes back is what the person picked or said.
export const ANSWERS_MAX = 8;
export const QuestionInput = z
  .object({
    question: Text(280).pipe(z.string().min(1)),
    options: z.array(z.object({ label: Text(60).pipe(z.string().min(1)), note: Text(90).optional() })).max(ANSWERS_MAX).default([]),
    many: z.boolean().default(false),
    say: z.boolean().default(true),
    part: Text(12).optional(),
    from: Common.from,
    gadget: Common.gadget,
    timeoutSec: z.number().int().min(10).max(ASK_MAX_S).optional(),
  })
  .refine((q) => q.say || q.options.length > 0, { error: () => tr("error.messages.provide_options_or_enable_voice") });
export type QuestionAsked = z.infer<typeof QuestionInput>;
// Pockon's own: `quiet` makes no sound, and it may tell in short of a work's result or of a recording's minutes.
export type About = { workId?: number; recordingId?: string; look?: Look };
type Labels = { labels?: () => { title: string; text?: string; options?: string[] } };
export type Notice = Labels & z.infer<typeof NoticeInput> & { quiet?: boolean } & About;
export type Ask = Labels & z.infer<typeof AskInput>;

export class SendError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: 400 | 403 | 404 | 409 | 429,
  ) {
    super(message);
  }
}

const ONLINE_FOR_MS = 150 * 1000; // as the dashboard counts it (devices.ts)

export async function gadgetsOf(userId: string) {
  const rows = await db.select().from(device).where(eq(device.ownerId, userId)).orderBy(asc(device.pairedAt));
  return rows.map((d) => ({
    id: d.id,
    name: d.name ?? `Pockon ${d.id.slice(0, 4).toUpperCase()}`,
    online: !!d.lastSeenAt && Date.now() - d.lastSeenAt.getTime() < ONLINE_FOR_MS,
    language: d.language,
  }));
}

// The gadgets a sender reaches: what it lists and where its messages go. The rest of the account does not exist to it.
export async function gadgetsFor(by: Sender) {
  const all = await gadgetsOf(by.userId);
  return by.gadgets ? all.filter((g) => by.gadgets!.includes(g.id)) : all;
}

// The choice of gadgets made in the dashboard: ids of the account's own gadgets, or null for all.
export const GadgetChoice = z.array(z.string().max(64)).min(1).max(500).nullable();

export async function checkChoice(userId: string, choice: string[] | null) {
  if (!choice) return null;
  const mine = new Set((await gadgetsOf(userId)).map((g) => g.id));
  if (choice.some((id) => !mine.has(id))) throw new SendError(tr("error.messages.a_selected_gadget_is_no"), "UNKNOWN_GADGET", 400);
  return [...new Set(choice)];
}

// A gadget that left the account leaves the keys' and the webhooks' lists too: added again, it is allowed again by hand.
export async function forgetGadgetInKeys(userId: string, id: string) {
  await db
    .update(apiToken)
    .set({ gadgets: sql`array_remove(${apiToken.gadgets}, ${id})` })
    .where(and(eq(apiToken.userId, userId), sql`${id} = any(${apiToken.gadgets})`));
  await db
    .update(webhook)
    .set({ gadgets: sql`array_remove(${webhook.gadgets}, ${id})` })
    .where(and(eq(webhook.userId, userId), sql`${id} = any(${webhook.gadgets})`));
}

async function targets(by: Sender, gadget?: string) {
  const all = await gadgetsFor(by);
  const chosen = gadget ? all.filter((g) => g.id === gadget || g.name.toLowerCase() === gadget.toLowerCase()) : all;
  if (!all.length && by.gadgets)
    throw new SendError(
      tr("error.messages.this_agent_has_no_gadgets"),
      "NO_GADGET",
      409,
    );
  if (!all.length)
    throw new SendError(tr("error.messages.no_gadgets_in_your_account"), "NO_GADGET", 409);
  if (!chosen.length) throw new SendError(tr("error.messages.no_matching_gadget", { gadget, scope: by.gadgets ? tr("error.messages.allowed_for_this_agent") : tr("error.messages.in_your_account") }), "UNKNOWN_GADGET", 404);
  return chosen;
}

async function create(by: Sender, kind: "notice" | "ask", input: Notice & Partial<Ask> & { look?: Look; question?: Question }, ms: number) {
  let gadgets = await targets(by, input.gadget);
  if (input.question) {
    const able = new Set((await db.select({ id: device.id }).from(device).where(and(inArray(device.id, gadgets.map((g) => g.id)), device.picks))).map((d) => d.id));
    gadgets = gadgets.filter((g) => able.has(g.id));
    if (!gadgets.length) throw new SendError(tr("error.messages.update_the_gadget_firmware_under"), "OLD_GADGET", 409);
  }
  await allow(by, kind === "ask" ? "ask" : "notify");
  const groupId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + ms);
  await db.insert(message).values(
    gadgets.map((g) => withLanguage(wordsIn(g.language), () => {
      const labels = input.labels?.();
      return {
        id: crypto.randomUUID(),
        groupId,
        userId: by.userId,
        keyId: by.keyId,
        deviceId: g.id,
        kind,
        source: input.from || forGadget(by.name).slice(0, 24) || "API",
        title: labels?.title ?? input.title,
        body: labels?.text ?? input.text ?? "",
        options: kind === "ask" ? (labels?.options ?? input.options ?? [tr("messages.deny"), tr("messages.approve")]) : null,
        question: input.question ?? null,
        look: input.look ?? null,
        urgent: !!input.urgent,
        quiet: !!input.quiet,
        workId: input.workId ?? null,
        recordingId: input.recordingId ?? null,
        expiresAt,
      };
    })),
  );
  for (const g of gadgets) wakeGadget(g.id);
  return { groupId, gadgets, expiresAt };
}

export async function sendNotice(by: Sender, input: Notice) {
  const { groupId, gadgets } = await create(by, "notice", input, NOTICE_FOR_MS);
  return { id: groupId, gadgets };
}

export type AskResult =
  | { id: string; status: "answered"; choice: string; index: number; gadget: { id: string; name: string } }
  | { id: string; status: "timeout" | "pending" | "cancelled" };
export type QuestionResult =
  | { id: string; status: "answered"; picks: number[]; choices: string[]; said: string | null; gadget: { id: string; name: string } }
  | Exclude<AskResult, { status: "answered" }>;

export async function sendAsk(by: Sender, input: Ask & { quiet?: boolean; look?: Look }, waitS = HTTP_WAIT_MAX_S, signal?: AbortSignal, sent?: (id: string) => Promise<void>) {
  const timeout = input.timeoutSec ?? ASK_DEFAULT_S;
  const { groupId, gadgets, expiresAt } = await create(by, "ask", input, timeout * 1000);
  expireLater(
    groupId,
    gadgets.map((g) => g.id),
    expiresAt,
  );
  await sent?.(groupId);
  return await askResult(by.userId, groupId, waitS, signal);
}

/** Asks for an answer on the gadgets that can show a list, and waits for it as an approval does. */
export async function sendQuestion(by: Sender, q: QuestionAsked, waitS = HTTP_WAIT_MAX_S, signal?: AbortSignal, sent?: (id: string) => Promise<void> | void) {
  const notes = q.options.map((o) => o.note ?? "");
  const { groupId, gadgets, expiresAt } = await create(
    by,
    "ask",
    {
      title: q.question.length > 60 ? `${q.question.slice(0, 59).trimEnd()}…` : q.question,
      text: q.question,
      from: q.from,
      gadget: q.gadget,
      options: q.options.map((o) => o.label),
      question: { ...(notes.some(Boolean) ? { notes } : {}), ...(q.many ? { many: true } : {}), ...(q.say ? { say: true } : {}), ...(q.part ? { part: q.part } : {}) },
    },
    (q.timeoutSec ?? ASK_DEFAULT_S) * 1000,
  );
  expireLater(groupId, gadgets.map((g) => g.id), expiresAt);
  await sent?.(groupId);
  return (await resultOf(by.userId, groupId, waitS, signal)) as QuestionResult;
}

// What came of an approval or a question, waiting up to `waitS` seconds for it.
export async function resultOf(userId: string, groupId: string, waitS: number, signal?: AbortSignal): Promise<AskResult | QuestionResult> {
  const until = Date.now() + Math.min(waitS, HTTP_WAIT_MAX_S) * 1000;
  for (;;) {
    const before = answers;
    const rows = await db
      .select()
      .from(message)
      .where(and(eq(message.groupId, groupId), eq(message.userId, userId)));
    if (!rows.length) throw new SendError(tr("error.messages.this_approval_doesnt_exist_in"), "UNKNOWN_ASK", 404);
    const done = rows.find((m) => m.state === "answered");
    if (done) {
      const [d] = await db.select({ name: device.name }).from(device).where(eq(device.id, done.deviceId));
      const gadget = { id: done.deviceId, name: d?.name ?? `Pockon ${done.deviceId.slice(0, 4).toUpperCase()}` };
      if (done.reply) return { id: groupId, status: "answered", picks: done.reply.picks, choices: done.reply.picks.map((i) => done.options![i]!), said: done.reply.said, gadget };
      return { id: groupId, status: "answered", choice: done.options![done.answer!]!, index: done.answer!, gadget };
    }
    const expired = rows.every((m) => m.state === "expired" || m.expiresAt.getTime() <= Date.now());
    if (expired) return { id: groupId, status: "timeout" };
    if (rows.every((m) => m.state === "closed")) return { id: groupId, status: "cancelled" };
    const left = Math.min(until, rows[0]!.expiresAt.getTime()) - Date.now();
    if (left <= 0 || signal?.aborted) return { id: groupId, status: "pending" };
    if (answers === before) await waitForAnswer(groupId, left + 50, signal);
  }
}

export const askResult = resultOf as (...a: Parameters<typeof resultOf>) => Promise<AskResult>; // of an approval

export async function cancelAsk(userId: string, groupId: string) {
  const gone = await db
    .update(message)
    .set({ state: "closed", endedAt: new Date() })
    .where(and(eq(message.groupId, groupId), eq(message.userId, userId), eq(message.state, "open")))
    .returning({ deviceId: message.deviceId });
  for (const g of gone) wakeGadget(g.deviceId);
  answered(groupId);
  return gone.length;
}

// ---------------------------------------------------------------- API keys

function randomKey(): string {
  return "pk_" + Buffer.from(crypto.getRandomValues(new Uint8Array(30))).toString("base64url");
}

export async function makeKey(userId: string, name: string, scopes: Scope[] = [...SCOPES], gadgets: string[] | null = null) {
  const key = randomKey();
  const row = { id: crypto.randomUUID(), userId, name, prefix: key.slice(0, 10), tokenHash: sha256(key), scopes, gadgets };
  await db.insert(apiToken).values(row);
  return { key, id: row.id, name, prefix: row.prefix, scopes, gadgets };
}

// The account behind an API key, or null.
export async function keyOwner(key: string): Promise<Sender | null> {
  if (!key.startsWith("pk_")) return null;
  const [row] = await db.select().from(apiToken).where(eq(apiToken.tokenHash, sha256(key)));
  if (!row) return null;
  // At most once a minute, so a busy script doesn't write on every request.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000)
    await db.update(apiToken).set({ lastUsedAt: new Date() }).where(eq(apiToken.id, row.id));
  return { userId: row.userId, name: row.name, keyId: row.id, scopes: row.scopes, gadgets: row.gadgets };
}

// ---------------------------------------------------------------- the public API, /api/v1

export type ApiVars = { Variables: { sender: Sender } };
export const publicApi = new Hono<ApiVars>();

publicApi.use("*", async (c, next) => {
  const key = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const sender = key ? await keyOwner(key) : null;
  if (!sender)
    return c.json(
      words(tr("error.messages.missing_or_invalid_api_key"), "BAD_KEY"),
      401,
    );
  c.set("sender", sender);
  const t0 = Date.now();
  await next();
  const hook = c.req.path.includes("/hooks/");
  const why = c.res.ok ? null : ((await c.res.clone().json().catch(() => null)) as { error?: string } | null)?.error;
  // The path as in the docs: ids would only be noise.
  const path = c.req.path.replace(/^\/api\/v1/, "").replace(/^\/ask\/.+/, "/ask/:id");
  logged(sender, { via: hook ? "hook" : "api", what: hook ? path.split("/").pop()! : `${c.req.method} ${path}`, status: c.res.status, why, t0 });
});

const fail = (e: unknown) => {
  if (e instanceof SendError) return { body: words(e.message, e.code), status: e.status };
  throw e;
};

function invalid(error: z.ZodError) {
  const first = error.issues[0];
  const where = first?.path.join(".") || "corpo";
  return words(tr("error.messages.invalid_request_in_see_docs", { value: where, other: first?.message ?? tr("error.messages.check_the_format") }), "BAD_REQUEST");
}

publicApi.get("/gadgets", async (c) => c.json({ gadgets: await gadgetsFor(c.get("sender")) }));

publicApi.post("/notify", async (c) => {
  const body = NoticeInput.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(invalid(body.error), 400);
  try {
    return c.json(await sendNotice(c.get("sender"), body.data), 201);
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

publicApi.post("/ask", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const body = AskInput.safeParse(raw);
  if (!body.success) return c.json(invalid(body.error), 400);
  const wait = (raw as { wait?: unknown })?.wait === false ? 0 : HTTP_WAIT_MAX_S;
  try {
    return c.json(await sendAsk(c.get("sender"), body.data, wait, c.req.raw.signal));
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

publicApi.post("/question", async (c) => {
  const raw = await c.req.json().catch(() => null);
  const body = QuestionInput.safeParse(raw);
  if (!body.success) return c.json(invalid(body.error), 400);
  try {
    return c.json(await sendQuestion(c.get("sender"), body.data, (raw as { wait?: unknown })?.wait === false ? 0 : HTTP_WAIT_MAX_S, c.req.raw.signal));
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

publicApi.get("/ask/:id", async (c) => {
  const wait = Math.max(0, Math.min(Number(c.req.query("wait") ?? 0) || 0, HTTP_WAIT_MAX_S));
  try {
    return c.json(await resultOf(c.get("sender").userId, c.req.param("id"), wait, c.req.raw.signal));
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

publicApi.delete("/ask/:id", async (c) => {
  const n = await cancelAsk(c.get("sender").userId, c.req.param("id"));
  return c.json({ id: c.req.param("id"), cancelled: n > 0 });
});

// ---------------------------------------------------------------- the dashboard's keys, /api/keys

type DashVars = { Variables: { user: { id: string } | null } };
export const keysApi = new Hono<DashVars>();

keysApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  await next();
});

keysApi.get("/", async (c) => {
  const rows = await db
    .select()
    .from(apiToken)
    .where(eq(apiToken.userId, c.get("user")!.id))
    .orderBy(asc(apiToken.createdAt));
  return c.json({
    keys: rows.map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      scopes: k.scopes,
      gadgets: k.gadgets,
      createdAt: k.createdAt.toISOString(),
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    })),
  });
});

const KeyName = z.object({
  name: z.string().trim().min(1).max(24),
  scopes: z.array(z.enum(SCOPES)).min(1).optional(),
  gadgets: GadgetChoice.optional(),
});

keysApi.post("/", async (c) => {
  const body = KeyName.safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return c.json(words(tr("error.messages.name_the_key_using_1")), 400);
  const userId = c.get("user")!.id;
  try {
    const gadgets = await checkChoice(userId, body.data.gadgets ?? null);
    return c.json(await makeKey(userId, forGadget(body.data.name) || "API", body.data.scopes, gadgets), 201);
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

// Which gadgets the key reaches, from now on.
keysApi.patch("/:id", async (c) => {
  const body = z.object({ gadgets: GadgetChoice }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.messages.choose_at_least_one_gadget")), 400);
  const userId = c.get("user")!.id;
  try {
    const gadgets = await checkChoice(userId, body.data.gadgets);
    const [row] = await db
      .update(apiToken)
      .set({ gadgets })
      .where(and(eq(apiToken.id, c.req.param("id")), eq(apiToken.userId, userId)))
      .returning({ id: apiToken.id });
    return row ? c.json({ ok: true, gadgets }) : c.json(words(tr("error.messages.key_not_found_in_your")), 404);
  } catch (e) {
    const f = fail(e);
    return c.json(f.body, f.status);
  }
});

keysApi.delete("/:id", async (c) => {
  const gone = await db
    .delete(apiToken)
    .where(and(eq(apiToken.id, c.req.param("id")), eq(apiToken.userId, c.get("user")!.id)))
    .returning({ id: apiToken.id });
  if (!gone.length) return c.json(words(tr("error.messages.key_not_found_in_your")), 404);
  return c.json({ ok: true });
});
