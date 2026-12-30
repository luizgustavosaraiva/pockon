import { beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { device } from "../src/db/schema";
import { call, ownerCookie } from "./helpers";

let cookie = "";

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});

async function register() {
  const res = await call("/api/device/register", { body: { board: "waveshare-s3-lcd-1.54", version: "0.1.0" } });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; token: string; statusEvery: number };
}

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", battery: 80, charging: false, ssid: "Casa", rssi: -55, ip: "192.168.0.9", ...extra } });

describe("a gadget on its own", () => {
  test("registers and gets a token, kept only as a hash", async () => {
    const g = await register();
    expect(g.token.length).toBeGreaterThan(40);
    expect(g.statusEvery).toBe(60);
    const [row] = await db.select().from(device).where(eq(device.id, g.id));
    expect(row!.tokenHash).not.toBe(g.token);
  });

  test("tells its language; one that does not is Portuguese, and an unknown one is left out", async () => {
    const languageOf = async (id: string) => (await db.select().from(device).where(eq(device.id, id)))[0]!.language;
    const old = await register();
    expect(await languageOf(old.id)).toBe("pt-BR");
    await status(old.token);
    expect(await languageOf(old.id)).toBe("pt-BR");
    const res = await call("/api/device/register", { body: { board: "b", version: "0.4.0", language: "en" } });
    const g = (await res.json()) as { id: string; token: string };
    expect(await languageOf(g.id)).toBe("en");
    expect((await status(g.token, { language: "pt-BR" })).status).toBe(200);
    expect(await languageOf(g.id)).toBe("pt-BR");
    await status(g.token, { language: "en" });
    expect((await status(g.token, { language: "tlh" })).status).toBe(200);
    expect(await languageOf(g.id)).toBe("en");
    // One without words here is kept: the gadget shows it, and what the service writes comes in English.
    await status(g.token, { language: "fr" });
    expect(await languageOf(g.id)).toBe("fr");
  });

  test("a bad registration is refused", async () => {
    expect((await call("/api/device/register", { body: { board: "" } })).status).toBe(400);
  });

  test("status needs its token", async () => {
    expect((await call("/api/device/status", { body: { version: "1" } })).status).toBe(401);
    const res = await status("not-a-token");
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("UNKNOWN_DEVICE");
  });

  test("without an owner it gets a code only when it asks, and a new one each time", async () => {
    const g = await register();
    expect(await (await status(g.token)).json()).toEqual({ paired: false, statusEvery: 60 });
    const first = await (await status(g.token, { wantCode: true })).json();
    expect(first.code).toMatch(/^\d{6}$/);
    expect(first.codeExpiresIn).toBe(600);
    const again = await (await status(g.token, { wantCode: true })).json();
    expect(again.code).toMatch(/^\d{6}$/); // it asks because it has none: its screen was closed, and opened again
    expect(again.code).not.toBe(first.code);
    expect((await (await status(g.token)).json()).code).toBeUndefined();
  });
});

describe("pairing", () => {
  test("the dashboard needs a login", async () => {
    expect((await call("/api/devices")).status).toBe(401);
    expect((await call("/api/devices/pair", { body: { code: "123456" } })).status).toBe(401);
  });

  test("a wrong or malformed code is refused in words", async () => {
    const bad = await call("/api/devices/pair", { cookie, body: { code: "12" } });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("BAD_CODE");
    const wrong = await call("/api/devices/pair", { cookie, body: { code: "000000" } });
    expect(wrong.status).toBe(404);
    expect((await wrong.json()).code).toBe("WRONG_CODE");
  });

  test("the code pairs the gadget; the gadget then learns its owner", async () => {
    const g = await register();
    const { code } = await (await status(g.token, { wantCode: true })).json();
    // The link in the QR code: which gadget it is, and nothing linked by looking.
    expect((await call("/api/devices/pair/look", { body: { code } })).status).toBe(401);
    expect((await call("/api/devices/pair/look", { cookie, body: { code: "000000" } })).status).toBe(404);
    const seen = await call("/api/devices/pair/look", { cookie, body: { code } });
    expect(Object.keys(await seen.json())).toEqual(["board"]);
    expect((await (await call("/api/devices", { cookie })).json()).devices).toEqual([]);
    const res = await call("/api/devices/pair", { cookie, body: { code: `${code.slice(0, 3)} ${code.slice(3)}`, name: "Mesa" } });
    expect(res.status).toBe(200);
    const { device: d } = await res.json();
    expect(d).toMatchObject({ id: g.id, name: "Mesa", online: true, battery: 80, wifi: { ssid: "Casa", rssi: -55 } });
    expect(await (await status(g.token)).json()).toEqual({ paired: true, owner: "Dona", name: "Mesa", messages: [], voice: false, hears: false, statusEvery: 60 });
    // The code is spent.
    expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(404);
    const list = await (await call("/api/devices", { cookie })).json();
    expect(list.devices.map((x: { id: string }) => x.id)).toContain(g.id);
  });

  test("an expired code does not pair", async () => {
    const g = await register();
    const { code } = await (await status(g.token, { wantCode: true })).json();
    setSystemTime(new Date(Date.now() + 11 * 60 * 1000));
    try {
      expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(404);
      // and the gadget gets a new one
      const renewed = await (await status(g.token, { wantCode: true })).json();
      expect(renewed.code).toMatch(/^\d{6}$/);
      expect(renewed.code).not.toBe(code);
    } finally {
      setSystemTime();
    }
  });

  test("a gadget seen long ago shows offline", async () => {
    const g = await register();
    const { code } = await (await status(g.token, { wantCode: true })).json();
    await call("/api/devices/pair", { cookie, body: { code } });
    await db.update(device).set({ lastSeenAt: new Date(Date.now() - 10 * 60 * 1000) }).where(eq(device.id, g.id));
    const list = await (await call("/api/devices", { cookie })).json();
    expect(list.devices.find((x: { id: string }) => x.id === g.id).online).toBe(false);
  });

  test("rename and remove", async () => {
    const g = await register();
    const { code } = await (await status(g.token, { wantCode: true })).json();
    await call("/api/devices/pair", { cookie, body: { code } });
    const renamed = await call(`/api/devices/${g.id}`, { method: "PATCH", cookie, body: { name: "Cozinha" } });
    expect((await renamed.json()).device.name).toBe("Cozinha");
    expect((await call(`/api/devices/${g.id}`, { method: "PATCH", cookie, body: { name: "" } })).status).toBe(400);
    expect((await call(`/api/devices/${g.id}`, { method: "DELETE", cookie })).status).toBe(200);
    expect(await (await status(g.token)).json()).toEqual({ paired: false, statusEvery: 60 });
    expect((await call(`/api/devices/${g.id}`, { method: "DELETE", cookie })).status).toBe(404);
  });

  test("ten wrong codes in a row are the limit, for 10 minutes", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call("/api/devices/pair", { cookie, body: { code: "999999" } })).status;
    expect(last).toBe(429);
    const g = await register();
    setSystemTime(new Date(Date.now() + 11 * 60 * 1000));
    try {
      const { code } = await (await status(g.token, { wantCode: true })).json();
      expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(200);
    } finally {
      setSystemTime();
    }
  });
});
