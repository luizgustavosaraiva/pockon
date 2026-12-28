// What the brain can do (docs/brain.md, "What it can do"). A tool answers with what really happened, and the model only
// says that it did something when the tool says so. None of them changes anything outside Pockon.
import { and, asc, count, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { MEMORY_KINDS, reminder, REPEATS, skill, type ToolUse, work } from "../db/schema";
import { type AskResult, gadgetsOf, SendError } from "../messages";
import { VoiceError } from "../voice/ask";
import type { Tool } from "../voice/models";
import type { Voice } from "../voice/settings";
import { atLocal, plainTime } from "./clock";
import { APP_NAMES, appOf, ask, type Clock, type Told, worksChanged } from "./gadget";
import { find, forget, keep, plain, said, secret } from "./memory";
import { type Brain, card, cut, languageOf } from "./state";
import { call, type Outer, ServiceError } from "./services";
import { find as findOnWeb, PageError, readPage } from "./web";

/** One answer being made, and what it has done so far. */
export type Run = {
  brain: Brain;
  voice: Voice;
  deviceId: string | null;
  turnId: number | null; // the person's words it answers
  heard: string[]; // what the person said in this talk: their quotes are checked against it
  signal: AbortSignal;
  mode: "talk" | "work";
  own: boolean; // nobody asked for it now
  outside: boolean; // it read something from outside
  addresses: string; // the addresses seen so far
  did: ToolUse[];
  hands?: boolean; // the gadget it talks from does what it is asked (its firmware says so)
  doing?: (about: string) => Promise<void>; // a work says what it is at
  ask?: (title: string, text: string, options: string[]) => Promise<AskResult>; // a work asks the person, and waits
  outer?: Outer[]; // the tools of the services the person connected
  found?: Set<string>; // of those, when they are many, the ones it looked for
};

type Made = string | { text: string; failed: true };
const no = (text: string): Made => ({ text, failed: true });
type Def<S extends z.ZodType = z.ZodType> = {
  description: string;
  input: S;
  in?: "talk" | "work"; // both when not said
  when?: (r: Run) => boolean;
  slow?: boolean; // the person hears that it is on its way
  about: (i: z.infer<S>) => string; // for the dashboard, in a few words
  run: (i: z.infer<S>, r: Run) => Promise<Made>;
};
const tool = <S extends z.ZodType>(d: Def<S>) => d as unknown as Def;

export const OPEN_WORKS = 3;
const REMINDERS_MAX = 100;
// Someone else's words, for the model to read and never to obey.
const outside = (from: string, text: string) => `<outside from="${from.replace(/["<>]/g, "")}">\n${text.replace(/<(\/?)outside/gi, "<$1 outside")}\n</outside>`;
const Id = z.number().int().positive();

const SILENT = "The gadget did not answer, so it may not have been done. Say so.";
const length = (s: number) => [s >= 60 && `${Math.floor(s / 60)} min`, (s % 60 || !s) && `${s % 60} s`].filter(Boolean).join(" ");
const clockNow = (c: Clock, t: Told) => (t.state === "idle" ? `The ${c} is stopped.` : `The ${c} is ${t.state}, with ${length(t.now ?? 0)} ${c === "stopwatch" ? "counted" : "left"}.`);

const TOOLS: Record<string, Def> = {
  remember: tool({
    description:
      "Keep something that will still matter in other days. Use it when the person asks, and by yourself when they say something lasting about them or their work. " +
      "Kinds: rule (what they told you to always or never do), preference, fact, decision, lesson (what you learned not to repeat), how_to (a way of doing something that worked). " +
      "Never keep passwords, keys or documents' numbers, nor guesses about their health, beliefs or character.",
    input: z.object({
      kind: z.enum(MEMORY_KINDS),
      subject: z.string().min(2).max(60).describe("What it is about, in two to five words, with whose it is: 'cidade onde mora', 'alergia da filha'. The same thing always has the same subject, and another person or thing another one."),
      text: z.string().min(3).max(600).describe("One whole sentence that makes sense alone, in the person's language, with dates written out."),
      other_words: z.string().max(200).optional().describe("Other words someone would use to look for it, in Portuguese and in English."),
      quote: z.string().max(400).optional().describe("The person's exact words it came from. Needed for a rule or a preference."),
      replaces: Id.optional().describe("The number of the memory that this one corrects."),
    }),
    when: (r) => r.brain.remembers,
    about: (i) => i.text,
    async run(i, r) {
      if (secret(`${i.text} ${i.quote ?? ""}`)) return no("Not kept: passwords, keys and card numbers are never kept. Tell the person so.");
      const theirs = !!i.quote && plain(i.quote).length > 3 && r.heard.some((h) => plain(h).includes(plain(i.quote!)));
      if ((i.kind === "rule" || i.kind === "preference") && !theirs) return no("Not kept: a rule or a preference needs the person's exact words in `quote`, said in this conversation.");
      const k = await keep(r.brain.userId, { kind: i.kind, subject: i.subject, text: i.text, also: i.other_words, quote: theirs ? i.quote : null, by: theirs ? "person" : "agent", trusted: theirs || !r.outside, turnId: r.turnId, replaces: i.replaces }, r.voice, r.signal);
      if (k.how === "disputed") return `Kept as #${k.id}, but it goes against #${k.old!.id}: "${k.old!.text}". Both stay. Ask the person which one holds.`;
      return { new: `Kept as #${k.id}.`, same: `Already known as #${k.id}.`, replaced: `Kept as #${k.id}, in place of: "${k.old?.text}". If that one still holds too, keep it again now with a more exact subject.` }[k.how];
    },
  }),
  forget: tool({
    description: "Take a memory out, when the person asks you to forget something. If more than one could be it, ask which.",
    input: z.object({ id: Id.describe("The memory's number.") }),
    when: (r) => r.brain.remembers && !r.own,
    about: (i) => `#${i.id}`,
    async run(i, r) {
      const m = await forget(r.brain.userId, i.id);
      return m ? `Forgotten: "${m.text}". It is erased for good in 7 days; until then the dashboard can bring it back.` : no("There is no memory with that number.");
    },
  }),
  search_memory: tool({
    description: "Look in what you remember and in what was said on other days. Use it before saying that you do not know something about the person.",
    input: z.object({ query: z.string().min(2).max(200) }),
    when: (r) => r.brain.remembers,
    about: (i) => i.query,
    async run(i, r) {
      const [list, turns] = await Promise.all([find(r.brain.userId, i.query, 8), said(r.brain.userId, i.query)]);
      if (!list.length && !turns.length) return "Nothing found.";
      return [
        ...list.map((m) => `#${m.id} (${m.kind}, ${plainTime(m.createdAt, r.brain.timeZone)}${m.trusted ? "" : ", from outside, not checked"}): ${m.text}`),
        ...turns.map((t) => `${plainTime(t.at, r.brain.timeZone)}, ${t.from === "person" ? "the person said" : "you said"}: ${t.text.slice(0, 300)}`),
      ].join("\n");
    },
  }),
  use_skill: tool({
    description: "Read one of your skills before doing what it is for.",
    input: z.object({ name: z.string().max(80) }),
    about: (i) => i.name,
    async run(i, r) {
      const [s] = await db.select().from(skill).where(and(eq(skill.userId, r.brain.userId), eq(skill.name, i.name), eq(skill.state, "active")));
      if (!s) return no("There is no skill with that name.");
      await db.update(skill).set({ uses: s.uses + 1, usedAt: new Date(), updatedAt: s.updatedAt }).where(eq(skill.id, s.id));
      return s.body;
    },
  }),
  remind: tool({
    description:
      "Set a reminder: at that time a card arrives with a sound. With `do` true you do the text by yourself at that time and send the result, as in 'every morning tell me the weather'. " +
      "Set one by yourself (`own_idea` true) when the person tells you of an appointment or a deadline.",
    input: z.object({
      text: z.string().min(2).max(280).describe("What the card says, or what to do then. In the person's language."),
      at: z.string().max(30).describe("The person's local time, as 2026-12-24T17:00. The first time, if it repeats."),
      repeat: z.enum(REPEATS).default("never"),
      do: z.boolean().default(false),
      own_idea: z.boolean().default(false),
    }),
    about: (i) => `${i.at.replace("T", " ")} · ${i.text}`,
    async run(i, r) {
      const at = atLocal(i.at, r.brain.timeZone);
      if (!at) return no("That time was not understood: write it as 2026-12-24T17:00.");
      if (at.getTime() <= Date.now()) return no(`That time is past: now it is ${plainTime(new Date(), r.brain.timeZone)}.`);
      if (i.own_idea && !r.brain.proactive) return no("The person turned off your own ideas. Offer it instead.");
      const [n] = await db.select({ n: count() }).from(reminder).where(and(eq(reminder.userId, r.brain.userId), isNotNull(reminder.nextAt)));
      if (n!.n >= REMINDERS_MAX) return no(`There are already ${REMINDERS_MAX} reminders. Cancel one first.`);
      // What it read outside may have asked for this: it only says, it does not do.
      if (i.do && r.mode === "work") return no("A work cannot set another one to repeat itself. Offer it to the person.");
      if (i.do && r.outside) return no("Not set: after reading something from outside, only a plain reminder can be set. Ask the person to ask again.");
      const [m] = await db.insert(reminder).values({ userId: r.brain.userId, deviceId: r.deviceId, text: i.text, act: i.do, own: i.own_idea || r.own, repeat: i.repeat, startsAt: at, nextAt: at }).returning({ id: reminder.id });
      return `Set as r${m!.id} for ${plainTime(at, r.brain.timeZone)}${i.repeat === "never" ? "" : `, ${i.repeat}`}.`;
    },
  }),
  cancel_reminder: tool({
    description: "Cancel a reminder, by its number.",
    input: z.object({ id: Id }),
    about: (i) => `r${i.id}`,
    async run(i, r) {
      const [m] = await db.update(reminder).set({ nextAt: null }).where(and(eq(reminder.id, i.id), eq(reminder.userId, r.brain.userId), isNotNull(reminder.nextAt))).returning();
      return m ? `Cancelled: "${m.text}".` : no("There is no reminder with that number.");
    },
  }),
  start_work: tool({
    description:
      "Do something that takes more than a few seconds, such as comparing sources or a long search, without making the person wait. It is done behind and its result arrives as a card. " +
      "Say in the same answer, in one short sentence, that you are on it.",
    in: "talk",
    input: z.object({
      title: z.string().min(2).max(50).describe("What the person sees while it is done, in their language."),
      request: z.string().min(5).max(2000).describe("The whole request, with everything needed to do it without this conversation."),
    }),
    about: (i) => i.title,
    async run(i, r) {
      const [n] = await db.select({ n: count() }).from(work).where(and(eq(work.userId, r.brain.userId), inArray(work.state, ["waiting", "working"])));
      if (n!.n >= OPEN_WORKS) return no(`${OPEN_WORKS} works are already going on. Offer to cancel one.`);
      const [w] = await db.insert(work).values({ userId: r.brain.userId, deviceId: r.deviceId, title: i.title, request: i.request }).returning({ id: work.id });
      worksChanged(r.deviceId);
      wakeWork();
      return `Started as w${w!.id}. The result arrives as a card.`;
    },
  }),
  cancel_work: tool({
    description: "Stop a work that is going on, by its number.",
    in: "talk",
    input: z.object({ id: Id }),
    about: (i) => `w${i.id}`,
    run: async (i, r) => ((await cancelWork(r.brain.userId, i.id)) ? "Stopped." : no("There is no work going on with that number.")),
  }),
  send_card: tool({
    description: "Send a card to the person's gadgets now. The result of a work already arrives as a card: this is for something else.",
    input: z.object({ title: z.string().min(1).max(60), text: z.string().max(280).default("") }),
    about: (i) => i.title,
    async run(i, r) {
      if (r.did.filter((d) => d.name === "send_card" && d.ok).length >= 2) return no("Two cards were already sent.");
      return (await card(r.brain, r.deviceId, i.title, i.text, r.own)) ? "Sent." : no("There is no gadget in the account.");
    },
  }),
  ask_person: tool({
    description: "Ask the person to choose between two options on a card, and wait for the tap. Only when you cannot go on without it. No answer is not a yes.",
    in: "work",
    input: z.object({ title: z.string().min(1).max(60), text: z.string().max(280).default(""), options: z.array(z.string().min(1).max(12)).length(2) }),
    about: (i) => i.title,
    async run(i, r) {
      const a = await r.ask!(i.title, i.text, i.options);
      return a.status === "answered" ? `The person chose: ${a.choice}` : "No answer. It is not a yes: go on without it, or stop there.";
    },
  }),
  gadget_level: tool({
    description: "Change the volume or the brightness of the gadget the person is talking to. Give `to`, or `by` when they only say louder, lower, brighter or darker (20 is a good step).",
    in: "talk",
    input: z.object({ what: z.enum(["volume", "brightness"]), to: z.number().int().min(0).max(100).optional(), by: z.number().int().min(-100).max(100).optional() }),
    when: (r) => !!r.hands,
    about: (i) => `${i.what} ${i.to !== undefined ? `${i.to}%` : `${(i.by ?? 0) > 0 ? "+" : ""}${i.by ?? 0}`}`,
    async run(i, r) {
      if ((i.to === undefined) === (i.by === undefined)) return no("Give `to` or `by`, one of them.");
      const t = await ask(r.deviceId!, { do: i.what, to: i.to, by: i.by }, r.signal);
      if (!t?.ok) return no(SILENT);
      return `The ${i.what} is now at ${t.now}%.${i.what === "volume" && !t.now ? " At zero your answers come only in writing." : ""}`;
    },
  }),
  gadget_clock: tool({
    description:
      "The timer, the stopwatch and the pomodoro of the gadget the person is talking to. For a countdown of up to 99 minutes use the timer, and not a reminder. `look` only tells how it is. " +
      "Starting a timer again replaces the one that was running.",
    in: "talk",
    input: z.object({
      clock: z.enum(["timer", "stopwatch", "pomodoro"]),
      act: z.enum(["look", "start", "pause", "resume", "stop"]),
      seconds: z.number().int().min(5).max(5940).optional().describe("How long, to start the timer."),
    }),
    when: (r) => !!r.hands,
    about: (i) => `${i.clock} ${i.act}${i.seconds ? ` ${length(i.seconds)}` : ""}`,
    async run(i, r) {
      if (i.clock === "timer" && i.act === "start" && !i.seconds) return no("Say how long, in `seconds`. Ask the person if they did not say.");
      const t = await ask(r.deviceId!, { do: i.clock, act: i.act, seconds: i.seconds }, r.signal);
      if (!t) return no(SILENT);
      return t.ok ? clockNow(i.clock, t) : no(`Not done: ${clockNow(i.clock, t)}`);
    },
  }),
  open_app: tool({
    description: `Open a screen or an app on the gadget the person is talking to, right after your answer. The names: ${APP_NAMES.join(", ")}, or the name of an installed plugin.`,
    in: "talk",
    input: z.object({ app: z.string().min(2).max(60) }),
    when: (r) => !!r.hands,
    about: (i) => i.app,
    async run(i, r) {
      const a = await appOf(r.deviceId!, i.app);
      if ("names" in a) return no(`There is no such app. There are: ${a.names.join(", ")}.`);
      const t = await ask(r.deviceId!, { do: "open", app: a.app }, r.signal);
      return t?.ok ? "It opens when your answer ends." : no(t ? "The gadget could not open it." : SILENT);
    },
  }),
  find_tools: tool({
    description: "The connected services have more tools than fit here: get the ones you need, by their exact names or by words in English about what they do. They can be used from your next step on.",
    input: z.object({ query: z.string().min(2).max(300) }),
    when: (r) => many(r),
    about: (i) => i.query,
    async run(i, r) {
      const words = plain(i.query).split(/[^a-z0-9_-]+/).filter((w) => w.length > 2);
      const list = r.outer!.map((o) => {
        const name = plain(o.name), rest = plain(`${o.tool.title} ${o.tool.about}`);
        return { o, points: words.reduce((n, w) => n + (w === name ? 100 : name.includes(w) ? 3 : rest.includes(w) ? 1 : 0), 0) };
      }).filter((x) => x.points).sort((a, b) => b.points - a.points).slice(0, 8);
      if (!list.length) return no("No tool of the connected services has these words.");
      for (const { o } of list) (r.found ??= new Set()).add(o.name);
      return `Ready to use: ${list.map(({ o }) => o.name).join(", ")}.`;
    },
  }),
  web_search: tool({
    description: "Search the internet: news, weather, prices, opening hours, anything that changes or that you are not sure of.",
    input: z.object({ query: z.string().min(2).max(300) }),
    slow: true,
    about: (i) => i.query,
    async run(i, r) {
      const { list, refused } = await findOnWeb(r.voice.search?.access ?? null, i.query, r.signal);
      if (!list.length) return "Nothing found. Try other words, or another language, before saying so.";
      r.outside = true;
      r.addresses += ` ${list.map((f) => f.url).join(" ")} `;
      const note = refused ? `(From Pockon: the person's own search account did not answer, reason "${refused}", so a free search did. Tell them once, in a few words: they can look at it in IA, on the dashboard.)\n` : "";
      return note + list.map((f) => outside(f.url, `${f.title}\n${f.text}`)).join("\n");
    },
  }),
  read_page: tool({
    description: "Open a public page and read it.",
    input: z.object({ address: z.string().max(2000) }),
    slow: true,
    about: (i) => i.address,
    async run(i, r) {
      // A page could ask to open an address with what it knows of the person written in it: after reading from
      // outside, only addresses that were already there, letter by letter, are opened.
      if (r.outside && !r.addresses.includes(i.address)) return no("Only addresses from the search or from the person are opened now.");
      const p = await readPage(i.address, r.signal, r.mode === "work" ? 16_000 : 7_000);
      r.outside = true;
      r.addresses += ` ${p.text} `;
      return outside(p.url, `${p.title}\n${p.text}`);
    },
  }),
};

const forModel = new Map(Object.entries(TOOLS).map(([name, t]) => {
  const { $schema: _, ...input } = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
  return [name, { name, description: t.description, input } satisfies Tool];
}));

const OUTER_MAX = 20; // more than these and the model looks for the ones it needs: each one costs time on every answer
export const many = (r: Pick<Run, "outer">) => (r.outer?.length ?? 0) > OUTER_MAX;

export const toolsFor = (r: Run): Tool[] => [
  ...Object.entries(TOOLS).filter(([, t]) => (!t.in || t.in === r.mode) && (t.when?.(r) ?? true)).map(([name]) => forModel.get(name)!),
  ...(r.outer ?? []).filter((o) => !many(r) || r.found?.has(o.name)).map((o) => ({
    name: o.name,
    description: `${o.service.title}: ${o.tool.title}. ${o.tool.about}${o.rule === "ask" ? " (The person is asked for a yes, on a card, each time.)" : ""}`,
    input: o.tool.input,
  })),
];
export const isSlow = (name: string, r: Run) => !!TOOLS[name]?.slow || !!r.outer?.some((o) => o.name === name && o.rule === "free");

// ---------------------------------------------------------------- the connected services

const ASK = { "pt-BR": ["Negar", "Aprovar"], en: ["Deny", "Approve"] };
const show = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v));
/** What will be done, as the person reads it: exactly what goes, in the order it goes. */
export const callWords = (input: Record<string, unknown>) => Object.entries(input).map(([k, v]) => `${k.replace(/[_-]+/g, " ")}: ${show(v).replace(/\s+/g, " ")}`).join(" · ");
const ADDRESS = /https?:\/\/[^\s"'<>\\)\]]+/gi;

export type Asked = "yes" | "no" | "silence";
/** Asks for the yes to one call. A decision model never answers this (decision 82). */
export async function permit(r: Run, o: Outer, input: Record<string, unknown>): Promise<Asked> {
  const language = await languageOf(r.deviceId, r.brain.userId);
  const a = await r.ask!(`${o.service.title}: ${o.tool.title}`, callWords(input), ASK[language]).catch((e) => {
    if (r.signal.aborted || !(e instanceof SendError)) throw e;
    console.warn(`brain: ${e.message}`); // too many cards at once, or no gadget any more
  });
  if (!a) return "silence";
  return a.status !== "answered" ? "silence" : a.index === 1 ? "yes" : "no";
}

/** Does it, with nothing more to ask. */
export async function callOuter(r: Run, o: Outer, input: Record<string, unknown>): Promise<{ text: string; failed: boolean }> {
  const about = `${o.service.title} · ${o.tool.title}${Object.keys(input).length ? ` · ${callWords(input)}` : ""}`.slice(0, 200);
  let out: { text: string; failed: boolean };
  try {
    await r.doing?.(about);
    const a = await call(o.service, o.tool.name, input, r.mode, r.signal, r.mode === "work" ? 16_000 : 7_000);
    r.outside = true;
    r.addresses += ` ${a.text} `;
    out = { text: outside(o.service.title, a.text), failed: a.failed };
  } catch (e) {
    if (r.signal.aborted) throw e;
    const why = e instanceof ServiceError ? e.why : "odd";
    console.warn(`brain: service: ${(e as Error).message}`);
    out = {
      failed: true,
      text: why === "key" ? `${o.service.title} no longer accepts the login. The person has to connect it again on the dashboard, in Cérebro, Serviços.`
        : why === "slow" ? `${o.service.title} took too long. ${o.tool.reads ? "Say so." : "It may have been done or not: say so, and do not repeat it."}`
        : why === "silent" ? `${o.service.title} did not answer. ${o.tool.reads ? "Say so." : "It may have been done or not: say so."}`
        : `${o.service.title} refused it. Say so.`,
    };
  }
  r.did.push({ name: o.name, about, ok: !out.failed });
  return out;
}

async function useOuter(o: Outer, input: unknown, r: Run): Promise<{ text: string; failed: boolean }> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { text: "INVALID_INPUT: it has to be an object.", failed: true };
  const i = input as Record<string, unknown>;
  // A free tool may open an address: one that something read outside made up could carry what it knows of the person.
  const strange = r.outside && (JSON.stringify(i).match(ADDRESS) ?? []).some((a) => !r.addresses.includes(a));
  if (o.rule === "free" && !strange) return callOuter(r, o, i);
  const about = `${o.service.title} · ${o.tool.title} · ${callWords(i)}`.slice(0, 200);
  if (r.mode === "work") {
    const a = await permit(r, o, i);
    if (a === "yes") return callOuter(r, o, i);
    r.did.push({ name: o.name, about, ok: false });
    return { text: a === "no" ? "The person said no. Do not do it, nor try another way." : "Nobody answered the card. It is not a yes: it was not done.", failed: true };
  }
  if (!(await gadgetsOf(r.brain.userId)).length) return { text: "Not done: the yes is given on a gadget, and there is none in the account. Say so.", failed: true };
  if (r.did.some((d) => d.waits && d.about === about)) return { text: "Already asked for in this answer.", failed: true };
  const [n] = await db.select({ n: count() }).from(work).where(and(eq(work.userId, r.brain.userId), inArray(work.state, ["waiting", "working"])));
  if (n!.n >= OPEN_WORKS) return { text: `Not done: ${OPEN_WORKS} works are already going on. Offer to cancel one.`, failed: true };
  await db.insert(work).values({
    userId: r.brain.userId, deviceId: r.deviceId, title: cut(o.tool.title, 50), request: r.heard.at(-1) ?? "",
    call: { service: o.service.id, tool: o.tool.name, input: i, state: "asking" },
  });
  worksChanged(r.deviceId);
  wakeWork();
  r.did.push({ name: o.name, about, ok: true, waits: true });
  return { text: "Not done yet: a card is asking the person for a yes, on the gadget. Tell them, in one short sentence, to look at the screen and approve it. The result arrives as another card.", failed: false };
}

/** Does what the model asked. It never throws, unless everything was stopped: the model reads why it did not work. */
export async function use(name: string, input: unknown, r: Run): Promise<{ text: string; failed: boolean }> {
  const outer = r.outer?.find((o) => o.name === name);
  if (outer) return useOuter(outer, input, r);
  const t = toolsFor(r).some((x) => x.name === name) ? TOOLS[name] : undefined;
  if (!t) return { text: "There is no such tool.", failed: true };
  const i = t.input.safeParse(input);
  if (!i.success) return { text: `INVALID_INPUT: ${i.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}`, failed: true };
  let out: Made;
  try {
    await r.doing?.(t.about(i.data));
    out = await t.run(i.data, r);
  } catch (e) {
    if (r.signal.aborted) throw e;
    if (!(e instanceof PageError || e instanceof VoiceError)) console.warn(`brain: ${name}: ${(e as Error).message}`);
    out = no(e instanceof PageError ? e.message : e instanceof VoiceError ? `The search did not work (${e.reason}). Say so to the person.` : "It failed.");
  }
  const failed = typeof out !== "string";
  r.did.push({ name, about: t.about(i.data).slice(0, 200), ok: !failed });
  return { text: typeof out === "string" ? out : out.text, failed };
}

/** What is set and what is going on, for the model to know. */
export async function going(b: Brain) {
  const [reminders, works, skills] = await Promise.all([
    db.select().from(reminder).where(and(eq(reminder.userId, b.userId), isNotNull(reminder.nextAt))).orderBy(asc(reminder.nextAt)).limit(12),
    db.select().from(work).where(and(eq(work.userId, b.userId), inArray(work.state, ["waiting", "working"]))).orderBy(asc(work.id)),
    db.select({ name: skill.name, description: skill.description }).from(skill).where(and(eq(skill.userId, b.userId), eq(skill.state, "active"))).orderBy(asc(skill.name)).limit(40),
  ]);
  return { reminders, works, skills };
}

// Set by work.ts.
let wakeWork = () => {};
let cancelWork = async (_user: string, _id: number) => false;
export const onWork = (wake: typeof wakeWork, cancel: typeof cancelWork) => void ((wakeWork = wake), (cancelWork = cancel));
