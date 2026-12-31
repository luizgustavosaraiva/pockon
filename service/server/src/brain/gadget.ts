// The brain on the gadget itself (docs/brain.md, "On the gadget"): what it asks the gadget to do, and the works that show
// on its screen. Both go in the answers to the gadget's status (devices.ts).
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { device, type ToolUse, work } from "../db/schema";
import { forGadget } from "../messages";

export type Clock = "timer" | "stopwatch" | "pomodoro";
export type Order =
  | { do: "volume" | "brightness"; to?: number; by?: number }
  | { do: Clock; act: "look" | "start" | "pause" | "resume" | "stop"; seconds?: number }
  | { do: "open"; app: string };
/** What the gadget says after doing it. `now`: the level it is at, or the seconds on the clock. */
export type Told = { ok: boolean; now?: number; state?: "idle" | "running" | "paused" };

const ANSWER_MS = 6000;
// One at a time for each gadget. It stays here until the gadget says that it did it, so an answer lost on the way is
// sent again, and the gadget knows by the id that it did that one already.
const waiting = new Map<string, { id: string; order: Order; told: (t: Told | null) => void }>();
let wake: (deviceId: string) => void = () => {};
export const onGadgetNews = (f: typeof wake) => void (wake = f);

/** Asks the gadget, and waits for it to say what happened. Null: it did not answer, so nobody knows. */
export function ask(deviceId: string, order: Order, signal: AbortSignal): Promise<Told | null> {
  return new Promise((done) => {
    waiting.get(deviceId)?.told(null);
    const end = (t: Told | null) => {
      clearTimeout(timer), signal.removeEventListener("abort", left);
      if (waiting.get(deviceId) === mine) waiting.delete(deviceId);
      done(t);
    };
    const left = () => end(null);
    const mine = { id: crypto.randomUUID(), order, told: end };
    const timer = setTimeout(left, ANSWER_MS);
    signal.addEventListener("abort", left);
    waiting.set(deviceId, mine);
    wake(deviceId);
  });
}
export function orderFor(deviceId: string) {
  const w = waiting.get(deviceId);
  return w && { id: w.id, ...w.order };
}
export function orderTold(deviceId: string, id: string, t: Told) {
  const w = waiting.get(deviceId);
  if (w?.id === id) w.told(t);
}

// ---------------------------------------------------------------- the works on its screen

const cut = (s: string, max: number) => {
  const t = forGadget(s.replace(/\s+/g, " "));
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
/** The last two things a work did, in a person's words, once each. */
const stepsDone = (did: ToolUse[]) => [...new Set(did.filter((d) => d.ok && !d.waits && d.step).map((d) => cut(d.step!, 34)))].slice(-2);
/** What was asked on this gadget and still goes on. `tag` changes with any of it: the gadget says which one it has. */
export async function worksFor(deviceId: string) {
  const rows = await db.select({ id: work.id, title: work.title, doing: work.doing, tools: work.tools }).from(work)
    .where(and(eq(work.deviceId, deviceId), eq(work.hidden, false), inArray(work.state, ["waiting", "working"]))).orderBy(asc(work.id)).limit(3);
  const list = rows.map((w) => ({ id: w.id, title: cut(w.title, 50), doing: cut(w.doing, 60), steps: stepsDone(w.tools) }));
  return { tag: list.length ? Bun.hash(JSON.stringify(list)).toString(36) : "", list };
}
export const worksChanged = (deviceId: string | null) => void (deviceId && wake(deviceId));
/** Something that shows on all the gadgets of the account: its agenda, its notes and lists (day.ts). */
export async function accountChanged(userId: string) {
  for (const d of await db.select({ id: device.id }).from(device).where(eq(device.ownerId, userId))) wake(d.id);
}

// ---------------------------------------------------------------- its apps

const APPS: Record<string, string[]> = {
  home: ["inicio", "relogio", "clock", "accueil", "horloge"], apps: ["aplicativos", "applis", "applications"], timer: ["temporizador", "minuteur"], stopwatch: ["cronometro", "chrono", "chronometre"], pomodoro: ["foco"],
  recorder: ["gravador", "gravar", "gravacao", "record", "dictaphone", "enregistreur"], notices: ["avisos", "notifications"], settings: ["ajustes", "configuracoes", "reglages"], wifi: ["wi-fi"], brightness: ["brilho", "luminosite"], volume: ["som", "son"],
  language: ["idioma", "langue"], plugins: ["extensoes"], memory: ["memoria", "memoire"], update: ["atualizar", "atualizacao", "mise a jour"], cloud: ["painel", "dashboard", "panneau"], about: ["sobre", "a propos"],
};
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const APP_NAMES = Object.keys(APPS);

/** The app by one of its names, the plugins that are on included; or the names there are. */
export async function appOf(deviceId: string, name: string): Promise<{ app: string } | { names: string[] }> {
  const n = plain(name);
  const own = Object.entries(APPS).find(([id, also]) => id === n || also.includes(n));
  if (own) return { app: own[0] };
  const [d] = await db.select({ plugins: device.plugins }).from(device).where(eq(device.id, deviceId));
  const on = (d?.plugins?.list ?? []).filter((p) => p.state === "on");
  const found = on.find((p) => p.id === n || plain(p.name ?? "") === n);
  return found ? { app: found.id } : { names: [...APP_NAMES, ...on.map((p) => p.name ?? p.id)] };
}
