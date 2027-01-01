// The voice already made (docs/voice.md, Hearing it again): each whole sentence stays for a week as the gadget got it, so
// hearing an answer again asks nobody for it. Its words are not here, only a digest of them.
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { voiceKept } from "../db/schema";
import { VoiceError } from "./ask";
import { decode, FRAME_MS, opusOut, packetReader, wav } from "./audio";
import { unfelt } from "./feeling";
import { countVoice } from "./included";
import { speak } from "./providers";
import type { Ready } from "./settings";

export const KEPT = { days: 7, bytes: 50 << 20 }; // of each account: about five hours. Only the tests change them.

const since = () => new Date(Date.now() - KEPT.days * 86_400_000);
const digest = (who: Ready, language: string, text: string) =>
  new Bun.CryptoHasher("sha256").update(JSON.stringify([who.access.provider, who.access.baseUrl ?? "", who.model, who.voice, language, text.replace(/\s+/g, " ").trim()])).digest("hex");
// Keeping is a saving, not a need: without it the voice is made, as always.
const quietly = <T>(what: Promise<T>) => what.catch((e) => void console.warn(`voice: kept: ${(e as Error).message}`));

/** A sentence in Opus packets: the ones of before, or made now and kept once whole. `felt`: the text may have cues for the
 * voice (feeling.ts). It is kept by its words alone, which is what is asked for when it is heard again. `spent`: no more of it
 * may be made this month, and what is kept is still heard. */
export async function* spokenOnce(userId: string, who: Ready, text: string, language: string, signal: AbortSignal, felt = false, spent = false): AsyncGenerator<Uint8Array> {
  const words = felt ? unfelt(text) : text, id = digest(who, language, words);
  if (words === text) {
    const had = await quietly(db.select({ audio: voiceKept.audio }).from(voiceKept).where(and(eq(voiceKept.userId, userId), eq(voiceKept.id, id), gt(voiceKept.madeAt, since()))));
    if (had?.[0]) return yield* packetReader()(had[0].audio);
  }
  if (spent) throw new VoiceError("speak", who.access.provider, "spent", "", true);
  const packets: Uint8Array[] = [];
  const kept = (p: Uint8Array) => (packets.push(p.slice()), packets.at(-1)!); // the encoder may use its own again
  let opus: Awaited<ReturnType<typeof opusOut>> | null = null;
  try {
    for await (const s of speak(who.access, who.model, who.voice, text, language, signal)) {
      opus ??= await opusOut(s.rate);
      for (const p of opus.add(s.pcm)) yield kept(p);
    }
    if (opus) for (const p of opus.end()) yield kept(p);
  } finally {
    opus?.free();
    // Also when the person left in the middle: it was made.
    if (packets.length && who.access.included) await quietly(countVoice(userId, packets.length * FRAME_MS));
  }
  if (packets.length && !signal.aborted) await quietly(keep(userId, id, packets));
}

/** How a voice sounds, for the browser: a WAV file in base64, or null when nothing came. Kept like the rest, so trying the
 * voices one by one asks for each only once, and it is not taken from the month. */
export async function sample(userId: string, who: Ready, text: string, language: string, signal: AbortSignal): Promise<string | null> {
  const packets: Uint8Array[] = [], rate = 24_000;
  for await (const p of spokenOnce(userId, { ...who, access: { ...who.access, included: false } }, text, language, signal)) packets.push(p);
  return packets.length ? Buffer.from(wav(await decode(packets, rate), rate)).toString("base64") : null;
}

async function keep(userId: string, id: string, packets: Uint8Array[]) {
  const audio = new Uint8Array(packets.reduce((n, p) => n + 2 + p.length, 0));
  let at = 0;
  for (const p of packets) (audio[at] = p.length >> 8), (audio[at + 1] = p.length & 255), audio.set(p, at + 2), (at += 2 + p.length);
  const row = { audio, bytes: audio.length, madeAt: new Date() };
  await db.insert(voiceKept).values({ userId, id, ...row }).onConflictDoUpdate({ target: [voiceKept.userId, voiceKept.id], set: row });
  await db.execute(sql`delete from ${voiceKept} where ${voiceKept.userId} = ${userId} and ${voiceKept.id} in (
    select id from (select id, sum(bytes) over (order by made_at desc, id) as total from ${voiceKept} where ${voiceKept.userId} = ${userId}) k where total > ${KEPT.bytes})`);
}

/** What was said is being erased, so its voice goes too. Which sentences were its is not known: all of the account's go. */
export const forgetVoice = async (userId: string) => void (await db.delete(voiceKept).where(eq(voiceKept.userId, userId)));

export const sweepVoice = async () => void (await db.delete(voiceKept).where(lt(voiceKept.madeAt, since())));
export function startKept() {
  const run = () => void quietly(sweepVoice());
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
