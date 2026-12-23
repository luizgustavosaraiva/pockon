// The owner's own time: every hour the brain reads or says is in their time zone.
import type { Repeat } from "../db/schema";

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

/** When it repeats next, after `now`: at the same local hour, whatever happens to the clocks. */
export function nextTime(starts: Date, repeat: Repeat, now: Date, zone: string): Date | null {
  if (repeat === "never") return null;
  const first = local(starts, zone), today = local(now, zone);
  if (repeat === "monthly") {
    // Counted from the first: one on the 31st comes back to the 31st after a short month.
    let n = Math.max(0, (today.year - first.year) * 12 + today.month - first.month);
    for (; ; n++) {
      const at = first.add({ months: n });
      if (at.epochMilliseconds > now.getTime() && at.epochMilliseconds > starts.getTime()) return back(at);
    }
  }
  const step = repeat === "weekly" ? 7 : 1;
  const days = Math.max(0, first.toPlainDate().until(today.toPlainDate()).days);
  for (let n = Math.floor(days / step); ; n++) {
    const at = first.add({ days: n * step });
    if (at.epochMilliseconds <= now.getTime() || at.epochMilliseconds <= starts.getTime()) continue;
    if (repeat === "weekdays" && at.dayOfWeek > 5) continue;
    return back(at);
  }
}

/** Is it an hour when nothing of its own sounds? From 22 to 8 goes over midnight. */
export const quietNow = (hour: number, from: number, to: number) => (from === to ? false : from < to ? hour >= from && hour < to : hour >= from || hour < to);

export const shown = (at: Date, zone: string, language = "en") =>
  at.toLocaleString(language === "en" ? "en-US" : "pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone });
/** For the model: the date it can write back. */
export const plainTime = (at: Date, zone: string) => local(at, zone).toPlainDateTime().toString({ smallestUnit: "minute" });
