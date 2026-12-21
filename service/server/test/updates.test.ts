import { beforeAll, describe, expect, test } from "bun:test";
import { migrateDb } from "../src/db";
import { newer, refreshReleases } from "../src/releases";
import { setRelease } from "./fake-github";
import { call, ownerCookie } from "./helpers";

let cookie = "";
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", model: "waveshare-154", battery: 80, ...extra } });

async function pairedGadget() {
  const reg = await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.1.0" } })).json();
  const { code } = await (await status(reg.token, { wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code } })).status).toBe(200);
  return reg as { id: string; token: string };
}
const card = async (id: string) =>
  ((await (await call("/api/devices", { cookie })).json()).devices as { id: string; update: unknown; updating: unknown }[]).find(
    (d) => d.id === id,
  )!;
const IMAGE = new TextEncoder().encode("firmware 0.2.0 for the waveshare");

describe("versions", () => {
  test("newer follows semantic versions", () => {
    expect(newer("0.2.0", "0.1.0")).toBe(true);
    expect(newer("0.10.0", "0.9.9")).toBe(true);
    expect(newer("0.1.0", "0.1.0")).toBe(false);
    expect(newer("0.1.0", "0.2.0")).toBe(false);
    expect(newer("0.2.0", "0.2.0-dev")).toBe(true);
    expect(newer("0.2.0-dev", "0.2.0")).toBe(false);
    expect(newer("0.0.1", "0.0.0-dev")).toBe(true);
    expect(newer("not-a-version", "0.1.0")).toBe(false);
  });
});

describe("updates", () => {
  test("without a release nothing is offered", async () => {
    setRelease(null);
    await refreshReleases();
    const g = await pairedGadget();
    expect((await (await status(g.token)).json()).update).toBeUndefined();
    expect((await card(g.id)).update).toBeNull();
  });

  test("a release is offered to its board only, with where to download it and its hash", async () => {
    setRelease("0.2.0", { "waveshare-154": { file: "pockon-waveshare-154-0.2.0.bin", bytes: IMAGE } });
    await refreshReleases();
    const g = await pairedGadget();
    const { update } = await (await status(g.token)).json();
    expect(update.version).toBe("0.2.0");
    expect(update.size).toBe(IMAGE.length);
    expect(update.sha256).toBe(new Bun.CryptoHasher("sha256").update(IMAGE).digest("hex"));
    // The address is the release's: the gadget downloads from it (here through the fake's redirect).
    const file = await fetch(update.url);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(IMAGE);
    expect((await (await status(g.token, { model: "spotpear-154-muma" })).json()).update).toBeUndefined();
    expect((await (await status(g.token, { version: "0.2.0" })).json()).update).toBeUndefined();
    expect((await card(g.id)).update).toBeNull(); // it said it runs 0.2.0 now
  });

  test("the dashboard's Update reaches a waiting gadget at once, and the progress comes back", async () => {
    setRelease("0.2.0", { "waveshare-154": { file: "pockon-waveshare-154-0.2.0.bin", bytes: IMAGE } });
    await refreshReleases();
    const g = await pairedGadget();
    expect((await card(g.id)).update).toEqual({ version: "0.2.0", size: IMAGE.length });
    const waiting = status(g.token, { wait: 10 });
    await Bun.sleep(150);
    const t = Date.now();
    const asked = await call(`/api/devices/${g.id}/update`, { cookie, method: "POST" });
    expect(asked.status).toBe(200);
    const answer = await (await waiting).json();
    expect(Date.now() - t).toBeLessThan(2000);
    expect(answer.install).toBe(true);
    expect((await card(g.id)).updating).toMatchObject({ state: "requested", version: "0.2.0" });
    // The gadget starts, then comes back with the new version.
    const started = await (await status(g.token, { updating: "0.2.0" })).json();
    expect(started.install).toBeUndefined();
    expect((await card(g.id)).updating).toMatchObject({ state: "downloading" });
    await status(g.token, { version: "0.2.0" });
    expect((await card(g.id)).updating).toMatchObject({ state: "done", version: "0.2.0" });
  });

  test("a new release reaches a waiting gadget at once", async () => {
    setRelease(null);
    await refreshReleases();
    const g = await pairedGadget();
    const waiting = status(g.token, { wait: 10 });
    await Bun.sleep(150);
    setRelease("0.2.1", { "waveshare-154": { file: "pockon-waveshare-154-0.2.1.bin", bytes: IMAGE } });
    const t = Date.now();
    await refreshReleases();
    expect((await (await waiting).json()).update.version).toBe("0.2.1");
    expect(Date.now() - t).toBeLessThan(2000);
  });

  test("a failure on the gadget shows in the dashboard in its words", async () => {
    const g = await pairedGadget();
    await status(g.token, { updateFailed: { version: "0.2.0", why: "A versão 0.2.0 não ligou direito e o gadget voltou para a 0.1.0." } });
    expect((await card(g.id)).updating).toMatchObject({ state: "failed", why: expect.stringContaining("não ligou") });
  });

  test("Update is refused, in words, when up to date or offline", async () => {
    setRelease("0.2.0", { "waveshare-154": { file: "pockon-waveshare-154-0.2.0.bin", bytes: IMAGE } });
    await refreshReleases();
    const g = await pairedGadget();
    await status(g.token, { version: "0.2.0" });
    const up = await call(`/api/devices/${g.id}/update`, { cookie, method: "POST" });
    expect(up.status).toBe(409);
    expect((await up.json()).code).toBe("UP_TO_DATE");
  });

  test("a broken release keeps what was known and the health check says why", async () => {
    setRelease("0.2.0", { "waveshare-154": { file: "pockon-waveshare-154-0.2.0.bin", bytes: IMAGE } });
    await refreshReleases();
    setRelease("not-a-version", { "waveshare-154": { file: "x.bin", bytes: IMAGE } });
    await refreshReleases();
    const health = await (await call("/api/health")).json();
    expect(health.releases.latest).toBe("0.2.0");
    expect(health.releases.error).toContain("not x.y.z");
  });
});
