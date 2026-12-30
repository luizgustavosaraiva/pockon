// The owner's brain: how they set it (docs/brain.md), and how it reaches them.
import { wordsIn } from "../i18n";
import { and, countDistinct, eq, gte, inArray } from "drizzle-orm";
import { db } from "../db";
import { brain, device, user, type Look, message } from "../db/schema";
import { type About, cancelAsk, forGadget, gadgetsOf, sendAsk, type AskResult, sendNotice, type Sender } from "../messages";
import { newer } from "../releases";
import { dayOf, HERE, hourOf, midnight, quietNow } from "./clock";

export type Brain = Omit<typeof brain.$inferSelect, "timeZone"> & { timeZone: string };

export async function brainOf(userId: string): Promise<Brain> {
  let [b] = await db.select().from(brain).where(eq(brain.userId, userId));
  if (!b) {
    await db.insert(brain).values({ userId }).onConflictDoNothing();
    [b] = await db.select().from(brain).where(eq(brain.userId, userId));
  }
  return { ...b!, timeZone: b!.timeZone ?? HERE };
}

export const languageOf = async (deviceId: string | null, userId: string) => {
  if (deviceId) {
    const [d] = await db.select({ language: device.language }).from(device).where(eq(device.id, deviceId));
    if (d) return wordsIn(d.language);
  }
  // A broadcast has a single body. Use the recipients' language when they agree.
  const targets = await db.selectDistinct({ language: device.language }).from(device).where(eq(device.ownerId, userId)).limit(2);
  if (targets.length === 1) return wordsIn(targets[0]!.language);
  const [owner] = await db.select({ language: user.language }).from(user).where(eq(user.id, userId));
  return owner?.language === "pt-BR" ? "pt-BR" : "en";
};

const OWN = "brain:own"; // its own idea: these are counted
const sender = (userId: string, gadgets: string[] | null, own = false): Sender => ({ userId, name: "Pockon", keyId: own ? OWN : "brain", scopes: ["notify", "ask"], gadgets });

/** Where a card goes: the gadget it was asked on; if it is off, the others that are on; if none is, it waits there. */
async function to(userId: string, deviceId: string | null): Promise<string[] | null> {
  const all = await gadgetsOf(userId);
  const asked = all.find((g) => g.id === deviceId);
  if (asked?.online) return [asked.id];
  const on = all.filter((g) => g.online).map((g) => g.id);
  return on.length ? on : asked ? [asked.id] : null;
}

/** Do all the gadgets a card goes to know the file cards? One that does not would keep its screen on until the answer. */
export async function knowFiles(userId: string, deviceId: string | null) {
  const ids = await to(userId, deviceId);
  const list = await db.select({ version: device.version }).from(device).where(ids ? inArray(device.id, ids) : eq(device.ownerId, userId));
  return list.every((d) => !!d.version && !newer(FILES_FROM, d.version));
}
const FILES_FROM = "0.3.23";

export const cut = (s: string, max: number) => {
  const t = forGadget(s).trim();
  if (t.length <= max) return t;
  const at = t.lastIndexOf(" ", max - 1);
  return `${t.slice(0, at > max / 2 ? at : max - 1).trimEnd()}…`;
};

/** Does a notice of its own sound now? It always arrives: only the sound is held back (decision 84). */
export async function sounds(b: Brain, now = new Date()): Promise<boolean> {
  if (quietNow(hourOf(now, b.timeZone), b.quietFrom, b.quietTo)) return false;
  const [n] = await db.select({ n: countDistinct(message.groupId) }).from(message)
    .where(and(eq(message.userId, b.userId), eq(message.keyId, OWN), eq(message.quiet, false), gte(message.createdAt, midnight(now, b.timeZone))));
  return n!.n < b.soundsPerDay;
}

/** A card. `own`: nobody asked for it, so its sound has a limit. `about`: the work whose result the gadget reads aloud if asked, or the recording whose minutes it opens. Without a gadget it is only in the dashboard. */
export async function card(b: Brain, deviceId: string | null, title: string, text: string, own: boolean, about: About = {}): Promise<boolean> {
  const gadgets = await to(b.userId, deviceId);
  if (!(await gadgetsOf(b.userId)).length) return false;
  await sendNotice(sender(b.userId, gadgets, own), { title: cut(title, 60) || "Pockon", text: cut(text, 280), from: "Pockon", quiet: own && !(await sounds(b)), ...about });
  return true;
}

/** Asks for the person's yes, or for a choice between two, and waits. Only the option tapped counts. */
export async function askPerson(b: Brain, deviceId: string | null, title: string, text: string, options: string[], signal: AbortSignal, sent?: (id: string) => Promise<void>, more: { seconds?: number; quiet?: boolean; own?: boolean; look?: Look } = {}): Promise<AskResult> {
  const whole = (await languageOf(deviceId, b.userId)) === "en" ? " (whole on the dashboard)" : " (inteiro no painel)";
  // A command is shown as far as the gadget can: 512 bytes.
  const max = more.look ? 440 : 280, link = more.look?.how === "file" || more.look?.how === "failed";
  if (forGadget(text).trim().length > max) text = cut(text, max - whole.length) + whole;
  const a = await sendAsk(sender(b.userId, await to(b.userId, deviceId), more.own), { title: cut(title, 60), text: cut(text, max), from: "Pockon", options: options.map((o) => cut(o, more.look?.how === "file" ? 24 : 12)), timeoutSec: more.seconds ?? 240, quiet: more.quiet, look: more.look && { how: more.look.how, code: cut(more.look.code.replace(/\s+/g, " "), link ? 99 : 80), note: more.look.note.split("\n").map((l) => cut(l, 48)).join("\n"), ...(more.look.sheet ? { sheet: true } : {}) } }, 240, signal, sent);
  if (signal.aborted) await cancelAsk(b.userId, a.id); // the work was stopped: the card leaves the gadget
  return a;
}

export const today = (b: Brain, now = new Date()) => dayOf(now, b.timeZone);
