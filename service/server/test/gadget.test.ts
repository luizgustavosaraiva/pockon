// The brain on the gadget (docs/brain.md, "On the gadget"): what it asks for and hears back, the works on the screen,
// and the result read aloud. The gadget here speaks as the firmware does.
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { brainTurn, device, message, work } from "../src/db/schema";
import { appOf } from "../src/brain/gadget";
import { fake, KEY as VOICE_KEY, server as voices } from "./fake-voices";
import { at, brain, KEY, type Step } from "./fake-brain";
import { call, ownerCookie } from "./helpers";
import { spoken, talkAs } from "./talking";

let cookie = "", token = "", id = "", works: { tag: string; list: any[] } = { tag: "", list: [] };
const seen: any[] = [];
const json = async (r: Promise<Response>) => (await r).json() as Promise<any>;
const status = (body: object) => json(call("/api/device/status", { token, body: { version: "0.4.0", ...body } }));
const step = (...s: Step[]) => void brain.steps.push(...s);
const results = () => brain.asked.filter((a) => a.path === "/own/chat/completions").at(-1)!.body.messages.filter((m: any) => m.role === "tool").map((m: any) => m.content as string);
const tools = () => (brain.asked.find((a) => a.path === "/own/chat/completions" && a.body.tools)?.body.tools ?? []).map((t: any) => t.function.name) as string[];

/** A gadget that waits for news, as the real one does, until `off()`. */
function living(answer: (o: any) => object | null = () => ({ ok: true })) {
  let on = true, order: object | undefined;
  const done = (async () => {
    while (on) {
      const s = await status({ wait: 1, have: [], talks: true, works: works.tag, ...(order ? { order } : {}) });
      order = undefined;
      works = s.works;
      if (s.order) {
        seen.push(s.order);
        const a = answer(s.order);
        if (a) order = { id: s.order.id, ...a };
        else on = false;
      }
    }
  })();
  return async () => ((on = false), await done);
}
const say = async (heard: string, query = "?hands=1&voice=0") => ((fake.heard = heard), talkAs(token, await spoken(), query));

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  ({ token, id } = await json(call("/api/device/register", { body: { board: "Placa", version: "0.4.0", model: "waveshare-154" } })));
  const { code } = await status({ wantCode: true });
  await call("/api/devices/pair", { cookie, body: { code, name: "Mesa" } });
  const put = (kind: string, key: string, baseUrl: string) => call(`/api/ai/accounts/${kind}/custom`, { method: "PUT", cookie, body: { key, baseUrl } });
  expect((await put("model", KEY, `${at}/own`)).status).toBe(200);
  for (const kind of ["hear", "speak"]) expect((await put(kind, VOICE_KEY, `http://127.0.0.1:${voices.port}/openai`)).status).toBe(200);
  await call("/api/ai", { method: "PATCH", cookie, body: { think: { provider: "custom", model: "big" } } });
  await db.update(device).set({ plugins: { chip: 1, api: [1, 0], free: 1, largest: 1, list: [
    { id: "dice", name: "Dado", version: "1", state: "on", signed: true, size: 1 }, { id: "level", name: "Nível", version: "1", state: "off", signed: true, size: 1 }] } }).where(eq(device.id, id));
});
afterEach(async () => {
  brain.reset(), (seen.length = 0), (works = { tag: "", list: [] });
  for (const t of [message, brainTurn, work]) await db.delete(t);
});
afterAll(() => Promise.all(["hear", "speak"].map((kind) => call(`/api/ai/accounts/${kind}/custom`, { method: "DELETE", cookie }))).then(() => {}));

test("a timer by voice: the gadget starts it, says so, and only then does the answer", async () => {
  const off = living((o) => ({ ok: true, state: "running", now: o.seconds }));
  step({ use: [{ name: "gadget_clock", input: { clock: "timer", act: "start", seconds: 600 } }] }, "Dez minutos, contando.");
  const r = await say("Põe um timer de dez minutos");
  await off();
  expect(r.text.t).toEqual(["Dez minutos, contando."]);
  expect(seen).toEqual([{ id: expect.any(String), do: "timer", act: "start", seconds: 600 }]);
  expect(results()).toEqual(["The timer is running, with 10 min left."]);
});

test("volume, brightness, a look at a stopped clock and an app that opens", async () => {
  const off = living((o) => (o.do === "volume" ? { ok: true, now: 0 } : o.do === "brightness" ? { ok: true, now: 40 } : o.do === "open" ? { ok: true } : { ok: false, state: "idle" }));
  step({ use: [
    { name: "gadget_level", input: { what: "volume", to: 0 } }, { name: "gadget_level", input: { what: "brightness", by: -20 } },
    { name: "gadget_clock", input: { clock: "stopwatch", act: "pause" } }, { name: "open_app", input: { app: "dado" } }, { name: "open_app", input: { app: "Nível" } },
    { name: "gadget_level", input: { what: "volume" } } ] }, "Feito.");
  await say("Deixa tudo pronto");
  await off();
  expect(seen.map(({ id: _, ...o }) => o)).toEqual([{ do: "volume", to: 0 }, { do: "brightness", by: -20 }, { do: "stopwatch", act: "pause" }, { do: "open", app: "dice" }]);
  const r = results();
  expect(r[0]).toContain("at 0%. At zero your answers come only in writing");
  expect(r[1]).toBe("The brightness is now at 40%.");
  expect(r[2]).toBe("Not done: The stopwatch is stopped.");
  expect(r[3]).toBe("It opens when your answer ends.");
  expect(r[4]).toMatch(/no such app.*Dado/);
  expect(r[4]).not.toContain("Nível");
  expect(r[5]).toContain("one of them");
});

test("an older gadget, and the dashboard, are not offered what they cannot do", async () => {
  step("Oi.");
  await say("Oi", "?voice=0");
  expect(tools()).toContain("remind");
  expect(tools()).not.toContain("gadget_clock");
  brain.reset();
  step("Oi.");
  await (await call("/api/brain/say", { method: "POST", cookie, body: { text: "oi" } })).text();
  expect(tools()).not.toContain("gadget_level");
});

test("a gadget that asks for the steps sees each one, in order, and hears no filler", async () => {
  brain.open = { parallel: JSON.stringify({ results: [{ title: "Dólar", url: "https://valemoney.com.br/x", excerpts: ["R$ 5,65"] }] }) };
  const use: Step = { use: [{ name: "web_search", input: { query: "dólar hoje" } }] };
  step(use, "Cinco e sessenta e cinco.");
  const r = await say("Quanto está o dólar?", "?hands=1&voice=0&steps=1");
  expect(r.text.d).toEqual(["Buscando na internet\tdólar hoje", "Lendo o resultado\tdólar hoje"]);
  expect(r.kinds.indexOf("d")).toBeLessThan(r.kinds.indexOf("t"));
  expect(r.text.t).toEqual(["Cinco e sessenta e cinco."]);
  // One that does not know them gets none, and hears that it is on its way.
  step(use, "Cinco e sessenta e cinco.");
  const old = await say("Quanto está o dólar?");
  expect(old.text.d).toBeUndefined();
  expect(old.text.t!.length).toBe(2);
});

test("the last talks: on the gadget, read aloud again, and erased from there", async () => {
  const all = async (said = true) => (await (await call("/api/device/day", { token, body: said ? { said: true } : {} })).text()).split("\n").filter((l) => l.startsWith("C\t")).map((l) => l.split("\t"));
  for (let i = 1; i <= 11; i++) step(`Resposta ${i}.`), await say(`Pergunta ${i}`);
  const list = await all();
  expect(list.length).toBe(10);
  expect(list[0]!.slice(3)).toEqual(["Pergunta 11", "Resposta 11."]);
  expect(list.at(-1)!.slice(3)).toEqual(["Pergunta 2", "Resposta 2."]);
  expect(await all(false)).toEqual([]);
  const turn = list[0]![1]!;
  const r = await talkAs(token, new Uint8Array(0), `?turn=${turn}&voice=0`, "read");
  expect(r.text).toMatchObject({ h: ["Pergunta 11"], t: ["Resposta 11."] });
  const before = (await status({ day: { tag: "", said: true } })).day;
  const after = (await status({ day: { tag: before, said: true, did: { n: "f1", do: "forget", id: Number(turn) } } })).day;
  expect(after).not.toBe(before);
  expect((await all())[0]!.slice(3)).toEqual(["Pergunta 10", "Resposta 10."]);
  expect((await db.select().from(brainTurn)).some((t) => t.text.includes("11"))).toBe(false);
  expect((await talkAs(token, new Uint8Array(0), `?turn=${turn}&voice=0`, "read")).text.f).toBeDefined();
}, 20_000);

test("a gadget that does not answer: nobody says that it was done", async () => {
  const off = living(() => null);
  step({ use: [{ name: "gadget_level", input: { what: "volume", to: 50 } }] }, "Não consegui confirmar.");
  await say("Volume em cinquenta");
  await off();
  expect(results()[0]).toContain("may not have been done");
  // It is not asked again later.
  expect((await status({})).order).toBeUndefined();
}, 15_000);

test("a work shows on the gadget that asked, and stops from there", async () => {
  const [w] = await db.insert(work).values({ userId: (await db.select().from(device).where(eq(device.id, id)))[0]!.ownerId!, deviceId: id, title: "Comparar voos", request: "x", state: "working", beatAt: new Date(), doing: "voos para Lisboa", tools: [{ name: "web_search", about: "a", ok: true, step: "Buscando na internet" }, { name: "web_search", about: "b", ok: true, step: "Buscando na internet" }, { name: "x", about: "c", ok: false, step: "Falhou" }, { name: "read_page", about: "d", ok: true, step: "Lendo uma página" }] }).returning();
  const s = await status({ works: "" });
  expect(s.works.list).toEqual([{ id: w!.id, title: "Comparar voos", doing: "voos para Lisboa", steps: ["Buscando na internet", "Lendo uma página"] }]);
  // The same as it has: the request waits for news.
  const t = Date.now();
  expect((await status({ works: s.works.tag, wait: 1, have: [], talks: true })).works.tag).toBe(s.works.tag);
  expect(Date.now() - t).toBeGreaterThan(900);
  const after = await status({ works: s.works.tag, stop: w!.id });
  expect(after.works).toEqual({ tag: "", list: [] });
  expect((await db.select().from(work))[0]!.state).toBe("cancelled");
  // One that does not know works gets none, and another's work is not stopped.
  expect((await status({})).works).toBeUndefined();
});

test("in French a work has its letters, and is not told again once the gadget has it", async () => {
  await db.insert(work).values({ userId: (await db.select().from(device).where(eq(device.id, id)))[0]!.ownerId!, deviceId: id, title: "Où dîner à Noël", request: "x", state: "working", beatAt: new Date(), doing: "crème brûlée" });
  expect((await status({ language: "en", works: "" })).works.list).toMatchObject([{ title: "Ou diner à Noel", doing: "creme brulée" }]);
  const s = await status({ language: "fr", works: "" });
  expect(s.works.list).toMatchObject([{ title: "Où dîner à Noël", doing: "crème brûlée" }]);
  const t = Date.now();
  await status({ language: "fr", works: s.works.tag, wait: 1, have: [], talks: true });
  expect(Date.now() - t).toBeGreaterThan(900);
  await status({ language: "pt-BR" });
});

test("the gadget's menu in French still says Panneau: the app is found by it too", async () => {
  expect(await Promise.all(["panneau", "Dashboard", "Réglages"].map((n) => appOf(id, n)))).toEqual([{ app: "cloud" }, { app: "cloud" }, { app: "settings" }]);
});

test("the result arrives with something to hear, and the gadget reads it whole", async () => {
  const long = `O melhor é o de terça. ${"Mais uma frase com detalhes do voo. ".repeat(50)}`;
  const off = living();
  step({ use: [{ name: "start_work", input: { title: "Comparar voos", request: "Compare os voos de Recife a Lisboa." } }] }, "Estou vendo isso.", long);
  await say("Compara os voos");
  for (let i = 0; i < 100 && !(await db.select().from(message)).length; i++) await Bun.sleep(20);
  await off();
  const [m] = (await status({})).messages;
  expect(m).toMatchObject({ title: "Comparar voos", whole: true });
  const res = await call(`/api/device/read?id=${m.id}&voice=0`, { method: "POST", token });
  const words = new TextDecoder().decode(await res.arrayBuffer());
  expect(words).toContain("Comparar voos");
  expect(words).toContain("O melhor é o de terça.");
  expect(words).toContain("O resto está em Cérebro");
  // Seen on the gadget, it can still be heard; gone from the history, it says so.
  await status({ seen: [m.id] });
  expect((await call(`/api/device/read?id=${m.id}&voice=0`, { method: "POST", token })).status).toBe(200);
  await db.delete(work);
  expect(await (await call(`/api/device/read?id=${m.id}`, { method: "POST", token })).text()).toContain("já saiu daqui");
});
