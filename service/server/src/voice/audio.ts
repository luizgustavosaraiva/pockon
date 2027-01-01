// The gadget's voice, both ways, is Opus: 24 kHz mono at 24 kbit/s, about 2.5 KB a second (docs/voice.md says why, with
// the measurements). The person's speech is decoded for the provider that hears it; the reply is encoded once, here.
import { Application, createDecoder, createEncoder, type SampleRate, Signal } from "libopus-wasm";

export const BITRATE = 24_000;
export const FRAME_MS = 40;
// Opus takes these rates as they are, so nothing here resamples: a provider that speaks at another is refused.
const RATES = [8000, 12000, 16000, 24000, 48000];
// Speech recognition works at 16 kHz: asking the decoder for it costs nothing.
export const HEARD_RATE = 16_000;
const PACKET_MAX = 1275; // the most an Opus frame can be

/** Cuts a stream of bytes into the packets the gadget sends: [length, 2 bytes, big endian][packet]. */
export function packetReader() {
  let left = new Uint8Array();
  return (bytes: Uint8Array): Uint8Array[] => {
    const all = new Uint8Array(left.length + bytes.length);
    all.set(left), all.set(bytes, left.length);
    const out: Uint8Array[] = [];
    let at = 0;
    while (at + 2 <= all.length) {
      const n = (all[at]! << 8) | all[at + 1]!;
      if (!n || n > PACKET_MAX) throw new Error("not a voice packet");
      if (at + 2 + n > all.length) break;
      out.push(all.slice(at + 2, at + 2 + n));
      at += 2 + n;
    }
    left = all.slice(at);
    return out;
  };
}

export async function decode(packets: Uint8Array[], sampleRate: SampleRate = HEARD_RATE): Promise<Int16Array> {
  const d = await createDecoder({ sampleRate, channels: 1 });
  try {
    const parts = packets.map((p) => d.decode(p));
    const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) out.set(p, at), (at += p.length);
    return out;
  } finally {
    d.free();
  }
}

const STEP = HEARD_RATE / 25; // 40 ms
const OVER = 1.7; // a voice is this many times over the room; measured, the hiss of a gadget's microphone reaches 1.56
const LOUD_ROOM = 300; // over this it may as well be somebody who never pauses

/** Somebody speaks in it: for 120 ms or more it stands out from the room. A model given only hiss makes up words. */
export function spoken(pcm: Int16Array): boolean {
  const loud: number[] = [];
  for (let at = 0; at + STEP <= pcm.length; at += STEP) {
    let sum = 0;
    for (let i = at; i < at + STEP; i++) sum += pcm[i]! ** 2;
    loud.push(Math.sqrt(sum / STEP));
  }
  const room = [...loud].sort((a, b) => a - b)[Math.floor(loud.length / 10)] ?? 0;
  const least = OVER * Math.min(LOUD_ROOM, Math.max(10, room));
  return loud.filter((v) => v > least).length >= 3;
}

/** Brings a quiet recording up to a level that speech recognition hears well; one of only silence is null. */
export function level(pcm: Int16Array): Int16Array | null {
  let peak = 0;
  for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  if (peak < 200) return null; // -44 dBFS: nobody spoke, and louder would only be noise
  const gain = Math.min(8, 26_000 / peak);
  return gain <= 1 ? pcm : pcm.map((v) => Math.round(v * gain));
}

export function wav(pcm: Int16Array, rate: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.byteLength);
  const v = new DataView(out.buffer);
  const word = (at: number, s: string) => out.set(new TextEncoder().encode(s), at);
  word(0, "RIFF"), v.setUint32(4, 36 + pcm.byteLength, true), word(8, "WAVEfmt ");
  v.setUint32(16, 16, true), v.setUint16(20, 1, true), v.setUint16(22, 1, true);
  v.setUint32(24, rate, true), v.setUint32(28, rate * 2, true), v.setUint16(32, 2, true), v.setUint16(34, 16, true);
  word(36, "data"), v.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 44);
  return out;
}

export type Sound = { rate: number; pcm: Uint8Array };

/** Pieces of 16-bit mono PCM, cut anywhere, as Opus packets of 40 ms. `end` gives the last one, filled with silence. */
export async function opusOut(rate: number) {
  if (!RATES.includes(rate)) throw new Error(`speech at ${rate} Hz`);
  const size = (rate * FRAME_MS) / 1000;
  const e = await createEncoder({
    sampleRate: rate as SampleRate,
    channels: 1,
    frameSize: size,
    application: Application.Voip,
    signal: Signal.Voice,
    bitrate: BITRATE,
    complexity: 10,
  });
  const frame = new Uint8Array(size * 2);
  let filled = 0;
  return {
    rate,
    *add(pcm: Uint8Array): Generator<Uint8Array> {
      for (let at = 0; at < pcm.length; ) {
        const n = Math.min(frame.length - filled, pcm.length - at);
        frame.set(pcm.subarray(at, at + n), filled);
        (at += n), (filled += n);
        if (filled === frame.length) yield e.encode(frame), (filled = 0);
      }
    },
    *end(): Generator<Uint8Array> {
      if (filled) yield e.encode(frame.fill(0, filled)), (filled = 0);
    },
    free: () => e.free(),
  };
}
