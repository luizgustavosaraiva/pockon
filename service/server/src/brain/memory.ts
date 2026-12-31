// What the brain remembers (docs/brain.md, "How the memory works"): keeping, finding, correcting and forgetting. Nothing
// is written over: a newer one takes the place of the old, which stays as its history until the person erases it.
import { and, asc, desc, eq, gt, inArray, getTableColumns, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../db";
import { brain, brainTurn, memory, type MemoryKind, memoryUse } from "../db/schema";
import { forgetVoice } from "../voice/kept";
import { type Judges, judge, type Questions } from "./decide";

export type Memory = Omit<typeof memory.$inferSelect, "index">;
const { index: _index, ...columns } = getTableColumns(memory); // only the search reads it
export { columns };

/** Plain letters, no accents: how memories are compared and found. */
export const plain = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Words that say nothing about the subject, in each language. The French "ai", "son" and "mes" are not here, as the
// others need them ("AI", a son, "mês"): only "j'ai" goes, as a whole.
const EMPTY = new Set(
  ("a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela para pra com sem sob e ou mas que se eu voce ele ela nos eles elas me te lhe meu minha seu sua " +
    "meus minhas seus suas isso isto esse essa este esta aquilo qual quais quem quando onde como porque ja nao sim foi ser estar esta estou tem tenho ter vai vou ir ao aos the an of in on at to for with and or but " +
    "that this these those is are was were be been am i you he she it we they my your his her our their me what which who when where how why do does did not yes has have had will would can could so " +
    "le la les un une des du au aux et est sont etait etre dans pour par sur avec sans chez sous ne pas je tu il elle on nous vous ils elles ce cet cette ces cela ca mon ma ta sa ses notre votre vos leur leurs " +
    "qu qui quoi quel quelle quels quelles quand comment pourquoi avons avez ont suis oui non").split(" "),
);
export const wordsIn = (s: string) => [...new Set(plain(s.replace(/\bj['’]ai\b/gi, " ")).split(" ").filter((w) => w.length > 1 && !EMPTY.has(w)))];

/** How much of the two texts is the same words, from 0 to 1. */
export function alike(a: string, b: string): number {
  const x = new Set(wordsIn(a)), y = new Set(wordsIn(b));
  const most = Math.max(x.size, y.size);
  return most ? [...x].filter((w) => y.has(w)).length / most : 0;
}

/** A password, a key or a card's number: never kept, whoever asks. */
export function secret(s: string): boolean {
  if (/\b(senha|password|passcode|token|api[ _-]?key|chave (da|de) api|secret|cvv|pin|mots? de passe|mdp|clé (d['’]|de l['’])?api)\b[^.\n]{0,20}(:|=|\s(é(?!\p{L})|eh|is|(c['’])?(est|sont|sera|était)(?!\p{L})))\s*\S+/iu.test(s)) return true;
  if (/\b(sk|pk|ghp|gho|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/.test(s)) return true;
  if (/\b(?:\d[ -]?){13,19}\b/.test(s)) return true;
  return s.split(/\s+/).some((w) => w.length >= 24 && !/^https?:/.test(w) && /\d/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w));
}

const now = () => new Date();
const active = (userId: string) => and(eq(memory.userId, userId), eq(memory.state, "active"), isNull(memory.replacedBy));

// ---------------------------------------------------------------- finding

const CORE = 40;

/** What enters every answer: the person's rules and preferences, and what they pinned. */
export const core = (userId: string) =>
  db.select(columns).from(memory)
    .where(and(active(userId), eq(memory.trusted, true), or(inArray(memory.kind, ["rule", "preference"]), eq(memory.pinned, true))))
    .orderBy(desc(memory.pinned), desc(memory.relevance), asc(memory.id)).limit(CORE);

/** The memories that have to do with a text, best first. Words are cut a little at the end, so plurals and verbs meet. */
export async function find(userId: string, text: string, limit = 8, also: "active" | "any" = "active"): Promise<Memory[]> {
  const list = wordsIn(text).slice(0, 24);
  if (!list.length) return [];
  const query = list.map((w) => `${w.length > 5 ? w.slice(0, Math.max(4, w.length - 2)) : w}:*`).join(" | ");
  const vector = memory.index, asked = sql`to_tsquery('simple', ${query})`;
  return db.select(columns).from(memory)
    .where(and(also === "active" ? active(userId) : and(eq(memory.userId, userId), sql`${memory.state} <> 'forgotten'`), sql`${vector} @@ ${asked}`))
    .orderBy(desc(sql`ts_rank(${vector}, ${asked}) * (0.5 + ${memory.relevance})`), desc(memory.id))
    .limit(limit);
}

/** What was said before, by its words. */
export async function said(userId: string, text: string, limit = 6) {
  const list = wordsIn(text).slice(0, 8);
  if (!list.length) return [];
  const flat = sql`translate(lower(${brainTurn.text}), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;
  const hits = list.map((w) => sql`(case when ${flat} like ${`%${w}%`} then 1 else 0 end)`);
  const score = sql.join(hits, sql` + `);
  return db.select().from(brainTurn).where(and(eq(brainTurn.userId, userId), sql`(${score}) > 0`)).orderBy(desc(sql`(${score})`), desc(brainTurn.id)).limit(limit);
}

/** These went into an answer because they matched: they stay fresh, and the scorecard counts them. */
export async function used(list: Memory[], turnId: number) {
  if (!list.length) return;
  const ids = list.map((m) => m.id);
  await db.insert(memoryUse).values(ids.map((memoryId) => ({ memoryId, turnId }))).onConflictDoNothing();
  await db.update(memory).set({ uses: sql`${memory.uses} + 1`, usedAt: now(), relevance: sql`${memory.relevance} + 0.05 * (1 - ${memory.relevance})`, updatedAt: sql`${memory.updatedAt}` }).where(inArray(memory.id, ids));
}

/** The answer was good, or was not: what it was made with counts more, or less. */
export async function weigh(turnId: number, by: number) {
  const ids = (await db.select({ id: memoryUse.memoryId }).from(memoryUse).where(eq(memoryUse.turnId, turnId))).map((r) => r.id);
  if (ids.length) await db.update(memory).set({ relevance: sql`least(1, greatest(0, ${memory.relevance} + ${by}))`, updatedAt: sql`${memory.updatedAt}` }).where(inArray(memory.id, ids));
}

// ---------------------------------------------------------------- keeping

export type New = {
  kind: MemoryKind;
  subject: string;
  text: string;
  also?: string; // other words for it, in both languages: what search finds it by
  quote?: string | null; // the person's own words
  by: "person" | "agent";
  trusted: boolean;
  turnId?: number | null;
  replaces?: number; // the model already saw which one it corrects
};
export type Kept = { id: number; how: "new" | "same" | "replaced" | "disputed"; old?: Memory };

const SAME = 0.75, CHANGED = 0.7, AGAINST = 0.55; // how sure the decision model has to be to touch what is there
const RELATION = {
  same: "They say the same thing, even in other words.",
  updates: "The new one is about the same thing and is what holds now: the old one no longer does, or the new one completes it.",
  contradicts: "They cannot both be true, and nothing says which one holds now.",
  apart: "They are about different things, or both can hold side by side.",
};

// Only what the person said is protected: what the agent found out by itself can be found out again.
const theirs = (m: Memory) => m.by === "person" || m.confirmed || m.pinned;

/** What the new one is to those already there: judged by a decision model, or by a fixed rule without one. */
export async function relation(m: Pick<New, "kind" | "subject" | "text">, near: Memory[], judges: Judges, signal: AbortSignal): Promise<{ how: "same" | "updates" | "contradicts"; old: Memory } | null> {
  if (!near.length) return null;
  const twin = near.find((o) => o.kind === m.kind && plain(o.text) === plain(m.text));
  if (twin) return { how: "same", old: twin };
  if (judges.decide) {
    const questions: Questions = Object.fromEntries(near.map((o) => [`m${o.id}`, { type: "choice", instructions: `How is the new memory related to memory m${o.id}?`, criteria: RELATION }]));
    const state = { new: { kind: m.kind, subject: m.subject, text: m.text }, memories: near.map((o) => ({ id: `m${o.id}`, kind: o.kind, subject: o.subject, text: o.text, day: o.createdAt.toISOString().slice(0, 10) })) };
    const a = await judge(judges, state, questions, signal, { sure: true, ms: 3000 });
    if (a) {
      const least = { same: SAME, updates: CHANGED, contradicts: AGAINST } as const;
      const found = near
        .map((old) => ({ old, how: a[`m${old.id}`]!.pick as keyof typeof RELATION, p: a[`m${old.id}`]!.p }))
        .filter((f) => f.how !== "apart" && f.p >= least[f.how])
        .sort((x, y) => y.p - x.p)[0];
      return found ? { how: found.how as "same", old: found.old } : null;
    }
  }
  // Nobody with real probabilities to ask: the same subject and nearly the same words are the same; the same subject in
  // other words is the newer one. A how-to and a lesson can have several on one subject.
  const old = near.find((o) => o.kind === m.kind && plain(o.subject) === plain(m.subject));
  if (!old) return null;
  if (alike(old.text, m.text) >= 0.8 && numbers(old.text) === numbers(m.text)) return { how: "same", old };
  return m.kind === "how_to" || m.kind === "lesson" ? null : { how: "updates", old };
}
// "às 7" and "às 8" are nearly the same words, and not the same thing.
const numbers = (s: string) => (s.match(/\d+/g) ?? []).join(" ");

/** Keeps one. `behind`: learned by itself after a talk, so it never takes the place of what the person said. */
export async function keep(userId: string, m: New, judges: Judges, signal: AbortSignal, behind = false): Promise<Kept> {
  const subject = m.subject.trim().slice(0, 60), text = m.text.trim().slice(0, 600);
  const words = plain(`${subject} ${text} ${m.also ?? ""}`).slice(0, 2000);
  let found: Awaited<ReturnType<typeof relation>> = null;
  const [named] = m.replaces ? await db.select(columns).from(memory).where(and(active(userId), eq(memory.id, m.replaces))) : [];
  if (named) found = { how: plain(named.text) === plain(text) ? "same" : "updates", old: named };
  else {
    const bySubject = (await db.select(columns).from(memory).where(active(userId)).orderBy(desc(memory.id)).limit(500)).filter((o) => plain(o.subject) === plain(subject));
    const near = [...bySubject, ...(await find(userId, `${subject} ${text}`))].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i).slice(0, 8);
    found = await relation({ ...m, subject, text }, near, judges, signal);
  }
  if (found?.how === "same") {
    const { old } = found;
    // Said again counts only in another talk: twice in one is the person making sure.
    const again = m.turnId && old.turnId ? !(await sameTalk(old.turnId, m.turnId)) : true;
    await db.update(memory).set({
      ...(again ? { times: old.times + 1, turnId: m.turnId ?? old.turnId } : {}),
      relevance: Math.min(1, old.relevance + 0.1),
      // The person said what until now only it thought.
      ...(m.by === "person" && old.by === "agent" ? { by: "person" as const, trusted: true, quote: m.quote ?? null } : {}),
      ...(again && old.kind === "preference" && old.trusted && !old.offer ? { offer: "open" as const } : {}),
      words: [...new Set(`${old.words} ${words}`.split(" "))].join(" ").slice(0, 2000),
    }).where(eq(memory.id, old.id));
    return { id: old.id, how: "same", old };
  }
  const row = { userId, kind: m.kind, subject, text, words, quote: m.quote?.trim().slice(0, 400) || null, by: m.by, trusted: m.trusted, turnId: m.turnId ?? null, relevance: m.by === "person" ? 0.8 : m.trusted ? 0.6 : 0.4 };
  // Less sure than what is there, or learned with nobody looking: both stay, and the person says which.
  const dares = !found || (!(behind && theirs(found.old)) && (m.trusted || !found.old.trusted));
  if (found && (found.how === "contradicts" || !dares)) {
    const [n] = await db.insert(memory).values({ ...row, disputes: found.old.id }).returning({ id: memory.id });
    return { id: n!.id, how: "disputed", old: found.old };
  }
  const id = await db.transaction(async (tx) => {
    const [n] = await tx.insert(memory).values({ ...row, pinned: found?.old.pinned ?? false }).returning({ id: memory.id });
    if (found) await tx.update(memory).set({ replacedBy: n!.id }).where(eq(memory.id, found.old.id));
    return n!.id;
  });
  return { id, how: found ? "replaced" : "new", old: found?.old };
}

async function sameTalk(a: number, b: number) {
  const rows = await db.select({ talk: brainTurn.talk }).from(brainTurn).where(inArray(brainTurn.id, [a, b]));
  return a === b || (rows.length === 2 && rows[0]!.talk === rows[1]!.talk);
}

// ---------------------------------------------------------------- forgetting

/** One memory and those it took the place of. */
async function chain(userId: string, id: number): Promise<Memory[]> {
  const out = await db.select(columns).from(memory).where(and(eq(memory.userId, userId), eq(memory.id, id)));
  for (let ids = out.map((m) => m.id); ids.length; ) {
    const older = await db.select(columns).from(memory).where(and(eq(memory.userId, userId), inArray(memory.replacedBy, ids)));
    out.push(...older), (ids = older.map((m) => m.id));
  }
  return out;
}
export const history = async (userId: string, id: number) => (await chain(userId, id)).slice(1);

/** Asked by voice, which hears wrong at times: out of use now, erased for good a week later (clock in tidy.ts). */
export async function forget(userId: string, id: number): Promise<Memory | null> {
  const list = await chain(userId, id);
  if (!list.length) return null;
  await db.update(memory).set({ state: "forgotten" }).where(inArray(memory.id, list.map((m) => m.id)));
  return list[0]!;
}

/** Leaves the database, with its history, what was said when it was learned, and the summary that may tell it. */
export async function erase(userId: string, id: number): Promise<boolean> {
  const list = await chain(userId, id);
  if (!list.length) return false;
  await db.delete(memory).where(inArray(memory.id, list.map((m) => m.id)));
  await eraseTurns(userId, list.flatMap((m) => (m.turnId ? [m.turnId] : [])));
  return true;
}

/** What was said goes with its answer, and the summary is written again without it. */
export async function eraseTurns(userId: string, ids: number[]) {
  const gone = new Set<number>();
  for (const id of new Set(ids)) {
    const pair = await db.select().from(brainTurn).where(and(eq(brainTurn.userId, userId), or(eq(brainTurn.id, id), gt(brainTurn.id, id)))).orderBy(asc(brainTurn.id)).limit(2);
    if (pair[0]?.id !== id) continue;
    gone.add(id);
    if (pair[0].from === "person" && pair[1]?.from === "assistant") gone.add(pair[1].id);
  }
  if (gone.size) await db.delete(brainTurn).where(and(eq(brainTurn.userId, userId), inArray(brainTurn.id, [...gone]))), await forgetVoice(userId);
  // From the latest turns only: rewriting years of talk would cost more than it is worth.
  const [from] = await db.select({ id: brainTurn.id }).from(brainTurn).where(eq(brainTurn.userId, userId)).orderBy(desc(brainTurn.id)).offset(120).limit(1);
  await db.update(brain).set({ summary: "", summaryTo: from?.id ?? 0 }).where(eq(brain.userId, userId));
}

/** What was asked to be forgotten more than a week ago. */
export const longForgotten = (userId: string, before: Date) =>
  db.select({ id: memory.id }).from(memory).where(and(eq(memory.userId, userId), eq(memory.state, "forgotten"), isNull(memory.replacedBy), lt(memory.updatedAt, before)));

// ---------------------------------------------------------------- the owner's hand (the dashboard)

/** Written or corrected by the owner: theirs from then on, and the old text stays as its history. */
export async function write(userId: string, m: { kind: MemoryKind; subject: string; text: string }, old?: Memory): Promise<number> {
  const words = plain(`${m.subject} ${m.text} ${old?.words ?? ""}`).slice(0, 2000);
  return db.transaction(async (tx) => {
    const [n] = await tx.insert(memory).values({ userId, ...m, words, by: "person", trusted: true, confirmed: true, pinned: old?.pinned ?? false, relevance: 0.9, turnId: old?.turnId ?? null }).returning({ id: memory.id });
    if (old) await tx.update(memory).set({ replacedBy: n!.id }).where(eq(memory.id, old.id));
    return n!.id;
  });
}

/** Two that go against each other: the owner says which one holds, and the other goes to its history. */
export async function settle(userId: string, id: number, holds: "this" | "other" | "both"): Promise<boolean> {
  const [m] = await db.select(columns).from(memory).where(and(eq(memory.userId, userId), eq(memory.id, id), isNull(memory.replacedBy)));
  if (!m?.disputes) return false;
  if (holds === "this") await db.update(memory).set({ replacedBy: m.id }).where(and(eq(memory.userId, userId), eq(memory.id, m.disputes), isNull(memory.replacedBy)));
  if (holds === "other") await db.update(memory).set({ replacedBy: m.disputes, disputes: null }).where(eq(memory.id, m.id));
  else await db.update(memory).set({ disputes: null, confirmed: true, trusted: true }).where(eq(memory.id, m.id));
  return true;
}
