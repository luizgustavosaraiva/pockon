// The gadget's side of a talk (docs/voice.md).
import { createDecoder } from "libopus-wasm";
import { app } from "../src/app";
import { opusOut } from "../src/voice/audio";
import { RATE, tone } from "./fake-voices";
import { ORIGIN } from "./helpers";

// What a gadget sends: [length][packet] …
export async function spoken(seconds = 1, pcm = tone(seconds, RATE)) {
  const o = await opusOut(RATE);
  const packets = [...o.add(new Uint8Array(pcm.buffer)), ...o.end()];
  o.free();
  return Buffer.concat(packets.flatMap((p) => [Buffer.from([p.length >> 8, p.length & 255]), Buffer.from(p)]));
}

/** A whole talk, as a gadget makes it: what came back, by kind. */
export async function talkAs(token: string, body: BodyInit, query = "", path = "talk") {
  const res = await app.fetch(new Request(`${ORIGIN}/api/device/${path}${query}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body }));
  if (!res.ok) return { status: res.status, kinds: "", text: {} as Record<string, string[]>, seconds: 0, bytes: 0 };
  const b = new Uint8Array(await res.arrayBuffer());
  const text: Record<string, string[]> = {}, voice: Uint8Array[] = [];
  let kinds = "";
  for (let i = 0; i < b.length; ) {
    const kind = String.fromCharCode(b[i]!), n = (b[i + 1]! << 8) | b[i + 2]!, content = b.slice(i + 3, i + 3 + n);
    kinds += kind;
    if (kind === "a") voice.push(content);
    else (text[kind] ??= []).push(new TextDecoder().decode(content));
    i += 3 + n;
  }
  const d = await createDecoder({ sampleRate: RATE, channels: 1 });
  const samples = voice.reduce((s, p) => s + d.decode(p).length, 0);
  d.free();
  return { status: 200, kinds, text, seconds: samples / RATE, bytes: voice.reduce((s, p) => s + p.length, 0) };
}
