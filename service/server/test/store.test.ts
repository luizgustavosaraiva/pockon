import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { migrateDb } from "../src/db";
import { refreshStore, storeStatus } from "../src/plugins/store";
import { setStore, spoilStore } from "./fake-github";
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
  const on = { id: "level", version: "1.0.0", name: "Level", state: "on", signed: true, size: 4096 };
  await call("/api/device/plugins", { token: g.token, body: { chip: 9, api: [0, 5], free: 7_000_000, largest: 7_000_000, list: [on] } });
  const there = (await state()).gadgets.find((x: { id: string }) => x.id === g.id);
  expect(there.plugins.list[0].update).toBe("store:level-9.0.0.pockon");

  expect((await call(`/api/plugins/${encodeURIComponent("store:level-9.0.0.pockon")}/install`, { cookie, body: { gadgets: [g.id] } })).status).toBe(200);
  const { plugin } = await (await status()).json();
  const get = () => call(`/api/device/plugins/${plugin.id}`, { token: g.token });
  expect(new Uint8Array(await (await get()).arrayBuffer())).toEqual(made("level", "9.0.0"));

  spoilStore("level-9.0.0.pockon", made("level", "9.0.1"));
  expect((await get()).status).toBe(502);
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
