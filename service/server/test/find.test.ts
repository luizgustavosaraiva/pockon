import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { device } from "../src/db/schema";
import { call, OWNER, ownerCookie } from "./helpers";

let cookie = "";

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", battery: 80, ...extra } });

// A gadget with an owner, online.
async function pairedGadget() {
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status(reg.token, { wantCode: true })).json();
  const pair = await call("/api/devices/pair", { cookie, body: { code, name: "Mochila" } });
  expect(pair.status).toBe(200);
  return reg as { id: string; token: string };
}

const find = (id: string, method = "POST") => call(`/api/devices/${id}/find`, { cookie, method });
const card = async (id: string) =>
  ((await (await call("/api/devices", { cookie })).json()).devices as { id: string; find: unknown }[]).find(
    (d) => d.id === id,
  )!;

describe("find the gadget", () => {
  test("a waiting status request answers as soon as the dashboard asks", async () => {
    const g = await pairedGadget();
    const started = Date.now();
    const waiting = status(g.token, { wait: 10 });
    await Bun.sleep(150);
    expect((await find(g.id)).status).toBe(200);
    const answer = await (await waiting).json();
    expect(Date.now() - started).toBeLessThan(3000);
    expect(answer.find.by).toBe(OWNER.name);
    expect(answer.find.id).toBeString();
    expect((await card(g.id)).find).toMatchObject({ ringing: true });
  });

  test("with nothing new, the request waits; while ringing it answers at once only on a change", async () => {
    const g = await pairedGadget();
    let t = Date.now();
    await status(g.token, { wait: 1 });
    expect(Date.now() - t).toBeGreaterThanOrEqual(900);
    await find(g.id);
    const { find: f } = await (await status(g.token)).json();
    // The gadget already rings for this request: nothing new, so it waits.
    t = Date.now();
    const same = await (await status(g.token, { wait: 1, ringing: f.id })).json();
    expect(Date.now() - t).toBeGreaterThanOrEqual(900);
    expect(same.find.id).toBe(f.id);
    // The dashboard's Stop ends the wait and the request.
    const waiting = status(g.token, { wait: 10, ringing: f.id });
    await Bun.sleep(150);
    expect((await find(g.id, "DELETE")).status).toBe(200);
    t = Date.now();
    expect((await (await waiting).json()).find).toBeUndefined();
    expect(Date.now() - t).toBeLessThan(2000);
    expect((await card(g.id)).find).toMatchObject({ ringing: false, endedHow: "dashboard" });
  });

  test("who looks for it is named in the gadget's letters", async () => {
    const g = await pairedGadget(), name = (name: string) => call("/api/auth/update-user", { cookie, body: { name } });
    await name("Zoë");
    await find(g.id);
    expect((await (await status(g.token, { language: "fr" })).json()).find.by).toBe("Zoë");
    expect((await (await status(g.token, { language: "en" })).json()).find.by).toBe("Zoe");
    await name(OWNER.name);
  });

  test("a stop on the gadget reaches the dashboard, and only for the request it rang for", async () => {
    const g = await pairedGadget();
    await find(g.id);
    const { find: f } = await (await status(g.token)).json();
    await status(g.token, { found: { id: "another", how: "touch" } });
    expect((await card(g.id)).find).toMatchObject({ ringing: true });
    const after = await (await status(g.token, { found: { id: f.id, how: "touch" } })).json();
    expect(after.find).toBeUndefined();
    expect((await card(g.id)).find).toMatchObject({ ringing: false, endedHow: "touch" });
    expect((await status(g.token, { found: { id: f.id, how: "sneeze" } })).status).toBe(400);
  });

  test("an offline gadget is not asked, and the reason comes in words", async () => {
    const g = await pairedGadget();
    await db.update(device).set({ lastSeenAt: new Date(Date.now() - 10 * 60 * 1000) }).where(eq(device.id, g.id));
    const res = await find(g.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "OFFLINE" });
  });

  test("a request nobody heard stops counting after a while", async () => {
    const g = await pairedGadget();
    await find(g.id);
    await db.update(device).set({ findAt: new Date(Date.now() - 3 * 60 * 1000) }).where(eq(device.id, g.id));
    expect((await (await status(g.token)).json()).find).toBeUndefined();
    expect((await card(g.id)).find).toBeNull();
  });

  test("only the owner can ring it, and a gadget without an owner never rings", async () => {
    expect((await find("no-such-gadget")).status).toBe(404);
    const g = await pairedGadget();
    await find(g.id);
    expect((await call(`/api/devices/${g.id}`, { cookie, method: "DELETE" })).status).toBe(200);
    expect((await (await status(g.token)).json()).find).toBeUndefined();
  });
});
