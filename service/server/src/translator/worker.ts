// The boxes where the plugins' translators run: QuickJS inside WebAssembly, in a thread of its own. A box has no network,
// files, clock to wait on, nor anything of the service: only text that comes in and text that goes out. What the text may
// ask for is decided outside, in box.ts.
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten-core";
import { createCipheriv, createDecipheriv, createECDH, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign } from "node:crypto";
import { gunzipSync } from "node:zlib";
import inside from "./inside.js" with { type: "text" };

const MEMORY = 32 << 20, STACK = 256 << 10, TURN_MS = 500, OUT_MAX = 1 << 20;

export type ToWorker = { box: string; open?: string; in?: string; close?: true };
export type FromWorker = { box: string; out?: string; died?: string };

declare const self: { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker): void };

// What a platform that encrypts end to end needs, and QuickJS does not have. It only turns bytes into bytes.
const PUBLIC = Buffer.from("302a300506032b656e032100", "hex"), SECRET = Buffer.from("302e020100300506032b656e04220420", "hex"); // X25519, before the 32 bytes of a key
const BYTES_MAX = 8 << 20;
/** The public half of a P-256 key: x and y, 32 bytes each. */
function verifier(key: Uint8Array) {
  const c = createECDH("prime256v1");
  c.setPrivateKey(key);
  return c.getPublicKey().subarray(1);
}
const url64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const TOOLS: Record<string, (...a: any[]) => Uint8Array | string | null> = {
  text: (b: Uint8Array) => new TextDecoder().decode(b),
  bytes: (s: string) => new TextEncoder().encode(s),
  base64: (b: Uint8Array) => Buffer.from(b).toString("base64"),
  unbase64: (s: string) => Buffer.from(s, "base64"), // both alphabets
  random: (n: number) => randomBytes(Math.min(Math.max(n | 0, 1), 1024)),
  secret: () => generateKeyPairSync("x25519").privateKey.export({ type: "pkcs8", format: "der" }).subarray(16),
  public: (k: Uint8Array) => createPublicKey(createPrivateKey({ key: Buffer.concat([SECRET, k]), type: "pkcs8", format: "der" })).export({ type: "spki", format: "der" }).subarray(12),
  shared: (mine: Uint8Array, theirs: Uint8Array) =>
    diffieHellman({ privateKey: createPrivateKey({ key: Buffer.concat([SECRET, mine]), type: "pkcs8", format: "der" }), publicKey: createPublicKey({ key: Buffer.concat([PUBLIC, theirs]), type: "spki", format: "der" }) }),
  signer: () => Buffer.from((generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }) as { d: string }).d, "base64url"),
  verifier,
  sign(key: Uint8Array, data: Uint8Array) {
    const xy = verifier(key), jwk = { kty: "EC", crv: "P-256", d: url64(key), x: url64(xy.subarray(0, 32)), y: url64(xy.subarray(32)) };
    return sign("sha256", data, { key: createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  },
  sha256: (b: Uint8Array) => createHash("sha256").update(b).digest(),
  hkdf: (key: Uint8Array, salt: Uint8Array, info: Uint8Array, n: number) => new Uint8Array(hkdfSync("sha256", key, salt, info, Math.min(n | 0, 1024))),
  seal(key: Uint8Array, iv: Uint8Array, data: Uint8Array, aad: Uint8Array) {
    const c = createCipheriv("aes-256-gcm", key, iv).setAAD(aad), body = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([body, c.getAuthTag()]);
  },
  open(key: Uint8Array, iv: Uint8Array, data: Uint8Array, aad: Uint8Array) {
    if (data.length < 16) return null;
    const d = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 }).setAAD(aad).setAuthTag(data.subarray(-16));
    try {
      return Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
    } catch {
      return null;
    }
  },
  gunzip: (b: Uint8Array) => gunzipSync(b, { maxOutputLength: BYTES_MAX }),
};

type Box = { rt: QuickJSRuntime; cx: QuickJSContext; give?: QuickJSHandle; until: number; over?: string };
const boxes = new Map<string, Box>();
const quick = newQuickJSWASMModuleFromVariant(variant as never);

function close(id: string) {
  const b = boxes.get(id);
  if (!b) return;
  boxes.delete(id);
  b.give?.dispose();
  b.cx.dispose();
  b.rt.dispose();
}

/** One turn: `run`, then what it left ready to go on. */
function turn(id: string, b: Box, run: () => ReturnType<QuickJSContext["evalCode"]>, keep = false) {
  b.until = performance.now() + TURN_MS;
  let error: string | undefined;
  const r = run();
  if (r.error) (error = String(b.cx.dump(r.error)?.message ?? "error")), r.error.dispose();
  else if (keep) b.give = r.value;
  else r.value.dispose();
  if (!error) {
    const jobs = b.rt.executePendingJobs();
    if (jobs.error) (error = String(b.cx.dump(jobs.error)?.message ?? "error")), jobs.error.dispose();
  }
  if ((error = b.over ?? error)) close(id), self.postMessage({ box: id, died: error.slice(0, 300) });
  return !error;
}

self.onmessage = async ({ data: m }) => {
  const Q = await quick;
  if (m.close) return close(m.box);
  if (m.open !== undefined) {
    close(m.box);
    const rt = Q.newRuntime();
    rt.setMemoryLimit(MEMORY);
    rt.setMaxStackSize(STACK);
    const cx = rt.newContext(), b: Box = { rt, cx, until: 0 };
    // Whoever takes too long is closed, whatever the code did with the interruption.
    rt.setInterruptHandler(() => performance.now() > b.until && !!(b.over = "it took too long"));
    boxes.set(m.box, b);
    cx.newFunction("__out", (h) => {
      const text = cx.getString(h);
      if (text.length > OUT_MAX) b.over = "it sent too much";
      else self.postMessage({ box: m.box, out: text });
    }).consume((f) => cx.setProp(cx.global, "__out", f));
    cx.newFunction("__tool", (name, ...given) => {
      try {
        const args = given.map((h) => {
          if (cx.typeof(h) !== "object") return cx.dump(h);
          const l = cx.getArrayBuffer(h), copy = Uint8Array.from(l.value);
          l.dispose();
          return copy;
        });
        const r = TOOLS[cx.getString(name)]!(...args);
        if (r === null) return cx.null;
        if (typeof r === "string") return cx.newString(r);
        return cx.newArrayBuffer(Uint8Array.from(r).buffer);
      } catch {
        return { error: cx.newError("the bytes are not right for this") };
      }
    }).consume((f) => cx.setProp(cx.global, "__tool", f));
    if (turn(m.box, b, () => cx.evalCode(inside, "pockon.js"), true)) turn(m.box, b, () => cx.evalCode(m.open!, "translator.js"));
    return;
  }
  const b = boxes.get(m.box);
  if (b && m.in !== undefined) turn(m.box, b, () => b.cx.newString(m.in!).consume((t) => b.cx.callFunction(b.give!, b.cx.undefined, t)));
};
