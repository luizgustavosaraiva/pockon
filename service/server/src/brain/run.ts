// What the brain does without anyone talking to it (docs/brain.md): long works, reminders, the day's summary and the
// daily tidying up. All of it is in the database, so a restart loses nothing.
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { brain, brainJob, brainTurn, type Call, memory, reminder, skill, work } from "../db/schema";
import { askResult } from "../messages";
import { voiceOf } from "../voice/settings";
import { whyWords } from "../voice/words";
import type { Turn } from "../voice/models";
import { hourOf, nextTime } from "./clock";
import { sweep } from "./notes";
import { briefing, ended, fire, onFire } from "./routines";
import { doJobs, promote } from "./learn";
import { core, erase, find, longForgotten, used } from "./memory";
import { worksChanged } from "./gadget";
import { askPerson, type Brain, brainOf, card, languageOf, today } from "./state";
import { instructions, lately, loop, verdict, wrong } from "./think";
import { outerOf } from "./services";
import { callOuter, onWork, permit, type Run, sourceOf } from "./tools";

const DAY = 24 * 60 * 60 * 1000;
const AT_ONCE = 2; // works in this process
const WORK_MS = 10 * 60 * 1000;
const BEAT_MS = 15_000, SILENT_MS = 60_000;
const TRIES = 2;
const TICK_MS = 10_000;

const SAY = {
  "pt-BR": { done: "Pronto", failed: "Não consegui", day: "Resumo do dia", lost: "O serviço parou no meio, duas vezes.", long: "Passou de dez minutos.", none: "Falta escolher quem responde. Abra IA, no painel.", empty: "A resposta veio vazia.", yes: "Esperando o seu sim", no: "Você não aprovou, e não foi feito", silence: "Ninguém aprovou em 4 minutos. Não foi feito.", unsure: "O serviço parou bem na hora. Pode ter sido feito ou não: confira.", gone: "Esse serviço não está mais ligado ao Pockon. Não foi feito.", did: "Feito.", nothing: "Nada de novo por enquanto." },
  en: { done: "Done", failed: "It did not work", day: "Your day", lost: "The service stopped in the middle, twice.", long: "It took over ten minutes.", none: "Nobody was chosen to answer. Open IA, on the dashboard.", empty: "The answer came empty.", yes: "Waiting for your yes", no: "You did not approve it, and it was not done", silence: "Nobody approved it in 4 minutes. It was not done.", unsure: "The service stopped right then. It may have been done or not: check.", gone: "That service is no longer connected to Pockon. It was not done.", did: "Done.", nothing: "Nothing new for now." },
} as const;

// ---------------------------------------------------------------- works

type Work = typeof work.$inferSelect;
const doing = new Map<number, AbortController>();

async function cancel(userId: string, id: number) {
  const [w] = await db.update(work).set({ state: "cancelled", endedAt: new Date(), doing: "", ask: null }).where(and(eq(work.id, id), eq(work.userId, userId), inArray(work.state, ["waiting", "working"]))).returning({ id: work.id, deviceId: work.deviceId });
  doing.get(id)?.abort();
  if (w) worksChanged(w.deviceId);
  return !!w;
}

/** Takes the next one: a new one, or one whose process went silent. */
async function take(): Promise<Work | null> {
  const free = or(eq(work.state, "waiting"), and(eq(work.state, "working"), lt(work.beatAt, new Date(Date.now() - SILENT_MS))));
  const [next] = await db.select().from(work).where(free).orderBy(asc(work.id)).limit(1);
  if (!next) return null;
  const [mine] = await db.update(work).set({ state: "working", tries: next.tries + 1, beatAt: new Date() }).where(and(eq(work.id, next.id), eq(work.tries, next.tries), free)).returning();
  return mine ?? take();
}

type End = { state: "done" | "failed"; result?: string; why?: string; tools: Work["tools"]; outside: boolean; model?: string; source?: string | null; nothing?: boolean };
async function finish(w: Work, b: Brain, set: End, language: "pt-BR" | "en") {
  const { outside, model, nothing, ...row } = set;
  const [closed] = await db.update(work).set({ ...row, doing: "", ask: null, endedAt: new Date() }).where(and(eq(work.id, w.id), eq(work.state, "working"))).returning({ id: work.id });
  if (!closed) return; // cancelled meanwhile
  worksChanged(w.deviceId);
  const words = SAY[language], text = set.result ?? set.why ?? "";
  if (!(await ended(b, w, nothing ? "nothing" : set.state === "done" ? "told" : "failed", text))) {
    // Nobody was told, so it is not in the way of the works that count.
    if (nothing) await db.delete(work).where(eq(work.id, w.id));
    return;
  }
  const first = text.split(/\n\s*\n/)[0]!.replace(/\s+/g, " ").trim();
  // The conversation knows of it: "and what about the second one?" makes sense.
  if (set.state === "done") await db.insert(brainTurn).values({ userId: w.userId, deviceId: w.deviceId, talk: `work-${w.id}`, from: "assistant", text: `${w.title}: ${text}`.slice(0, 3000), via: "work", tools: set.tools, outside, model });
  await card(b, w.deviceId, set.state === "done" ? w.title : `${words.failed}: ${w.title}`, first, w.own, set.state === "done" ? { workId: w.id } : {});
}

async function perform(w: Work) {
  const [b, v, language] = await Promise.all([brainOf(w.userId), voiceOf(w.userId), languageOf(w.deviceId, w.userId)]);
  const words = SAY[language], stop = new AbortController();
  doing.set(w.id, stop);
  // The time it takes the person to answer is not the work's.
  let left = WORK_MS, since = Date.now(), limit = setTimeout(() => stop.abort("long"), left);
  const did: Run["did"] = [];
  // What it is doing now, for the screens.
  const show = async (about: string) => {
    const [on] = await db.update(work).set({ doing: about.slice(0, 200), tools: did }).where(and(eq(work.id, w.id), eq(work.state, "working"))).returning({ id: work.id });
    if (on) worksChanged(w.deviceId);
  };
  const ask: Run["ask"] = async (title, text, options) => {
    clearTimeout(limit), (left -= Date.now() - since);
    try {
      await show(`${words.yes}: ${title}`);
      return w.ask && w.call?.state === "asking"
        ? await askResult(w.userId, w.ask.id, 240, stop.signal) // asked before a restart: the card is still there
        : await askPerson(b, w.deviceId, title, text, options, stop.signal, async (id) => void (await db.update(work).set({ ask: { id, title, text, options } }).where(eq(work.id, w.id))));
    } finally {
      (since = Date.now()), (limit = setTimeout(() => stop.abort("long"), left));
      await db.update(work).set({ ask: null }).where(eq(work.id, w.id));
    }
  };
  const { outer, lost } = await outerOf(w.userId);
  const r: Run = { brain: b, voice: v, deviceId: w.deviceId, turnId: null, heard: [w.request], signal: stop.signal, mode: "work", own: w.own, outside: false, addresses: w.request, did, doing: show, ask, outer };
  let called: string | null = null; // the approved step was done, whatever comes after
  const beat = setInterval(async () => {
    const [on] = await db.update(work).set({ beatAt: new Date(), tools: did }).where(and(eq(work.id, w.id), eq(work.state, "working"))).returning({ id: work.id }).catch(() => [{ id: 0 }]);
    if (!on) stop.abort(); // cancelled through another process
  }, BEAT_MS);
  try {
    let request = w.request;
    const [routine] = w.reminderId ? await db.select().from(reminder).where(eq(reminder.id, w.reminderId)) : [];
    if (routine) (request = briefing(routine, b.timeZone, w.hidden)), (r.newsOnly = routine.newsOnly);
    if (w.call) {
      const c = w.call, mark = (state: Call["state"]) => db.update(work).set({ call: { ...c, state } }).where(and(eq(work.id, w.id), eq(work.state, "working"))).returning({ id: work.id });
      if (c.state === "done") return await finish(w, b, { state: "done", result: words.did, tools: w.tools, outside: true }, language);
      if (c.state === "doing") return await finish(w, b, { state: "failed", why: words.unsure, tools: w.tools, outside: false }, language);
      const o = outer.find((x) => x.service.id === c.service && x.tool.name === c.tool);
      if (!o) return await finish(w, b, { state: "failed", why: words.gone, tools: [], outside: false }, language);
      const a = await permit(r, o, c.input);
      if (stop.signal.aborted) return;
      if (a === "silence") return await finish(w, b, { state: "failed", why: words.silence, tools: [], outside: false }, language);
      if (a === "no") {
        // They have just said it: no card tells them again, but the conversation knows.
        await db.update(work).set({ state: "cancelled", why: `${words.no}.`, doing: "", endedAt: new Date() }).where(and(eq(work.id, w.id), eq(work.state, "working")));
        await db.insert(brainTurn).values({ userId: w.userId, deviceId: w.deviceId, talk: `work-${w.id}`, from: "assistant", text: `${words.no}: ${o.service.title}, ${o.tool.title}.`, via: "work" });
        return worksChanged(w.deviceId);
      }
      if (!(await mark("doing")).length) return; // stopped in between
      const x = await callOuter(r, o, c.input);
      await mark("done");
      request = `The person said: "${w.request}". You asked for their yes to one step, they gave it, and it was ${x.failed ? "tried" : "done"}: ${did[0]!.about}. What came back:\n${x.text}\nIf what they said needs more steps, do them. Do not repeat this one. Then write the result.`;
      called = x.failed ? null : words.did;
    } else if (w.tries > 1 && (w.tools.length || w.doing)) {
      request += `\n(From Pockon: the service stopped in the middle of this. These steps were done: ${w.tools.map((t) => `${t.name}: ${t.about}${t.ok ? "" : " (failed)"}`).join("; ") || "none"}. It was at: ${w.doing || "the start"}. Do not repeat what changes something outside without looking first whether it was done.)`;
    }
    if (w.tries > TRIES) return await finish(w, b, { state: "failed", why: words.lost, tools: w.tools, outside: false }, language);
    if (!v.work) return await finish(w, b, { state: "failed", why: words.none, tools: [], outside: false }, language);
    const memories = b.remembers ? await core(w.userId) : [];
    const found = b.remembers ? (await find(w.userId, w.request)).filter((m) => !memories.some((c) => c.id === m.id)) : [];
    const { near } = await lately(b);
    const recent = near.slice(-12).map((t) => `${t.from === "person" ? "Person" : "You"}: ${t.text.slice(0, 400)}`).join("\n");
    const system = await instructions(b, v, { language, mode: "work", memories, found, recent, outer, lost });
    const turns: Turn[] = [{ from: "person", text: request }];
    let text = "";
    const go = async () => {
      let out = "";
      for await (const piece of loop(r, v.work!, "medium", system, turns, `work-${w.id}`, language)) out += piece;
      return out.trim();
    };
    text = await go();
    const nothing = () => r.nothing !== undefined && finish(w, b, { state: "done", result: r.nothing || words.nothing, tools: did, outside: r.outside, model: v.work!.model, nothing: true }, language);
    if (r.nothing !== undefined) return void (await nothing());
    for (let nudge = 0; nudge < 2; nudge++) {
      const x = await verdict(v, request, text, did, stop.signal, 5000);
      if (!wrong(x, true)) break;
      turns.push({ from: "assistant", text }, { from: "person", text: "(From Pockon's own check, not from the person) The work is not finished, or says that something was done that no tool did. Finish it now, then write the whole result again." });
      const again = await go();
      if (r.nothing !== undefined) return void (await nothing());
      if (!again) break;
      text = again;
    }
    await finish(w, b, text ? { state: "done", result: text.slice(0, 12_000), tools: did, outside: r.outside, model: v.work.model, source: sourceOf(r, text) } : { state: "failed", why: words.empty, tools: did, outside: false }, language);
  } catch (e) {
    if (stop.signal.aborted && stop.signal.reason !== "long") return;
    console.warn(`brain: work: ${(e as Error).message}`);
    if (called) return await finish(w, b, { state: "done", result: called, tools: did, outside: true }, language);
    await finish(w, b, { state: "failed", why: stop.signal.aborted ? words.long : whyWords(language, e), tools: did, outside: false }, language);
  } finally {
    clearTimeout(limit), clearInterval(beat);
    doing.delete(w.id);
  }
}

/** How many are being done now, up to their last word. */
export const atWork = () => doing.size;

let taking = false;
/** Fills the free places. A work never keeps the caller waiting. */
export async function works() {
  if (taking) return;
  taking = true;
  try {
    while (doing.size < AT_ONCE) {
      const w = await take();
      if (!w) return;
      doing.set(w.id, new AbortController()); // its place, until perform() has its own
      void perform(w)
        .catch((e) => console.warn(`brain: work: ${(e as Error).message}`))
        .finally(() => (doing.delete(w.id), works()));
    }
  } finally {
    taking = false;
  }
}
onWork(() => void works().catch((e) => console.warn(`brain: ${(e as Error).message}`)), cancel);
export { cancel as cancelWork };

// ---------------------------------------------------------------- reminders

export async function reminders(now = new Date()) {
  const due = await db.select().from(reminder).where(and(isNotNull(reminder.nextAt), lte(reminder.nextAt, now))).orderBy(asc(reminder.nextAt)).limit(50);
  for (const m of due) {
    const b = await brainOf(m.userId);
    // The next time is set first: one that fails to send is not sent again and again.
    const [mine] = await db.update(reminder).set({ nextAt: nextTime(m.startsAt, m.repeat, now, b.timeZone, m) }).where(and(eq(reminder.id, m.id), eq(reminder.nextAt, m.nextAt!))).returning({ id: reminder.id });
    if (!mine) continue;
    await fire(b, m);
  }
}
onFire(() => void works().catch((e) => console.warn(`brain: ${(e as Error).message}`)));

// ---------------------------------------------------------------- once a day

const DAY_REQUEST = {
  "pt-BR": "Faça o resumo do dia da pessoa: os lembretes de hoje, os trabalhos em andamento, o que ficou combinado e ainda está em aberto na conversa. Se você souber a cidade e puder buscar, acrescente o tempo de hoje. Se não houver nada, diga isso em uma frase. Não crie lembretes nem envie cartões.",
  en: "Write the person's summary of the day: today's reminders, works going on, what was agreed and is still open in the conversation. If you know the city and can search, add today's weather. If there is nothing, say so in one sentence. Set no reminders and send no cards.",
};

/** Keeps the memory in order, with fixed rules: what the person said never fades. */
export async function tidy(b: Brain, signal: AbortSignal, now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const own = and(eq(memory.userId, b.userId), eq(memory.state, "active"), eq(memory.pinned, false), eq(memory.confirmed, false), eq(memory.by, "agent"));
  const idle = (days: number) => lt(sql`coalesce(${memory.usedAt}, ${memory.createdAt})`, ago(days));
  const still = { updatedAt: sql`${memory.updatedAt}` };
  await db.update(memory).set({ relevance: sql`${memory.relevance} * 0.95`, ...still }).where(and(own, idle(7)));
  await db.update(memory).set({ state: "archived" }).where(and(own, or(and(lt(memory.relevance, 0.1), idle(30)), and(eq(memory.trusted, false), idle(14)))));
  for (const m of await longForgotten(b.userId, ago(7))) await erase(b.userId, m.id);
  await db.update(skill).set({ state: "archived" }).where(and(eq(skill.userId, b.userId), eq(skill.learned, true), eq(skill.locked, false), eq(skill.state, "active"), lt(sql`coalesce(${skill.usedAt}, ${skill.createdAt})`, ago(30))));
  await db.delete(brainJob).where(and(eq(brainJob.userId, b.userId), lt(brainJob.doneAt, ago(30))));
  await sweep(b.userId, ago(7));
  await db.delete(work).where(and(eq(work.userId, b.userId), isNotNull(work.reminderId), lt(work.endedAt, ago(30))));
  await db.delete(reminder).where(and(eq(reminder.userId, b.userId), isNull(reminder.nextAt), eq(reminder.paused, false), lt(reminder.startsAt, ago(30))));
  if (b.learns) await promote(b, await voiceOf(b.userId), signal);
}

export async function daily(signal: AbortSignal, now = new Date()) {
  for (const row of await db.select().from(brain)) {
    const b = await brainOf(row.userId), date = today(b, now), hour = hourOf(now, b.timeZone);
    if (b.lastTidy !== date && hour >= 4) {
      const [mine] = await db.update(brain).set({ lastTidy: date }).where(and(eq(brain.userId, b.userId), or(isNull(brain.lastTidy), ne(brain.lastTidy, date)))).returning({ id: brain.userId });
      if (mine) await tidy(b, signal, now).catch((e) => console.warn(`brain: tidy: ${(e as Error).message}`));
    }
    // Only within three hours of its time: turned on, or back up, at night, it waits for the next day.
    if (b.day && b.lastDay !== date && hour >= b.dayHour && hour < b.dayHour + 3) {
      const [mine] = await db.update(brain).set({ lastDay: date }).where(and(eq(brain.userId, b.userId), or(isNull(brain.lastDay), ne(brain.lastDay, date)))).returning({ id: brain.userId });
      const language = await languageOf(null, b.userId);
      if (mine) await db.insert(work).values({ userId: b.userId, title: SAY[language].day, request: DAY_REQUEST[language], own: true });
    }
  }
}

// ---------------------------------------------------------------- the clock

/** Looks every ten seconds for what has to be done. Each part goes at its own pace: a slow one holds no other. */
export function startBrain() {
  const stop = new AbortController();
  const each = (run: () => Promise<unknown>) => {
    let on = false;
    return async () => {
      if (on) return;
      on = true;
      await run().catch((e) => console.warn(`brain: ${(e as Error).message}`));
      on = false;
    };
  };
  const parts = [each(() => reminders()), each(() => daily(stop.signal)), each(works), each(() => doJobs(stop.signal))];
  setInterval(() => parts.forEach((p) => void p()), TICK_MS).unref();
}
