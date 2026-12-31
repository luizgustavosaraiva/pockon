import { tr, requestLanguage } from "../i18n";
// The brain in the dashboard, /api/brain (docs/brain.md): everything it knows, does and did can be seen, corrected and
// erased here, and everything it may do is set here.
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { hasComputer } from "../computer";
import { db } from "../db";
import { brain, brainJob, brainTurn, device, memory, MEMORY_KINDS, memoryUse, ran, reminder, skill, work } from "../db/schema";
import { forgetVoice } from "../voice/kept";
import { voiceOf } from "../voice/settings";
import { say, whyWords } from "../voice/words";
import { HERE, plainTime, ruleWords, zoneOk } from "./clock";
import { accountChanged } from "./gadget";
import { type How, HOWS, type Kind, KINDS } from "./guard";
import { offers } from "./learn";
import { columns, erase, eraseTurns, history, type Memory, settle, weigh, write } from "./memory";
import { answerHere } from "../messages";
import { servicesApi } from "./services-api";
import { servicesOf } from "./services";
import * as notes from "./notes";
import * as routines from "./routines";
import { cancelWork } from "./run";
import { brainOf } from "./state";
import { converse, turnsOf } from "./think";

const words = (message: string) => ({ error: message });
type Vars = { Variables: { user: Session["user"] | null } };
export const brainApi = new Hono<Vars>();
const goneMessage = () => tr("error.brain.api.couldnt_find_that_in_your");

brainApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  await next();
});

const body = async <S extends z.ZodType>(c: { req: { json: () => Promise<unknown> } }, s: S) => s.safeParse(await c.req.json().catch(() => null));
const idOf = (c: { req: { param: (k: "id") => string } }) => Number(c.req.param("id")) || 0;

// ---------------------------------------------------------------- how it is set

async function view(userId: string) {
  const b = await brainOf(userId);
  const [open, [disputed], [working], [asking], services, did] = await Promise.all([
    offers(userId),
    db.select({ n: count() }).from(memory).where(and(eq(memory.userId, userId), eq(memory.state, "active"), isNull(memory.replacedBy), isNotNull(memory.disputes))),
    db.select({ n: count() }).from(work).where(and(eq(work.userId, userId), inArray(work.state, ["waiting", "working"]))),
    db.select({ n: count() }).from(work).where(and(eq(work.userId, userId), eq(work.state, "working"), isNotNull(work.ask))),
    servicesOf(userId),
    db.select({ id: ran.id, command: ran.command, from: ran.from, at: ran.at, end: ran.end }).from(ran).where(eq(ran.userId, userId)).orderBy(desc(ran.id)).limit(20),
  ]);
  const { instructions, timeZone, remembers, learns, proactive, picksModel, soundsPerDay, quietFrom, quietTo, day, dayHour, summary, can } = b;
  return { instructions, timeZone, serverZone: HERE, remembers, learns, proactive, picksModel, soundsPerDay, quietFrom, quietTo, day, dayHour, summary, computer: hasComputer(), can, ran: did, waiting: { offers: open.length, disputed: disputed!.n, working: working!.n, asking: asking!.n, lost: services.filter((s) => s.on && s.lost).length } };
}

const hour = z.number().int().min(0).max(23);
const Settings = z.object({
  instructions: z.string().trim().max(4000),
  timeZone: z.string().max(60).refine(zoneOk),
  remembers: z.boolean(),
  learns: z.boolean(),
  proactive: z.boolean(),
  picksModel: z.boolean(),
  soundsPerDay: z.number().int().min(0).max(50),
  quietFrom: hour,
  quietTo: hour,
  day: z.boolean(),
  dayHour: hour,
  can: z.object(Object.fromEntries(KINDS.map((k) => [k, z.enum(HOWS)])) as Record<Kind, z.ZodEnum<{ [H in How]: H }>>).strict(),
}).partial().strict();

brainApi.route("/services", servicesApi);
brainApi.get("/", async (c) => c.json(await view(c.get("user")!.id)));
brainApi.patch("/", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, Settings);
  if (!b.success || !Object.keys(b.data).length) return c.json(words(tr("error.brain.api.check_the_values_hours_must")), 400);
  await brainOf(userId);
  await db.update(brain).set(b.data).where(eq(brain.userId, userId));
  return c.json(await view(userId));
});

// ---------------------------------------------------------------- memories

type Row = Memory;
const seen = (m: Row) => ({
  id: m.id, kind: m.kind, subject: m.subject, text: m.text, quote: m.quote, by: m.by, trusted: m.trusted, confirmed: m.confirmed, pinned: m.pinned, state: m.state,
  disputes: m.disputes, offer: m.offer, times: m.times, uses: m.uses, usedAt: m.usedAt, createdAt: m.createdAt, updatedAt: m.updatedAt,
});
const one = async (userId: string, id: number) => (await db.select(columns).from(memory).where(and(eq(memory.userId, userId), eq(memory.id, id), isNull(memory.replacedBy))))[0];

brainApi.get("/memories", async (c) => {
  const rows = await db.select({ m: columns, older: sql<number>`(select count(*)::int from memory o where o.replaced_by = "memory"."id")` }).from(memory)
    .where(and(eq(memory.userId, c.get("user")!.id), isNull(memory.replacedBy))).orderBy(desc(memory.id)).limit(2000);
  return c.json({ memories: rows.map((r) => ({ ...seen(r.m), older: r.older })) });
});

const Written = z.object({ kind: z.enum(MEMORY_KINDS), subject: z.string().trim().min(2).max(60), text: z.string().trim().min(3).max(600) });
const writtenMessage = () => tr("error.brain.api.enter_a_topic_2_to");
brainApi.post("/memories", async (c) => {
  const b = await body(c, Written);
  if (!b.success) return c.json(words(writtenMessage()), 400);
  return c.json({ id: await write(c.get("user")!.id, b.data) }, 201);
});

const Change = Written.partial().extend({ pinned: z.boolean().optional(), confirmed: z.literal(true).optional(), state: z.enum(["active", "archived"]).optional() });
brainApi.patch("/memories/:id", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, Change);
  if (!b.success) return c.json(words(writtenMessage()), 400);
  let m = await one(userId, idOf(c));
  if (!m) return c.json(words(goneMessage()), 404);
  const { kind = m.kind, subject = m.subject, text = m.text, pinned, confirmed, state } = b.data;
  if (kind !== m.kind || subject !== m.subject || text !== m.text) m = (await one(userId, await write(userId, { kind, subject, text }, m)))!;
  const set = { ...(pinned === undefined ? {} : { pinned }), ...(confirmed ? { confirmed, trusted: true } : {}), ...(state ? { state, ...(state === "active" ? { relevance: Math.max(m.relevance, 0.6), usedAt: new Date() } : {}) } : {}) };
  if (Object.keys(set).length) await db.update(memory).set(set).where(eq(memory.id, m.id));
  return c.json({ id: m.id });
});

brainApi.get("/memories/:id/history", async (c) => {
  const userId = c.get("user")!.id;
  const list = await history(userId, idOf(c));
  return c.json({ history: list.map((m) => ({ id: m.id, text: m.text, quote: m.quote, createdAt: m.createdAt })) });
});

brainApi.post("/memories/:id/settle", async (c) => {
  const b = await body(c, z.object({ holds: z.enum(["this", "other", "both"]) }));
  if (!b.success || !(await settle(c.get("user")!.id, idOf(c), b.data.holds))) return c.json(words(goneMessage()), 404);
  return c.json({ ok: true });
});

// Said more than once: as an instruction it goes in every answer, and leaves the memories.
brainApi.post("/memories/:id/offer", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, z.object({ accept: z.boolean() }));
  const m = await one(userId, idOf(c));
  if (!b.success || m?.offer !== "open") return c.json(words(goneMessage()), 404);
  if (b.data.accept) {
    const s = await brainOf(userId), instructions = `${s.instructions}\n${m.text}`.trim();
    if (instructions.length > 4000) return c.json(words(tr("error.brain.api.instructions_already_have_4_000")), 400);
    await db.update(brain).set({ instructions }).where(eq(brain.userId, userId));
  }
  await db.update(memory).set({ offer: "refused", ...(b.data.accept ? { state: "archived" as const } : {}) }).where(eq(memory.id, m.id));
  return c.json({ ok: true });
});

brainApi.delete("/memories/:id", async (c) => ((await erase(c.get("user")!.id, idOf(c))) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404)));
brainApi.delete("/memories", async (c) => {
  await db.delete(memory).where(eq(memory.userId, c.get("user")!.id));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- skills

const SkillIn = z.object({ name: z.string().trim().min(2).max(50), description: z.string().trim().min(5).max(200), body: z.string().trim().min(10).max(8000) });
const skillMessage = () => tr("error.brain.api.enter_a_name_2_to");
const taken = async (userId: string, name: string, id = "") => (await db.select({ id: skill.id }).from(skill).where(and(eq(skill.userId, userId), eq(skill.name, name)))).some((s) => s.id !== id);

brainApi.get("/skills", async (c) => {
  const rows = await db.select().from(skill).where(eq(skill.userId, c.get("user")!.id)).orderBy(asc(skill.name));
  return c.json({ skills: rows.map(({ userId: _, before, ...s }) => ({ ...s, canUndo: !!before })) });
});
brainApi.post("/skills", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, SkillIn);
  if (!b.success) return c.json(words(skillMessage()), 400);
  if (await taken(userId, b.data.name)) return c.json(words(tr("error.brain.api.a_skill_with_this_name")), 409);
  await db.insert(skill).values({ id: crypto.randomUUID(), userId, ...b.data, learned: false });
  return c.json({ ok: true }, 201);
});
brainApi.patch("/skills/:id", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, SkillIn.partial().extend({ locked: z.boolean().optional(), state: z.enum(["active", "archived"]).optional(), undo: z.literal(true).optional() }));
  if (!b.success) return c.json(words(skillMessage()), 400);
  const [s] = await db.select().from(skill).where(and(eq(skill.userId, userId), eq(skill.id, c.req.param("id"))));
  if (!s) return c.json(words(goneMessage()), 404);
  const { undo, ...set } = b.data;
  if (set.name && (await taken(userId, set.name, s.id))) return c.json(words(tr("error.brain.api.a_skill_with_this_name")), 409);
  const now = { description: s.description, body: s.body };
  const texts = undo && s.before ? { ...s.before, before: now } : (set.body ?? s.body) !== s.body || (set.description ?? s.description) !== s.description ? { before: now } : {};
  await db.update(skill).set({ ...set, ...texts, ...(set.state === "active" ? { usedAt: new Date() } : {}), updatedAt: new Date() }).where(eq(skill.id, s.id));
  return c.json({ ok: true });
});
brainApi.delete("/skills/:id", async (c) => {
  await db.delete(skill).where(and(eq(skill.userId, c.get("user")!.id), eq(skill.id, c.req.param("id"))));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- reminders and routines

const PLAN: Record<routines.Wrong, string> = {
  get unclear() { return tr("error.brain.api.choose_the_date_and_time"); }, get past() { return tr("error.brain.api.that_time_has_passed"); }, get days() { return tr("error.brain.api.choose_at_least_one_day"); }, get close() { return tr("error.brain.api.leave_at_least_minutes_between", { value: routines.EVERY_MIN }); },
};
const What = z.object({ title: z.string().trim().max(40).nullish(), text: z.string().trim().min(2).max(500), act: z.boolean(), newsOnly: z.boolean(), once: z.boolean() });
const NewReminder = What.partial({ act: true, newsOnly: true, once: true }).extend(routines.When.shape);

brainApi.get("/reminders", async (c) => {
  const userId = c.get("user")!.id, b = await brainOf(userId);
  const rows = await db.select({ r: reminder, gadget: device.name }).from(reminder).leftJoin(device, eq(device.id, reminder.deviceId)).where(routines.alive(userId)).orderBy(asc(reminder.nextAt));
  return c.json({
    reminders: rows.map(({ r, gadget }) => ({
      id: r.id, title: r.title, text: r.text, act: r.act, own: r.own, repeat: r.repeat, days: r.days, times: r.times, startsAt: plainTime(r.startsAt, b.timeZone), nextAt: r.nextAt,
      paused: r.paused, newsOnly: r.newsOnly, once: r.once, words: ruleWords(r, b.timeZone, requestLanguage()), last: r.lastAt && { at: r.lastAt, end: r.lastEnd, told: r.lastTold }, fails: r.fails, gadget,
    })),
  });
});
brainApi.post("/reminders", async (c) => {
  const b = await brainOf(c.get("user")!.id), i = await body(c, NewReminder);
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_reminder_date_and")), 400);
  const p = routines.plan(i.data, b.timeZone);
  if (typeof p === "string") return c.json(words(PLAN[p]), 400);
  const m = await routines.add(b, null, { ...i.data, act: !!i.data.act }, p);
  return m ? c.json({ ok: true, id: m.id }, 201) : c.json(words(tr("error.brain.api.you_can_have_up_to", { value: routines.REMINDERS_MAX, other: routines.ROUTINES_MAX })), 409);
});
brainApi.patch("/reminders/:id", async (c) => {
  const b = await brainOf(c.get("user")!.id), i = await body(c, What.partial().extend(routines.Change.shape));
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_reminder_date_and")), 400);
  const p = i.data.at ? routines.plan(routines.When.parse(i.data), b.timeZone) : undefined;
  if (typeof p === "string") return c.json(words(PLAN[p]), 400);
  return (await routines.change(b, idOf(c), i.data, p)) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});
brainApi.post("/reminders/:id/:what{pause|resume|run}", async (c) => {
  const b = await brainOf(c.get("user")!.id), id = Number(c.req.param("id")) || 0, what = c.req.param("what");
  const m = what === "pause" ? await routines.pause(b.userId, id) : what === "resume" ? await routines.resume(b, id) : await routines.runNow(b, id);
  if (m === "past") return c.json(words(tr("error.brain.api.the_scheduled_time_passed_while")), 409);
  if (m === "going") return c.json(words(tr("error.brain.api.already_running")), 409);
  return m ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});
brainApi.delete("/reminders/:id", async (c) => {
  const userId = c.get("user")!.id;
  const gone = await db.delete(reminder).where(and(eq(reminder.userId, userId), eq(reminder.id, idOf(c)))).returning({ id: reminder.id });
  if (gone.length) await accountChanged(userId);
  return gone.length ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});

// ---------------------------------------------------------------- notes and lists

const NoteText = z.object({ text: z.string().trim().min(1).max(notes.NOTE_LEN) });
brainApi.get("/notes", async (c) => c.json({ notes: (await notes.notesOf(c.get("user")!.id)).map(({ id, text, outside, createdAt, updatedAt }) => ({ id, text, outside, createdAt, updatedAt })) }));
brainApi.post("/notes", async (c) => {
  const i = await body(c, NoteText);
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_note_of_up", { value: notes.NOTE_LEN })), 400);
  return (await notes.addNote(c.get("user")!.id, i.data.text)) ? c.json({ ok: true }, 201) : c.json(words(tr("error.brain.api.you_can_have_up_to_2", { value: notes.NOTES_MAX })), 409);
});
brainApi.patch("/notes/:id", async (c) => {
  const i = await body(c, z.union([NoteText, z.object({ gone: z.literal(false) })]));
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_note_of_up", { value: notes.NOTE_LEN })), 400);
  return (await notes.changeNote(c.get("user")!.id, idOf(c), i.data)) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});
brainApi.delete("/notes/:id", async (c) => ((await notes.changeNote(c.get("user")!.id, idOf(c), { gone: true })) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404)));

const ListName = z.object({ name: z.string().trim().min(1).max(notes.NAME_LEN) });
brainApi.get("/lists", async (c) => c.json({ lists: (await notes.listsOf(c.get("user")!.id)).map((l) => ({ id: l.id, name: l.name, updatedAt: l.updatedAt, items: l.items.map(({ id, text, done }) => ({ id, text, done })) })) }));
brainApi.post("/lists", async (c) => {
  const i = await body(c, ListName);
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_list_name_of", { value: notes.NAME_LEN })), 400);
  const l = await notes.makeList(c.get("user")!.id, i.data.name);
  return l ? c.json({ ok: true, id: l.id }, 201) : c.json(words(tr("error.brain.api.you_can_have_up_to_3", { value: notes.LISTS_MAX })), 409);
});
brainApi.patch("/lists/:id", async (c) => {
  const i = await body(c, z.union([ListName, z.object({ gone: z.literal(false) })]));
  if (!i.success) return c.json(words(tr("error.brain.api.enter_a_list_name_of", { value: notes.NAME_LEN })), 400);
  return (await notes.changeList(c.get("user")!.id, idOf(c), i.data)) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});
brainApi.delete("/lists/:id", async (c) => ((await notes.changeList(c.get("user")!.id, idOf(c), { gone: true })) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404)));
brainApi.post("/lists/:id/items", async (c) => {
  const userId = c.get("user")!.id, i = await body(c, z.object({ items: z.array(z.string().trim().min(1).max(notes.ITEM_LEN)).min(1).max(30) }));
  if (!i.success) return c.json(words(tr("error.brain.api.enter_an_item_of_up", { value: notes.ITEM_LEN })), 400);
  const l = (await notes.listsOf(userId)).find((x) => x.id === idOf(c));
  if (!l) return c.json(words(goneMessage()), 404);
  const { full } = await notes.addItems(userId, l, i.data.items);
  return full ? c.json(words(tr("error.brain.api.a_list_can_have_up", { value: notes.ITEMS_MAX })), 409) : c.json({ ok: true }, 201);
});
brainApi.patch("/items/:id", async (c) => {
  const i = await body(c, z.object({ done: z.boolean() }));
  return i.success && (await notes.tick(c.get("user")!.id, [idOf(c)], i.data.done)) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});
brainApi.delete("/items/:id", async (c) => ((await notes.dropItems(c.get("user")!.id, [idOf(c)])) ? c.json({ ok: true }) : c.json(words(goneMessage()), 404)));

// ---------------------------------------------------------------- works

brainApi.get("/works", async (c) => {
  const rows = await db.select({ w: work, gadget: device.name }).from(work).leftJoin(device, eq(device.id, work.deviceId)).where(and(eq(work.userId, c.get("user")!.id), eq(work.hidden, false), or(eq(work.offered, false), notInArray(work.state, ["offered", "cancelled"])))).orderBy(desc(work.id)).limit(50);
  return c.json({ works: rows.map(({ w, gadget }) => ({ id: w.id, title: w.title, request: w.request, own: w.own, state: w.state, doing: w.doing, tools: w.tools, ask: w.ask, result: w.result, source: w.source, why: w.why, createdAt: w.createdAt, endedAt: w.endedAt, gadget })) });
});
brainApi.post("/works/:id/cancel", async (c) => ((await cancelWork(c.get("user")!.id, idOf(c))) ? c.json({ ok: true }) : c.json(words(tr("error.brain.api.this_task_has_already_ended")), 409)));
// The same card as on the gadgets, with the whole text: the first answer counts.
brainApi.post("/works/:id/answer", async (c) => {
  const b = await body(c, z.object({ choice: z.number().int().min(0).max(1) }));
  const [w] = await db.select({ ask: work.ask }).from(work).where(and(eq(work.userId, c.get("user")!.id), eq(work.id, idOf(c))));
  if (!b.success || !w) return c.json(words(goneMessage()), 404);
  return w.ask && (await answerHere(c.get("user")!.id, w.ask.id, b.data.choice)) ? c.json({ ok: true }) : c.json(words(tr("error.brain.api.this_request_was_already_answered")), 409);
});
brainApi.delete("/works/:id", async (c) => {
  const userId = c.get("user")!.id, id = idOf(c);
  await cancelWork(userId, id);
  const gone = await db.delete(work).where(and(eq(work.userId, userId), eq(work.id, id))).returning({ id: work.id });
  await db.delete(brainTurn).where(and(eq(brainTurn.userId, userId), eq(brainTurn.talk, `work-${id}`)));
  await forgetVoice(userId);
  return gone.length ? c.json({ ok: true }) : c.json(words(goneMessage()), 404);
});

// ---------------------------------------------------------------- the conversation

const PAGE = 40;
brainApi.get("/turns", async (c) => {
  const userId = c.get("user")!.id;
  const rows = await turnsOf(userId, Number(c.req.query("before")) || 0, PAGE + 1);
  const list = rows.slice(0, PAGE), ids = list.map((t) => t.id);
  const [with_, names] = await Promise.all([
    ids.length ? db.select({ turnId: memoryUse.turnId, id: memory.id, text: memory.text }).from(memoryUse).innerJoin(memory, eq(memory.id, memoryUse.memoryId)).where(inArray(memoryUse.turnId, ids)) : [],
    db.select({ id: device.id, name: device.name }).from(device).where(eq(device.ownerId, userId)),
  ]);
  return c.json({
    more: rows.length > PAGE,
    turns: list.map((t) => ({
      id: t.id, talk: t.talk, from: t.from, text: t.text, via: t.via, tools: t.tools ?? [], outside: t.outside, model: t.model, ms: t.ms, good: t.good, corrected: t.corrected, at: t.at,
      gadget: names.find((d) => d.id === t.deviceId)?.name ?? null,
      memories: with_.filter((m) => m.turnId === t.id).map(({ id, text }) => ({ id, text })),
    })),
  });
});

brainApi.patch("/turns/:id", async (c) => {
  const b = await body(c, z.object({ good: z.boolean().nullable() }));
  const [t] = await db.select().from(brainTurn).where(and(eq(brainTurn.userId, c.get("user")!.id), eq(brainTurn.id, idOf(c)), eq(brainTurn.from, "assistant")));
  if (!b.success || !t) return c.json(words(goneMessage()), 404);
  await db.update(brainTurn).set({ good: b.data.good }).where(eq(brainTurn.id, t.id));
  // What the thumb before had weighed is taken back.
  const worth = (g: boolean | null) => (g === null ? 0 : g ? 0.1 : -0.15);
  await weigh(t.id, worth(b.data.good) - worth(t.good));
  return c.json({ ok: true });
});
brainApi.delete("/turns/:id", async (c) => {
  await eraseTurns(c.get("user")!.id, [idOf(c)]);
  return c.json({ ok: true });
});
brainApi.delete("/turns", async (c) => {
  const userId = c.get("user")!.id;
  await db.delete(brainTurn).where(eq(brainTurn.userId, userId));
  await forgetVoice(userId);
  await db.delete(brainJob).where(and(eq(brainJob.userId, userId), isNull(brainJob.doneAt)));
  await db.update(brain).set({ summary: "", summaryTo: 0 }).where(eq(brain.userId, userId));
  return c.json({ ok: true });
});

// Writing to it, for who has no gadget at hand: the same conversation. The answer comes as it is written.
brainApi.post("/say", async (c) => {
  const userId = c.get("user")!.id, b = await body(c, z.object({ text: z.string().trim().min(1).max(4000) }));
  if (!b.success) return c.json(words(tr("error.brain.api.enter_a_message_of_up")), 400);
  const v = await voiceOf(userId);
  if (!v.think) return c.json(words(tr("error.brain.api.choose_who_answers_under_ai")), 409);
  const answer = converse({ userId, deviceId: null, language: requestLanguage(), text: b.data.text, via: "write" }, v, c.req.raw.signal);
  // The first piece is waited for: a key that was refused is told as an error, not as an answer.
  let first: IteratorResult<string, void>;
  try {
    first = await answer.next();
  } catch (e) {
    return c.json(words(whyWords(requestLanguage(), e, (await brainOf(userId)).timeZone)), 424);
  }
  if (first.done) return c.json(words(say(requestLanguage(), "empty")), 424);
  const encode = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start: (s) => s.enqueue(encode.encode(first.value as string)),
      async pull(s) {
        try {
          const { done, value } = await answer.next();
          if (done) s.close();
          else s.enqueue(encode.encode(value));
        } catch (e) {
          s.enqueue(encode.encode(`\n${whyWords(requestLanguage(), e, (await brainOf(userId)).timeZone)}`)), s.close();
        }
      },
      cancel: () => void answer.return().catch(() => {}),
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store, no-transform" } },
  );
});

// ---------------------------------------------------------------- the scorecard

const WEEKS = 8;
brainApi.get("/score", async (c) => {
  const userId = c.get("user")!.id, b = await brainOf(userId);
  const since = new Date(Date.now() - WEEKS * 7 * 86_400_000);
  const [turns, uses, [kept], [skills], works_] = await Promise.all([
    db.select({ id: brainTurn.id, at: brainTurn.at, good: brainTurn.good, corrected: brainTurn.corrected, ms: brainTurn.ms, tools: brainTurn.tools }).from(brainTurn)
      .where(and(eq(brainTurn.userId, userId), eq(brainTurn.from, "assistant"), inArray(brainTurn.via, ["talk", "write"]), gte(brainTurn.at, since))).orderBy(asc(brainTurn.id)),
    db.selectDistinct({ turnId: memoryUse.turnId }).from(memoryUse).innerJoin(brainTurn, eq(brainTurn.id, memoryUse.turnId)).where(and(eq(brainTurn.userId, userId), gte(brainTurn.at, since))),
    db.select({ all: count(), used: sql<number>`count(*) filter (where ${memory.uses} > 0)::int`, learned: sql<number>`count(*) filter (where ${memory.times} > 1)::int` }).from(memory).where(and(eq(memory.userId, userId), eq(memory.state, "active"), isNull(memory.replacedBy))),
    db.select({ all: count(), used: sql<number>`count(*) filter (where ${skill.uses} > 0)::int` }).from(skill).where(and(eq(skill.userId, userId), eq(skill.state, "active"))),
    db.select({ state: work.state, n: count() }).from(work).where(and(eq(work.userId, userId), gte(work.createdAt, since))).groupBy(work.state),
  ]);
  const withMemory = new Set(uses.map((u) => u.turnId));
  const bad = (t: (typeof turns)[number]) => t.corrected || t.good === false;
  const tally = (list: typeof turns) => ({ answers: list.length, wrong: list.filter(bad).length, good: list.filter((t) => t.good).length });
  const times = turns.flatMap((t) => (t.ms ? [t.ms] : [])).sort((x, y) => x - y);
  const tools = turns.flatMap((t) => t.tools ?? []);
  return c.json({
    weeks: Array.from({ length: WEEKS }, (_, i) => {
      const from = new Date(since.getTime() + i * 7 * 86_400_000), to = new Date(from.getTime() + 7 * 86_400_000);
      return { from: plainTime(from, b.timeZone).slice(0, 10), ...tally(turns.filter((t) => t.at >= from && t.at < to)) };
    }),
    all: tally(turns),
    withMemory: tally(turns.filter((t) => withMemory.has(t.id))),
    without: tally(turns.filter((t) => !withMemory.has(t.id))),
    usualMs: times[Math.floor(times.length / 2)] ?? null,
    tools: { all: tools.length, failed: tools.filter((t) => !t.ok).length },
    memories: kept,
    skills,
    works: { done: works_.find((w) => w.state === "done")?.n ?? 0, failed: works_.find((w) => w.state === "failed")?.n ?? 0 },
  });
});
