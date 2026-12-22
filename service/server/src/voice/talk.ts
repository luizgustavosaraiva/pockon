// A talk (docs/voice.md): POST /api/device/talk. The person's speech comes up as they speak, in Opus packets; what was
// heard, the answer and its voice go down in the same request, each as soon as it exists:
//
//   up    [length, 2 bytes, big endian][Opus packet] …, until the person lets go
//   down  [kind, 1 byte][length, 2 bytes, big endian][content] …
//         h what was heard   t a sentence of the answer   a an Opus packet of its voice
//         s its voice starts on sentence n: one byte, from 0
//         w still working on it: empty, now and then, while an agent of agentes.chat takes its time
//         f it failed: why   v the answer has no voice: why   e the end (without it the answer was cut off)
import type { Context } from "hono";
import { throughAgent } from "../clients/agent";
import { agentOf } from "../clients/link";
import { gadgetOf } from "../gadget";
import { forGadget } from "../messages";
import { decode, level, opusOut, packetReader, wav, HEARD_RATE } from "./audio";
import { hear, speak, think, type Turn } from "./providers";
import { voiceOf } from "./settings";
import { say, whyWords } from "./words";

const SPEECH_MAX_S = 62; // the gadget stops at 60
const BYTES_MAX = 400_000;
const ANSWER_MAX = 1200; // characters: about a minute and a half of voice
// What was said lately on each gadget, so "and tomorrow?" makes sense. Only in this process's memory.
const REMEMBER_MS = 10 * 60 * 1000;
const TURNS = 12;
const lately = new Map<string, { turns: Turn[]; at: number }>();
// One talk at a time on each gadget: a new one ends the one before.
const talking = new Map<string, AbortController>();

function before(id: string, now: number): Turn[] {
  for (const [k, v] of lately) if (now - v.at > REMEMBER_MS) lately.delete(k);
  return lately.get(id)?.turns ?? [];
}

function instructions(language: string, now: Date) {
  const en = language === "en";
  const when = now.toLocaleString(en ? "en-US" : "pt-BR", { dateStyle: "full", timeStyle: "short", timeZone: process.env.TZ || "America/Sao_Paulo" });
  return [
    "You are the voice assistant of Pockon, a small gadget with a tiny screen and a speaker. The person spoke to you and will hear your answer.",
    `Answer in ${en ? "English" : "Brazilian Portuguese"}, in one to three short sentences, as people talk. Plain text only: no markdown, lists, emoji or links.`,
    "The words come from speech recognition and may have small mistakes: go by the meaning.",
    "You only talk: you cannot open apps, set timers, search the internet or do anything on the gadget. Asked for that, say so in a few words.",
    `Now it is ${when}.`,
  ].join("\n");
}

/** Whole sentences out of an answer still being written: the first as soon as it ends, so the voice starts early. */
export function sentences() {
  let left = "", first = true;
  return (piece: string, end = false): string[] => {
    left += piece;
    const out: string[] = [];
    for (;;) {
      const least = first ? 8 : 60; // later ones longer: a voice reads better with more to read
      const m = [...left.matchAll(/[.!?…]["')\]]*(?=\s)|\n+/g)].find((m) => m.index + m[0].length >= least);
      const at = m ? m.index + m[0].length : left.length > 320 ? left.lastIndexOf(" ", 320) : -1;
      if (at <= 0) break;
      out.push(left.slice(0, at)), (left = left.slice(at)), (first = false);
    }
    if (end) out.push(left), (left = "");
    return out.map((s) => s.replace(/[*_`#]+/g, "").trim()).filter(Boolean);
  };
}

async function speech(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array[] | "long"> {
  const read = packetReader(), packets: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of body ?? []) {
    if ((bytes += chunk.length) > BYTES_MAX) return "long";
    packets.push(...read(chunk));
  }
  return packets;
}

export async function talk(c: Context): Promise<Response> {
  const d = await gadgetOf(c);
  if (!d) return c.json({ error: "Gadget desconhecido: registre de novo.", code: "UNKNOWN_DEVICE" }, 401);
  const lang = d.language, withVoice = c.req.query("voice") !== "0";
  let packets: Awaited<ReturnType<typeof speech>>;
  try {
    packets = await speech(c.req.raw.body);
  } catch {
    return c.json({ error: "Fala inválida." }, 400); // cut off by the gadget (cancelled), or not the format above
  }

  const stop = new AbortController();
  talking.get(d.id)?.abort();
  talking.set(d.id, stop);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const out = writable.getWriter();
  out.closed.catch(() => stop.abort()); // the gadget left
  const send = async (kind: string, content: string | Uint8Array) => {
    const b = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const f = new Uint8Array(3 + b.length);
    f.set([kind.charCodeAt(0), b.length >> 8, b.length & 255]), f.set(b, 3);
    await out.write(f);
  };
  const failed = (why: string) => send("f", forGadget(why));

  async function answer() {
    if (!d!.ownerId) return failed(say(lang, "unpaired"));
    const userId = d!.ownerId, [v, agent] = await Promise.all([voiceOf(userId), agentOf(userId)]);
    if (!v.hear || !(v.think || agent)) return failed(say(lang, "missing"));
    if (packets === "long") return failed(say(lang, "long"));
    const pcm = await decode(packets);
    if (pcm.length > SPEECH_MAX_S * HEARD_RATE) return failed(say(lang, "long"));
    const loud = pcm.length < HEARD_RATE / 4 ? null : level(pcm);
    const heard = loud ? await hear(v.hear.access, v.hear.model, wav(loud, HEARD_RATE), lang, stop.signal) : "";
    if (!heard) return failed(say(lang, "nothing"));
    await send("h", forGadget(heard).slice(0, 300));

    const turns: Turn[] = [...before(d!.id, Date.now()), { from: "person", text: heard }];
    // The answer is written and spoken side by side: the voice works on the first sentence while the next is written.
    const waiting: string[] = [];
    let said = 0;
    let wake = () => {}, written = false, voiceWhy = "", text = "";
    const speaking = (async () => {
      if (!v.speak || !withVoice) return;
      let opus: Awaited<ReturnType<typeof opusOut>> | null = null;
      try {
        for (;;) {
          if (!waiting.length) {
            if (written) break;
            await new Promise<void>((go) => (wake = go));
            continue;
          }
          await send("s", Uint8Array.of(said++));
          for await (const s of speak(v.speak.access, v.speak.model, v.speak.voice, waiting.shift()!, stop.signal)) {
            opus ??= await opusOut(s.rate);
            for (const p of opus.add(s.pcm)) await send("a", p);
          }
        }
        if (opus) for (const p of opus.end()) await send("a", p);
      } catch (e) {
        if (stop.signal.aborted) return;
        console.warn(`voice: ${(e as Error).message}`);
        voiceWhy = whyWords(lang, e); // the text still goes: the person reads the answer and why it is silent
      } finally {
        opus?.free();
      }
    })();
    const cut = sentences();
    const give = async (list: string[]) => {
      for (const s of list) {
        const shown = forGadget(s);
        if (!shown) continue;
        text += (text && " ") + shown;
        await send("t", shown);
        waiting.push(s), wake();
      }
    };
    const answering = agent
      ? throughAgent({ userId, deviceId: d!.id, language: lang, agent }, heard, stop.signal, () => send("w", ""))
      : think(v.think!.access, v.think!.model, instructions(lang, new Date()), turns, stop.signal);
    try {
      for await (const piece of answering) {
        await give(cut(piece));
        if (text.length > ANSWER_MAX) break;
      }
      if (text.length <= ANSWER_MAX) await give(cut("", true));
    } finally {
      (written = true), wake();
      await speaking;
    }
    if (!text) return failed(say(lang, "empty"));
    if (voiceWhy) await send("v", forGadget(voiceWhy));
    if (!agent) lately.set(d!.id, { turns: [...turns, { from: "assistant" as const, text }].slice(-TURNS), at: Date.now() });
    await send("e", "");
  }

  answer()
    .catch(async (e) => {
      if (stop.signal.aborted) return;
      console.warn(`voice: ${(e as Error).message}`); // never what was said, nor a key
      await failed(whyWords(lang, e));
    })
    .catch(() => {})
    .finally(() => {
      if (talking.get(d.id) === stop) talking.delete(d.id);
      out.close().catch(() => {});
    });
  return new Response(readable, { headers: { "Content-Type": "application/x-pockon-talk", "Cache-Control": "no-store, no-transform" } });
}
