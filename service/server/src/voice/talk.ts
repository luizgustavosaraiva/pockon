import { tr } from "../i18n";
// A talk (docs/voice.md): POST /api/device/talk. The person's speech comes up as they speak, in Opus packets; what was
// heard, the answer and its voice go down in the same request, each as soon as it exists:
//
//   up    [length, 2 bytes, big endian][Opus packet] …, until the person lets go
//   down  [kind, 1 byte][length, 2 bytes, big endian][content] …
//         h what was heard   t a sentence of the answer   a an Opus packet of its voice
//         s its voice starts on sentence n: one byte, from 0
//         d what it does now, and with what: two parts and a tab, only for a gadget that asks (?steps=1)
//         f it failed: why   v a note under the answer, such as why it has no voice   e the end (without it the answer was cut off)
import { and, eq, isNull } from "drizzle-orm";
import type { Context } from "hono";
import { brainOf } from "../brain/state";
import { converse, pairOf } from "../brain/think";
import { db } from "../db";
import { message, note, work } from "../db/schema";
import { gadgetOf } from "../gadget";
import { speakingAs } from "../plugins/speakers";
import { cutBytes, drawnIn, forGadget } from "../messages";
import { minutesAloud } from "../recordings";
import { decode, level, packetReader, spoken, wav, HEARD_RATE } from "./audio";
import { VoiceError } from "./ask";
import { cued, feels, unfelt } from "./feeling";
import { voiceGone } from "./included";
import { spokenOnce } from "./kept";
import { hear } from "./providers";
import { type Voice, voiceOf } from "./settings";
import { say, whyWords } from "./words";

const SPEECH_MAX_S = 62; // the gadget stops at 60
const BYTES_MAX = 400_000;
const ANSWER_MAX = 1200; // characters: about a minute and a half of voice
const HEARD_MAX = 1500; // bytes of what was heard for a plugin: it passes on in one of its requests
const SAY_MAX = 1500; // characters a plugin may have said at once
// One talk at a time on each gadget: a new one ends the one before.
const talking = new Map<string, AbortController>();

/** Whole sentences out of an answer still being written: the first as soon as it ends, so the voice starts early. */
export function sentences() {
  let left = "", first = true;
  return (piece: string, end = false): string[] => {
    left += piece;
    const out: string[] = [];
    for (;;) {
      const least = first ? 8 : 60; // later ones longer: a voice reads better with more to read
      const m = [...left.matchAll(/[.!?…]["')\]]*(?=\s)|\n+/g)].find((m) => unfelt(left.slice(0, m.index + m[0].length)).trim().length >= least); // the same cut with the cues and, heard again, without them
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

type Gadget = NonNullable<Awaited<ReturnType<typeof gadgetOf>>>;
type Send = (kind: string, content: string | Uint8Array) => Promise<void>;

/** An answer to a gadget, piece by piece, while `make` writes it. It ends when the gadget leaves or starts another. */
function answering(d: Gadget, make: (send: Send, signal: AbortSignal) => Promise<unknown>): Response {
  const stop = new AbortController();
  talking.get(d.id)?.abort();
  talking.set(d.id, stop);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const out = writable.getWriter();
  out.closed.catch(() => stop.abort()); // the gadget left
  const send: Send = async (kind, content) => {
    const b = typeof content === "string" ? new TextEncoder().encode(drawnIn(d.language, content)) : content;
    const f = new Uint8Array(3 + b.length);
    f.set([kind.charCodeAt(0), b.length >> 8, b.length & 255]), f.set(b, 3);
    await out.write(f);
  };
  make(send, stop.signal)
    .catch(async (e) => {
      if (stop.signal.aborted) return;
      console.warn(`voice: ${(e as Error).message}`); // never what was said, nor a key
      await send("f", forGadget(whyWords(d.language, e, d.ownerId ? (await brainOf(d.ownerId)).timeZone : undefined)));
    })
    .catch(() => {})
    .finally(() => {
      if (talking.get(d.id) === stop) talking.delete(d.id);
      out.close().catch(() => {});
    });
  return new Response(readable, { headers: { "Content-Type": "application/x-pockon-talk", "Cache-Control": "no-store, no-transform" } });
}

/** Starts it now and keeps what comes until it is asked for. What went wrong is told then, too. `begun`: called once it
 * has its first piece, or ended without one. */
export function early<T>(from: AsyncIterable<T>, begun = () => {}): AsyncIterable<T> {
  const got: T[] = [], wrong: unknown[] = [];
  let end = false, wake = () => {};
  void (async () => {
    try {
      for await (const x of from) got.push(x), begun(), wake();
    } catch (why) {
      wrong.push(why);
    }
    (end = true), begun(), wake();
  })();
  return (async function* () {
    for (;;) {
      while (got.length) yield got.shift()!;
      if (wrong.length) throw wrong[0];
      if (end) return;
      await new Promise<void>((go) => (wake = go));
    }
  })();
}

/** Writes and speaks side by side: the voice works on the first sentence while the next is written. `felt`: the words have
 * cues for the voice (feeling.ts), which the screen never shows. */
async function tell(d: Gadget, v: Voice, withVoice: boolean, pieces: AsyncIterable<string>, send: Send, signal: AbortSignal, felt = false): Promise<{ text: string; more: boolean; mute: string }> {
  const waiting: { text: string; sound?: AsyncIterable<Uint8Array>; soon?: boolean }[] = [];
  // Asked once: an answer that starts with its voice goes on with it to the end.
  const spent = withVoice && !!v.speak?.access.included && (await voiceGone(d.ownerId!)) === 100;
  let said = 0, more = false, saying = false;
  // The voice of the next sentence is made while this one is on its way: on a weak mobile network the gadget then holds
  // seconds of voice when the network stops, and not less than one. A server of one's own makes one at a time: it may
  // have no strength for two, and the one being heard comes first.
  const quit = new AbortController(), ahead = v.speak?.access.provider === "custom" ? 0 : 1;
  // Each is asked for once the one before has begun: where there is room for one only, it is the one to be heard now.
  let before = Promise.resolve();
  const after = async function* (one: Promise<void>, text: string) { await one; yield* voice(text); };
  const start = () => {
    if (!v.speak || !withVoice || quit.signal.aborted) return;
    for (const [i, w] of waiting.slice(0, saying ? ahead : ahead + 1).entries()) {
      if (w.sound) continue;
      const { promise, resolve } = Promise.withResolvers<void>();
      (w.sound = early(after(before, w.text), resolve)), (w.soon = saying || i > 0), (before = promise);
    }
  };
  const voice = (text: string) => spokenOnce(d.ownerId!, v.speak!, text, d.language, AbortSignal.any([signal, quit.signal]), felt, spent);
  let wake = () => {}, written = false, voiceWhy = "", text = "";
  const speaking = (async () => {
    if (!v.speak || !withVoice) return;
    try {
      for (;;) {
        if (!waiting.length) {
          if (written) break;
          await new Promise<void>((go) => (wake = go));
          continue;
        }
        start();
        const now = waiting.shift()!;
        (saying = true), start();
        await send("s", Uint8Array.of(said++));
        for (let sound = now.sound!, heard = false; ; ) {
          try {
            for await (const p of sound) (heard = true), await send("a", p);
            break;
          } catch (e) {
            // No room for two voices at once there: this one is asked for again now that it is alone.
            if (heard || !now.soon || !(e instanceof VoiceError && e.reason === "busy")) throw e;
            (now.soon = false), (sound = voice(now.text));
          }
        }
        saying = false;
      }
    } catch (e) {
      if (signal.aborted) return;
      console.warn(`voice: ${(e as Error).message}`);
      voiceWhy = whyWords(d.language, e); // the text still goes: the person reads the answer and why it is silent
    } finally {
      quit.abort(); // what was started for nobody
    }
  })();
  const cut = sentences();
  const give = async (list: string[]) => {
    for (const s of list) {
      const shown = forGadget(felt ? unfelt(s) : s);
      if (!shown) continue;
      if (text.length > ANSWER_MAX) return void (more = true);
      text += (text && " ") + shown;
      await send("t", shown);
      waiting.push({ text: felt ? cued(s) : s }), start(), wake();
    }
  };
  try {
    for await (const piece of pieces) {
      await give(cut(piece));
      if (more) break;
    }
    if (!more) await give(cut("", true));
  } finally {
    (written = true), wake();
    await speaking;
  }
  return { text, more, mute: voiceWhy };
}

/** What the person said, once they let go: the words, or why there are none. */
async function listening(d: Gadget, v: Voice, packets: Uint8Array[] | "long", signal: AbortSignal): Promise<{ words: string } | { why: string }> {
  if (!v.hear) return { why: say(d.language, "missing") };
  if (packets === "long") return { why: say(d.language, "long") };
  const pcm = await decode(packets);
  if (pcm.length > SPEECH_MAX_S * HEARD_RATE) return { why: say(d.language, "long") };
  const loud = pcm.length < HEARD_RATE / 4 || !spoken(pcm) ? null : level(pcm);
  const words = loud ? await hear(v.hear.access, v.hear.model, wav(loud, HEARD_RATE), d.language, signal) : "";
  return words ? { words } : { why: say(d.language, "nothing") };
}

const unknown = (c: Context) => c.json({ error: tr("error.devices.unknown_gadget_register_again"), code: "UNKNOWN_DEVICE" }, 401);

export async function talk(c: Context): Promise<Response> {
  const d = await gadgetOf(c);
  if (!d) return unknown(c);
  const lang = d.language, withVoice = c.req.query("voice") !== "0", hands = c.req.query("hands") === "1", steps = c.req.query("steps") === "1";
  let packets: Awaited<ReturnType<typeof speech>>;
  try {
    packets = await speech(c.req.raw.body);
  } catch {
    return c.json({ error: tr("error.voice.talk.invalid_speech") }, 400); // cut off by the gadget (cancelled), or not the format above
  }
  return answering(d, async (send, signal) => {
    const failed = (why: string) => send("f", forGadget(why));
    if (!d.ownerId) return failed(say(lang, "unpaired"));
    const v = await voiceOf(d.ownerId);
    if (!v.think) return failed(say(lang, "missing"));
    const heard = await listening(d, v, packets, signal);
    if ("why" in heard) return failed(heard.why);
    await send("h", forGadget(heard.words).slice(0, 300));
    let site = "";
    const felt = withVoice && feels(v.speak);
    const { text, mute } = await tell(d, v, withVoice, converse({ from: (x) => (site = x), userId: d.ownerId, deviceId: d.id, language: lang, text: heard.words, via: "talk", hands, step: steps ? (s) => send("d", `${s.what}\t${s.where}`) : undefined, felt }, v, signal), send, signal, felt);
    if (!text) return failed(say(lang, "empty"));
    const note = [mute, site && `${say(lang, "source")} ${site}`].filter(Boolean).join(" ");
    if (note) await send("v", forGadget(note));
    await send("e", "");
  });
}

/** POST /api/device/hear: a talk with a plugin. Only the words come back (`h`): the plugin answers, not the brain. */
export async function heard(c: Context): Promise<Response> {
  const d = await gadgetOf(c);
  if (!d) return unknown(c);
  let packets: Awaited<ReturnType<typeof speech>>;
  try {
    packets = await speech(c.req.raw.body);
  } catch {
    return c.json({ error: tr("error.voice.talk.invalid_speech") }, 400);
  }
  return answering(d, async (send, signal) => {
    if (!d.ownerId) return send("f", forGadget(say(d.language, "unpaired")));
    const got = await listening(d, await voiceOf(d.ownerId), packets, signal);
    if ("why" in got) return send("f", forGadget(got.why));
    await send("h", new TextEncoder().encode(cutBytes(got.words.trim(), HEARD_MAX))); // as heard: it is for the plugin, not for the screen
    await send("e", "");
  });
}

/** POST /api/device/say?as=plugin/who: a plugin's words, in the voice of who speaks, in the same pieces as an answer. */
export async function said(c: Context): Promise<Response> {
  const d = await gadgetOf(c);
  if (!d) return unknown(c);
  const text = (await c.req.text()).trim();
  if (!text || text.length > SAY_MAX) return c.json({ error: tr("error.voice.talk.nothing_to_say_or_too") }, 400);
  return answering(d, async (send, signal) => {
    if (!d.ownerId) return send("f", forGadget(say(d.language, "unpaired")));
    const v = await speakingAs(d.ownerId, await voiceOf(d.ownerId), c.req.query("as"));
    if (!v.speak) return send("f", forGadget(say(d.language, "mute")));
    const { text: shown, mute } = await tell(d, v, true, (async function* () { yield text; })(), send, signal);
    if (!shown) return send("f", forGadget(say(d.language, "empty")));
    if (mute) await send("v", forGadget(mute));
    await send("e", "");
  });
}

const turnAloud = async (d: { ownerId: string | null }, id: number) => {
  const p = d.ownerId ? await pairOf(d.ownerId, id) : undefined;
  return p ? [{ userId: d.ownerId!, title: forGadget(p.asked).slice(0, 300), whole: p.answer }] : [];
};
const noteAloud = async (d: { ownerId: string | null; language: string }, id: number) =>
  d.ownerId ? (await db.select({ userId: note.userId, whole: note.text }).from(note).where(and(eq(note.id, id), eq(note.userId, d.ownerId), isNull(note.goneAt)))).map((n) => ({ ...n, title: say(d.language, "note") })) : [];

/** POST /api/device/read?id=: all of what a card told in short, in the same pieces as an answer; `h` is its title.
 * With ?rec= it is the minutes of a recording, and with ?note= one of the person's notes. */
export async function read(c: Context): Promise<Response> {
  const d = await gadgetOf(c);
  if (!d) return unknown(c);
  const rec = c.req.query("rec"), noted = c.req.query("note"), turn = c.req.query("turn");
  const [m] = turn !== undefined ? await turnAloud(d, Number(turn) || 0) : noted !== undefined ? await noteAloud(d, Number(noted) || 0) : rec !== undefined ? await minutesAloud(rec, d.id, d.language) : await db.select({ userId: message.userId, title: message.title, whole: work.result }).from(message).innerJoin(work, eq(work.id, message.workId)).where(and(eq(message.id, c.req.query("id") ?? ""), eq(message.deviceId, d.id)));
  return answering(d, async (send, signal) => {
    if (!d.ownerId || m?.userId !== d.ownerId || !m.whole) return send("f", forGadget(say(d.language, "gone")));
    const v = await voiceOf(d.ownerId);
    await send("h", m.title);
    const { more, mute } = await tell(d, v, c.req.query("voice") !== "0", (async function* () { yield m.whole!; })(), send, signal);
    const note = [mute, more && say(d.language, rec === undefined ? "more" : "moreMinutes")].filter(Boolean).join(" ");
    if (note) await send("v", forGadget(note));
    await send("e", "");
  });
}
