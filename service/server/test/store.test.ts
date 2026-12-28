import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { platformLink, platformTranslator, user } from "../src/db/schema";
import { refreshLinks, translatorsFromStore } from "../src/plugins";
import { readPackage } from "../src/plugins/package";
import { refreshStore, storeStatus } from "../src/plugins/store";
import { repos, setStore, spoilStore } from "./fake-github";
import { call, ownerCookie } from "./helpers";

const dir = `${import.meta.dir}/../library`;
const level = readFileSync(`${dir}/${readdirSync(dir).find((f) => f.startsWith("level-"))}`);

// A package like Level, with another id and version.
function made(id: string, version: string) {
  const size = level.readUInt32LE(8), f = Buffer.from(level.subarray(0, size));
  f.fill(0, 24, 64), f.write(id, 24), f.write(version, 48), f.writeUInt32LE(0, 124), f.writeUInt32LE(0, 12);
  f.writeUInt32LE(crc32(f.subarray(0, 128 + f.readUInt16LE(6) * 44)), 12);
  return new Uint8Array(f);
}

let cookie = "";
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});
afterAll(async () => {
  setStore(null);
  await refreshStore();
});
type Shown = { id: string; plugin: string; version: string; mine: boolean };
const state = async () => (await call("/api/plugins", { cookie })).json();
const shown = async (plugin: string) => ((await state()).packages as Shown[]).filter((p) => p.plugin === plugin && !p.mine).map((p) => p.version);

test("a new plugin and a new version show up by themselves; an older one does not", async () => {
  setStore({ "kite-1.0.0.pockon": made("kite", "1.0.0"), "level-9.0.0.pockon": made("level", "9.0.0"), "dice-0.0.1.pockon": made("dice", "0.0.1") });
  await refreshStore();
  expect(storeStatus()).toEqual({ plugins: 3, error: null });
  expect(await shown("kite")).toEqual(["1.0.0"]);
  expect(await shown("level")).toEqual(["9.0.0"]);
  expect(await shown("dice")).not.toEqual(["0.0.1"]);
});

test("a gadget is offered the update, and gets the store's file", async () => {
  const g = await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.3.3" } })).json();
  const status = (extra = {}) => call("/api/device/status", { token: g.token, body: { version: "0.3.3", model: "waveshare-154", language: "en", ...extra } });
  const { code } = await (await status({ wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(200);
  const on = { id: "level", version: readPackage(new Uint8Array(level)).version, name: "Level", state: "on", signed: false, size: 4096 };
  const has = (p: object) => call("/api/device/plugins", { token: g.token, body: { chip: 9, api: readPackage(new Uint8Array(level)).api, free: 7_000_000, largest: 7_000_000, list: [p] } });
  await has({ ...on, signed: true }); // the store's here is not signed: no update of a reviewed one
  expect((await state()).gadgets.find((x: { id: string }) => x.id === g.id).plugins.list[0].update).toBeNull();
  await has(on);
  const there = (await state()).gadgets.find((x: { id: string }) => x.id === g.id);
  expect(there.plugins.list[0].update).toBe("store:level-9.0.0.pockon");

  expect((await call(`/api/plugins/${encodeURIComponent("store:level-9.0.0.pockon")}/install`, { cookie, body: { gadgets: [g.id] } })).status).toBe(200);
  const { plugin } = await (await status()).json();
  const get = () => call(`/api/device/plugins/${plugin.id}`, { token: g.token });
  expect(new Uint8Array(await (await get()).arrayBuffer())).toEqual(made("level", "9.0.0"));

  spoilStore("level-9.0.0.pockon", made("level", "9.0.1"));
  expect((await get()).status).toBe(424);
});

// A plugin of a platform, with only what the service reads: how one connects, and the translator.
function talks(id: string, version: string, code: string) {
  const { connect } = JSON.parse(readFileSync(`${import.meta.dir}/../../../plugins/tucano/manifest.json`, "utf8"));
  const parts: [number, string, Buffer][] = [[6, "", Buffer.from(JSON.stringify(connect))], [8, "js", Buffer.from(code)]];
  const head = Buffer.alloc(128 + 44 * parts.length);
  head.write("PKON"), head.writeUInt16LE(2, 4), head.writeUInt16LE(parts.length, 6);
  head.writeUInt16LE(9, 20), head.write(id, 24), head.write(version, 48);
  let at = head.length;
  parts.forEach(([kind, name, body], i) => {
    const p = head.subarray(128 + 44 * i);
    p.writeUInt32LE(kind, 0), p.write(name, 4), p.writeUInt32LE(at, 32), p.writeUInt32LE(body.length, 36), p.writeUInt32LE(crc32(body), 40);
    at += body.length;
  });
  head.writeUInt32LE(at, 8), head.writeUInt32LE(crc32(head), 12);
  return new Uint8Array(Buffer.concat([head, ...parts.map((p) => p[2])]));
}

test("a connected plugin gets the translator of the version that the store has now", async () => {
  const [me] = await db.select({ id: user.id }).from(user).limit(1), id = crypto.randomUUID();
  await db.insert(platformLink).values({ id, userId: me!.id, pluginId: "parrot", name: "Parrot", server: "https://parrot.test", path: "/", clientId: "", tokens: "", secret: "", lost: true });
  await db.insert(platformTranslator).values({ linkId: id, version: "0.2.0", signed: false, code: "old" });
  const runs = async () => (await db.select().from(platformTranslator).where(eq(platformTranslator.linkId, id)))[0];
  setStore({ "parrot-0.3.0.pockon": talks("parrot", "0.3.0", "new") });
  await refreshStore(), await translatorsFromStore();
  expect(await runs()).toMatchObject({ version: "0.3.0", code: "new" });
  setStore({ "parrot-0.1.0.pockon": talks("parrot", "0.1.0", "older") });
  await refreshStore(), await translatorsFromStore();
  expect(await runs()).toMatchObject({ version: "0.3.0", code: "new" });
  await db.delete(platformLink).where(eq(platformLink.id, id));
});

test("a file that is not the listed one is left out, and the others stay", async () => {
  setStore({ "kite-1.0.0.pockon": made("kite", "1.0.0"), "wind-1.0.0.pockon": made("wind", "1.0.0") });
  spoilStore("wind-1.0.0.pockon", made("wind", "6.6.6"));
  await refreshStore();
  expect(await shown("kite")).toEqual(["1.0.0"]);
  expect(await shown("wind")).toEqual([]);
  expect(storeStatus().error).toContain("wind-1.0.0.pockon");
});

test("a store that breaks keeps what was known; one that is gone leaves the service's own", async () => {
  spoilStore("store.json", new TextEncoder().encode("{}"));
  await refreshStore();
  expect(await shown("kite")).toEqual(["1.0.0"]);
  setStore(null);
  await refreshStore();
  expect(await shown("kite")).toEqual([]);
  expect((await shown("level")).length).toBe(1);
});

const link = (text: string) => call("/api/plugins/link", { cookie, body: { link: text } });

test("a link brings the plugin of someone's repository, and its new versions show as they come", async () => {
  repos.set("maria/kite@latest", { "kite.pockon": made("kite", "1.0.0"), "kite-host.pockon": made("kite", "1.0.0"), "notes.txt": new Uint8Array(3) });
  const r = await link("https://github.com/maria/kite/");
  expect(r.status).toBe(201);
  const { added, packages } = await r.json();
  const kite = () => state().then((s) => s.packages.find((p: { id: string }) => p.id === added));
  expect(packages.find((p: { id: string }) => p.id === added)).toMatchObject({ plugin: "kite", version: "1.0.0", signed: false, mine: true, source: "maria/kite" });

  repos.set("maria/kite@latest", { "kite.pockon": made("kite", "1.2.0"), "other.pockon": made("other", "1.0.0") });
  await refreshLinks();
  expect((await kite()).version).toBe("1.2.0");
  expect((await state()).packages.some((p: { plugin: string }) => p.plugin === "other")).toBe(false);
  repos.set("maria/kite@latest", { "kite.pockon": made("kite", "1.1.0") });
  await refreshLinks();
  repos.delete("maria/kite@latest");
  await refreshLinks();
  expect((await kite()).version).toBe("1.2.0");
});

test("a link to one release stays on it; one release may have several plugins", async () => {
  repos.set("maria/kite@v1", { "wind.pockon": made("wind", "1.0.0"), "rain.pockon": made("rain", "1.0.0") });
  const r = await (await link("github.com/maria/kite/releases/tag/v1")).json();
  expect(r.count).toBe(2);
  expect(r.added).toBeUndefined();
  expect(r.packages.find((p: { plugin: string }) => p.plugin === "rain").source).toBeNull();
});

test("a link that is not a plugin's says why, and only GitHub is asked", async () => {
  repos.set("maria/empty@latest", { "notes.txt": new Uint8Array(3) }).set("maria/broken@latest", { "x.pockon": new Uint8Array(300) });
  for (const [text, words] of [
    ["maria", "github.com/fulano"], ["http://127.0.0.1/maria/kite", "github.com/fulano"], ["https://github.com.evil.com/a/b", "github.com/fulano"],
    ["https://github.com/a/..", "github.com/fulano"], ["github.com/maria/nothing", "não existe"], ["github.com/maria/empty", ".pockon"], ["github.com/maria/broken", "defeito"],
  ] as const) {
    const r = await link(text);
    expect([text, r.status]).toEqual([text, 400]);
    expect((await r.json()).error).toContain(words);
  }
  expect((await call("/api/plugins/link", { body: { link: "github.com/maria/kite" } })).status).toBe(401);
});
