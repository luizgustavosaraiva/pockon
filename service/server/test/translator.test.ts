// A translator in its box (src/translator): what it can reach, and what happens when it breaks.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { Away, callIt, isRunning, run, stop, type Send } from "../src/translator/run";

const seen: { path: string; headers: Headers; body: string }[] = [];
let answer: (path: string) => Response = () => new Response("hi");
const platform = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(r) {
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

test("the time of a place, winter and summer", async () => {
  start(`pockon.plugin({ ask: (z, at) => pockon.offset(z, at) })`);
  expect(await callIt("t", "ask", "America/Sao_Paulo", Date.UTC(2026, 11, 26))).toBe(-180);
  expect(await callIt("t", "ask", "Europe/Lisbon", Date.UTC(2026, 6, 1))).toBe(60);
  await expect(callIt("t", "ask", "Nowhere/X", 0)).rejects.toThrow("unknown time zone");
});
