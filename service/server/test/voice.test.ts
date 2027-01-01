import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { createDecoder } from "libopus-wasm";
import { app } from "../src/app";
import { client, migrateDb } from "../src/db";
import { env } from "../src/env";
import { level, opusOut, packetReader, spoken as somebody } from "../src/voice/audio";
import { CATALOGUE as LEVELS, forget } from "../src/voice/efforts";
import { MODELS } from "../src/voice/models";
import { cued, FEELINGS, unfelt } from "../src/voice/feeling";
import { BASES } from "../src/voice/providers";
import { KEPT, sweepVoice } from "../src/voice/kept";
import { early, sentences } from "../src/voice/talk";
import { fake, KEY, RATE, server, tone } from "./fake-voices";
import { call, ORIGIN, ownerCookie } from "./helpers";

const at = `http://127.0.0.1:${server.port}`;
let cookie = "";
let gadget = { id: "", token: "" };

async function makeGadget() {
  const g = (await (await call("/api/device/register", { body: { board: "Placa", version: "0.3.3", model: "waveshare-154", language: "pt-BR" } })).json()) as typeof gadget;
  return g;
}
async function status(token = gadget.token) {
  return (await call("/api/device/status", { token, body: { version: "0.3.3" } })).json() as any;
}
const api = (path: string, method = "GET", body?: unknown) => call(`/api/ai${path}`, { method, body, cookie });
/** One account that hears and one that speaks, of the same provider, the second with the key of the first. */
const both = async (provider: string, body: object = { key: KEY }) => {
  expect((await api(`/accounts/hear/${provider}`, "PUT", body)).status).toBe(200);
  return api(`/accounts/speak/${provider}`, "PUT", { from: "hear" });
};

beforeAll(async () => {
  await migrateDb();
  LEVELS.url = `${at}/catalogue.json`;
  forget();
  Object.assign(BASES, { gemini: `${at}/gemini`, openai: `${at}/openai`, elevenlabs: `${at}/eleven`, soniox: `${at}/soniox`, sonioxSpeech: `${at}/sonioxSpeech`, groq: `${at}/groq` });
  for (const [id, m] of Object.entries(MODELS)) if (m.base) m.base = id === "commandcode" ? `${at}/commandcode/v1` : `${at}/${id}`;
  cookie = await ownerCookie();
  gadget = await makeGadget();
  const { code } = (await (await call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", wantCode: true } })).json()) as any;
  await call("/api/devices/pair", { cookie, body: { code, name: "Voz" } });
});

const usual = { ...fake };
afterEach(async () => {
  Object.assign(fake, usual, { calls: [], voices: { now: 0, most: 0 } });
  await client`delete from voice_kept`;
});

// What a gadget sends: [length][packet] …
async function spoken(seconds = 1, pcm = tone(seconds, RATE)) {
  const o = await opusOut(RATE);
  const packets = [...o.add(new Uint8Array(pcm.buffer)), ...o.end()];
  o.free();
  return Buffer.concat(packets.flatMap((p) => [Buffer.from([p.length >> 8, p.length & 255]), Buffer.from(p)]));
}

async function talk(body: BodyInit, token = gadget.token, query = "", path = "talk") {
  const res = await app.fetch(new Request(`${ORIGIN}/api/device/${path}${query}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body }));
  if (!res.ok) return { status: res.status, kinds: "", text: {} as Record<string, string[]>, seconds: 0, bytes: 0 };
  const b = new Uint8Array(await res.arrayBuffer());
  const text: Record<string, string[]> = {}, voice: Uint8Array[] = [];
  let kinds = "";
  for (let i = 0; i < b.length; ) {
    const kind = String.fromCharCode(b[i]!), n = (b[i + 1]! << 8) | b[i + 2]!, content = b.slice(i + 3, i + 3 + n);
    kinds += kind;
    if (kind === "a") voice.push(content);
    else (text[kind] ??= []).push(new TextDecoder().decode(content));
    i += 3 + n;
  }
  const d = await createDecoder({ sampleRate: RATE, channels: 1 });
  const samples = voice.reduce((s, p) => s + d.decode(p).length, 0);
  d.free();
  return { status: 200, kinds, text, seconds: samples / RATE, bytes: voice.reduce((s, p) => s + p.length, 0) };
}

describe("the keys", () => {
  test("only the account's person sees them, and a wrong one is not kept", async () => {
    expect((await call("/api/ai")).status).toBe(401);
    const bad = await api("/accounts/speak/gemini", "PUT", { key: "wrong" });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as any).error).toContain("Gemini recusou a chave");
    expect(((await (await api("")).json()) as any).accounts.speak[0].set).toBe(false);
    expect((await api("/accounts/speak/gemini", "PUT", { from: "hear" })).status).toBe(400); // the other has none to lend
  });

  test("without one the gadget says what is missing", async () => {
    expect((await status()).voice).toBe(false);
    const r = await talk(await spoken());
    expect(r.kinds).toBe("f");
    expect(r.text.f![0]).toContain("Falta escolher");
  });

  test("one of each kind is enough to talk; the keys are encrypted and never come back", async () => {
    const thinks = (await (await api("/accounts/model/gemini", "PUT", { key: KEY })).json()) as any;
    expect(thinks.ready).toBe(false); // nobody hears yet
    expect(thinks.accounts.hear[0].set).toBe(false); // the other kinds keep their own
    const hears = (await (await api("/accounts/hear/gemini", "PUT", { key: KEY })).json()) as any;
    expect([hears.ready, hears.speak, hears.accounts.speak[0].set]).toEqual([true, null, false]); // no voice is needed
    const res = await api("/accounts/speak/gemini", "PUT", { from: "hear" });
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain(KEY);
    const v = JSON.parse(text);
    expect(v.ready).toBe(true);
    expect(v.accounts.speak[0]).toMatchObject({ set: true, hint: "wxyz" });
    expect(v.speak).toEqual({ provider: "gemini", model: "gemini-3.8-flash-lite-tts", voice: "Kore" });
    const rows = await client`select * from voice_key`;
    expect(JSON.stringify(rows)).not.toContain(KEY);
    expect((await status()).voice).toBe(true);
  });

  test("a waiting gadget hears of a change at once", async () => {
    const t = Date.now();
    const waiting = call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", wait: 20 } });
    await Bun.sleep(150);
    await api("", "PATCH", { think: null });
    expect(((await (await waiting).json()) as any).voice).toBe(false);
    expect(Date.now() - t).toBeLessThan(3000);
    await api("", "PATCH", { think: { provider: "gemini", model: "gemini-3.5-flash-lite" } });
  });

  test("one that missed the change is told at once, not at the end of its wait", async () => {
    const t = Date.now();
    const r = (await (await call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", wait: 20, talks: false } })).json()) as any;
    expect(r.voice).toBe(true);
    expect(Date.now() - t).toBeLessThan(1000);
  });

  test("an account that heard and spoke becomes one of each", async () => {
    const [u] = await client`select user_id from voice_key limit 1`;
    await client.begin(async (sql) => {
      await sql`delete from voice_key where user_id = ${u!.user_id}`;
      for (const p of ["groq", "soniox"]) await sql`insert into voice_key (user_id, kind, provider, hint) values (${u!.user_id}, 'voice', ${p}, 'wxyz')`;
      await sql.unsafe(await Bun.file(`${env.migrationsDir}/0034_hear_and_speak.sql`).text());
      expect((await sql`select kind || ' ' || provider as is from voice_key where user_id = ${u!.user_id} and hint = 'wxyz' order by 1`).map((r) => r.is)).toEqual(["hear groq", "hear soniox", "speak soniox"]);
      throw new Error("undo");
    }).catch((e) => expect(e.message).toBe("undo"));
  });

  test("a choice a provider can't do is refused", async () => {
    expect((await api("", "PATCH", { think: { provider: "elevenlabs", model: "x" } })).status).toBe(400);
    expect((await api("", "PATCH", { speak: { provider: "gemini", model: "x" } })).status).toBe(400);
    expect((await api("/accounts/hear/custom", "PUT", { baseUrl: "file:///etc/passwd" })).status).toBe(400);
  });
});

describe("a talk", () => {
  test("Gemini: heard, answered in sentences and spoken", async () => {
    const r = await talk(await spoken());
    expect(r.text.h).toEqual(["Que horas são?"]);
    expect(r.text.t).toEqual(["São nove e meia.", "Quer que eu avise às dez, para você não perder a reunião com a equipe do projeto?"]);
    expect(r.kinds.endsWith("e")).toBe(true);
    expect(r.kinds.match(/s/g)).toHaveLength(2); // the gadget knows which sentence is being said
    expect(r.seconds).toBeCloseTo(1, 1); // two sentences of half a second
    expect(r.bytes / r.seconds).toBeLessThan(4000);
  });

  test("its answer has the letters of French on a gadget that speaks it, and plain ones on the others", async () => {
    fake.answer = "Très bien, cœur.";
    expect((await talk(await spoken())).text.t).toEqual(["Tres bien, coeur."]);
    await call("/api/device/status", { token: gadget.token, body: { version: "0.3.29", language: "fr" } });
    expect((await talk(await spoken())).text.t).toEqual(["Très bien, cœur."]);
    expect((await talk(await spoken(0.1))).text.f).toEqual(["Je n'ai rien entendu. Maintenez, parlez près de Pockon et relâchez."]);
    await call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", language: "pt-BR" } });
  });

  test("it remembers what was said before", async () => {
    await talk(await spoken());
    const asked = fake.calls.find((c) => c.path.includes("flash-lite:stream"))!;
    expect(asked.body.contents.length).toBeGreaterThanOrEqual(3);
    expect(asked.body.contents.at(-1)).toEqual({ role: "user", parts: [{ text: "Que horas são?" }] });
  });

  test("with the volume at zero no voice is made", async () => {
    const r = await talk(await spoken(), gadget.token, "?voice=0");
    expect(r.kinds).toBe("htte");
    expect(fake.calls.some((c) => c.path.includes("tts"))).toBe(false);
  });

  test("for a plugin only the words come back, whole and as they are: the brain is not asked", async () => {
    fake.heard = "Manda um 👍 — “já vou”";
    const r = await talk(await spoken(), gadget.token, "", "hear");
    expect(r.kinds).toBe("he");
    expect(r.text.h).toEqual([fake.heard]);
    expect(fake.calls.some((c) => c.path.includes("stream"))).toBe(false);
    fake.heard = "é".repeat(800);
    expect(Buffer.byteLength((await talk(await spoken(), gadget.token, "", "hear")).text.h![0]!)).toBe(1500);
    expect((await talk(await spoken(), gadget.token, "", "hear")).text.h![0]).not.toContain("\ufffd");
    fake.heard = "Où est le cœur ?"; // the plugin gets what was said, with letters that this gadget does not draw
    expect((await talk(await spoken(), gadget.token, "", "hear")).text.h).toEqual([fake.heard]);
    expect((await talk(await spoken(0.1), gadget.token, "", "hear")).text.f![0]).toContain("Não ouvi nada");
    expect((await talk(await spoken(), "nobody", "", "hear")).status).toBe(401);
  });

  test("a plugin's words are said by the owner's voice", async () => {
    const r = await talk("São nove e meia. Quer que eu avise às dez, para você não perder a reunião?", gadget.token, "", "say");
    expect(r.kinds.endsWith("e")).toBe(true);
    expect(r.text.t).toHaveLength(2);
    expect(r.seconds).toBeCloseTo(1, 1);
    expect((await talk("", gadget.token, "", "say")).status).toBe(400);
    expect((await talk("a".repeat(1501), gadget.token, "", "say")).status).toBe(400);
    expect((await talk("Oi", "nobody", "", "say")).status).toBe(401);
  });

  test("who hears is enough for a plugin, without anyone who answers", async () => {
    const { think, speak } = (await (await api("")).json()) as any;
    await api("", "PATCH", { think: null, speak: null });
    expect(await status()).toMatchObject({ voice: false, hears: true });
    expect((await talk(await spoken(), gadget.token, "", "hear")).kinds).toBe("he");
    expect((await talk("Oi", gadget.token, "", "say")).text.f![0]).toContain("Falta escolher a voz");
    await api("", "PATCH", { think, speak });
  });

  test("ElevenLabs hears and speaks, OpenAI answers", async () => {
    const v = (await (await both("elevenlabs")).json()) as any;
    expect([v.hear.provider, v.speak]).toEqual(["elevenlabs", { provider: "elevenlabs", model: "eleven_flash_v2_5", voice: "ana" }]); // its first voice, until another is picked
    expect((await api("/accounts/model/openai", "PUT", { key: KEY })).status).toBe(200);
    expect(await (await api("/voices/elevenlabs")).json()).toEqual({ voices: [{ id: "ana", name: "Ana" }] });
    await api("", "PATCH", {
      hear: { provider: "elevenlabs", model: "scribe_v3" },
      think: { provider: "openai", model: "gpt-6-luna" },
      speak: { provider: "elevenlabs", model: "eleven_flash_v2_5", voice: "ana" },
    });
    const r = await talk(await spoken());
    expect(r.text.t).toHaveLength(2);
    expect(r.seconds).toBeCloseTo(1, 1);
    expect(fake.calls.map((c) => c.path)).toContain("/eleven/v1/speech-to-text");
  });

  test("Groq hears, told how to spell the name, and another speaks", async () => {
    const v = (await (await api("/accounts/hear/groq", "PUT", { key: KEY })).json()) as any;
    expect([v.hear, v.speak.provider]).toEqual([{ provider: "groq", model: "whisper-large-v3-turbo" }, "elevenlabs"]); // who is given a key does it from now on
    // One kept from before takes its place back with the key it has, and a key is not lent to a kind that has no use for it.
    expect(((await (await api("/accounts/hear/elevenlabs", "PUT", { from: "hear" })).json()) as any).hear).toEqual({ provider: "elevenlabs", model: "scribe_v3" });
    expect((await api("/accounts/model/openai", "PUT", { from: "hear" })).status).toBe(400);
    expect((await api("/accounts/speak/groq", "PUT", { key: KEY })).status).toBe(404);
    expect(await (await api("/hearers/groq")).json()).toEqual({ hearers: [{ id: "whisper-large-v3", name: "whisper-large-v3" }, { id: "whisper-large-v3-turbo", name: "whisper-large-v3-turbo" }] });
    expect((await api("", "PATCH", { speak: { provider: "groq", model: "x", voice: "troy" } })).status).toBe(400);
    expect((await api("", "PATCH", { hear: { provider: "groq", model: "whisper-large-v3-turbo" } })).status).toBe(200);
    const r = await talk(await spoken());
    expect(r.text.h).toEqual([fake.heard]);
    expect(r.seconds).toBeCloseTo(1, 1);
    expect(fake.calls.find((c) => c.path === "/groq/audio/transcriptions")!.body).toMatchObject({ model: "whisper-large-v3-turbo", prompt: "Pockon" });
    expect((await (await api("/hearers/gemini")).json() as any).hearers.map((m: any) => m.id)).toEqual(["gemini-3.5-flash-lite"]);
    await api("", "PATCH", { hear: { provider: "elevenlabs", model: "scribe_v3" } });
  });

  test("a voice that fails leaves the answer in text, with why", async () => {
    fake.refuse = "credit";
    const r = await talk(await spoken());
    expect(r.kinds.replace("s", "")).toBe("httve");
    expect(r.text.v![0]).toBe("Acabou o crédito de ElevenLabs. Confira a conta lá.");
  });

  test("Soniox hears and speaks, and nothing said stays there", async () => {
    const bad = await api("/accounts/hear/soniox", "PUT", { key: "wrong" });
    expect(((await bad.json()) as any).error).toContain("Soniox recusou a chave");
    expect((await both("soniox")).status).toBe(200);
    expect(await (await api("/voices/soniox")).json()).toEqual({ voices: [{ id: "Daniel", name: "Daniel", gender: "male" }, { id: "Adrian", name: "Adrian", gender: "male", near: true }] });
    expect(((await (await api("/hearers/soniox")).json()) as any).hearers.map((m: any) => m.id)).toEqual(["stt-async-v6", "stt-async-v5"]);
    await api("", "PATCH", { hear: { provider: "soniox", model: "stt-async-v6" }, speak: { provider: "soniox", model: "tts-rt-v2", voice: "Adrian" } });
    fake.calls = [];
    const r = await talk(await spoken());
    expect(r.text.h).toEqual([fake.heard]);
    expect(r.seconds).toBeCloseTo(1, 1);
    const sent = (path: string) => fake.calls.filter((c) => c.path === path);
    expect(sent("/soniox/transcriptions")[0]!.body).toEqual({ model: "stt-async-v6", file_id: "f1", language_hints: ["pt", "en"], context: { terms: ["Pockon"] } });
    expect(sent("/sonioxSpeech/tts")[0]!.body).toMatchObject({ model: "tts-rt-v2", voice: "Adrian", language: "pt", audio_format: "pcm_s16le", sample_rate: 24_000 });
    expect(erased()).toEqual(["/soniox/transcriptions/t1", "/soniox/files/f1"]);
  });
  const erased = () => fake.calls.filter((c) => c.method === "DELETE").map((c) => c.path);

  test("what Soniox refuses is said in words, and the speech is erased all the same", async () => {
    fake.job = "error";
    expect((await talk(await spoken())).text.f![0]).toBe("Soniox não conseguiu ouvir. Tente de novo.");
    await Bun.sleep(50);
    expect(erased()).toEqual(["/soniox/transcriptions/t1", "/soniox/files/f1"]);
    fake.job = "completed";
    fake.refuse = "credit";
    expect((await talk(await spoken())).text.v![0]).toBe("Acabou o crédito de Soniox. Confira a conta lá.");
    fake.refuse = "";
    await api("", "PATCH", { speak: { provider: "soniox", model: "tts-rt-v2", voice: "Gone" } });
    expect((await talk(await spoken())).text.v![0]).toBe("Soniox não tem a voz escolhida. Escolha outra no painel.");
    await api("", "PATCH", { speak: { provider: "soniox", model: "tts-rt-v2", voice: "Daniel" } });
  });

  test("the next sentence's voice is made while one is on its way, never a third, and in order", async () => {
    fake.answer = "Um primeiro assunto, que já acabou aqui. Depois vem outra frase, bem mais comprida, para valer uma voz só dela. E ainda uma terceira frase, também comprida, que só começa depois. A quarta fecha a resposta, com letras que bastam para ser uma frase.";
    fake.slow = 60;
    const r = await talk(await spoken());
    expect(r.text.t).toHaveLength(4);
    expect(r.kinds.replace(/[ht]/g, "")).toMatch(/^sa+sa+sa+sa+e$/);
    expect(r.seconds).toBeCloseTo(4 * 0.52, 2); // each sentence ends in a whole packet
    expect(fake.voices.most).toBe(2);
    const said = fake.calls.filter((c) => c.path === "/sonioxSpeech/tts").map((c) => c.body.text);
    expect(said).toEqual(r.text.t!);
  });

  test("where only one voice is made at a time, the whole answer is still heard", async () => {
    fake.slow = 60;
    fake.room = 1;
    const r = await talk(await spoken());
    expect(r.text.v).toBeUndefined();
    expect(r.seconds).toBeCloseTo(1, 1);
    expect(fake.voices.most).toBe(1);
  });

  const asked = () => fake.calls.filter((c) => c.path === "/sonioxSpeech/tts").length;
  const again = async (query = "?turn=") => {
    const [t] = await client`select id from brain_turn where "from" = 'person' order by id desc limit 1`;
    return talk("", gadget.token, `${query}${t!.id}`, "read");
  };

  test("hearing an answer again asks nobody for its voice, even with cues in it", async () => {
    fake.answer = "[warm] Oi! Essa é a primeira frase, com letras que bastam para ir sozinha até a voz de lá. [happy] E esta é a segunda, também comprida, para a voz ter duas frases a dizer. Fim.";
    const first = await talk(await spoken());
    expect(asked()).toBeGreaterThan(1);
    fake.calls = [];
    fake.refuse = "credit"; // it would be said, if it were asked
    const r = await again();
    expect(asked()).toBe(0);
    expect(r.text).toMatchObject({ t: first.text.t! });
    expect(r.text.v).toBeUndefined();
    expect([r.seconds, r.bytes]).toEqual([first.seconds, first.bytes]);
  });

  test("stopped in the middle, only what was not made yet is asked for", async () => {
    const lines = ["Uma primeira frase para a voz.", "Uma segunda frase, bem mais comprida, que leva a sua vez de ser feita pela voz.", "Uma terceira frase, tão comprida como a outra, que também leva a sua vez de ser feita.", "Uma quarta frase, a última de todas, que fecha o texto e ninguém chegou a ouvir ainda."];
    fake.slow = 80;
    const res = await app.fetch(new Request(`${ORIGIN}/api/device/say`, { method: "POST", headers: { authorization: `Bearer ${gadget.token}` }, body: lines.join(" ") }));
    const reader = res.body!.getReader();
    const until = Date.now() + 130;
    while (Date.now() < until) await Promise.race([reader.read(), Bun.sleep(20)]);
    await reader.cancel(); // the gadget left
    await Bun.sleep(150);
    fake.calls = [];
    const r = await talk(lines.join(" "), gadget.token, "", "say");
    expect(r.seconds).toBeCloseTo(4 * 0.52, 2); // each sentence ends in a whole packet
    expect(asked()).toBeLessThan(4);
    expect(asked()).toBeGreaterThan(0);
    fake.calls = [];
    await talk(lines.join(" "), gadget.token, "", "say");
    expect(asked()).toBe(0);
  });

  test("another voice says it anew, and nobody else's account hears what is kept", async () => {
    await talk("Está pronto, pode vir ver.", gadget.token, "", "say");
    await api("", "PATCH", { speak: { provider: "soniox", model: "tts-rt-v2", voice: "Adrian" } });
    await talk("Está pronto, pode vir ver.", gadget.token, "", "say");
    expect(asked()).toBe(2);
    await api("", "PATCH", { speak: { provider: "soniox", model: "tts-rt-v2", voice: "Daniel" } });
    await client`insert into "user" (id, name, email) values ('other', 'Outra', 'other@example.com')`;
    await client`update voice_kept set user_id = 'other'`;
    await talk("Está pronto, pode vir ver.", gadget.token, "", "say");
    expect(asked()).toBe(3);
    await client`delete from "user" where id = 'other'`;
    expect((await client`select 1 from voice_kept where user_id = 'other'`).length).toBe(0);
  });

  test("it goes after a week, when there is no more room, and with what was said", async () => {
    const kept = async () => (await client`select id from voice_kept`).length;
    const tell = (text: string) => talk(text, gadget.token, "", "say");
    await tell("Uma frase que já é velha.");
    await client`update voice_kept set made_at = now() - interval '8 days'`;
    await tell("Uma frase que já é velha.");
    expect(asked()).toBe(2); // made again, and new again
    await client`update voice_kept set made_at = now() - interval '8 days'`;
    await sweepVoice();
    expect(await kept()).toBe(0);
    const room = KEPT.bytes;
    try {
      await tell("A primeira a chegar aqui.");
      const [one] = await client`select bytes from voice_kept`;
      KEPT.bytes = one!.bytes * 2 + 20;
      await tell("A segunda a chegar aqui.");
      await tell("A terceira a chegar aqui.");
      expect(await kept()).toBe(2);
      fake.calls = [];
      await tell("A terceira a chegar aqui.");
      expect(asked()).toBe(0);
    } finally {
      KEPT.bytes = room;
    }
    await talk(await spoken());
    expect(await kept()).toBeGreaterThan(0);
    const [t] = await client`select id from brain_turn where "from" = 'person' order by id desc limit 1`;
    await call(`/api/brain/turns/${t!.id}`, { method: "DELETE", cookie });
    expect(await kept()).toBe(0);
  });

  test("the cues are for the voice: neither the screen nor what is kept has them", async () => {
    fake.answer = "[Warm] São nove e meia. [out of breath] Quer que eu avise às dez, para você não perder a reunião com a equipe do projeto? [sighs]";
    const plain = "São nove e meia. Quer que eu avise às dez, para você não perder a reunião com a equipe do projeto?";
    const r = await talk(await spoken());
    expect(r.text.t!.join(" ")).toBe(plain);
    expect(fake.calls.filter((c) => c.path === "/sonioxSpeech/tts").map((c) => c.body.text).join(" ")).toBe(`[warm] ${plain}`);
    const asks = () => JSON.stringify(fake.calls.filter((c) => /chat\/completions|responses|generateContent|messages$/i.test(c.path) && c.body).map((c) => c.body));
    expect(asks()).toContain("[reassuringly]"); // it was told which ones there are
    const [kept] = await client`select text from brain_turn where "from" = 'assistant' order by id desc limit 1`;
    expect(kept!.text).toBe(plain);
    // With the volume at zero, or with a voice that does not act, it is not told of them.
    fake.calls = [];
    await talk(await spoken(), gadget.token, "?voice=0");
    expect(asks()).not.toContain("[reassuringly]");
    await api("", "PATCH", { speak: { provider: "elevenlabs", model: "eleven_flash_v2_5", voice: "ana" } });
    fake.calls = [];
    await talk(await spoken());
    expect(asks()).not.toContain("[reassuringly]");
  });

  test("cues come out whole, and other brackets stay for the reader", () => {
    expect(unfelt("[sighs] Tá. [laughs] Vamos [softly], então.")).toBe("Tá. Vamos, então.");
    expect(unfelt("O item [1] e o [2026-12-31]")).toBe("O item [1] e o [2026-12-31]");
    expect(cued("[CALM] Tá. [dog barks] Vamos.")).toBe("[calm] Tá. Vamos.");
    for (const f of FEELINGS) expect(unfelt(`[${f}] Oi`)).toBe("Oi");
  });

  test("a server of one's own, in OpenAI's format", async () => {
    fake.calls = [];
    expect((await both("custom", { key: KEY, baseUrl: `${at}/openai/`, model: "large-v3" })).status).toBe(200);
    expect(fake.calls.find((c) => c.path === "/openai/audio/transcriptions")!.body.model).toBe("large-v3"); // it was really tried
    expect(((await (await api("")).json()) as any).hear).toEqual({ provider: "custom", model: "large-v3" });
    expect(((await (await api("/accounts/hear/custom", "PUT", { key: KEY, baseUrl: `${at}/openai/` })).json()) as any).hear.model).toBe("large-v3");
    expect((await api("/accounts/model/custom", "PUT", { baseUrl: `${at}/openai/`, key: KEY })).status).toBe(200);
    await api("", "PATCH", {
      hear: { provider: "custom", model: "whisper-1" },
      think: { provider: "custom", model: "llama" },
      speak: { provider: "custom", model: "tts-1", voice: "alloy" },
    });
    fake.slow = 60;
    expect(await talk(await spoken())).toMatchObject({ seconds: expect.closeTo(1, 1) });
    expect(fake.voices.most).toBe(1); // it may have no strength for two
    const t = (await (await api("/test", "POST")).json()) as any;
    expect(t).toMatchObject({ text: fake.answer, heard: fake.heard });
    expect(Buffer.from(t.audio, "base64").subarray(0, 4).toString()).toBe("RIFF");
  });

  test("silence never reaches a provider", async () => {
    fake.calls = [];
    const r = await talk(await spoken(1, new Int16Array(RATE)));
    expect(r.kinds).toBe("f");
    expect(r.text.f![0]).toContain("Não ouvi nada");
    expect(fake.calls).toEqual([]);
  });

  test("who may not talk: no token, no account, not Opus", async () => {
    expect((await talk(await spoken(), "nobody")).status).toBe(401);
    const loose = await makeGadget();
    expect((await talk(await spoken(), loose.token)).text.f![0]).toContain("não está ligado a uma conta");
    expect((await talk(new Uint8Array([255, 255, 1, 2]))).status).toBe(400);
  });

  test("removing a key takes its parts away", async () => {
    await api("/accounts/speak/custom", "DELETE");
    const v = (await (await api("/accounts/hear/custom", "DELETE")).json()) as any;
    expect([v.hear, v.speak, v.ready]).toEqual([null, null, false]);
    expect(v.think).toEqual({ provider: "custom", model: "llama" }); // the model account is another
    const w = (await (await api("/accounts/model/custom", "DELETE")).json()) as any;
    expect(w.think).toBeNull();
  });
});

describe("the model accounts", () => {
  const asked = (path: string) => fake.calls.filter((c) => c.path === path && c.body?.model);
  const use = (provider: string, model: string) => api("", "PATCH", { think: { provider, model } });

  test("each has its own key, tried before it is kept, even where the list of models is open to anyone", async () => {
    await both("gemini");
    for (const [id] of Object.entries(MODELS).filter(([id, m]) => id !== "custom" && !("plan" in m))) {
      const bad = await api(`/accounts/model/${id}`, "PUT", { key: "wrong" });
      expect([id, bad.status]).toEqual([id, 400]);
      expect(((await bad.json()) as any).error).toContain(`${MODELS[id as keyof typeof MODELS].name} recusou a chave`);
      expect([id, (await api(`/accounts/model/${id}`, "PUT", { key: KEY })).status]).toEqual([id, 200]);
    }
    expect((await api("/accounts/model/elevenlabs", "PUT", { key: KEY })).status).toBe(404);
    expect((await api("/accounts/other/gemini", "PUT", { key: KEY })).status).toBe(404);
  });

  test("Anthropic answers through its own format", async () => {
    await use("anthropic", "claude-haiku-5-5");
    const r = await talk(await spoken());
    expect(r.text.t).toHaveLength(2);
    const sent = asked("/anthropic/v1/messages")[0]!;
    expect(sent.key).toBe(KEY);
    expect(sent.body).toMatchObject({ stream: true, output_config: { effort: "low" } });
    expect(sent.body.system).toContain("Pockon");
    expect(sent.body.messages.at(-1)).toEqual({ role: "user", content: "Que horas são?" });
  });

  test("what Anthropic refuses is said in words", async () => {
    fake.think = "refusal";
    expect((await talk(await spoken())).text.f![0]).toBe("Anthropic preferiu não responder a isso. Pergunte de outro jeito.");
    fake.think = "credit";
    expect((await talk(await spoken())).text.f![0]).toBe("Acabou o crédito de Anthropic. Confira a conta lá.");
  });

  test("DeepSeek is told not to think for long", async () => {
    await use("deepseek", "deepseek-flash");
    expect((await talk(await spoken())).text.t).toHaveLength(2);
    expect(asked("/deepseek/chat/completions")[0]!.body.thinking).toEqual({ type: "disabled" });
  });

  test("Command Code gets the same name for the whole conversation, and Claude goes by its other door", async () => {
    await use("commandcode", "deepseek/deepseek-v4.1-flash");
    await talk(await spoken());
    await use("commandcode", "claude-haiku-5-5");
    await talk(await spoken());
    const [one, two] = [asked("/commandcode/v1/chat/completions")[0]!, asked("/commandcode/v1/messages")[0]!];
    expect(one.talk).toMatch(/^[0-9a-f-]{36}$/);
    expect(two.talk).toBe(one.talk!);
    expect(two.key).toBe(KEY);
  });

  test("OpenCode Go: its own address, who asks and the conversation's name, also when the key is checked", async () => {
    await use("opencodego", "glm-5.3-flash");
    await talk(await spoken());
    await talk(await spoken());
    const calls = asked("/opencodego/chat/completions");
    expect(calls.map((c) => c.body.model)).toEqual(["glm-5.3-flash", "glm-5.3-flash"]);
    expect(calls.every((c) => c.agent === "pockon/1.0" && /^[0-9a-f-]{36}$/.test(c.talk!))).toBe(true);
    expect(calls[0]!.talk).toBe(calls[1]!.talk!);
    const r = await api("/accounts/model/opencodego", "PUT", { key: "no-plan" });
    expect([r.status, ((await r.json()) as any).error]).toEqual([400, expect.stringContaining("OpenCode Go")]);
    expect(fake.calls.at(-1)).toMatchObject({ key: "no-plan", body: {}, agent: "pockon/1.0", talk: expect.any(String) }); // the check
  });

  test("each model comes with the levels it has: from its provider's list, or from the open catalogue", async () => {
    const of = async (provider: string) => Object.fromEntries(((await (await api(`/models/${provider}`)).json()) as any).models.map((m: any) => [m.id, m.efforts]));
    expect(await of("opencodego")).toEqual({ "deepseek-flash": ["low", "high", "max"], "glm-5.3-flash": ["low", "high", "max"] }); // the first as its maker says
    expect((await of("anthropic"))["claude-haiku-5-5"]).toEqual(["none", "low", "medium", "high"]);
    expect((await of("gemini"))["gemini-3.5-flash-lite"]).toEqual(["minimal", "low", "medium", "high"]);
    expect((await of("deepseek"))["deepseek-flash"]).toEqual(["none", "low", "high", "max"]);
    expect((await of("commandcode"))["deepseek-flash"]).toEqual(["low", "max"]);
    // Without the catalogue the models are still there.
    LEVELS.url = `${at}/gone.json`;
    forget();
    expect(await of("gemini")).toEqual({ "gemini-3.5-flash-lite": undefined });
    LEVELS.url = `${at}/catalogue.json`;
    forget();
  });

  test("the chosen level goes the way each provider takes it, and none goes when nobody chose", async () => {
    const ways: [string, string, string, string, Record<string, unknown>][] = [
      ["openai", "gpt-6-luna", "xhigh", "/openai/responses", { reasoning: { effort: "xhigh" } }],
      ["opencodego", "gpt-6-luna", "high", "/opencodego/responses", { reasoning: { effort: "high" } }],
      ["opencodego", "glm-5.3-flash", "max", "/opencodego/chat/completions", { reasoning_effort: "max" }],
      ["opencode", "glm-5.3-flash", "low", "/opencode/chat/completions", { reasoning_effort: "low" }],
      ["commandcode", "z-ai/glm-5.3", "high", "/commandcode/v1/chat/completions", { reasoning_effort: "high" }],
      ["commandcode", "claude-haiku-5-5", "high", "/commandcode/v1/messages", { output_config: { effort: "high" }, max_tokens: 32000 }],
      ["anthropic", "claude-haiku-5-5", "max", "/anthropic/v1/messages", { output_config: { effort: "max" }, thinking: { type: "adaptive" } }],
      ["anthropic", "claude-haiku-5-5", "none", "/anthropic/v1/messages", { thinking: { type: "disabled" } }],
      ["gemini", "gemini-3.5-flash-lite", "minimal", "/gemini/models/gemini-3.5-flash-lite:streamGenerateContent", { generationConfig: { thinkingConfig: { thinkingLevel: "MINIMAL" } } }],
      ["openrouter", "x", "medium", "/openrouter/chat/completions", { reasoning: { effort: "medium" } }],
      ["deepseek", "deepseek-flash", "high", "/deepseek/chat/completions", { thinking: { type: "enabled" }, reasoning_effort: "high" }],
      ["zai", "glm-4.7", "none", "/zai/chat/completions", { thinking: { type: "disabled" } }],
      ["kimi", "kimi-k3", "low", "/kimi/chat/completions", { reasoning_effort: "low" }],
      ...(["groq", "mistral", "xai"] as const).map((p): [string, string, string, string, Record<string, unknown>] => [p, "m", "high", `/${p}/chat/completions`, { reasoning_effort: "high" }]),
    ];
    const sent = (path: string) => fake.calls.filter((c) => c.path === path && (c.body?.model || c.body?.contents)).at(-1)!.body;
    for (const [provider, model, effort, path, body] of ways) {
      expect([provider, (await api("", "PATCH", { think: { provider, model, effort } })).status]).toEqual([provider, 200]);
      expect([provider, (await talk(await spoken())).text.t?.length]).toEqual([provider, 2]);
      expect(sent(path)).toMatchObject(body);
    }
    expect(((await (await api("")).json()) as any).think).toEqual({ provider: "xai", model: "m", effort: "high" });
    await use("openai", "gpt-6-luna");
    await talk(await spoken());
    expect(sent("/openai/responses")).not.toHaveProperty("reasoning");
    await use("groq", "m");
    await talk(await spoken());
    expect(sent("/groq/chat/completions")).not.toHaveProperty("reasoning_effort");
    expect((await api("", "PATCH", { think: { provider: "groq", model: "m", effort: "huge" } })).status).toBe(400);
  });

  test("a level the model does not take is said in words", async () => {
    for (const [provider, name] of [["groq", "Groq"], ["openai", "OpenAI"]]) {
      await api("", "PATCH", { think: { provider, model: "m", effort: "max" } });
      fake.think = "effort";
      expect((await talk(await spoken())).text.f![0]).toBe(`${name} não aceita esse nível de esforço. Escolha outro em IA, no painel.`);
    }
    fake.think = "midway";
    expect((await talk(await spoken())).text.f![0]).toContain("OpenAI está ocupado");
    fake.think = "refusal";
    expect((await talk(await spoken())).text.f![0]).toContain("OpenAI preferiu não responder");
  });

  test("a failure in the middle of the answer is not taken for its end", async () => {
    await use("openrouter", "x");
    fake.think = "midway";
    const r = await talk(await spoken());
    expect(r.kinds.endsWith("f")).toBe(true);
    expect(r.text.f![0]).toContain("OpenRouter está ocupado");
  });

  test("the lists carry only what talks", async () => {
    const ids = async (id: string) => ((await (await api(`/models/${id}`)).json()) as any).models.map((m: any) => m.id);
    expect(await ids("opencode")).toEqual(["deepseek-flash", "glm-5.3-flash"]);
    expect(await ids("gemini")).toEqual(["gemini-3.5-flash-lite"]);
    expect(await ids("anthropic")).toEqual(["claude-haiku-5-5"]);
    expect((await api("/models/custom")).status).toBe(404); // no such account
  });
});

describe("the pieces", () => {
  test("packets cut anywhere by the network", async () => {
    const body = await spoken(), read = packetReader(), whole = packetReader()(body);
    const got = [...body].flatMap((b) => read(Uint8Array.of(b)));
    expect(got).toEqual(whole);
  });

  test("what was started early is kept in order, with what went wrong at its end", async () => {
    let made = 0;
    const from = early((async function* () { for (const n of [1, 2, 3]) (made = n), yield n; throw new Error("cut"); })());
    await Bun.sleep(5);
    expect(made).toBe(3); // nobody asked for it yet
    const got: number[] = [];
    await expect((async () => { for await (const n of from) got.push(n); })()).rejects.toThrow("cut");
    expect(got).toEqual([1, 2, 3]);
  });

  test("sentences come out as soon as they end", () => {
    const cut = sentences();
    expect(cut("Oi! Tudo cer")).toEqual([]);
    expect(cut("to por aqui. E v")).toEqual(["Oi! Tudo certo por aqui."]);
    expect(cut("ocê, **bem**?", true)).toEqual(["E você, bem?"]);
  });

  // The microphone of the square gadget in an empty room, measured: about 105 all the time, with peaks near 500.
  const hiss = (seconds: number, rate: number) =>
    Int16Array.from({ length: seconds * rate }, () => 105 * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()));

  test("the hiss of an empty room is nobody, a quiet word over it is somebody", async () => {
    expect(somebody(hiss(60, 16_000))).toBe(false);
    const word = hiss(60, 16_000);
    for (let i = 0; i < 4800; i++) word[400_000 + i]! += 220 * Math.sin((2 * Math.PI * 220 * i) / 16_000);
    expect(somebody(word)).toBe(true);
    fake.calls = [];
    const r = await talk(await spoken(2, hiss(2, RATE)));
    expect(r.text.f![0]).toContain("Não ouvi nada");
    expect(fake.calls).toEqual([]);
  });

  test("a quiet voice is brought up, silence is not", () => {
    expect(Math.max(...level(Int16Array.of(1000, -1000))!)).toBe(8000);
    expect(level(Int16Array.of(50, -50))).toBeNull();
  });
});
