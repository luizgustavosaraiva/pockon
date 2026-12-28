import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { FILE_MAX, gadgetPart, NotAPackage, readPackage, SIGNING_KEY } from "../src/plugins/package";
import { known } from "../src/plugins/permissions";
import { call, ORIGIN, ownerCookie } from "./helpers";

const here = import.meta.dir;
const core = (f: string) => readFileSync(`${here}/../../../gadget/include/pockon/${f}`, "utf8");
const bytes = (f: string) => new Uint8Array(readFileSync(f));
const LEVEL = readdirSync(`${here}/../library`).find((f) => f.startsWith("level-"))!;
const whole = bytes(`${here}/../library/${LEVEL}`), level = gadgetPart(whole); // what the store shows of it comes after

// The same package under another id, nobody's signature on it.
function unsigned(id: string, more = 0) {
  const f = Buffer.from(level), size = f.readUInt32LE(8), entries = f.readUInt16LE(6);
  const out = Buffer.concat([f.subarray(0, size), Buffer.alloc(more * 4096)]);
  out.fill(0, 24, 48), out.write(id, 24), out.writeUInt32LE(0, 124), out.writeUInt32LE(size + more * 4096, 8), out.writeUInt32LE(0, 12);
  out.writeUInt32LE(crc32(out.subarray(0, 128 + entries * 44)), 12);
  return new Uint8Array(out);
}

// What the store shows, put after a package as tools/plugin.py does.
const png = (w: number, h: number) => {
  const f = Buffer.alloc(29);
  f.write("\x89PNG\r\n\x1a\n", 0, "latin1"), f.write("IHDR", 12), f.writeUInt32BE(w, 16), f.writeUInt32BE(h, 20);
  return f;
};
const words = (more: object = {}) => Buffer.from(JSON.stringify({ tagline: "Vê o nível", about: "Um nível de bolha.", ...more }));
type Part = [kind: number, name: string, data: Buffer];
const shelf = (): Part[] => [[1, "", Buffer.from('{"category":"tools"}')], [2, "en", words({ tagline: "Level" })], [2, "pt-BR", words()], [3, "banner", png(1200, 500)], [3, "round-1", png(466, 466)]];
function withShop(gadget: Uint8Array, parts: Part[] = shelf(), of = gadget) {
  const first = 64 + parts.length * 44, head = Buffer.alloc(first), body = Buffer.concat(parts.map((p) => p[2]));
  head.write("PKSH"), head.writeUInt16LE(1, 4), head.writeUInt16LE(parts.length, 6), head.writeUInt32LE(first + body.length, 8);
  head.set(new Bun.CryptoHasher("sha256").update(of.subarray(0, Buffer.from(of).readUInt32LE(8))).digest(), 16);
  let at = first;
  parts.forEach(([kind, name, data], i) => {
    const e = 64 + i * 44;
    head.writeUInt32LE(kind, e), head.write(name, e + 4), head.writeUInt32LE(at, e + 32), head.writeUInt32LE(data.length, e + 36), head.writeUInt32LE(crc32(data), e + 40);
    at += data.length;
  });
  head.writeUInt32LE(crc32(head), 12);
  return new Uint8Array(Buffer.concat([gadget, head, body]));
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
  call("/api/device/plugins", { token, body: { chip: 9, api: readPackage(level).api, free: 7_000_000, largest: 7_000_000, list: [], ...extra } });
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

describe("what the store shows", () => {
  const swap = (i: number, part: Part) => shelf().map((p, at) => (at === i ? part : p));

  test("it is read beside the gadget's part, which stays the same", () => {
    const g = unsigned("shown"), file = withShop(g), p = readPackage(file);
    expect(p).toMatchObject({ id: "shown", size: g.length, sha256: readPackage(g).sha256, shop: { category: "tools", pictures: ["banner", "round-1"] } });
    expect(p.shop!.words["pt-BR"]!.tagline).toBe("Vê o nível");
    expect(p.whole).toBe(new Bun.CryptoHasher("sha256").update(file).digest("hex"));
    expect(readPackage(g).shop).toBeUndefined();
  });

  test("the steps to connect come with it, and a wrong one is refused", () => {
    const of = (steps: unknown) => withShop(unsigned("shown"), swap(1, [2, "en", words({ steps })]));
    const steps = [{ do: "Open it.", more: "Here." }, { do: "Copy the link." }];
    expect(readPackage(of(steps)).shop!.words.en!.steps).toEqual(steps);
    for (const bad of [[], [{ more: "x" }], [{ do: "x", link: "y" }], Array(6).fill({ do: "x" })]) expect(() => readPackage(of(bad))).toThrow();
  });

  test("nobody puts other words on a reviewed plugin, nor takes them to another one", () => {
    expect(readPackage(level).signed).toBe(true);
    expect(readPackage(whole)).toMatchObject({ signed: true, shop: { category: "tools" } });
    const changed = whole.slice();
    changed[changed.length - 1]! ^= 1; // the store's own signature
    expect(readPackage(changed).signed).toBe(false);
    expect(readPackage(withShop(level)).signed).toBe(false);
    expect(() => readPackage(withShop(unsigned("one"), shelf(), unsigned("two")))).toThrow(NotAPackage);
  });

  test("a defect, a field nobody knows or a picture of another size is refused", () => {
    const g = unsigned("shown"), file = withShop(g);
    for (const at of [g.length, g.length + 20, g.length + 100, file.length - 1]) {
      const bad = file.slice();
      bad[at]! ^= 1;
      expect(() => readPackage(bad)).toThrow(NotAPackage);
    }
    for (const n of [1, 63, 200]) expect(() => readPackage(file.slice(0, g.length + n))).toThrow();
    for (const parts of [
      swap(0, [1, "", Buffer.from('{"category":"cars"}')]),
      swap(1, [2, "en", words({ html: "<b>" })]),
      swap(1, [2, "en", Buffer.from("{")]),
      swap(1, [2, "pt", words()]), // English is always there
      swap(3, [3, "banner", png(10, 10)]),
      swap(3, [3, "../x", png(466, 466)]),
      swap(4, [3, "round-1", Buffer.from("<svg onload=alert(1)>")]),
    ])
      expect(() => readPackage(withShop(g, parts))).toThrow(NotAPackage);
  });

  test("the dashboard gets it, only its owner sees the pictures, and the gadget gets its own part", async () => {
    const g = unsigned("shown"), gadget = await pairedGadget();
    const { added, packages } = await (await send(withShop(g))).json();
    const { shop, size } = packages.find((p: { id: string }) => p.id === added);
    expect(size).toBe(g.length);
    expect(shop).toMatchObject({ category: "tools", tagline: "Vê o nível", hero: null, screens: [{ round: true }] });
    const pic = await call(shop.banner, { cookie });
    expect([pic.status, pic.headers.get("content-type"), pic.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"]);
    expect(Buffer.from(await pic.arrayBuffer())).toEqual(png(1200, 500));
    expect((await call(shop.banner)).status).toBe(401);
    expect((await call(shop.banner.replace("banner", "hero"), { cookie })).status).toBe(404);
    expect((await install(added, [gadget.id])).status).toBe(200);
    const { plugin } = await (await status(gadget.token)).json();
    expect(plugin).toMatchObject({ size: g.length, sha256: readPackage(g).sha256 });
    const got = await call(`/api/device/plugins/${plugin.id}`, { token: gadget.token });
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(g);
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
    const list = [{ id: "level", version: readPackage(level).version, name: "Level", state: "on", signed: true, size: level.length }];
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
    expect((await send(new Uint8Array(FILE_MAX + 1))).status).toBe(413);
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
    expect(await why()).toContain(`faltam ${Math.ceil(level.length / 4096) * 4} KB`);
    // Its own version before makes room for it.
    await report(g.token, { free: 0, largest: 0, list: [{ id: "level", version: "0.9.0", name: "Level", state: "on", signed: true, size: level.length }] });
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
