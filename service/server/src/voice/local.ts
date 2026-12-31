import { tr } from "../i18n";
// Hearing on this server, with no account and no key (docs/voice.md). TinyASR comes in the container and is who hears until the
// person picks another. Parakeet errs less and is big: it is brought when they ask for it. Each speech is one run of a small
// program, so nothing stays in memory between two; what is said never leaves the server.
import { existsSync, statSync } from "node:fs";
import { mkdir, open as openFile, rename, rm, stat, statfs } from "node:fs/promises";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { env } from "../env";
import { VoiceError } from "./ask";

export const ENGINES = ["tinyasr", "parakeet"] as const;
export type Engine = (typeof ENGINES)[number];

// Parakeet TDT 0.6B v3 by NVIDIA (CC-BY-4.0), as sherpa-onnx packs it.
const at = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0";
/** Where each thing is. Only the tests change it. */
export const LOCAL = {
  dir: env.localDir,
  kept: join(env.modelsDir, "parakeet-tdt-0.6b-v3-int8"),
  at,
  files: [
    { name: "encoder.int8.onnx", size: 653_312_901, sha256: "75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f" },
    { name: "decoder.int8.onnx", size: 11_845_274, sha256: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
    { name: "joiner.int8.onnx", size: 6_355_277, sha256: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
    { name: "tokens.txt", size: 93_939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
  ],
  memory: 1.5e9, // it takes 0.9 GB while it hears
  retry: 3_000,
};
const hearer = () => join(LOCAL.dir, "pockon-hear");
const bigHearer = () => join(LOCAL.dir, "parakeet/bin/sherpa-onnx-offline");
const total = () => LOCAL.files.reduce((n, f) => n + f.size, 0);

/** It can hear now. */
export function ready(engine: string): boolean {
  if (engine === "tinyasr") return existsSync(hearer());
  return engine === "parakeet" && existsSync(bigHearer()) && LOCAL.files.every((f) => statSync(join(LOCAL.kept, f.name), { throwIfNoEntry: false })?.size === f.size);
}

// Which file knows each language. Of one that none knows, English.
const KNOWS: Record<string, string> = { en: "en-es-it-pt", es: "en-es-it-pt", it: "en-es-it-pt", pt: "en-es-it-pt", fr: "fr-de", de: "fr-de" };

// A small server has to go on answering while it hears: two at a time of the light one, one of the big one.
const lines = { tinyasr: [Promise.resolve(), Promise.resolve()], parakeet: [Promise.resolve()] } as Record<Engine, Promise<void>[]>;
const turns = { tinyasr: 0, parakeet: 0 };
async function inTurn<T>(engine: Engine, signal: AbortSignal, make: () => Promise<T>): Promise<T> {
  const line = lines[engine], i = turns[engine]++ % line.length, before = line[i]!;
  const { promise, resolve } = Promise.withResolvers<void>();
  line[i] = promise;
  try {
    await before;
    signal.throwIfAborted();
    return await make();
  } finally {
    resolve();
  }
}

/** Runs one of the programs, which gets none of the service's settings. */
async function run(cmd: string[], input: Uint8Array | null, seconds: number, signal: AbortSignal): Promise<string> {
  const p = Bun.spawn(cmd, { stdin: input ?? "ignore", stdout: "pipe", stderr: "pipe", env: {}, signal, timeout: seconds * 1000, killSignal: "SIGKILL" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  signal.throwIfAborted();
  if (p.signalCode) throw new VoiceError("hear", "local", "silent", String(p.signalCode));
  if (code) throw new VoiceError("hear", "local", "odd", err.trim().split("\n").at(-1)?.slice(0, 200));
  return out;
}

export function hearHere(engine: string, wav: Uint8Array, language: string, signal: AbortSignal): Promise<string> {
  if (!ready(engine)) throw new VoiceError("hear", "local", "model");
  if (engine === "tinyasr") {
    const short = language.split("-")[0]!, code = KNOWS[short] ? short : "en";
    return inTurn("tinyasr", signal, async () => (await run([hearer(), join(LOCAL.dir, `${KNOWS[code]}.tzf`), join(LOCAL.dir, "silero_vad.onnx"), code], wav, 60, signal)).trim());
  }
  return inTurn("parakeet", signal, async () => {
    const file = join(tmpdir(), `pockon-${crypto.randomUUID()}.wav`), model = (name: string) => join(LOCAL.kept, name);
    try {
      await Bun.write(file, wav, { mode: 0o600 });
      const out = await run([bigHearer(), "--model-type=nemo_transducer", `--num-threads=${Math.min(4, availableParallelism())}`,
        `--encoder=${model("encoder.int8.onnx")}`, `--decoder=${model("decoder.int8.onnx")}`, `--joiner=${model("joiner.int8.onnx")}`, `--tokens=${model("tokens.txt")}`, file], null, 120, signal);
      const line = out.split("\n").find((l) => l.startsWith("{"));
      if (!line) throw new VoiceError("hear", "local", "odd", "no answer");
      return String(JSON.parse(line).text ?? "").trim();
    } finally {
      await rm(file, { force: true });
    }
  });
}

// ---------------------------------------------------------------- bringing Parakeet

type Why = "space" | "memory" | "network" | "gone" | "broken";
let bringing: { got: number; stop: AbortController; over: Promise<void> } | null = null;
let failed: Why | null = null;

const WORDS: Record<Why, () => string> = {
  space: () => tr("error.voice.local.space"),
  memory: () => tr("error.voice.local.memory"),
  network: () => tr("error.voice.local.network"),
  gone: () => tr("error.voice.local.gone"),
  broken: () => tr("error.voice.local.broken"),
};

/** What there is on this server, for the dashboard. `here`: the program came in this container. */
export const localView = () => ({
  tinyasr: ready("tinyasr"),
  parakeet: { here: existsSync(bigHearer()), ready: ready("parakeet"), got: bringing?.got ?? null, total: total(), error: failed && WORDS[failed]() },
});

class Stopped extends Error {
  constructor(readonly why: Why) {
    super(why);
  }
}

const sizeOf = async (path: string) => (await stat(path).catch(() => null))?.size ?? 0;

/** One file, from where it stopped, kept only with the right checksum. */
async function fetchOne(f: (typeof LOCAL.files)[number], signal: AbortSignal, came: (bytes: number) => void) {
  const path = join(LOCAL.kept, f.name), part = `${path}.part`;
  if ((await sizeOf(path)) === f.size) return came(f.size);
  let has = await sizeOf(part);
  if (has > f.size) await rm(part), (has = 0);
  came(has);
  for (let falls = 0; has < f.size; ) {
    const before = has;
    try {
      const res = await fetch(`${LOCAL.at}/${f.name}`, { headers: has ? { range: `bytes=${has}-` } : {}, signal: AbortSignal.any([signal, AbortSignal.timeout(3_600_000)]) });
      if (res.status === 403 || res.status === 404 || res.status === 410) throw new Stopped("gone");
      if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
      if (has && res.status !== 206) came(-has), (has = 0); // it sends all of it again
      const out = await openFile(part, has ? "a" : "w");
      try {
        for await (const bytes of res.body) {
          if (has + bytes.length > f.size) throw new Stopped("broken");
          await out.write(bytes);
          (has += bytes.length), came(bytes.length);
        }
      } finally {
        await out.close();
      }
    } catch (e) {
      if (signal.aborted || e instanceof Stopped) throw e;
      if ((e as NodeJS.ErrnoException).code === "ENOSPC") throw new Stopped("space");
      console.warn(`voice: bringing ${f.name}: ${(e as Error).message}`);
    }
    if (has > before) falls = 0;
    else if (++falls >= 5) throw new Stopped("network");
    if (has < f.size) await Bun.sleep(LOCAL.retry);
  }
  const sum = new Bun.CryptoHasher("sha256");
  for await (const bytes of Bun.file(part).stream()) sum.update(bytes);
  if (sum.digest("hex") !== f.sha256) {
    await rm(part, { force: true });
    throw new Stopped("broken");
  }
  await rename(part, path);
}

/** Starts bringing it, or joins who is already waiting for it. `done`: it is here and hears from now on. */
export function bring(done: () => Promise<void>): void {
  failed = null;
  if (bringing) return void bringing.over.then(() => (ready("parakeet") ? done() : undefined)).catch(() => {});
  const stop = new AbortController(), mine = { got: 0, stop, over: Promise.resolve() };
  bringing = mine;
  mine.over = (async () => {
    if (Math.min(totalmem(), process.constrainedMemory?.() || Infinity) < LOCAL.memory) throw new Stopped("memory");
    await mkdir(LOCAL.kept, { recursive: true });
    const disk = await statfs(LOCAL.kept);
    let has = 0;
    for (const f of LOCAL.files) has += Math.max(await sizeOf(join(LOCAL.kept, f.name)), await sizeOf(join(LOCAL.kept, `${f.name}.part`)));
    if (disk.bavail * disk.bsize < total() - has + 5e8) throw new Stopped("space");
    for (const f of LOCAL.files) await fetchOne(f, stop.signal, (n) => (mine.got += n));
  })()
    .then(done)
    .catch((e) => {
      if (stop.signal.aborted) return;
      failed = e instanceof Stopped ? e.why : "broken";
      console.warn(`voice: Parakeet did not come: ${(e as Error).message}`);
    })
    .finally(() => {
      if (bringing === mine) bringing = null;
    });
}

/** Stops bringing it, and takes away what is here. */
export async function takeAway(): Promise<void> {
  bringing?.stop.abort();
  await bringing?.over;
  failed = null;
  await rm(LOCAL.kept, { recursive: true, force: true });
}
/** Only for the tests. */
export const brought = () => bringing?.over ?? Promise.resolve();
