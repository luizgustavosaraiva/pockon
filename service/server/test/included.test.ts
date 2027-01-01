// What the server brings for whoever uses it (src/voice/included.ts): no key to type, a voice to pick, and a month's limit.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { client, migrateDb } from "../src/db";
import { app } from "../src/app";
import { included, includedFrom } from "../src/voice/included";
import { BASES } from "../src/voice/providers";
import { opusOut } from "../src/voice/audio";
import { voiceOf } from "../src/voice/settings";
import { MODELS } from "../src/voice/models";
import { fake, KEY, RATE, server, tone } from "./fake-voices";
import { call, ORIGIN, ownerCookie } from "./helpers";

const at = `http://127.0.0.1:${server.port}`, usual = { ...fake }, bases = { ...BASES }, gemini = MODELS.gemini.base;
const from = (o: Record<string, string>) => includedFrom((n) => o[n]);
const SONIOX = { INCLUDED_HEAR: "soniox", INCLUDED_SPEAK: "soniox", INCLUDED_SPEAK_KEY: KEY, INCLUDED_SPEAK_HOURS: "1", INCLUDED_SEARCH: "public" };
const bring = (o: Record<string, string>) => {
  for (const k of Object.keys(included)) delete (included as any)[k];
  Object.assign(included, from(o));
};
let cookie = "", owner = "", token = "";
const api = (path: string, method = "GET", body?: unknown) => call(`/api/ai${path}`, { method, body, cookie });
const state = async () => (await api("")).json() as any;
const asked = () => fake.calls.filter((c) => c.path === "/sonioxSpeech/tts");
const used = async () => Number((await client`select ms from voice_used where user_id = ${owner}`)[0]?.ms ?? 0);

async function talk() {
  const o = await opusOut(RATE), packets = [...o.add(new Uint8Array(tone(1, RATE).buffer)), ...o.end()];
  o.free();
  const body = Buffer.concat(packets.flatMap((p) => [Buffer.from([p.length >> 8, p.length & 255]), Buffer.from(p)]));
  const res = await app.fetch(new Request(`${ORIGIN}/api/device/talk`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body }));
  const b = new Uint8Array(await res.arrayBuffer()), text: Record<string, string> = {};
  let voice = 0;
  for (let i = 0; i < b.length; ) {
    const kind = String.fromCharCode(b[i]!), n = (b[i + 1]! << 8) | b[i + 2]!;
    if (kind === "a") voice++;
    else text[kind] = (text[kind] ?? "") + new TextDecoder().decode(b.slice(i + 3, i + 3 + n));
    i += 3 + n;
  }
  return { voice, text };
}

beforeAll(async () => {
  await migrateDb();
  Object.assign(BASES, { soniox: `${at}/soniox`, sonioxSpeech: `${at}/sonioxSpeech`, gemini: `${at}/gemini` });
  MODELS.gemini.base = `${at}/gemini`;
  cookie = await ownerCookie();
  owner = (await client`select id from "user" limit 1`)[0]!.id;
  await client`delete from voice_key`, await client`delete from voice_settings`;
  token = ((await (await call("/api/device/register", { body: { board: "Placa", version: "0.3.3", model: "waveshare-154", language: "pt-BR" } })).json()) as any).token;
  const { code } = (await (await call("/api/device/status", { token, body: { version: "0.3.3", wantCode: true } })).json()) as any;
  await call("/api/devices/pair", { cookie, body: { code, name: "Incluído" } });
  await api("/accounts/model/gemini", "PUT", { key: KEY });
});
beforeEach(async () => {
  Object.assign(fake, usual, { calls: [], voices: { now: 0, most: 0 } });
  await client`delete from voice_kept`, await client`delete from voice_used`;
  bring(SONIOX);
});
afterAll(async () => {
  bring({});
  Object.assign(BASES, bases), (MODELS.gemini.base = gemini);
  Object.assign(fake, usual, { calls: [] });
  await client`delete from voice_key`, await client`delete from voice_settings`, await client`delete from voice_used`, await client`delete from voice_kept`;
});

describe("the settings", () => {
  test("nothing said, nothing included", () => expect(from({})).toEqual({ hours: 0 }));
  test("one key serves the two parts of the same provider", () => {
    const i = from(SONIOX);
    expect([i.hear!.access.key, i.hear!.model, i.speak!.voice, i.hours]).toEqual([KEY, "stt-async-v6", "Daniel", 1]);
    expect(from({ ...SONIOX, INCLUDED_HEAR: "groq", INCLUDED_HEAR_KEY: "other" }).hear!.access.key).toBe("other");
  });
  test("a wrong one stops the start and says which", () => {
    expect(() => from({ INCLUDED_SPEAK: "groq" })).toThrow("INCLUDED_SPEAK");
    expect(() => from({ INCLUDED_SPEAK: "soniox" })).toThrow("INCLUDED_SPEAK_KEY");
    expect(() => from({ INCLUDED_HEAR: "groq", INCLUDED_SPEAK: "soniox", INCLUDED_SPEAK_KEY: KEY })).toThrow("INCLUDED_HEAR_KEY");
    expect(() => from({ INCLUDED_SPEAK: "custom" })).toThrow("INCLUDED_SPEAK_URL");
    expect(() => from({ INCLUDED_SPEAK: "elevenlabs", INCLUDED_SPEAK_KEY: KEY })).toThrow("INCLUDED_SPEAK_VOICE");
    expect(() => from({ ...SONIOX, INCLUDED_SPEAK_HOURS: "five" })).toThrow("INCLUDED_SPEAK_HOURS");
  });
});

describe("whoever uses it", () => {
  test("talks with only a model of theirs, and never sees the key", async () => {
    const s = await state();
    expect(s).toMatchObject({ ready: true, included: { parts: ["hear", "speak", "search"], voiceGone: 0 }, speak: { provider: "soniox", voice: "Daniel" } });
    expect([s.accounts.hear, s.accounts.speak, s.accounts.search]).toEqual([[], [], []]);
    expect(JSON.stringify(s)).not.toContain(KEY);
    const r = await talk();
    expect(r.voice).toBeGreaterThan(0);
    expect(asked()[0]!.key).toBe(KEY);
    expect((await call("/api/ai/voices/soniox")).status).toBe(401);
  });

  test("picks any voice of the one that speaks, and hears it before", async () => {
    expect(((await (await api("/voices/soniox")).json()) as any).voices.map((v: any) => v.id)).toContain("Adrian");
    for (const _ of [1, 2]) expect(((await (await api("/voices/try", "POST", { voice: "Adrian" })).json()) as any).audio.length).toBeGreaterThan(1000);
    expect(asked().map((c) => c.body.voice)).toEqual(["Adrian"]); // the second came from what is kept
    expect(await used()).toBe(0); // trying is not taken from the month
    const s = (await (await api("", "PATCH", { speak: { voice: "Adrian", provider: "openai", model: "x" } })).json()) as any;
    expect(s.speak).toEqual({ provider: "soniox", model: "tts-rt-v2", voice: "Adrian" });
    expect((await voiceOf(owner)).speak!.voice).toBe("Adrian");
  });

  test("another provider takes its place with its own voices, and the voice picked waits for the first to come back", async () => {
    bring({ INCLUDED_SPEAK: "gemini", INCLUDED_SPEAK_KEY: KEY });
    const s = await state();
    expect(s.speak).toMatchObject({ provider: "gemini", voice: "Kore" });
    expect(((await (await api("/voices/gemini")).json()) as any).voices.map((v: any) => v.id)).toContain("Zephyr");
    expect((await api("/voices/soniox")).status).toBe(409);
    bring(SONIOX);
    expect((await state()).speak.voice).toBe("Adrian");
    await api("", "PATCH", { speak: { voice: "Daniel" } });
  });

  test("cannot change or take out what comes with the server", async () => {
    for (const r of [api("/accounts/speak/soniox", "PUT", { key: KEY }), api("/accounts/hear/groq", "PUT", { key: KEY }), api("", "PATCH", { hear: { provider: "local", model: "tinyasr" } }), api("", "PATCH", { speak: null }), api("/hearers/soniox")])
      expect((await r).status).toBe(409);
    expect((await api("", "PATCH", { speak: {} })).status).toBe(400);
  });

  test("is not told to change a key that is not theirs", async () => {
    included.speak!.access.key = "wrong";
    const r = await talk();
    expect(r.text.t).toContain("São nove e meia");
    expect(r.text.v).toContain("fora do ar");
    expect(r.text.v).not.toContain("chave");
  });
});

describe("the month's voice", () => {
  test("counts what is made, and not what is heard again", async () => {
    await talk();
    const once = await used();
    expect(once).toBeGreaterThanOrEqual(1000); // two sentences of half a second
    expect(once).toBeLessThan(1400);
    await talk();
    expect(await used()).toBe(once);
  });

  test("when it is over the answer comes in writing, says why, and what is kept is still heard", async () => {
    await client`insert into voice_used (user_id, month, ms) values (${owner}, ${new Date().toISOString().slice(0, 7)}, 3600000)`;
    expect((await state()).included.voiceGone).toBe(100);
    const r = await talk();
    expect([r.voice, asked().length]).toEqual([0, 0]);
    expect(r.text.t).toContain("São nove e meia");
    expect(r.text.v).toContain("A voz deste mês acabou");
    await client`delete from voice_used`;
    expect((await talk()).voice).toBeGreaterThan(0);
    await client`update voice_used set ms = 3600000`;
    expect((await talk()).voice).toBeGreaterThan(0);
  });

  test("starts again in another month, and has no end where no limit was set", async () => {
    await client`insert into voice_used (user_id, month, ms) values (${owner}, '2020-01', 99999999)`;
    expect((await state()).included.voiceGone).toBe(0);
    bring({ ...SONIOX, INCLUDED_SPEAK_HOURS: "" });
    expect((await state()).included.voiceGone).toBe(null);
    expect((await talk()).voice).toBeGreaterThan(0);
  });
});
