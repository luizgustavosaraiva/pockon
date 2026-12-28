// "Meu dia" on the gadget (docs/brain.md, "On the gadget"): the agenda, the lists and the notes, as its small screen shows
// them, the same on every gadget of the account. The gadget's status only says which version it has (`tag`); what changed is
// asked for apart (POST /api/device/day), and what the person taps there comes back with the next status.
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { message, reminder, work } from "../db/schema";
import { forGadget } from "../messages";
import { dayOf, dayWords, type Language, plainTime, ruleWords } from "./clock";
import { going } from "./tools";
import * as notes from "./notes";
import * as routines from "./routines";
import { type Brain, brainOf, card, cut, languageOf } from "./state";

const AGENDA_MAX = 12, LISTS_MAX = 8, ITEMS_MAX = 24, NOTES_MAX = 10;
const BYTES_MAX = 14_000; // the gadget reads up to 16 KB

const SAY = {
  "pt-BR": { next: "Próximo: ", paused: "Pausada", none: "Nada marcado", noLists: "Nenhuma ainda", noNotes: "Nenhuma ainda", last: "Última: ", done: "Tudo feito" },
  en: { next: "Next: ", paused: "Paused", none: "Nothing set", noLists: "None yet", noNotes: "None yet", last: "Last: ", done: "All done" },
};

async function view(b: Brain, language: Language, now = new Date()) {
  const [{ reminders }, lists, all] = await Promise.all([going(b), notes.listsOf(b.userId, LISTS_MAX), notes.notesOf(b.userId)]);
  const w = SAY[language], today = dayOf(now, b.timeZone);
  const sorted = [...reminders].sort((x, y) => (x.nextAt?.getTime() ?? Infinity) - (y.nextAt?.getTime() ?? Infinity));
  const first = sorted.find((m) => m.nextAt);
  const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
  const out = {
    agenda: sorted.slice(0, AGENDA_MAX).map((m) => ({
      id: m.id, name: cut(m.title ?? m.text, 60), when: forGadget(ruleWords(m, b.timeZone, language, now)), act: m.act,
      ...(m.paused ? { paused: true } : {}), ...(m.newsOnly ? { news: true } : {}), ...(m.nextAt && dayOf(m.nextAt, b.timeZone) === today ? { today: true } : {}),
    })),
    lists: lists.map((l) => ({ id: l.id, name: cut(l.name, 30), items: l.items.slice(0, ITEMS_MAX).map((i) => ({ id: i.id, text: cut(i.text, 50), ...(i.done ? { done: true } : {}) })) })),
    notes: all.slice(0, NOTES_MAX).map((n) => ({ id: n.id, text: cut(n.text, 400), when: forGadget(dayWords(n.createdAt, b.timeZone, language, now)) })),
  };
  // What does not fit leaves from the end of the longest: the dashboard has it all.
  const size = () => new TextEncoder().encode(JSON.stringify(out)).length;
  while (size() > BYTES_MAX) {
    const long = out.lists.toSorted((x, y) => y.items.length - x.items.length)[0];
    if (out.notes.length > 4) out.notes.pop();
    else if (long && long.items.length > 6) long.items.pop();
    else if (out.notes.length) out.notes.pop();
    else break;
  }
  const agenda = first ? w.next + lower(dayWords(first.nextAt!, b.timeZone, language, now)) : reminders.length ? w.paused : w.none;
  return {
    counts: [reminders.length, lists.length, all.length],
    lines: [agenda, lists.map((l) => cut(l.name, 20)).slice(0, 3).join(", ") || w.noLists, all[0] ? w.last + lower(dayWords(all[0].createdAt, b.timeZone, language, now)).split(",")[0] : w.noNotes].map(forGadget),
    ...out,
  };
}

/** What the gadget shows, and the tag that changes with any of it. */
export async function dayFor(userId: string, language: string) {
  const v = await view(await brainOf(userId), language === "en" ? "en" : "pt-BR");
  return { tag: Bun.hash(JSON.stringify(v)).toString(36).slice(0, 14), ...v };
}

export const DayStatus = z.object({
  tag: z.string().max(16),
  // One thing the person did there: `n` is new each time, so one that is sent again is done only once.
  did: z.object({ n: z.string().min(1).max(24), do: z.enum(["pause", "resume", "run", "tick", "untick", "erase", "watch"]), id: z.union([z.number().int(), z.string().max(64)]) }).optional(),
});
type Did = NonNullable<z.infer<typeof DayStatus>["did"]>;
const last = new Map<string, string>(); // of each gadget

const FAILED = {
  "pt-BR": { title: "Não foi feito", gone: "Isso não está mais na sua conta.", past: "A hora dele já passou. Peça outra hora ao Assistente.", going: "Já está rodando agora.", many: "Já há rotinas demais. Apague uma antes, no painel." },
  en: { title: "It was not done", gone: "That is no longer in your account.", past: "Its time went by. Ask the Assistant for another.", going: "It is already running.", many: "There are too many routines. Delete one first, on the dashboard." },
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
  } else if (d.do === "tick" || d.do === "untick") await notes.tick(userId, [id], d.do === "tick");
  else if (d.do === "erase") await notes.changeNote(userId, id, { gone: true });
  else wrong = await watch(b, deviceId, String(d.id), language) ? null : f.many;
  if (wrong) await card(b, deviceId, f.title, wrong, false);
}

const WATCH = {
  "pt-BR": (t: string) => `Procure de novo e veja se mudou: ${t}`,
  en: (t: string) => `Look again and see if it changed: ${t}`,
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
