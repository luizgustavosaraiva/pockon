// What this Pockon already brings (docs/voice.md, Included for everyone): whoever runs the server gives the keys, and who uses it
// types none. It is all in the server's settings, so another provider is another setting: the dashboard shows what the
// one of now has, and no screen or code knows which it is.
import { and, eq, sql } from "drizzle-orm";
import { DECIDE, DECIDE_PROVIDERS } from "../brain/decide";
import { SEARCH_PROVIDERS } from "../brain/web";
import { db } from "../db";
import { voiceUsed } from "../db/schema";
import { given } from "../env";
import { type Access, type Part, trim } from "./ask";
import { DEFAULTS, type Provider, PROVIDERS, SPEAKERS } from "./providers";

export const INCLUDES = ["hear", "speak", "decide", "search"] as const;
export type Includes = (typeof INCLUDES)[number];
export type Included = { access: Access; model: string; voice: string };
/** `hours`: of voice for each account in a month; 0 is no limit. */
export type Includeds = Partial<Record<Includes, Included>> & { hours: number };

// These need no key: this server's own transcription, and the public searches.
const FREE: Partial<Record<Includes, string>> = { hear: "local", search: "public" };
const WHO: Record<Includes, readonly string[]> = { hear: [...PROVIDERS, "local"], speak: SPEAKERS, decide: DECIDE_PROVIDERS.filter((id) => !("account" in DECIDE[id])), search: [...SEARCH_PROVIDERS, "public"] };

/** Read from the settings at the start. What is wrong stops it there, with a sentence, and not at somebody's first talk. */
export function includedFrom(get: (name: string) => string | undefined): Includeds {
  const of = (part: Includes, what = "") => get(`INCLUDED_${part.toUpperCase()}${what}`)?.trim() || undefined;
  const hours = Number(of("speak", "_HOURS") ?? 0);
  if (!(hours >= 0 && hours < 1000)) throw new Error("INCLUDED_SPEAK_HOURS has to be a number of hours, as in 5");
  const out: Includeds = { hours };
  for (const part of INCLUDES) {
    const provider = of(part), NAME = `INCLUDED_${part.toUpperCase()}`;
    if (!provider) continue;
    if (!WHO[part].includes(provider)) throw new Error(`${NAME} is "${provider}", and may be: ${WHO[part].join(", ")}`);
    const free = FREE[part] === provider, own = provider === "custom";
    // One key for the two when the same provider hears and speaks.
    const twin = part === "hear" ? "speak" : part === "speak" ? "hear" : null, same = twin && of(twin) === provider ? twin : null;
    const key = of(part, "_KEY") ?? (same && of(same, "_KEY")) ?? null, url = of(part, "_URL") ?? (same && of(same, "_URL")) ?? null;
    if (!free && !own && !key) throw new Error(`${NAME}_KEY is missing: ${provider} asks for a key`);
    if (own && !(url && URL.canParse(url))) throw new Error(`${NAME}_URL has to be the server's address`);
    const usual = part === "hear" || part === "speak" ? DEFAULTS[provider as Provider]?.[part] : part === "decide" ? { model: DECIDE[provider as keyof typeof DECIDE].model } : undefined;
    const model = of(part, "_MODEL") ?? (provider === "local" ? "tinyasr" : (usual?.model ?? "")), voice = of(part, "_VOICE") ?? (usual && "voice" in usual ? (usual.voice ?? "") : "");
    if (part !== "search" && !model) throw new Error(`${NAME}_MODEL is missing: ${provider} has no usual one`);
    if (part === "speak" && !voice) throw new Error(`${NAME}_VOICE is missing: ${provider} has no usual one`);
    out[part] = { access: { provider, key: free ? null : key, baseUrl: own ? trim(url!) : null, included: true }, model, voice };
  }
  return out;
}

/** What this server brings. Only the tests change it. */
export const included = includedFrom(given);
export const includes = (part: Part | string): Included | undefined => (INCLUDES as readonly string[]).includes(part) ? included[part as Includes] : undefined;

const month = () => new Date().toISOString().slice(0, 7); // it starts again on the 1st, at midnight UTC

/** How much of this month's voice is gone, from 0 to 100; null where there is no limit. */
export async function voiceGone(userId: string): Promise<number | null> {
  if (!included.speak || !included.hours) return null;
  const [u] = await db.select({ ms: voiceUsed.ms }).from(voiceUsed).where(and(eq(voiceUsed.userId, userId), eq(voiceUsed.month, month())));
  return Math.min(100, Math.floor(((u?.ms ?? 0) / (included.hours * 3_600_000)) * 100));
}

/** Counted even with no limit set: whoever runs the server wants to know before choosing one. */
export async function countVoice(userId: string, ms: number) {
  await db.insert(voiceUsed).values({ userId, month: month(), ms })
    .onConflictDoUpdate({ target: [voiceUsed.userId, voiceUsed.month], set: { ms: sql`${voiceUsed.ms} + ${ms}` } });
}
