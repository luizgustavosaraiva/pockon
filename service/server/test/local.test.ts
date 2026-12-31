import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateDb } from "../src/db";
import { HEARD_RATE, wav } from "../src/voice/audio";
import { bring, brought, hearHere, LOCAL, ready } from "../src/voice/local";
import { whyWords } from "../src/voice/words";
import { call, ownerCookie } from "./helpers";

// Hearing on this server, with stand-ins for the two programs and for where Parakeet comes from.
const real = { ...LOCAL }, speech = wav(new Int16Array(HEARD_RATE), HEARD_RATE), on = new AbortController().signal;
let root = "", cookie = "", served: string[] = [], drop = 0, whole = false;
const parts = { "encoder.int8.onnx": "w".repeat(300_000), "tokens.txt": "a b c" };
const site = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const name = new URL(req.url).pathname.slice(1) as keyof typeof parts, from = whole ? 0 : Number(/bytes=(\d+)-/.exec(req.headers.get("range") ?? "")?.[1] ?? 0);
    served.push(`${name} ${from}`);
    if (!parts[name]) return new Response(null, { status: 404 });
    const left = parts[name].slice(from);
    if (drop-- > 0) return new Response(new ReadableStream({ pull: (c) => (c.enqueue(new TextEncoder().encode(left.slice(0, 100_000))), c.close()) }), { status: from ? 206 : 200 });
    return new Response(left, { status: from ? 206 : 200 });
  },
});
const program = async (path: string, text: string) => (await Bun.write(path, `#!/bin/sh\n${text}\n`), await chmod(path, 0o755));
const api = async (path: string, method = "GET", body?: unknown) => {
  const res = await call(`/api/ai${path}`, { method, body, cookie });
  return { status: res.status, body: (await res.json()) as any };
};

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  await api("", "PATCH", { hear: null });
  root = await mkdtemp(join(tmpdir(), "pockon-local-"));
  await mkdir(join(root, "dir/parakeet/bin"), { recursive: true });
  Object.assign(LOCAL, {
    dir: join(root, "dir"), kept: join(root, "kept"), at: `http://127.0.0.1:${site.port}`, memory: 0, retry: 1,
    files: Object.entries(parts).map(([name, text]) => ({ name, size: text.length, sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex") })),
  });
});
afterAll(async () => {
  await api("/local/parakeet", "DELETE");
  Object.assign(LOCAL, real);
  await site.stop(true);
  await rm(root, { recursive: true, force: true });
});

describe("hearing on this server", () => {
  test("without its program nobody hears", async () => {
    expect((await api("")).body).toMatchObject({ hear: null, local: { tinyasr: false, parakeet: { here: false, ready: false } } });
    expect((await api("", "PATCH", { hear: { provider: "local", model: "tinyasr" } })).status).toBe(409);
    expect((await api("/local/parakeet", "POST")).status).toBe(409);
  });

  test("the light one hears from the start, with no account, and gets none of the service's settings", async () => {
    await program(join(LOCAL.dir, "pockon-hear"), 'echo "$(basename $1) $(basename $2) $3 $(/usr/bin/wc -c) [$BETTER_AUTH_SECRET$DATABASE_URL$HOME]"');
    expect((await api("")).body.hear).toEqual({ provider: "local", model: "tinyasr" });
    expect(await hearHere("tinyasr", speech, "pt-BR", on)).toBe(`en-es-it-pt.tzf silero_vad.onnx pt ${speech.length} []`);
    expect(await hearHere("tinyasr", speech, "fr", on)).toStartWith("fr-de.tzf silero_vad.onnx fr ");
    expect(await hearHere("tinyasr", speech, "ja", on)).toStartWith("en-es-it-pt.tzf silero_vad.onnx en ");
  });

  test("one that fails says so in words, and who gave up is not waited for", async () => {
    await program(join(LOCAL.dir, "pockon-hear"), "echo oops >&2; exit 1");
    const why = await hearHere("tinyasr", speech, "en", on).catch((e) => e);
    expect(why.message).toContain("oops");
    expect(whyWords("pt-BR", why)).toBe("Este servidor não conseguiu ouvir. Tente de novo.");
    await program(join(LOCAL.dir, "pockon-hear"), "exec /usr/bin/sleep 20");
    const t = Date.now();
    await expect(hearHere("tinyasr", speech, "en", AbortSignal.timeout(100))).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(3000);
  });

  test("Parakeet comes when asked for, goes on where the connection fell, and hears from then on", async () => {
    await program(join(LOCAL.dir, "parakeet/bin/sherpa-onnx-offline"), 'for f; do :; done; echo "loading"; echo "{\\"text\\": \\" $(/usr/bin/wc -c < $f) $(basename $f .wav | cut -c1-7)\\"}"');
    expect((await api("", "PATCH", { hear: { provider: "local", model: "parakeet" } })).status).toBe(409); // not here yet
    drop = 2;
    const asked = await api("/local/parakeet", "POST");
    expect(asked.body.local.parakeet).toMatchObject({ here: true, ready: false, total: 300_005, error: null });
    await brought();
    expect(served).toEqual(["encoder.int8.onnx 0", "encoder.int8.onnx 100000", "encoder.int8.onnx 200000", "tokens.txt 0"]);
    expect((await api("")).body).toMatchObject({ hear: { provider: "local", model: "parakeet" }, local: { parakeet: { ready: true, got: null, error: null } } });
    expect(await hearHere("parakeet", speech, "pt-BR", on)).toBe(`${speech.length} pockon-`);
    expect((await readdir(tmpdir())).filter((f) => /^pockon-.*\.wav$/.test(f))).toEqual([]);
  });

  test("taken away, the light one hears again", async () => {
    const v = await api("/local/parakeet", "DELETE");
    expect(v.body).toMatchObject({ hear: { provider: "local", model: "tinyasr" }, local: { parakeet: { ready: false } } });
    expect(await Bun.file(join(LOCAL.kept, "tokens.txt")).exists()).toBe(false);
  });

  test("a damaged one is not kept, a server that starts over is followed, and too little memory is said", async () => {
    const sum = LOCAL.files[1]!.sha256, done = async () => {};
    LOCAL.files[1]!.sha256 = "0";
    (drop = 1), (whole = true);
    bring(done);
    await brought();
    expect((await api("")).body.local.parakeet.error).toBe("O modelo chegou com defeito. Tente de novo.");
    expect(ready("parakeet")).toBe(false);
    LOCAL.files[1]!.sha256 = sum;
    bring(done);
    await brought();
    expect(ready("parakeet")).toBe(true);
    await rm(join(LOCAL.kept, "tokens.txt"));
    LOCAL.files[1]!.name = "moved.txt";
    bring(done);
    await brought();
    expect((await api("")).body.local.parakeet.error).toBe("Este modelo não está mais no endereço dele. Atualize o Pockon.");
    LOCAL.files[1]!.name = "tokens.txt";
    LOCAL.memory = Number.MAX_VALUE;
    bring(done);
    await brought();
    expect((await api("")).body.local.parakeet.error).toContain("pouca memória");
  });
});
