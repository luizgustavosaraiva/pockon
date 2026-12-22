// Compares voice codecs on real speech: how many KB a reply takes and how close it stays to the original, by band.
//   bun codecs.ts speech.raw [more.raw]     (24 kHz, 16-bit mono PCM; needs ffmpeg with libopus, libspeex, libmp3lame)
// "Lost" is the mean difference in dB between the original's spectrum and the decoded one's, over the frames with
// speech; lower is better. A codec that cuts a band shows a large number there.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RATE = 24_000;
const N = 512;
const BANDS: [string, number, number][] = [
  ["0-4 kHz", 100, 4000],
  ["4-7 kHz", 4000, 7000],
  ["7-11 kHz", 7000, 11000],
];
const OPUS = (kbps: number, more: string[] = []) => ["-c:a", "libopus", "-b:a", `${kbps}k`, "-application", "voip", "-frame_duration", "40", ...more];
const CODECS: [string, string, string[]][] = [
  ["Opus 24k at 16 kHz (the Charm)", "ogg", ["-ar", "16000", ...OPUS(24, ["-compression_level", "10"])]],
  ...[12, 16, 20, 24, 28, 32, 40].map((k) => [`Opus ${k}k at 24 kHz`, "ogg", OPUS(k, ["-compression_level", "10"])] as [string, string, string[]]),
  ["Opus 24k at 24 kHz, complexity 3", "ogg", OPUS(24, ["-compression_level", "3"])],
  ["AAC 24k", "adts", ["-c:a", "aac", "-b:a", "24k"]],
  ["MP3 24k", "mp3", ["-c:a", "libmp3lame", "-b:a", "24k"]],
  ["Speex 16 kHz, quality 8", "ogg", ["-ar", "16000", "-c:a", "libspeex", "-q:a", "8"]],
  ["ADPCM", "wav", ["-c:a", "adpcm_ima_wav"]],
];

const dir = mkdtempSync(join(tmpdir(), "codecs-"));
const run = (args: string[]) => {
  const r = Bun.spawnSync(["ffmpeg", "-nostdin", "-v", "error", "-y", ...args], { stdin: "ignore", timeout: 30_000 });
  if (!r.success) throw new Error(r.stderr.toString());
};
const samples = async (file: string) => new Int16Array(await Bun.file(file).arrayBuffer());

function spectrum(x: Int16Array, at: number): Float64Array {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = ((x[at + i] ?? 0) / 32768) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!];
  }
  for (let len = 2; len <= N; len <<= 1)
    for (let i = 0; i < N; i += len)
      for (let k = 0; k < len / 2; k++) {
        const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a), p = i + k, q = p + len / 2;
        const r = re[q]! * c - im[q]! * s, m = re[q]! * s + im[q]! * c;
        (re[q] = re[p]! - r), (im[q] = im[p]! - m), (re[p]! += r), (im[p]! += m);
      }
  return Float64Array.from({ length: N / 2 }, (_, i) => re[i]! ** 2 + im[i]! ** 2);
}

// The decoder's delay against the original, by correlation, so both are compared at the same instant.
function delay(a: Int16Array, b: Int16Array): number {
  const from = Math.floor(a.length / 3), len = 6000;
  let best = 0, at = 0;
  for (let d = -400; d <= 2400; d++) {
    let sum = 0;
    for (let i = 0; i < len; i += 2) sum += a[from + i]! * (b[from + i + d] ?? 0);
    if (sum > best) (best = sum), (at = d);
  }
  return at;
}

function lost(a: Int16Array, b: Int16Array): number[] {
  const d = delay(a, b);
  const total = BANDS.map(() => 0);
  let frames = 0;
  for (let at = 0; at + N < a.length; at += N / 2) {
    const x = spectrum(a, at);
    if (x.reduce((s, v) => s + v, 0) < 1e-2) continue; // silence says nothing
    const y = spectrum(b, at + d);
    frames++;
    BANDS.forEach(([, lo, hi], n) => {
      let sum = 0, count = 0;
      for (let i = Math.ceil((lo * N) / RATE); i < (hi * N) / RATE; i += 4, count++) {
        const pow = (s: Float64Array) => 10 * Math.log10((s[i]! + s[i + 1]! + s[i + 2]! + s[i + 3]!) / 4 + 1e-7);
        sum += Math.abs(pow(x) - pow(y));
      }
      total[n]! += sum / count;
    });
  }
  return total.map((t) => t / frames);
}

try {
  for (const file of process.argv.slice(2)) {
    const original = await samples(file);
    const seconds = original.length / RATE;
    console.log(`\n${file.split("/").pop()}  ${seconds.toFixed(1)} s, ${((original.length * 2) / 1024).toFixed(0)} KB as PCM`);
    console.log("codec".padEnd(36), "KB".padStart(6), "kbit/s".padStart(7), ...BANDS.map(([b]) => b.padStart(9)), " (dB lost)");
    for (const [name, ext, args] of CODECS) {
      const out = join(dir, `x.${ext}`), back = join(dir, "x.raw");
      run(["-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", file, ...args, out]);
      run(["-i", out, "-f", "s16le", "-ar", String(RATE), "-ac", "1", back]);
      const bytes = Bun.file(out).size;
      const l = lost(original, await samples(back));
      console.log(name.padEnd(36), (bytes / 1024).toFixed(1).padStart(6), ((bytes * 8) / seconds / 1000).toFixed(1).padStart(7), ...l.map((v) => v.toFixed(1).padStart(9)));
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
