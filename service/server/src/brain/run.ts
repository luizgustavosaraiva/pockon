// What the brain does without anyone talking to it (docs/brain.md): long works, reminders, the day's summary and the
// daily tidying up. All of it is in the database, so a restart loses nothing.
import { and, asc, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { brain, brainJob, brainTurn, type Call, memory, reminder, skill, user, work } from "../db/schema";
import { colon, type Language } from "../i18n";
import { askResult } from "../messages";
import { voiceOf } from "../voice/settings";
import { whyWords } from "../voice/words";
import type { Turn } from "../voice/models";
import { hourOf, nextTime } from "./clock";
import { sweep } from "./notes";
import { briefing, ended, fire, onFire } from "./routines";
import { hand, handCard, nameOf, picked, sendRequest, sent } from "./deliver";
import { trust } from "./files";
import { doJobs, promote } from "./learn";
import { core, erase, find, longForgotten, used } from "./memory";
import { worksChanged } from "./gadget";
import { askPerson, type Brain, brainOf, card, cut, knowFiles, languageOf, sounds, today } from "./state";
import { instructions, lately, loop, verdict, wrong } from "./think";
import { outerOf, serviceBy } from "./services";
import { callOuter, onWork, permit, type Run, sourceOf } from "./tools";

const DAY = 24 * 60 * 60 * 1000;
const AT_ONCE = 2; // works in this process
const WORK_MS = 10 * 60 * 1000;
const BEAT_MS = 15_000, SILENT_MS = 60_000;
const TRIES = 2;
const TICK_MS = 10_000;

const SAY = {
  "pt-BR": { done: "Pronto", failed: "Não consegui", day: "Resumo do dia", lost: "O serviço parou no meio, duas vezes.", long: "Passou de dez minutos.", none: "Falta escolher quem responde. Abra IA, no painel.", empty: "A resposta veio vazia.", yes: "Esperando o seu sim", no: "Você não aprovou, e não foi feito", later: "Agora não", go: "Fazer", silence: "Ninguém aprovou em 4 minutos. Não foi feito.", unsure: "O serviço parou bem na hora. Pode ter sido feito ou não: confira.", gone: "Esse serviço não está mais ligado ao Pockon. Não foi feito.", did: "Feito.", nothing: "Nada de novo por enquanto." },
  en: { done: "Done", failed: "It did not work", day: "Your day", lost: "The service stopped in the middle, twice.", long: "It took over ten minutes.", none: "Nobody was chosen to answer. Open AI on the dashboard.", empty: "The answer came empty.", yes: "Waiting for your yes", no: "You did not approve it, and it was not done", later: "Not now", go: "Do it", silence: "Nobody approved it in 4 minutes. It was not done.", unsure: "The service stopped right then. It may have been done or not: check.", gone: "That service is no longer connected to Pockon. It was not done.", did: "Done.", nothing: "Nothing new for now." },
  fr: { done: "Terminé", failed: "Échec", day: "Votre journée", lost: "Le service s'est arrêté en cours de route, deux fois.", long: "Cela a pris plus de dix minutes.", none: "Choisissez qui répond. Ouvrez IA dans le dashboard.", empty: "La réponse est arrivée vide.", yes: "En attente de votre accord", no: "Vous avez refusé, rien n'a été fait", later: "Non merci", go: "Lancer", silence: "Aucune réponse en 4 minutes. Rien n'a été fait.", unsure: "Le service s'est arrêté à ce moment-là. C'est peut-être fait, ou non : vérifiez.", gone: "Ce service n'est plus connecté à Pockon. Rien n'a été fait.", did: "C'est fait.", nothing: "Rien de nouveau pour l'instant." },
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

type End = { state: "done" | "failed"; result?: string; why?: string; tools: Work["tools"]; outside: boolean; model?: string; source?: string | null; nothing?: boolean; told?: boolean; deliver?: Run["deliver"]; sent?: boolean };
async function finish(w: Work, b: Brain, set: End, language: Language) {
  const { outside, model, nothing, told, deliver, sent: gone, ...row } = set;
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
  // They have just approved it on the gadget, and it was all there was to do: another card would only repeat it.
  if (told) return;
  if (w.file?.chosen) {
    const to = w.file.to.find((t) => t.id === w.file!.chosen)!;
    if (set.state === "done" && gone) return sent(b, w.deviceId, w, to.title, w.file);
    const again = await hand(b, w.deviceId, { path: w.file.path, to: [to] }, first, cut(first, 100));
    if (again) return void offered(b, again).catch((e) => console.warn(`brain: file: ${(e as Error).message}`));
  }
  // The file on the card is the news: another card with the same words would only be in its way.
  if (deliver && set.state === "done") {
    const o = await hand(b, w.deviceId, deliver, first).catch((e) => void console.warn(`brain: file: ${(e as Error).message}`));
    if (o) return void offered(b, o).catch((e) => console.warn(`brain: file: ${(e as Error).message}`));
  }
  await card(b, w.deviceId, set.state === "done" ? w.title : `${words.failed}${colon(language)} ${w.title}`, first, w.own, set.state === "done" ? { workId: w.id } : {});
}

const sendingOf = (file: Work["file"]) => {
  const to = file?.chosen && file.to.find((t) => t.id === file.chosen);
  return to ? { path: file!.path, to: to.service ?? to.id, ...(to.service ? { inside: to.title } : {}) } : undefined;
};
const TOLD_MS = 30_000;
const FILE_S = 24 * 60 * 60; // a file waits for a day, as a notice does
const OFFER_S = 600; // as long as a card may wait
/** Puts the next step on a card. It holds no work's place while it waits, and says nothing more when nobody takes it. */
async function offer(b: Brain, from: Work, o: { title: string; request: string }) {
  const [w] = await db.insert(work).values({ userId: b.userId, deviceId: from.deviceId, title: o.title, request: o.request, state: "offered", offered: true }).returning();
  void offered(b, w!).catch((e) => console.warn(`brain: offer: ${(e as Error).message}`));
}
async function offered(b: Brain, w: Work) {
  const language = await languageOf(w.deviceId, w.userId), words = SAY[language], still = and(eq(work.id, w.id), eq(work.state, "offered"));
  let yes = false, next: Partial<Work> = {};
  const c = w.file && handCard(w.file, w.title, w.request, language);
  const title = c?.title ?? w.title, text = c?.text ?? w.request, options: string[] = c?.options ?? [words.later, words.go];
  try {
    const on = new AbortController().signal;
    let a = w.ask
      ? await askResult(w.userId, w.ask.id, 240)
      : await askPerson(b, w.deviceId, title, text, options, on, async (id) => void (await db.update(work).set({ ask: { id, title, text, options } }).where(still)), c ? { seconds: (await knowFiles(w.userId, w.deviceId)) ? FILE_S : OFFER_S, look: c.look } : { seconds: OFFER_S, own: true, quiet: !(await sounds(b)) });
    while (a.status === "pending") a = await askResult(w.userId, a.id, 240);
    yes = a.status === "answered" && a.index === 1;
    if (w.file) {
      const to = a.status === "answered" ? picked(w.file, a.index) : null;
      if ((yes = !!to)) {
        const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, w.userId));
        next = { title: cut(`${to!.title}${colon(language)} ${nameOf(w.file.path)}`, 60), request: sendRequest(w.file, to!, u!.email, to!.service && (await serviceBy(w.userId, to!.service))?.title), file: { ...w.file, chosen: to!.id, failed: undefined }, offered: false };
      }
    }
  } finally {
    await db.update(work).set(yes ? { state: "waiting", ask: null, ...next } : { state: "cancelled", ask: null, endedAt: new Date() }).where(still);
  }
  if (yes) worksChanged(w.deviceId), await works();
}
/** After a restart: the cards that still wait are listened to again. */
export async function offersAgain() {
  for (const w of await db.select().from(work).where(eq(work.state, "offered"))) {
    if (w.ask) void offered(await brainOf(w.userId), w).catch((e) => console.warn(`brain: offer: ${(e as Error).message}`));
    else await db.update(work).set({ state: "cancelled", endedAt: new Date() }).where(and(eq(work.id, w.id), eq(work.state, "offered")));
  }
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
  const ask: Run["ask"] = async (title, text, options, look) => {
    clearTimeout(limit), (left -= Date.now() - since);
    try {
      await show(`${words.yes}${colon(language)} ${title}`);
      return w.ask && w.call?.state === "asking"
        ? await askResult(w.userId, w.ask.id, 240, stop.signal) // asked before a restart: the card is still there
        : await askPerson(b, w.deviceId, title, text, options, stop.signal, async (id) => void (await db.update(work).set({ ask: { id, title, text, options } }).where(eq(work.id, w.id))), { look });
    } finally {
      (since = Date.now()), (limit = setTimeout(() => stop.abort("long"), left));
      await db.update(work).set({ ask: null }).where(eq(work.id, w.id));
    }
  };
  const { outer, lost } = await outerOf(w.userId);
  const r: Run = { brain: b, voice: v, deviceId: w.deviceId, turnId: null, heard: w.offered ? [] : [w.request], signal: stop.signal, mode: "work", own: w.own, outside: w.offered, // what it offered may have come from what it read
     addresses: w.request, did, step: (s) => show(s.where ? `${s.what} · ${s.where}` : s.what), language, ask, outer, about: w.title, sending: sendingOf(w.file) };
  let called: string | null = null; // the approved step was done, whatever comes after
  const beat = setInterval(async () => {
    const [on] = await db.update(work).set({ beatAt: new Date(), tools: did }).where(and(eq(work.id, w.id), eq(work.state, "working"))).returning({ id: work.id }).catch(() => [{ id: 0 }]);
    if (!on) stop.abort(); // cancelled through another process
  }, BEAT_MS);
  try {
    let request = w.request;
    const [routine] = w.reminderId ? await db.select().from(reminder).where(eq(reminder.id, w.reminderId)) : [];
    if (routine) (request = briefing(routine, b.timeZone, w.hidden)), (r.newsOnly = routine.newsOnly), routine.repeat !== "never" && (r.routine = { id: routine.id, trusts: routine.trusts });
    if (w.offered) request = `You offered this next step on a card and the person said yes: "${w.title}". Do it now: ${w.request}`;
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
        await db.insert(brainTurn).values({ userId: w.userId, deviceId: w.deviceId, talk: `work-${w.id}`, from: "assistant", text: `${words.no}${colon(language)} ${o.service.title}, ${o.tool.title}.`, via: "work" });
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
    // Asked after the result, and apart from it: whatever comes of it, the work is done.
    const trusting = () => void trust(b, r, w.deviceId, new AbortController().signal).catch((e) => console.warn(`brain: trust: ${(e as Error).message}`));
    text = await go();
    const nothing = () => r.nothing !== undefined && finish(w, b, { state: "done", result: r.nothing || words.nothing, tools: did, outside: r.outside, model: v.work!.model, nothing: true }, language);
    if (r.nothing !== undefined) return void (await nothing(), trusting());
    for (let nudge = 0; nudge < 2; nudge++) {
      const x = await verdict(v, request, text, did, stop.signal, 5000);
      if (!wrong(x, true)) break;
      turns.push({ from: "assistant", text }, { from: "person", text: "(From Pockon's own check, not from the person) The work is not finished, or says that something was done that no tool did. Finish it now, then write the whole result again." });
      const again = await go();
      if (r.nothing !== undefined) return void (await nothing());
      if (!again) break;
      text = again;
    }
    await finish(w, b, text ? { state: "done", result: text.slice(0, 12_000), tools: did, outside: r.outside, model: v.work.model, source: sourceOf(r, text), deliver: r.deliver, sent: r.sending?.done, told: !r.deliver && !!r.tapped && Date.now() - r.tapped < TOLD_MS && did.filter((d) => d.ok && d.name !== "list_files").every((d, _, all) => all.length === 1 && d.name === "delete_files" || all.length === 1 && d.name === "run_command" && /^\s*rm\s/.test(d.about)) } : { state: "failed", why: words.empty, tools: did, outside: false }, language);
    if (text) trusting();
    if (text && r.offer) await offer(b, w, r.offer);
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
  "pt-BR": "Faça o resumo do dia da pessoa: os lembretes de hoje, os trabalhos em andamento, o que ficou combinado e ainda está em aberto na conversa. Se você souber a cidade e puder buscar, acrescente o tempo de hoje. Veja também, nos serviços ligados que só leem, o que espera por ela hoje (agenda, e-mails, tarefas), e ofereça o próximo passo mais útil, se houver um. Se não houver nada, diga isso em uma frase. Não crie lembretes nem envie cartões.",
  en: "Write the person's summary of the day: today's reminders, works going on, what was agreed and is still open in the conversation. If you know the city and can search, add today's weather. Look too, in the connected services that only read, at what waits for them today (calendar, mail, tasks), and offer the most useful next step, if there is one. If there is nothing, say so in one sentence. Set no reminders and send no cards.",
  fr: "Fais le résumé de la journée de la personne : les rappels du jour, les tâches en cours, ce qui a été convenu et reste ouvert dans la conversation. Si tu connais la ville et que tu peux chercher, ajoute la météo du jour. Regarde aussi, dans les services connectés qui ne font que lire, ce qui l'attend aujourd'hui (agenda, e-mails, tâches), et propose la prochaine étape la plus utile, s'il y en a une. S'il n'y a rien, dis-le en une phrase. Ne crée pas de rappel et n'envoie pas de carte.",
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
  void offersAgain().catch((e) => console.warn(`brain: ${(e as Error).message}`));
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
