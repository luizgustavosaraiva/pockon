// A translator in its box (src/translator): what it can reach, and what happens when it breaks.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, verify } from "node:crypto";
import { gzipSync } from "node:zlib";
import { Away, callIt, isRunning, pair, run, stop, type Send } from "../src/translator/run";

const seen: { path: string; headers: Headers; body: string }[] = [];
let answer: (path: string) => Response = () => new Response("hi");
const platform = Bun.serve({ port: 0, hostname: "127.0.0.1", websocket: { open(w) { w.send("hello"); }, message(w, m) { if (m === "bye") return w.close(4001, "gone"); w.send(m); } }, async fetch(r, s) {
  if (r.headers.get("upgrade") && new URL(r.url).pathname === "/ws" && s.upgrade(r)) return void seen.push({ path: "/ws", headers: r.headers, body: "" }) as never;
  const path = new URL(r.url).pathname;
  seen.push({ path, headers: r.headers, body: await r.text() });
  return answer(path);
} });
const server = `http://127.0.0.1:${platform.port}`, sent: Send[] = [];
let kept: unknown = null, logins = 0;
const start = (code: string, login: (over: boolean) => Promise<Record<string, string> | null> = async () => ({ authorization: "Bearer secret" })) =>
  run("t", { name: "t", server, code, kept, login: (o) => (logins++, login(o)), send: async (e) => void sent.push(e), gadgets: async () => [], siblings: async () => [], keep: async (s) => void (kept = s) });
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(20); expect(ok()).toBe(true); };

beforeEach(() => { (seen.length = 0), (sent.length = 0), (kept = null), (logins = 0), (answer = () => new Response("hi")); });
afterAll(() => { stop("t"), platform.stop(true); });

test("it sees nothing of the service, and never the login", async () => {
  start(`pockon.plugin({ async ask() { return [typeof process, typeof Bun, typeof fetch, typeof require, typeof __out, (await pockon.http("/a", { method: "POST", json: { x: 1 } })).body] } })`);
  expect(await callIt("t", "ask")).toEqual(["undefined", "undefined", "undefined", "undefined", "undefined", "hi"]);
  expect(seen[0]).toMatchObject({ path: "/a", body: '{"x":1}' });
  expect(seen[0]!.headers.get("authorization")).toBe("Bearer secret");
});

test("it speaks only with the server the person connected", async () => {
  start(`pockon.plugin({ ask: (p) => pockon.http(p).then(() => "went", (e) => e.message) })`);
  for (const p of ["//evil.example/x", "/\\evil.example", "https://evil.example", "@evil.example", "", 7, null]) expect(await callIt("t", "ask", p)).toBe("a path starts with /");
  answer = () => Response.redirect("https://evil.example");
  expect(await callIt("t", "ask", "/a")).not.toBe("went");
});

test("one that never ends, or takes all the memory, is closed and starts again; the others go on", async () => {
  run("other", { name: "other", server, code: `pockon.plugin({ ask: () => "well" })`, kept: null, login: async () => ({}), send: async () => {}, gadgets: async () => [], siblings: async () => [], keep: async () => {} });
  start(`pockon.plugin({ ask(d) { if (d) return "alive"; for (;;); } })`);
  await expect(callIt("t", "ask")).rejects.toBeInstanceOf(Away);
  expect(await callIt("other", "ask")).toBe("well");
  await Bun.sleep(2100);
  expect(await callIt("t", "ask", 1)).toBe("alive");
  start(`pockon.plugin({ ask() { const a = []; for (;;) a.push(new Uint8Array(1e6).fill(1)); } })`);
  await expect(callIt("t", "ask")).rejects.toThrow();
  expect(await callIt("other", "ask")).toBe("well");
  stop("other");
}, 15_000);

test("a stream, cut anywhere, and what it keeps for the next time", async () => {
  const text = "event: hello\ndata: 7\n\n: nothing\r\n\r\ndata: a\ndata: é\n\n";
  answer = () => new Response(new ReadableStream({ async start(c) {
    for (const b of new TextEncoder().encode(text)) c.enqueue(new Uint8Array([b])), await Bun.sleep(0);
    c.close();
  } }));
  start(`pockon.plugin({ start(k) { pockon.send({ k }); pockon.keep({ n: 1 }); pockon.stream("/s", (name, data) => pockon.send([name, data])) } })`);
  await until(() => sent.length >= 4);
  expect(sent.map((s) => s.data)).toEqual([{ k: null }, ["hello", "7"], ["message", "a\né"], ["closed", ""]]);
  expect(kept).toEqual({ n: 1 });
  start(`pockon.plugin({ start(k) { pockon.send(k) } })`);
  await until(() => sent.length >= 5);
  expect(sent[4]!.data).toEqual({ n: 1 });
});

test("what it sends and keeps is written in its order, however long each takes", async () => {
  const wrote: unknown[] = [], slow = (v: unknown, ms: number) => Bun.sleep(ms).then(() => { if (v === 2) throw new Error("no room"); wrote.push(v); });
  run("t", { name: "t", server, code: `pockon.plugin({ start() { pockon.send(1); pockon.send(2); pockon.keep("a"); pockon.keep("b"); pockon.send(3) } })`, kept: null,
    login: async () => null, gadgets: async () => [], siblings: async () => [], send: (e) => slow(e.data, 60 / Number(e.data)), keep: (s) => slow(s, s === "a" ? 40 : 1) });
  await until(() => wrote.length >= 4);
  expect(wrote).toEqual([1, "a", "b", 3]);
});

test("it tells the person's other connections, and one that does not listen is no trouble", async () => {
  const more = (id: string, code: string, siblings: string[]) => run(id, { name: id, server, code, kept: null, login: async () => ({}), send: async (e) => void sent.push(e), gadgets: async () => [], siblings: async () => siblings, keep: async () => {} });
  more("hears", `pockon.plugin({ told: (d) => pockon.send({ heard: d }) })`, []);
  more("deaf", `pockon.plugin({ ask: () => "well" })`, []);
  more("tells", `pockon.plugin({ ask: (d) => (pockon.tell(d), "said") })`, ["deaf", "gone", "hears"]);
  expect(await callIt("tells", "ask", { at: "c1" })).toBe("said");
  await until(() => sent.length >= 1);
  expect(sent.map((s) => s.data)).toEqual([{ heard: { at: "c1" } }]);
  await callIt("tells", "ask", "x".repeat(20_000)); // more than it takes: not told
  expect(await callIt("deaf", "ask")).toBe("well");
  expect(sent.length).toBe(1);
  for (const id of ["hears", "deaf", "tells"]) stop(id);
});

test("a login that is over is renewed once, and then the person connects again", async () => {
  answer = () => new Response(null, { status: 401 });
  start(`pockon.plugin({ ask: () => pockon.http("/a").then((r) => r.status) })`, async (over) => (over ? null : { cookie: "a" }));
  await expect(callIt("t", "ask")).rejects.toThrow();
  expect([seen.length, logins, isRunning("t")]).toEqual([1, 2, false]);
});

test("a key refused for a moment is tried again, and only one refused for long is over", async () => {
  run("t", { name: "t", server, code: `pockon.plugin({ ask: () => pockon.http("/a").then((r) => r.status, (e) => e.message) })`, kept: null, fixed: 60,
    login: async (over) => (logins++, over ? null : { authorization: "key" }), send: async () => {}, gadgets: async () => [], siblings: async () => [], keep: async () => {} });
  const no = () => new Response(null, { status: 401 }), again = "the platform refused the login: trying again";
  answer = no;
  expect([await callIt("t", "ask"), await callIt("t", "ask")]).toEqual([again, again]);
  answer = () => new Response("hi");
  expect(await callIt("t", "ask")).toBe(200);
  answer = no; // counted from the start: the good answer came between
  await Bun.sleep(70);
  expect([await callIt("t", "ask"), await callIt("t", "ask"), await callIt("t", "ask")]).toEqual([again, again, again]);
  expect(isRunning("t")).toBe(true);
  await Bun.sleep(70);
  await expect(callIt("t", "ask")).rejects.toThrow();
  expect(isRunning("t")).toBe(false);
});

test("the time of a place, winter and summer", async () => {
  start(`pockon.plugin({ ask: (z, at) => pockon.offset(z, at) })`);
  expect(await callIt("t", "ask", "America/Sao_Paulo", Date.UTC(2026, 11, 26))).toBe(-180);
  expect(await callIt("t", "ask", "Europe/Lisbon", Date.UTC(2026, 6, 1))).toBe(60);
  await expect(callIt("t", "ask", "Nowhere/X", 0)).rejects.toThrow("unknown time zone");
});

test("a socket: with the login, both ways, text and bytes, and how it ended", async () => {
  start(`let s; pockon.plugin({ start() { s = pockon.socket("/ws", { headers: { "X-Mine": "1", cookie: "no" }, on: (name, d, code) => {
    pockon.send([name, d instanceof Uint8Array ? { bytes: [...d] } : d ?? null, code ?? null]);
    if (d === "hello") s.send(new Uint8Array([0, 255, 7]).subarray(1)); else if (d instanceof Uint8Array) s.send("bye");
  } }) } })`);
  await until(() => sent.length >= 4);
  expect(sent.map((s) => s.data)).toEqual([["open", null, null], ["message", "hello", null], ["message", { bytes: [255, 7] }, null], ["closed", "gone", 4001]]);
  expect(seen[0]!.headers.get("authorization")).toBe("Bearer secret"), expect(seen[0]!.headers.get("x-mine")).toBe("1"), expect(seen[0]!.headers.get("cookie")).toBe(null);
});

test("other addresses only as the package names them, and never with the login", async () => {
  const code = `pockon.plugin({ ask: (at) => new Promise((ok) => { pockon.socket(at, { on: (n, why) => ok(n + ": " + why) }) }), told: () => {} })`;
  const go = (hosts?: string[]) => run("t", { name: "t", server, code, kept: null, hosts, login: async () => (logins++, {}), send: async () => {}, gadgets: async () => [], siblings: async () => [], keep: async () => {} });
  go();
  expect(await callIt("t", "ask", "https://a.example.test/ws")).toBe("closed: a path starts with /");
  go(["https://*.relay.test", "https://one.test"]);
  for (const at of ["https://relay.test/x", "https://evilrelay.test/x", "https://a.relay.test:444/x", "https://a.relay.test@evil.test/", "https://evil.test/#.relay.test", "https://two.one.test/"])
    expect(await callIt("t", "ask", at)).toBe("closed: the package does not name this address");
  expect(await callIt("t", "ask", "http://a.relay.test/x")).toBe("closed: a path starts with /");
  expect(await callIt("t", "ask", "https://a.relay.test/x")).not.toContain("does not name"); // it went, and nobody is there
  expect(logins).toBe(0);
}, 20_000);

test("what it needs to encrypt, against Node's own", async () => {
  const them = generateKeyPairSync("x25519"), theirs = them.publicKey.export({ type: "spki", format: "der" }).subarray(12);
  start(`const { crypto: c, base64: b, unbase64: u, bytes, text } = pockon;
    pockon.plugin({ ask({ theirs, zipped }) {
      const mine = c.secret(), shared = c.shared(mine, u(theirs)), key = c.hkdf(shared, c.sha256(bytes("sal")), bytes("info"), 32), iv = new Uint8Array(12).fill(3);
      const box = c.seal(key, iv, bytes("olá 🐳"), bytes("head")), bad = box.slice(); bad[0] ^= 1;
      return { mine: b(c.public(mine)), box: b(box), back: text(c.open(key, iv, box, bytes("head"))), bad: c.open(key, iv, bad, bytes("head")), other: c.open(key, iv, box, bytes("x")), zip: text(c.gunzip(u(zipped))), random: c.random(9).length, zeros: [b(bytes("\\0a\\0\\0é\\0")), text(bytes("\\0a\\0\\0é\\0")) === "\\0a\\0\\0é\\0", bytes("").length] };
    } })`);
  const r = await callIt("t", "ask", { theirs: theirs.toString("base64"), zipped: gzipSync("x".repeat(5000)).toString("base64url") });
  const pub = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), Buffer.from(r.mine, "base64")]), type: "spki", format: "der" });
  const key = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: them.privateKey, publicKey: pub }), createHash("sha256").update("sal").digest(), "info", 32));
  const c = createCipheriv("aes-256-gcm", key, Buffer.alloc(12, 3)).setAAD(Buffer.from("head"));
  expect(r.box).toBe(Buffer.concat([c.update("olá 🐳"), c.final(), c.getAuthTag()]).toString("base64"));
  expect(r).toMatchObject({ back: "olá 🐳", bad: null, other: null, zip: "x".repeat(5000), random: 9, zeros: [Buffer.from("\0a\0\0é\0").toString("base64"), true, 0] });
  start(`pockon.plugin({ ask() { try { pockon.crypto.shared(new Uint8Array(3), new Uint8Array(3)) } catch (e) { return e.message } } })`);
  expect(await callIt("t", "ask")).toBe("the bytes are not right for this");
});

test("a signature that Node takes, and a login of its own whose refusal is only an answer", async () => {
  start(`const { crypto: c, bytes, base64 } = pockon;
    pockon.plugin({ async ask() { const k = c.signer(), r = await pockon.http("/token", { method: "POST", form: { a: "b c" }, headers: { authorization: "DPoP x", dpop: "p", cookie: "no", host: "no" } }); return { k: base64(c.verifier(k)), s: base64(c.sign(k, bytes("olá"))), n: k.length, status: r.status } } })`);
  answer = () => new Response("", { status: 401 });
  const r = await callIt("t", "ask"), xy = Buffer.from(r.k, "base64");
  expect(r).toMatchObject({ n: 32, status: 401 });
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: xy.subarray(0, 32).toString("base64url"), y: xy.subarray(32).toString("base64url") }, format: "jwk" });
  expect(verify("sha256", Buffer.from("olá"), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(r.s, "base64"))).toBe(true);
  expect(seen[0]).toMatchObject({ path: "/token", body: "a=b+c" });
  expect([logins, isRunning("t"), seen[0]!.headers.get("authorization"), seen[0]!.headers.get("dpop"), seen[0]!.headers.get("cookie")]).toEqual([0, true, "DPoP x", "p", null]);
});

test("pairing: the code goes in, what comes out is kept, and start() gets it", async () => {
  const code = `pockon.plugin({
    async pair(code, name) { if (code !== "good") throw new Error("no"); const at = await pockon.server(${JSON.stringify(server)}); return { token: (await pockon.http("/pair")).body, name, at } },
    start(kept, secret) { pockon.send({ secret }) }, ask: () => pockon.over() })`;
  const work = { name: "t", server: "https://first.test", code, hosts: [], own: true };
  const r = await pair(work, "good", "Pockon Mesa");
  expect(r).toEqual({ server, secret: { token: "hi", name: "Pockon Mesa", at: server } });
  await expect(pair(work, "bad", "x")).rejects.toThrow("no");
  await expect(pair({ ...work, code: `pockon.plugin({ pair: async () => pockon.server("http://evil.example") })` }, "a", "b")).rejects.toThrow("not an address");
  await expect(pair({ ...work, own: false }, "good", "x")).rejects.toThrow("not an address"); // the package lets nobody choose
  let over = 0;
  run("t", { ...work, server, secret: r.secret, kept: null, over: async () => over++, login: async () => ({}), send: async (e) => void sent.push(e), gadgets: async () => [], siblings: async () => [], keep: async () => {} });
  await until(() => sent.length === 1);
  expect(sent[0]!.data).toEqual({ secret: r.secret });
  await expect(callIt("t", "ask")).rejects.toThrow();
  expect([over, isRunning("t")]).toEqual([1, false]);
});
