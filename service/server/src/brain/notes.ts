// Notes and lists (docs/brain.md, "Notes and lists"): what the person asks to write down. Unlike the memory, which is what
// the assistant knows of them, these are theirs, word for word, to read, tick and erase on the gadget and the dashboard.
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { list, listItem, note } from "../db/schema";
import { forgetVoice } from "../voice/kept";
import { accountChanged } from "./gadget";
import { plain } from "./memory";

export type Note = typeof note.$inferSelect;
export type List = typeof list.$inferSelect & { items: (typeof listItem.$inferSelect)[] };
export const NOTES_MAX = 500, LISTS_MAX = 20, ITEMS_MAX = 100;
export const NOTE_LEN = 1000, NAME_LEN = 40, ITEM_LEN = 80;

const mine = (userId: string) => and(eq(note.userId, userId), isNull(note.goneAt));
export const notesOf = (userId: string, limit = NOTES_MAX) => db.select().from(note).where(mine(userId)).orderBy(desc(note.id)).limit(limit);
/** Those with all the words, the newest first. */
export async function findNotes(userId: string, query: string, limit = 10) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return (await notesOf(userId)).filter((n) => { const t = plain(n.text); return words.every((w) => t.includes(w)); }).slice(0, limit);
}
export async function addNote(userId: string, text: string, outside = false): Promise<Note | null> {
  const [n] = await db.select({ n: count() }).from(note).where(mine(userId));
  if (n!.n >= NOTES_MAX) return null;
  const [made] = await db.insert(note).values({ userId, text: text.trim(), outside }).returning();
  await accountChanged(userId);
  return made!;
}
export async function changeNote(userId: string, id: number, set: { text?: string; gone?: boolean; outside?: boolean }): Promise<Note | null> {
  const [n] = await db.update(note)
    .set({ ...(set.text !== undefined ? { text: set.text.trim(), updatedAt: new Date(), ...(set.outside ? { outside: true } : {}) } : {}), ...(set.gone !== undefined ? { goneAt: set.gone ? new Date() : null } : {}) })
    .where(and(eq(note.id, id), eq(note.userId, userId), set.gone === false ? isNotNull(note.goneAt) : isNull(note.goneAt))).returning();
  if (n && set.gone) await forgetVoice(userId);
  if (n) await accountChanged(userId);
  return n ?? null;
}

// ---------------------------------------------------------------- lists

/** The person's lists, the last used first, each with its items: what is to do before what is done. */
export async function listsOf(userId: string, limit = LISTS_MAX): Promise<List[]> {
  const rows = await db.select().from(list).where(and(eq(list.userId, userId), isNull(list.goneAt))).orderBy(desc(list.updatedAt)).limit(limit);
  const items = rows.length ? await db.select().from(listItem).where(inArray(listItem.listId, rows.map((l) => l.id))).orderBy(asc(listItem.done), asc(listItem.id)) : [];
  return rows.map((l) => ({ ...l, items: items.filter((i) => i.listId === l.id) }));
}
/** By its name, as people say it: "mercado" is "Lista do mercado", when only one can be. */
export function listNamed(all: List[], name: string): List | null {
  const n = plain(name).trim(), bare = (s: string) => plain(s).replace(/^(a |minha |la |ma |notre )?(lista|liste|list)( (de la|de l|de|do|da|dos|das|du|des|d|of|for|pour))? /, "").trim();
  const same = all.find((l) => plain(l.name).trim() === n) ?? all.find((l) => bare(l.name) === bare(name));
  if (same) return same;
  const near = all.filter((l) => bare(l.name).includes(bare(name)));
  return near.length === 1 ? near[0]! : null;
}
const used = async (userId: string, id: number) => {
  await db.update(list).set({ updatedAt: new Date() }).where(eq(list.id, id));
  await accountChanged(userId);
};
export async function makeList(userId: string, name: string): Promise<List | null> {
  const [n] = await db.select({ n: count() }).from(list).where(and(eq(list.userId, userId), isNull(list.goneAt)));
  if (n!.n >= LISTS_MAX) return null;
  const [l] = await db.insert(list).values({ userId, name: name.trim() }).returning();
  await accountChanged(userId);
  return { ...l!, items: [] };
}
/** Adds what is not there yet; what was ticked comes back to do. Returns what is to do now of what was asked. */
export async function addItems(userId: string, l: List, texts: string[]): Promise<{ added: string[]; had: string[]; full: boolean }> {
  const added: string[] = [], had: string[] = [];
  let n = l.items.length, full = false;
  for (const text of texts.map((t) => t.trim()).filter(Boolean)) {
    const same = l.items.find((i) => plain(i.text) === plain(text));
    if (same && !same.done) had.push(same.text);
    else if (same) await db.update(listItem).set({ done: false }).where(eq(listItem.id, same.id)), added.push(same.text);
    else if (n >= ITEMS_MAX) full = true;
    else {
      const [i] = await db.insert(listItem).values({ listId: l.id, text }).returning();
      l.items.push(i!), n++, added.push(text);
    }
  }
  await used(userId, l.id);
  return { added, had, full };
}
/** The items that the words mean: the same, or the only one that has them. */
export function itemsNamed(l: List, texts: string[]) {
  const found: List["items"] = [], missing: string[] = [];
  for (const t of texts) {
    const p = plain(t).trim(), near = l.items.filter((i) => plain(i.text).includes(p));
    const i = l.items.find((x) => plain(x.text) === p) ?? (near.length === 1 ? near[0] : undefined);
    if (i) found.push(i);
    else missing.push(t);
  }
  return { found, missing };
}
const owned = (userId: string) => inArray(listItem.listId, db.select({ id: list.id }).from(list).where(and(eq(list.userId, userId), isNull(list.goneAt))));
export async function tick(userId: string, ids: number[], done: boolean): Promise<number> {
  if (!ids.length) return 0;
  const rows = await db.update(listItem).set({ done }).where(and(inArray(listItem.id, ids), owned(userId))).returning({ listId: listItem.listId });
  if (rows[0]) await used(userId, rows[0].listId);
  return rows.length;
}
export async function dropItems(userId: string, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const rows = await db.delete(listItem).where(and(inArray(listItem.id, ids), owned(userId))).returning({ listId: listItem.listId });
  if (rows[0]) await used(userId, rows[0].listId);
  return rows.length;
}
export async function changeList(userId: string, id: number, set: { name?: string; gone?: boolean }): Promise<boolean> {
  const rows = await db.update(list)
    .set({ ...(set.name !== undefined ? { name: set.name.trim(), updatedAt: new Date() } : {}), ...(set.gone !== undefined ? { goneAt: set.gone ? new Date() : null } : {}) })
    .where(and(eq(list.id, id), eq(list.userId, userId), set.gone === false ? isNotNull(list.goneAt) : isNull(list.goneAt))).returning({ id: list.id });
  if (rows.length) await accountChanged(userId);
  return rows.length > 0;
}

/** The last list or note erased by voice, back; within a week. */
export async function bringBack(userId: string, what: "note" | "list", name = ""): Promise<string | null> {
  if (what === "note") {
    const [n] = await db.select().from(note).where(and(eq(note.userId, userId), isNotNull(note.goneAt))).orderBy(desc(note.goneAt)).limit(1);
    return n && (await changeNote(userId, n.id, { gone: false })) ? n.text : null;
  }
  const [l] = await db.select().from(list).where(and(eq(list.userId, userId), isNotNull(list.goneAt), name ? ilike(list.name, `%${name.replace(/[%_\\]/g, "\\$&")}%`) : sql`true`)).orderBy(desc(list.goneAt)).limit(1);
  return l && (await changeList(userId, l.id, { gone: false })) ? l.name : null;
}
/** For good, a week after it was erased. */
export async function sweep(userId: string, before: Date) {
  await db.delete(note).where(and(eq(note.userId, userId), lt(note.goneAt, before)));
  await db.delete(list).where(and(eq(list.userId, userId), lt(list.goneAt, before)));
}
