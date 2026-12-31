// "Meu dia" on the gadget (docs/brain.md, "On the gadget"): the agenda, the lists and the notes, as its small screen shows
// them, the same on every gadget of the account. The gadget's status only says which version it has (`tag`); what changed is
// asked for apart (POST /api/device/day), and what the person taps there comes back with the next status.
import { type Language, wordsIn } from "../i18n";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { message, reminder, work } from "../db/schema";
import { drawnIn, forGadget } from "../messages";
import { dayOf, dayWords, plainTime, ruleWords } from "./clock";
import { going } from "./tools";
import * as notes from "./notes";
import * as routines from "./routines";
import { eraseTurns } from "./memory";
import { PAIRS, pairsOf } from "./think";
import { type Brain, brainOf, card, cut, languageOf } from "./state";

const AGENDA_MAX = 12, LISTS_MAX = 8, ITEMS_MAX = 24, NOTES_MAX = 10;
const BYTES_MAX = 14_000; // the gadget reads up to 16 KB
const BYTES_SAID = 21_000; // and one that shows the last talks (firmware 0.3.25), up to 24 KB

const SAY = {
  "pt-BR": { next: "Próximo ", paused: "Pausada", none: "Nada marcado", noLists: "Nenhuma ainda", noNotes: "Nenhuma ainda", last: "Última: ", done: "Tudo feito" },
  en: { next: "Next, ", paused: "Paused", none: "Nothing set", noLists: "None yet", noNotes: "None yet", last: "Last: ", done: "All done" },
  fr: { next: "Prochain ", paused: "En pause", none: "Rien de prévu", noLists: "Aucune liste", noNotes: "Aucune note", last: "Dernière : ", done: "Tout est fait" },
};

async function view(b: Brain, language: Language, talks: boolean, now = new Date()) {
  const [pairs, reminders, lists, all] = await Promise.all([talks ? pairsOf(b.userId, PAIRS) : [], db.select().from(reminder).where(routines.alive(b.userId)), notes.listsOf(b.userId, LISTS_MAX), notes.notesOf(b.userId)]);
  const w = SAY[language], today = dayOf(now, b.timeZone);
  const sorted = [...reminders].sort((x, y) => (x.nextAt?.getTime() ?? Infinity) - (y.nextAt?.getTime() ?? Infinity));
  const first = sorted.find((m) => m.nextAt);
  const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
  const out = {
    agenda: sorted.slice(0, AGENDA_MAX).map((m) => ({
      id: m.id, name: forGadget(cut(m.title ?? m.text, 48)), when: forGadget(ruleWords(m, b.timeZone, language, now)), act: m.act,
      ...(m.paused ? { paused: true } : {}), ...(m.newsOnly ? { news: true } : {}), ...(m.nextAt && dayOf(m.nextAt, b.timeZone) === today ? { today: true } : {}),
    })),
    lists: lists.map((l) => ({ id: l.id, name: forGadget(cut(l.name, 30)), items: l.items.slice(0, ITEMS_MAX).sort((x, y) => x.id - y.id).map((i) => ({ id: i.id, text: forGadget(cut(i.text, 50)), ...(i.done ? { done: true } : {}) })) })),
    notes: all.slice(0, NOTES_MAX).map((n) => ({ id: n.id, text: forGadget(cut(n.text, 400)), when: forGadget(dayWords(n.createdAt, b.timeZone, language, now)) })),
    said: pairs.map((p) => ({ id: p.id, when: forGadget(dayWords(p.at, b.timeZone, language, now)), asked: forGadget(cut(p.asked, 100)), answer: forGadget(cut(p.answer, 300)) })),
  };
  // What does not fit leaves from the end of the longest: the dashboard has it all.
  const size = () => new TextEncoder().encode(JSON.stringify(out)).length;
  while (size() > (talks ? BYTES_SAID : BYTES_MAX)) { // as JSON, which is longer than what goes
    const long = out.lists.toSorted((x, y) => y.items.length - x.items.length)[0];
    if (out.notes.length > 4) out.notes.pop();
    else if (long && long.items.length > 6) long.items.pop();
    else if (out.notes.length) out.notes.pop();
    else break;
  }
  // Short, for a row: "Próximo às 18:00", or the day alone.
  const next = first && dayWords(first.nextAt!, b.timeZone, language, now);
  const agenda = next ? (dayOf(first!.nextAt!, b.timeZone) === today ? w.next + next.slice(next.indexOf(", ") + 2) : next) : reminders.length ? w.paused : w.none;
  return {
    counts: [reminders.length, lists.length, all.length],
    lines: [agenda, lists.map((l) => cut(l.name, 20)).slice(0, 3).join(", ") || w.noLists, all[0] ? w.last + lower(dayWords(all[0].createdAt, b.timeZone, language, now)).split(",")[0] : w.noNotes].map(forGadget),
    ...out,
  };
}

/** What the gadget shows, and the tag that changes with any of it. */
export async function dayFor(userId: string, language: string, talks = false) {
  const v = drawnIn(language, await view(await brainOf(userId), wordsIn(language), talks));
  return { tag: Bun.hash(JSON.stringify(v)).toString(36).slice(0, 14), ...v };
}

/** The same, a line for each thing and a tab between its parts: the gadget reads it where it is, with no memory of its own.
 * S: a row of "Meu dia" (how many, what it says). A: a reminder (act, paused, news only, today). L and I: a list, and each
 * of its items. N: a note. C: something said, and its
 * answer, only for a gadget that asks for them. A dot at the end, so one cut on the way is seen. */
export function wire(v: Awaited<ReturnType<typeof dayFor>>): string {
  const line = (...x: (string | number)[]) => x.map((s) => String(s).replace(/\s+/g, " ")).join("\t");
  const flags = (o: object, of: Record<string, string>) => Object.entries(of).filter(([k]) => (o as Record<string, unknown>)[k]).map(([, l]) => l).join("");
  return [
    line("T", v.tag),
    ...v.lines.map((l, i) => line("S", v.counts[i]!, l)),
    ...v.agenda.map((a) => line("A", a.id, flags(a, { act: "a", paused: "p", news: "n", today: "t" }), a.name, a.when)),
    ...v.lists.flatMap((l) => [line("L", l.id, l.name), ...l.items.map((i) => line("I", i.id, "done" in i ? "x" : "", i.text))]),
    ...v.notes.map((n) => line("N", n.id, n.when, n.text)),
    ...v.said.map((p) => line("C", p.id, p.when, p.asked, p.answer)),
    ".",
  ].join("\n");
}

export const DayStatus = z.object({
  tag: z.string().max(16),
  said: z.boolean().optional(), // it shows the last talks too
  // One thing the person did there: `n` is new each time, so one that is sent again is done only once.
  did: z.object({ n: z.string().min(1).max(24), do: z.enum(["pause", "resume", "run", "cancel", "tick", "untick", "erase", "watch", "forget"]), id: z.union([z.number().int(), z.string().max(64)]) }).optional(),
});
type Did = NonNullable<z.infer<typeof DayStatus>["did"]>;
const last = new Map<string, string>(); // of each gadget

const FAILED = {
  "pt-BR": { title: "Não foi feito", gone: "Isso não está mais na sua conta.", past: "A hora dele já passou. Peça outra hora ao Assistente.", going: "Já está rodando agora.", many: "Já há rotinas demais. Apague uma antes, no painel." },
  en: { title: "It was not done", gone: "That is no longer in your account.", past: "Its time went by. Ask the Assistant for another.", going: "It is already running.", many: "There are too many routines. Delete one first, on the dashboard." },
  fr: { title: "Ce n'est pas fait", gone: "Ce n'est plus dans votre compte.", past: "L'heure est passée. Demandez-en une autre à l'Assistant.", going: "C'est déjà en cours.", many: "Il y a trop de routines. Supprimez-en une d'abord, dans le dashboard." },
};
/** Does it. What did not work comes as a card: the gadget had already said that it would. */
export async function didOnDay(userId: string, deviceId: string, d: Did): Promise<void> {
  if (last.get(deviceId) === d.n) return;
  last.set(deviceId, d.n);
  const b = await brainOf(userId), language = await languageOf(deviceId, userId), f = FAILED[language], id = Number(d.id) || 0;
  let wrong: string | null = null;
  if (d.do === "pause") wrong = (await routines.pause(userId, id)) ? null : f.gone;
  else if (d.do === "resume") {
    const m = await routines.resume(b, id);
    wrong = m === "past" ? f.past : m ? null : f.gone;
  } else if (d.do === "run") {
    const m = await routines.runNow(b, id);
    wrong = m === "going" ? f.going : m ? null : f.gone;
  } else if (d.do === "cancel") await routines.cancel(userId, id);
  else if (d.do === "tick" || d.do === "untick") await notes.tick(userId, [id], d.do === "tick");
  else if (d.do === "forget") await eraseTurns(userId, [id]);
  else if (d.do === "erase") await notes.changeNote(userId, id, { gone: true });
  else wrong = await watch(b, deviceId, String(d.id), language) ? null : f.many;
  if (wrong) await card(b, deviceId, f.title, wrong, false);
}

const WATCH = {
  "pt-BR": (t: string) => `Procure de novo e veja se mudou: ${t}`,
  en: (t: string) => `Look again and see if it changed: ${t}`,
  fr: (t: string) => `Cherche à nouveau et vois si cela a changé : ${t}`,
};
/** "Me avise" on an answer: the same question every day at this hour, and a word only when the answer is another. */
async function watch(b: Brain, deviceId: string, messageId: string, language: Language): Promise<boolean> {
  const [m] = await db.select({ w: work }).from(message).innerJoin(work, eq(work.id, message.workId)).where(and(eq(message.id, messageId), eq(message.deviceId, deviceId), eq(message.userId, b.userId)));
  if (!m) return false;
  const text = cut(WATCH[language](m.w.request), 500), now = new Date();
  const have = (await going(b)).reminders.find((x) => x.newsOnly && x.text === text);
  if (have) return true;
  const at = plainTime(now, b.timeZone), p = routines.plan({ at, repeat: "daily" }, b.timeZone, now);
  if (typeof p === "string") return false;
  const made = await routines.add(b, deviceId, { title: cut(m.w.title, 40), text, act: true, newsOnly: true }, p);
  if (made) await db.update(reminder).set({ lastTold: (m.w.result ?? "").slice(0, 2000), lastAt: now }).where(eq(reminder.id, made.id));
  return !!made;
}
