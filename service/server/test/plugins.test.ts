import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { NotAPackage, PACKAGE_MAX, readPackage, SIGNING_KEY } from "../src/plugins/package";
import { known } from "../src/plugins/permissions";
import { call, ORIGIN, ownerCookie } from "./helpers";

const here = import.meta.dir;
const core = (f: string) => readFileSync(`${here}/../../../gadget/include/pockon/${f}`, "utf8");
const bytes = (f: string) => new Uint8Array(readFileSync(f));
const LEVEL = readdirSync(`${here}/../library`).find((f) => f.startsWith("level-"))!;
const level = bytes(`${here}/../library/${LEVEL}`);

// The same package under another id, nobody's signature on it.
function unsigned(id: string, more = 0) {
  const f = Buffer.from(level), size = f.readUInt32LE(8), entries = f.readUInt16LE(6);
  const out = Buffer.concat([f.subarray(0, size), Buffer.alloc(more * 4096)]);
  out.fill(0, 24, 48), out.write(id, 24), out.writeUInt32LE(0, 124), out.writeUInt32LE(size + more * 4096, 8), out.writeUInt32LE(0, 12);
  out.writeUInt32LE(crc32(out.subarray(0, 128 + entries * 44)), 12);
  return new Uint8Array(out);
}

let cookie = "";
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});

const send = (file: Uint8Array) =>
  app.fetch(new Request(`${ORIGIN}/api/plugins`, { method: "POST", headers: { origin: ORIGIN, cookie }, body: file as Uint8Array<ArrayBuffer> }));
const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.3.3", model: "waveshare-154", language: "en", ...extra } });
const report = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/plugins", { token, body: { chip: 9, api: [0, 5], free: 7_000_000, largest: 7_000_000, list: [], ...extra } });
const install = (id: string, gadgets: string[]) => call(`/api/plugins/${encodeURIComponent(id)}/install`, { cookie, body: { gadgets } });
const state = async () => (await call("/api/plugins", { cookie })).json();
const mine = async (id: string) => (await state()).gadgets.find((g: { id: string }) => g.id === id);

async function pairedGadget(reports = true) {
  const g = (await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.3.3" } })).json()) as { id: string; token: string };
  const { code } = await (await status(g.token, { wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(200);
  if (reports) expect((await report(g.token)).status).toBe(200);
  return g;
}

describe("the package", () => {
  test("the key and the permissions are the gadget's", () => {
    expect([...core("signing_key.h").matchAll(/0x([0-9a-f]{2})/g)].map((m) => m[1]).join("")).toBe(SIGNING_KEY);
    expect([...core("permissions.h").matchAll(/^PK_PERMISSION\(\w+, "([^"]+)"/gm)].map((m) => m[1]!)).toEqual(known);
  });

  test("every one that comes with the service is signed, and as its manifest says", () => {
    const files = readdirSync(`${here}/../library`);
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const f of files) {
      const p = readPackage(bytes(`${here}/../library/${f}`));
      const m = JSON.parse(readFileSync(`${here}/../../../plugins/${p.id}/manifest.json`, "utf8"));
      expect(f).toBe(`${m.id}-${m.version}.pockon`);
      expect(p).toMatchObject({ signed: true, version: m.version, author: m.author, permissions: m.permissions ?? [], chip: 9 });
      expect(p.icon).toMatch(/^(data:image\/png;base64,.+|[^:]{256})$/);
      expect(p.names["pt-BR"]).toBeTruthy();
    }
  });

  test("the slightest change takes the signature away, or the package", () => {
    const tail = level.slice();
    tail[tail.length - 1]! ^= 1;
    expect(readPackage(tail).signed).toBe(false);
    for (const at of [0, 30, 200, level.length - 100]) {
      const bad = level.slice();
      bad[at]! ^= 1;
      expect(() => readPackage(bad)).toThrow(NotAPackage);
    }
    for (const n of [0, 3, 100, 1000, level.length - 1]) expect(() => readPackage(level.slice(0, n))).toThrow();
    expect(readPackage(unsigned("other"))).toMatchObject({ id: "other", signed: false });
  });
});

describe("installing", () => {
  test("a person who is out sees nothing", async () => {
    expect((await call("/api/plugins")).status).toBe(401);
    expect((await call("/api/device/plugins", { token: "nobody", body: {} })).status).toBe(401);
  });

  test("a signed one reaches a waiting gadget at once, accepted, and it says how it went", async () => {
    const g = await pairedGadget();
    const shown = (await state()).packages.find((p: { plugin: string }) => p.plugin === "level");
    expect(shown).toMatchObject({ name: "Nível", signed: true, mine: false, permissions: [{ id: "motion:read", words: "Sentir o movimento" }] });
    const waiting = status(g.token, { wait: 10 });
    await Bun.sleep(150);
    const t = Date.now();
    expect((await install(shown.id, [g.id])).status).toBe(200);
    const { plugin } = await (await waiting).json();
    expect(Date.now() - t).toBeLessThan(2000);
    expect(plugin).toMatchObject({ do: "install", plugin: "level", name: "Level", size: level.length, allowed: true });
    expect((await mine(g.id)).jobs).toMatchObject([{ plugin: "level", what: "install", state: "asked" }]);
    const file = await call(`/api/device/plugins/${plugin.id}`, { token: g.token });
    expect(file.headers.get("content-length")).toBe(String(level.length));
    const got = new Uint8Array(await file.arrayBuffer());
    expect(got).toEqual(level);
    expect(new Bun.CryptoHasher("sha256").update(got).digest("hex")).toBe(plugin.sha256);
    // Asked again until the gadget tells: a restart in the middle loses nothing.
    expect((await (await status(g.token, { wait: 10 })).json()).plugin.id).toBe(plugin.id);
    const list = [{ id: "level", version: "1.0.0", name: "Level", state: "on", signed: true, size: level.length }];
    await report(g.token, { list, done: { id: plugin.id, ok: true } });
    expect((await (await status(g.token)).json()).plugin).toBeUndefined();
    expect(await mine(g.id)).toMatchObject({ plugins: { list }, jobs: [{ state: "done" }] });
    // And out again.
    expect((await call(`/api/plugins/on/${g.id}/level`, { cookie, method: "DELETE" })).status).toBe(200);
    const out = (await (await status(g.token)).json()).plugin;
    expect(out).toMatchObject({ do: "remove", plugin: "level", name: "Level" });
    await report(g.token, { done: { id: out.id, ok: true } });
    expect((await call(`/api/plugins/on/${g.id}/level`, { cookie, method: "DELETE" })).status).toBe(404);
  });

  test("a failure shows in the dashboard in the gadget's words", async () => {
    const g = await pairedGadget();
    await install(`library:${LEVEL}`, [g.id]);
    const { plugin } = await (await status(g.token)).json();
    await report(g.token, { done: { id: plugin.id, ok: false, why: "Não cabe: faltam 12 KB." } });
    expect((await mine(g.id)).jobs).toMatchObject([{ state: "failed", why: "Não cabe: faltam 12 KB." }]);
    expect((await (await status(g.token)).json()).plugin).toBeUndefined();
  });

  test("a file of one's own: kept, replaced by the next, never accepted for the gadget when unsigned", async () => {
    const sent = await (await send(unsigned("mine"))).json();
    const found = () => sent.packages.filter((p: { plugin: string }) => p.plugin === "mine");
    expect(found()).toMatchObject([{ id: sent.added, mine: true, signed: false }]);
    expect((await (await send(unsigned("mine", 1))).json()).added).toBe(sent.added);
    const g = await pairedGadget();
    await install(sent.added, [g.id]);
    const { plugin } = await (await status(g.token)).json();
    expect(plugin).toMatchObject({ plugin: "mine", allowed: false });
    expect((await (await call(`/api/device/plugins/${plugin.id}`, { token: g.token })).arrayBuffer()).byteLength).toBe(plugin.size);
    // Another gadget cannot take it, and nobody once it left the dashboard.
    const other = await pairedGadget();
    expect((await call(`/api/device/plugins/${plugin.id}`, { token: other.token })).status).toBe(404);
    await call(`/api/plugins/${sent.added}`, { cookie, method: "DELETE" });
    expect((await call(`/api/device/plugins/${plugin.id}`, { token: g.token })).status).toBe(404);
  });

  test("what is not a plugin is refused in words", async () => {
    for (const f of [new Uint8Array(0), new TextEncoder().encode("PKON"), new Uint8Array(5000).fill(7), level.slice(0, 2000)]) {
      const r = await send(f);
      expect(r.status).toBe(400);
      expect((await r.json()).code).toBe("NOT_A_PACKAGE");
    }
    expect((await send(new Uint8Array(PACKAGE_MAX + 1))).status).toBe(413);
  });

  test("one that does not fit, or is for another gadget, is refused before it is asked for", async () => {
    const g = await pairedGadget(false);
    const why = async () => (await (await install(`library:${LEVEL}`, [g.id])).json()).error as string;
    expect(await why()).toContain("só instala plugins pelo cabo");
    await report(g.token, { chip: 5 });
    expect(await why()).toContain("outro tipo de gadget");
    await report(g.token, { api: [0, 1] });
    expect(await why()).toContain("outra versão do Pockon");
    await report(g.token, { free: 2048, largest: 0 });
    expect(await why()).toContain("faltam 4 KB");
    // Its own version before makes room for it.
    await report(g.token, { free: 0, largest: 0, list: [{ id: "level", version: "0.9.0", name: "Level", state: "on", signed: true, size: 4000 }] });
    expect((await install(`library:${LEVEL}`, [g.id])).status).toBe(200);
    expect((await install(`library:${LEVEL}`, ["nobody's"])).status).toBe(404);
  });

  test("what was asked for a gadget leaves with it", async () => {
    const g = await pairedGadget();
    await install(`library:${LEVEL}`, [g.id]);
    await call(`/api/devices/${g.id}`, { cookie, method: "DELETE" });
    const { code, plugin } = await (await status(g.token, { wantCode: true })).json();
    expect(plugin).toBeUndefined();
    await call("/api/devices/pair", { cookie, body: { code } });
    expect((await (await status(g.token)).json()).plugin).toBeUndefined();
  });

  test("a request can be given up", async () => {
    const g = await pairedGadget();
    await install(`library:${LEVEL}`, [g.id]);
    expect((await call(`/api/plugins/jobs/${g.id}/level`, { cookie, method: "DELETE" })).status).toBe(200);
    expect((await (await status(g.token)).json()).plugin).toBeUndefined();
  });
});
