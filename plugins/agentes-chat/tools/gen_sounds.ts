// SPDX-License-Identifier: AGPL-3.0-only (see this plugin's LICENSE and the repository's NOTICE)
// The sounds of agentes.chat as the gadget plays them: its own synthesizer (packages/ui/src/sfx/synth.ts, ADR 0070)
// renders each one in the app's default style, and it is written at the gadget's rate to assets/<name>.wav.
// Usage: bun plugins/agentes-chat/tools/gen_sounds.ts <agentes.chat>/packages/ui/src/sfx/synth.ts
const [path] = process.argv.slice(2);
if (!path) throw new Error("usage: bun gen_sounds.ts <agentes.chat>/packages/ui/src/sfx/synth.ts");
const synth = await import(path);
const RATE = 24_000;
const NAMES = ["send", "reply", "done", "attention", "approved", "error", "stop", "discard", "record"] as const;

/** To the gadget's rate through a windowed sinc just under its Nyquist; the peak stays what the synthesizer set. */
function resample(x: Float32Array): Float32Array {
  const ratio = synth.SAMPLE_RATE / RATE;
  const cutoff = (RATE * 0.45) / synth.SAMPLE_RATE;
  const half = 24;
  return Float32Array.from({ length: Math.floor(x.length / ratio) }, (_, i) => {
    const c = i * ratio;
    let sum = 0;
    for (let k = Math.max(0, Math.ceil(c - half)); k <= Math.min(x.length - 1, Math.floor(c + half)); k++) {
      const d = k - c;
      const arg = 2 * Math.PI * cutoff * d;
      const window = 0.42 + 0.5 * Math.cos((Math.PI * d) / half) + 0.08 * Math.cos((2 * Math.PI * d) / half);
      sum += (x[k] ?? 0) * 2 * cutoff * (d === 0 ? 1 : Math.sin(arg) / arg) * window;
    }
    return sum;
  });
}

for (const name of NAMES) {
  const pcm = resample(synth.renderSound("tactile", name));
  const wav = Buffer.alloc(44 + pcm.length * 2);
  wav.write("RIFF", 0), wav.writeUInt32LE(wav.length - 8, 4), wav.write("WAVEfmt ", 8), wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20), wav.writeUInt16LE(1, 22), wav.writeUInt32LE(RATE, 24), wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32), wav.writeUInt16LE(16, 34), wav.write("data", 36), wav.writeUInt32LE(pcm.length * 2, 40);
  pcm.forEach((v, i) => wav.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
  await Bun.write(`${import.meta.dir}/../assets/${name}.wav`, wav);
  console.log(`${name}: ${(pcm.length / RATE).toFixed(3)} s, ${wav.length} bytes`);
}
