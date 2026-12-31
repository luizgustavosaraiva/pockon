// The owner's own time: every hour the brain reads or says is in their time zone.
import type { Repeat } from "../db/schema";
import { type Language, localeOf } from "../i18n";

export const HERE = process.env.TZ || "America/Sao_Paulo";

export function zoneOk(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const local = (at: Date, zone: string) => Temporal.Instant.fromEpochMilliseconds(at.getTime()).toZonedDateTimeISO(zone);
const back = (z: Temporal.ZonedDateTime) => new Date(z.epochMilliseconds);

/** The owner's date, as 2026-12-23. */
export const dayOf = (at: Date, zone: string) => local(at, zone).toPlainDate().toString();
export const hourOf = (at: Date, zone: string) => local(at, zone).hour;
export const midnight = (at: Date, zone: string) => back(local(at, zone).startOfDay());

/** An hour the model wrote, as 2026-12-24T17:00, in the owner's time. Null when it is not one. */
export function atLocal(text: string, zone: string): Date | null {
  try {
    return back(Temporal.PlainDateTime.from(text.trim().replace(/(Z|[+-]\d\d:?\d\d)$/, "")).toZonedDateTime(zone));
  } catch {
    return null;
  }
}

export type Rule = { days?: number[] | null; times?: string[] | null };

/** When it repeats next, after `now`: at the same local hours, whatever happens to the clocks. */
export function nextTime(starts: Date, repeat: Repeat, now: Date, zone: string, { days, times }: Rule = {}): Date | null {
  if (repeat === "never") return null;
  const first = local(starts, zone), day0 = first.toPlainDate(), today = local(now, zone).toPlainDate();
  const hours = times?.length ? [...times].sort().map((t) => Temporal.PlainTime.from(t)) : [first.toPlainTime()];
  const falls = (d: Temporal.PlainDate) =>
    repeat === "daily" ? true
    : repeat === "weekdays" ? d.dayOfWeek < 6
    : repeat === "days" ? !!days?.includes(d.dayOfWeek % 7)
    : repeat === "weekly" ? d.dayOfWeek === day0.dayOfWeek
    // Counted from the first: one on the 31st comes back to the 31st after a short month.
    : day0.add({ months: (d.year - day0.year) * 12 + d.month - day0.month }).equals(d);
  let d = Temporal.PlainDate.compare(day0, today) > 0 ? day0 : today;
  for (let n = 0; n < 63; n++, d = d.add({ days: 1 })) {
    if (!falls(d)) continue;
    for (const plainTime of hours) {
      const at = d.toZonedDateTime({ timeZone: zone, plainTime }).epochMilliseconds;
      if (at > now.getTime() && at >= starts.getTime()) return new Date(at);
    }
  }
  return null;
}

const DAY_MIN = 24 * 60;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "Every two hours, from 8 to 18" as the times of a day. Without an end it goes round the clock. */
export function timesEvery(every: number, from: string, to?: string | null): string[] {
  const a = minutes(from), span = to ? (minutes(to) - a + DAY_MIN) % DAY_MIN : DAY_MIN - every;
  return Array.from({ length: Math.floor(span / every) + 1 }, (_, i) => clock(a + i * every)).sort();
}

type Words = {
  days: string[]; full: string[]; today: string; tomorrow: string; daily: string; weekdays: string; month: (n: number) => string;
  at: string; and: string; to: string; every: (s: string, a: string, b: string) => string; round: (s: string) => string; many: (n: number) => string;
};
const hours = (s: string) => (s === "1 h" ? "heures" : s);
const WORDS: Record<Language, Words> = {
  "pt-BR": { days: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"], full: ["Todo domingo", "Toda segunda", "Toda terça", "Toda quarta", "Toda quinta", "Toda sexta", "Todo sábado"], today: "Hoje", tomorrow: "Amanhã", daily: "Todo dia", weekdays: "Seg a sex", month: (n: number) => `Todo dia ${n}`, at: ", às ", and: " e ", to: " a ", every: (s: string, a: string, b: string) => `, a cada ${s}, ${a} às ${b}`, round: (s: string) => `, a cada ${s}`, many: (n: number) => `, ${n} vezes` },
  en: { days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], full: ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"], today: "Today", tomorrow: "Tomorrow", daily: "Every day", weekdays: "Mon to Fri", month: (n: number) => `Day ${n} of each month`, at: ", ", and: " and ", to: " to ", every: (s: string, a: string, b: string) => `, every ${s}, ${a} to ${b}`, round: (s: string) => `, every ${s}`, many: (n: number) => `, ${n} times` },
  fr: { days: ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"], full: ["Chaque dimanche", "Chaque lundi", "Chaque mardi", "Chaque mercredi", "Chaque jeudi", "Chaque vendredi", "Chaque samedi"], today: "Aujourd'hui", tomorrow: "Demain", daily: "Tous les jours", weekdays: "Lun à ven", month: (n: number) => `Le ${n === 1 ? "1er" : n} de chaque mois`, at: ", à ", and: " et ", to: " à ", every: (s: string, a: string, b: string) => `, toutes les ${hours(s)}, de ${a} à ${b}`, round: (s: string) => `, toutes les ${hours(s)}`, many: (n: number) => `, ${n} fois` },
};
const joined = (list: string[], and: string) => (list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + and + list.at(-1));

/** A day and hour near now, in a few words: "Hoje, às 18:00". */
export function dayWords(at: Date, zone: string, language: Language, now = new Date()): string {
  const w = WORDS[language], d = local(at, zone), n = local(now, zone).toPlainDate().until(d.toPlainDate()).days;
  const date = language === "en" ? `${d.month}/${d.day}` : `${String(d.day).padStart(2, "0")}/${String(d.month).padStart(2, "0")}`;
  return `${n === 0 ? w.today : n === 1 ? w.tomorrow : `${w.days[d.dayOfWeek % 7]![0]!.toUpperCase()}${w.days[d.dayOfWeek % 7]!.slice(1)}, ${date}`}${w.at}${d.toPlainTime().toString({ smallestUnit: "minute" })}`;
}

/** When it happens, as a person says it: "Seg a sex, às 08:00". */
export function ruleWords(m: { repeat: Repeat; startsAt: Date; nextAt: Date | null } & Rule, zone: string, language: Language, now = new Date()): string {
  if (m.repeat === "never") return dayWords(m.nextAt ?? m.startsAt, zone, language, now);
  const w = WORDS[language], first = local(m.startsAt, zone);
  const chosen = [...(m.days ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // the week starts on Monday
  const monday = (d: number) => (d + 6) % 7, row = chosen.length > 2 && monday(chosen.at(-1)!) - monday(chosen[0]!) === chosen.length - 1;
  const some = row ? `${w.days[chosen[0]!]}${w.to}${w.days[chosen.at(-1)!]}` : joined(chosen.map((d) => w.days[d]!), w.and);
  const which = m.repeat === "daily" ? w.daily : m.repeat === "weekdays" ? w.weekdays
    : m.repeat === "monthly" ? w.month(first.day)
    : m.repeat === "weekly" || chosen.length === 1 ? w.full[m.repeat === "weekly" ? first.dayOfWeek % 7 : chosen[0]!]!
    : some[0]!.toUpperCase() + some.slice(1);
  const times = m.times?.length ? [...m.times].sort() : [first.toPlainTime().toString({ smallestUnit: "minute" })];
  if (times.length < 3) return which + w.at + joined(times, w.and);
  const gap = minutes(times[1]!) - minutes(times[0]!), even = times.every((t, i) => !i || minutes(t) - minutes(times[i - 1]!) === gap);
  if (!even) return which + (times.length === 3 ? `${w.at}${joined(times, w.and)}` : w.many(times.length));
  const s = gap % 60 ? `${gap} min` : `${gap / 60} h`;
  return which + (minutes(times.at(-1)!) + gap >= DAY_MIN + minutes(times[0]!) ? w.round(s) : w.every(s, times[0]!, times.at(-1)!));
}

/** Is it an hour when nothing of its own sounds? From 22 to 8 goes over midnight. */
export const quietNow = (hour: number, from: number, to: number) => (from === to ? false : from < to ? hour >= from && hour < to : hour >= from || hour < to);

export const shown = (at: Date, zone: string, language = "en") =>
  at.toLocaleString(localeOf(language), { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
/** For the model: the date it can write back. */
export const plainTime = (at: Date, zone: string) => local(at, zone).toPlainDateTime().toString({ smallestUnit: "minute" });
