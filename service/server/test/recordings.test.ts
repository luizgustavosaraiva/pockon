// Recordings with minutes (docs/recorder.md), from the gadget's parts to the dashboard, with stand-ins for who hears
// (fake-voices.ts) and who writes (fake-brain.ts).
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { app } from "../src/app";
import { db, migrateDb } from "../src/db";
import { message, recorder, recording, recordingPart } from "../src/db/schema";
import { lookAtRecordings, rested, work } from "../src/recordings";
import { MODELS } from "../src/voice/models";
import { BASES } from "../src/voice/providers";
import { at as brainAt, brain, KEY as BRAIN_KEY } from "./fake-brain";
import { fake, KEY, RATE, server } from "./fake-voices";
import { call, ORIGIN, ownerCookie } from "./helpers";
import { spoken, talkAs } from "./talking";

let cookie = "", gadget = { id: "", token: "" }, part: Buffer, mute: Buffer, n = 0;
const json = async (r: Promise<Response>) => (await r).json() as Promise<any>;
const api = (path = "", method = "GET", body?: unknown) => call(`/api/recordings${path}`, { method, body, cookie });
const DAY = 24 * 60 * 60 * 1000;
const newId = () => `rec-test-0000-${String(++n).padStart(4, "0")}`;
const send = (id: string, seq: number, body: BodyInit = part, token = gadget.token, more = "") =>
  Promise.resolve(app.fetch(new Request(`${ORIGIN}/api/device/rec?id=${id}&seq=${seq}&at=${(seq - 1) * 1000}${more}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body })));
const end = (id: string) => call(`/api/device/rec/end?id=${id}`, { method: "POST", token: gadget.token });
const status = (more: object = {}) => json(call("/api/device/status", { token: gadget.token, body: { version: "0.3.13", ...more } }));
const one = async (id: string) => (await db.select().from(recording).where(eq(recording.id, id)))[0]!;
const until = async (ok: () => Promise<unknown>) => {
  for (let i = 0; i < 200; i++) if (await ok()) return; else await Bun.sleep(20);
  throw new Error("it did not happen in 4 seconds");
};
const MINUTES = {
  title: "Reunião de vendas", summary: "A equipe falou da loja nova.",
  decisions: ["Lançar a loja nova na sexta, só com Pix."],
  tasks: [{ who: "Bia", what: "revisar os preços" }, { what: "avisar a equipe" }],
};
const writes = (answer: unknown = MINUTES) => void (brain.json = [{ has: "the minutes of a recorded conversation", answer }]);
/** Recorded, sent and over. */
async function made(state = "ready") {
  const id = newId();
  for (const seq of [1, 2]) expect((await send(id, seq)).status).toBe(200);
  expect((await end(id)).status).toBe(200);
  await rested();
  expect((await one(id)).state).toBe(state);
  return id;
}

beforeAll(async () => {
  fake.heard = "Vamos lançar na sexta.";
  await migrateDb();
  BASES.openai = `http://127.0.0.1:${server.port}/openai`;
  for (const [id, m] of Object.entries(MODELS)) if (m.base) m.base = `${brainAt}/${id}`;
  cookie = await ownerCookie();
  gadget = await json(call("/api/device/register", { body: { board: "Placa", version: "0.3.13", model: "waveshare-154", language: "pt-BR" } }));
  const { code } = await status({ wantCode: true });
  await call("/api/devices/pair", { cookie, body: { code, name: "Mesa" } });
  (part = await spoken(1)), (mute = await spoken(1, new Int16Array(RATE)));
  const ai = (path: string, method: string, body: unknown) => call(`/api/ai${path}`, { method, body, cookie });
  expect((await ai("/accounts/voice/openai", "PUT", { key: KEY })).status).toBe(200);
  expect((await ai("/accounts/model/custom", "PUT", { key: BRAIN_KEY, baseUrl: `${brainAt}/own` })).status).toBe(200);
  expect((await ai("", "PATCH", { think: { provider: "custom", model: "big" } })).status).toBe(200);
});
afterEach(async () => {
  await rested(); // its notice comes after its state
  await db.delete(message), await db.delete(recording), await db.delete(recorder);
  brain.reset(), (fake.heard = "Vamos lançar na sexta."), (fake.calls = []);
});
test("an end that comes while its last part is looked at is not lost", async () => {
  writes();
  const id = newId();
  expect((await send(id, 1)).status).toBe(200);
  await rested(); // that look is over: it waits for more
  // The end arrives after the look read the state and before it is over.
  let looking = Promise.resolve();
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table recording_part in access exclusive mode`); // holds the look at its second question
    looking = work(id);
    await Bun.sleep(100);
    await tx.update(recording).set({ state: "writing", nextAt: new Date() }).where(eq(recording.id, id));
  });
  await Promise.all([work(id), looking]);
  expect((await one(id)).state).toBe("ready");
});
const hears = () => fake.calls.filter((c) => c.path.endsWith("/audio/transcriptions"));

describe("a recording", () => {
  test("becomes minutes, a notice on the gadget and a page in the dashboard", async () => {
    writes();
    const id = await made();
    const list = await json(api());
    expect(list.keep).toBe("ask");
    expect(list.recordings).toMatchObject([{ id, title: "Reunião de vendas", seconds: 2, gadget: "Mesa", state: "ready", audio: "asked", why: null }]);
    const r = await json(api(`/${id}`));
    expect(r).toMatchObject({ summary: MINUTES.summary, decisions: MINUTES.decisions, tasks: [MINUTES.tasks[0], { who: null, what: "avisar a equipe" }], words: [{ at: 0, text: "Vamos lançar na sexta." }] });
    expect(Math.round((Date.parse(r.audioEnds) - Date.now()) / DAY)).toBe(7);
    expect(hears()).toHaveLength(1); // both parts at once
    // The notice is written right after the minutes are ready.
    await until(async () => (await db.select().from(message).where(eq(message.recordingId, id))).length);
    const s = await status({ rec: { tag: "" } });
    expect(s.messages).toMatchObject([{ kind: "notice", title: "Reunião de vendas", text: MINUTES.summary, minutes: true }]);
    expect(s.rec).toMatchObject({ id, ok: true, title: "Reunião de vendas", seconds: 2, ask: true, text: "# Decisões\nLançar a loja nova na sexta, só com Pix.\n# Tarefas\nBia: revisar os preços\navisar a equipe" });
    expect((await status()).rec).toBeUndefined(); // an older firmware
  });

  test("the same part again changes nothing, and is not heard twice", async () => {
    writes();
    const id = newId();
    await send(id, 1), await send(id, 1), await send(id, 2);
    await end(id), await end(id);
    await until(async () => (await one(id)).state === "ready");
    expect((await one(id)).ms).toBe(2000);
    expect(await db.select().from(recordingPart).where(eq(recordingPart.recordingId, id))).toHaveLength(2);
    expect(hears()).toHaveLength(1);
    expect((await send(id, 2)).status).toBe(200); // its answer was lost on the way
    expect((await one(id)).state).toBe("ready");
  });

  test("is heard while it still goes on, four parts at a time", async () => {
    const id = newId();
    for (let seq = 1; seq <= 5; seq++) await send(id, seq);
    await until(async () => hears().length === 1);
    await Bun.sleep(50);
    expect(hears()).toHaveLength(1);
    expect((await json(api())).recordings[0]).toMatchObject({ state: "live", title: "Gravação" });
    expect((await status({ rec: { tag: "" } })).rec).toEqual({ tag: "" });
  });

  test("started without internet keeps its own time; a wrong clock does not", async () => {
    const ago = Math.floor(Date.now() / 1000) - 3600, a = newId(), b = newId();
    await send(a, 1, part, gadget.token, `&started=${ago}`), await send(b, 1, part, gadget.token, "&started=12");
    expect((await one(a)).startedAt.getTime()).toBe(ago * 1000);
    expect(Math.abs((await one(b)).startedAt.getTime() - Date.now())).toBeLessThan(5000);
  });

  test("erased in the dashboard while it goes on, it does not come back", async () => {
    const id = newId();
    await send(id, 1);
    expect((await api(`/${id}`, "DELETE")).status).toBe(200);
    expect((await send(id, 2)).status).toBe(410);
    expect((await end(id)).status).toBe(410);
    expect((await json(api())).recordings).toEqual([]);
  });

  test("is only of the gadget and the account that made it", async () => {
    const id = newId(), other = await json(call("/api/device/register", { body: { board: "Placa", version: "0.3.13" } }));
    await send(id, 1);
    expect((await send(id, 2, part, other.token)).status).toBe(409); // no account
    expect((await send(id, 2, part, "nobody")).status).toBe(401);
    expect((await call(`/api/recordings/${id}`)).status).toBe(401);
    const { code } = await json(call("/api/device/status", { token: other.token, body: { version: "0.3.13", wantCode: true } }));
    await call("/api/devices/pair", { cookie, body: { code } });
    expect((await send(id, 2, part, other.token)).status).toBe(410);
    await call(`/api/devices/${other.id}`, { method: "DELETE", cookie });
  });

  test("a part that is not sound is refused", async () => {
    for (const body of ["", "x", new Uint8Array(300_000)]) expect((await send(newId(), 1, body)).status).toBe(400);
    expect((await send("short", 1)).status).toBe(400);
    expect((await send(newId(), 0)).status).toBe(400);
  });
});

describe("when the minutes do not come out", () => {
  test("silence says so and asks nobody", async () => {
    const id = newId();
    await send(id, 1, mute), await end(id);
    await until(async () => (await one(id)).state === "failed");
    expect((await one(id)).why).toBe("Ninguém falou nesta gravação.");
    expect(hears()).toHaveLength(0);
  });

  test("a provider that stumbles is tried again, and the sound stays until it works", async () => {
    const id = newId(); // nobody writes yet: the model answers something else
    await send(id, 1), await end(id);
    for (let i = 1; i <= 5; i++) {
      await until(async () => (await one(id)).tries === i);
      expect((await one(id)).state).toBe("writing");
      await db.update(recording).set({ nextAt: new Date() }).where(eq(recording.id, id));
      await lookAtRecordings();
    }
    await rested();
    expect((await one(id)).state).toBe("failed");
    expect(hears()).toHaveLength(1); // what was heard is not heard again
    const s = await status({ rec: { tag: "" } });
    expect(s.messages).toMatchObject([{ title: "A ata não saiu", minutes: true }]);
    expect(s.rec).toMatchObject({ id, ok: false, ask: false });
    expect(s.rec.text).toContain("Seu servidor não conseguiu");
    expect((await api(`/${id}/audio`, "PUT", { keep: false })).status).toBe(409); // it would lose the recording
    writes();
    await status({ rec: { tag: "", id, do: "again" } });
    await until(async () => (await one(id)).state === "ready");
    expect((await api(`/${id}/minutes`, "POST")).status).toBe(409);
  });

  test("a service that stopped in the middle goes on, and a gadget that never came back is not waited for", async () => {
    writes();
    const id = newId();
    await send(id, 1);
    await lookAtRecordings();
    expect((await one(id)).state).toBe("live");
    await db.update(recording).set({ heardAt: new Date(Date.now() - DAY) }).where(eq(recording.id, id));
    await lookAtRecordings();
    await until(async () => (await one(id)).state === "ready");
  });
});

describe("the sound", () => {
  const sound = (id: string, range?: string) => Promise.resolve(app.fetch(new Request(`${ORIGIN}/api/recordings/${id}/audio`, { headers: { cookie, ...(range ? { range } : {}) } })));

  test("plays as an Ogg file, whole or from any point", async () => {
    writes();
    const id = await made(), res = await sound(id), file = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get("content-type")).toBe("audio/ogg");
    expect(new TextDecoder().decode(file.subarray(0, 4))).toBe("OggS");
    const some = await sound(id, "bytes=10-19");
    expect(some.status).toBe(206);
    expect(some.headers.get("content-range")).toBe(`bytes 10-19/${file.length}`);
    expect(new Uint8Array(await some.arrayBuffer())).toEqual(file.slice(10, 20));
    expect((await sound(id, `bytes=${file.length}-`)).status).toBe(416);
  });

  test("is erased when the person says so, on the gadget or in the dashboard, and the text stays", async () => {
    writes();
    const a = await made(), b = await made();
    await status({ rec: { tag: "", id: a, do: "drop" } });
    expect((await api(`/${b}/audio`, "PUT", { keep: true })).status).toBe(200);
    expect((await sound(a)).status).toBe(404);
    expect((await db.select().from(recordingPart).where(eq(recordingPart.recordingId, a))).every((p) => p.audio === null)).toBe(true);
    expect((await json(api(`/${a}`))).words).toHaveLength(1);
    await lookAtRecordings(new Date(Date.now() + 30 * DAY)); // kept: no time runs
    expect((await sound(b)).status).toBe(200);
    expect((await one(a)).seenAt).not.toBeNull();
  });

  test("goes away by itself after seven days without an answer", async () => {
    writes();
    const id = await made();
    await lookAtRecordings(new Date(Date.now() + 6 * DAY));
    expect((await one(id)).audio).toBe("asked");
    await lookAtRecordings(new Date(Date.now() + 7 * DAY + 60_000));
    expect((await one(id)).audio).toBe("gone");
  });

  test("follows the setting without asking", async () => {
    writes();
    expect((await api("/keep", "PUT", { keep: "sometimes" })).status).toBe(400);
    await api("/keep", "PUT", { keep: "never" });
    expect((await one(await made())).audio).toBe("gone");
    await api("/keep", "PUT", { keep: "always" });
    const id = await made();
    expect(await one(id)).toMatchObject({ audio: "kept", audioEndsAt: null });
    expect((await status({ rec: { tag: "" } })).rec).toMatchObject({ id, ask: false });
  });
});

test("the gadget is told once, and reads the minutes aloud", async () => {
  writes();
  const id = await made(), { rec } = await status({ rec: { tag: "" } });
  const waited = status({ rec: { tag: rec.tag }, have: [(await status()).messages[0].id], talks: true, hears: true, wait: 1 });
  const t0 = Date.now();
  await waited;
  expect(Date.now() - t0).toBeGreaterThan(900); // nothing new: it waits
  const read = await talkAs(gadget.token, "", `?rec=${id}`, "read");
  expect(read.text.h).toEqual(["Reunião de vendas"]);
  expect(read.text.t!.join(" ")).toContain("Bia: revisar os preços.");
  expect((await status({ rec: { tag: rec.tag, id, do: "seen" } })).rec).toEqual({ tag: "" });
  expect((await talkAs(gadget.token, "", "?rec=nothing", "read")).text.f![0]).toContain("já saiu daqui");
});

test("minutes with many accents end between two letters, and say where the rest is", async () => {
  const id = newId(), userId = (await json(call("/api/auth/get-session", { cookie }))).user.id as string;
  const shown = async (language: string) => (await status({ language, rec: { tag: "" } })).rec as { title: string; text: string };
  const row = { id, userId, deviceId: gadget.id, gadget: "Mesa", language: "fr", startedAt: new Date(), endedAt: new Date(), state: "ready" as const, summary: "" };
  await db.insert(recording).values({ ...row, title: "è".repeat(80), decisions: Array.from({ length: 40 }, () => "è".repeat(59)) });
  const fr = await shown("fr"), en = await shown("en");
  expect([fr.title, en.title]).toEqual([`${"è".repeat(48)}…`, "e".repeat(80)]);
  expect(fr.text).toEndWith("è\nLa suite est dans le dashboard, sous Enregistrements.");
  expect(Buffer.byteLength(fr.text)).toBeLessThanOrEqual(2599);
  expect(Buffer.byteLength(fr.text)).toBeGreaterThan(2400);
  expect(en.text.split("\n").length).toBeGreaterThan(fr.text.split("\n").length);
  await status({ language: "pt-BR" });
});
