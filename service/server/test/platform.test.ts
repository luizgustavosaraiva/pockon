import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { app } from "../src/app";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { platformLink } from "../src/db/schema";
import { NotAPackage, readPackage } from "../src/plugins/package";
import { serverOf } from "../src/address";
import { BASES } from "../src/voice/providers";
import { fake, KEY, server as voices } from "./fake-voices";
import { HOST, permit, platform, signed } from "./fake-platform";
import { call, ORIGIN, ownerCookie } from "./helpers";
import { talkAs } from "./talking";

const lib = `${import.meta.dir}/../library`;
const level = readFileSync(`${lib}/${readdirSync(lib).find((f) => f.startsWith("level-"))}`);

// The Level's package with another id, and what else is asked: parts are 44 bytes, data on 16-byte steps.
function made(id: string, connect?: unknown, permissions = ["messages:send", "messages:receive"], translator?: string) {
  const old = level.readUInt16LE(6), size = level.readUInt32LE(8), first = Math.ceil((128 + old * 44) / 16) * 16;
  const more: [number, string, Buffer][] = permissions.map((p) => [5, p, Buffer.alloc(0)]);
  if (connect) more.push([6, "", Buffer.from(typeof connect === "string" ? connect : JSON.stringify(connect))]);
  if (translator) more.push([8, "js", Buffer.from(translator)]);
  const n = old + more.length, start = Math.ceil((128 + n * 44) / 16) * 16, shift = start - first;
  const head = Buffer.alloc(start);
  level.copy(head, 0, 0, 128 + old * 44);
  for (let i = 0; i < old; i++) head.writeUInt32LE(head.readUInt32LE(128 + i * 44 + 32) + shift, 128 + i * 44 + 32);
  const data = [level.subarray(first, size)];
  let at = size + shift;
  more.forEach(([kind, name, body], i) => {
    const p = 128 + (old + i) * 44;
    head.writeUInt32LE(kind, p), head.write(name, p + 4), head.writeUInt32LE(at, p + 32), head.writeUInt32LE(body.length, p + 36), head.writeUInt32LE(crc32(body), p + 40);
    const padded = Buffer.concat([body, Buffer.alloc((16 - (body.length % 16)) % 16)]);
    data.push(padded), (at += padded.length);
  });
  head.fill(0, 24, 48), head.write(id, 24);
  head.writeUInt16LE(n, 6), head.writeUInt32LE(at, 8), head.writeUInt32LE(0, 124), head.writeUInt32LE(0, 12);
  head.writeUInt32LE(crc32(head.subarray(0, 128 + n * 44)), 12);
  return new Uint8Array(Buffer.concat([head, ...data]));
}
const CONNECT = { server: HOST, path: "/api/pockon", scopes: ["pockon", "offline_access"] };

let cookie = "", gadget = { id: "", token: "" };
const api = (path: string, init: Parameters<typeof call>[1] = {}) => call(path, { cookie, ...init });
const send = async (file: Uint8Array) => {
  const r = await app.fetch(new Request(`${ORIGIN}/api/plugins`, { method: "POST", headers: { origin: ORIGIN, cookie }, body: file as Uint8Array<ArrayBuffer> }));
  return (await r.json()) as { added: string; packages: any[]; connections: any[] };
};
const status = async (extra: Record<string, unknown> = {}, token = gadget.token) =>
  (await call("/api/device/status", { token, body: { version: "0.4.0", model: "waveshare-154", language: "en", ...extra } })).json() as any;
const report = (list: string[], token = gadget.token) =>
  call("/api/device/plugins", { token, body: { chip: 9, api: [0, 5], free: 7e6, largest: 7e6, list: list.map((id) => ({ id, version: "1.0.0", name: id, state: "on", signed: false, size: 9000 })) } });
async function pair() {
  const g = (await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  const { code } = await status({ wantCode: true }, g.token);
  expect((await api("/api/devices/pair", { body: { code } })).status).toBe(200);
  return g;
}
const ask = (data: string, plugin = "talker") =>
  Promise.resolve(app.fetch(new Request(`${ORIGIN}/api/device/plugin/${plugin}`, { method: "POST", headers: { authorization: `Bearer ${gadget.token}` }, body: data })));
const event = (e: ReturnType<typeof signed>, to = new URL(platform.events!.url).pathname) =>
  Promise.resolve(app.fetch(new Request(ORIGIN + to, { method: "POST", headers: { ...e.headers, "content-type": "application/json" }, body: e.body })));
const back = async (url: URL) => {
  const r = await api(url.pathname + url.search);
  expect(r.status).toBe(302);
  return new URL(r.headers.get("location")!, ORIGIN).searchParams;
};
const connections = async () => ((await (await api("/api/plugins")).json()) as any).connections;

let id = "";
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  gadget = await pair();
  await report(["talker"]);
  id = (await send(made("talker", CONNECT))).added;
});
const login = async () => ((await (await api(`/api/plugins/${id}/connect`, { method: "POST", body: {} })).json()) as { url: string }).url;

describe("where the platform is", () => {
  test("the package says it, and a wrong one is no package", () => {
    expect(readPackage(made("talker", CONNECT)).connect).toEqual({ ...CONNECT, own_server: false });
    expect(readPackage(made("talker")).connect).toBeUndefined();
    for (const bad of ["{", { ...CONNECT, server: "ftp://x.com" }, { ...CONNECT, server: "https://x.com/a" }, { ...CONNECT, path: "api" }, { ...CONNECT, more: 1 }])
      expect(() => readPackage(made("talker", bad))).toThrow(NotAPackage);
  });

  test("a pairing needs a translator, goes without a login by code, and names its other addresses whole", () => {
    const js = "pockon.plugin({})", at = (pair: unknown, more = {}) => ({ ...CONNECT, pair, ...more });
    expect(readPackage(made("talker", at({ hosts: ["https://*.relay.example.com"] }), undefined, js)).connect!.pair).toEqual({ hosts: ["https://*.relay.example.com"] });
    expect(() => readPackage(made("talker", at({})))).toThrow(NotAPackage);
    const code = { path: "/p", send: { c: "{code}" }, key: "k", header: "cookie", value: "{key}" };
    for (const bad of [at({}, { code }), at({ hosts: ["https://*"] }), at({ hosts: ["https://*.com"] }), at({ hosts: ["http://a.example.com"] }), at({ hosts: ["https://a.example.com/x"] }), at({ hosts: ["https://a.*.example.com"] }), at({ other: 1 })])
      expect(() => readPackage(made("talker", bad, undefined, js))).toThrow(NotAPackage);
  });

  test("plain http only at home", () => {
    expect(serverOf("agentes.chat")).toBe("https://agentes.chat");
    expect(serverOf("https://chat.example.com/algo?x=1")).toBe("https://chat.example.com");
    expect(serverOf("http://192.168.1.5:3000")).toBe("http://192.168.1.5:3000");
    for (const bad of ["http://agentes.chat", "http://192.168.1.5.example.com", "https://a:b@x.com", "ftp://x.com", "x", ""]) expect(serverOf(bad)).toBeNull();
  });
});

describe("connecting", () => {
  test("before it, the plugin hears what to do", async () => {
    const r = await ask("hi");
    expect([r.status, await r.text()]).toEqual([424, "Connect this plugin in the dashboard, under Plugins."]);
  });

  test("the person permits on the platform, and it hears where to send its events", async () => {
    const url = await login();
    expect(new URL(url).searchParams.get("scope")).toBe("pockon offline_access");
    expect((await back(permit(url))).get("conectado")).toBe("talker");
    expect(platform.seen.at(-1)).toMatchObject({ method: "PUT", body: { plugin: "talker" } });
    expect(platform.events!.url).toStartWith(`${ORIGIN}/api/events/`);
    expect(await connections()).toMatchObject([{ plugin: "talker", server: HOST, lost: false }]);
  });

  test("refused there, used twice, or by somebody else: nothing changes", async () => {
    const before = platform.events;
    expect((await back(permit(await login(), false))).get("erro")).toContain("Você não permitiu");
    const url = permit(await login());
    expect((await call(url.pathname + url.search)).status).toBe(401); // no session
    expect((await back(url)).get("conectado")).toBe("talker");
    expect((await back(url)).get("erro")).toContain("Tente de novo");
    expect(platform.events).not.toEqual(before);
  });

  test("a platform that does not accept leaves the connection before as it was", async () => {
    platform.accepts = false;
    expect((await back(permit(await login()))).get("erro")).toContain("não aceitou");
    platform.accepts = true;
    expect(await connections()).toHaveLength(1);
    expect((await event(signed({ data: "still" }))).status).toBe(202);
    const s = await status({ event: "" });
    await status({ event: s.event.id });
  });

  test("another server only when the package lets the person choose, kept before connecting and for them alone", async () => {
    const set = (plugin: string, server: unknown, who = cookie) => call(`/api/plugins/settings/${plugin}`, { method: "PUT", cookie: who, body: { server } });
    const place = async (plugin: string) => ((await (await api("/api/plugins")).json()) as any).packages.find((p: any) => p.plugin === plugin).connect;
    expect((await set("talker", "https://evil.example")).status).toBe(400);
    expect(await place("talker")).toEqual({ server: HOST, standard: HOST, own: false, code: false });
    // What the request says is not asked: only the settings choose.
    const r = await api(`/api/plugins/${id}/connect`, { body: { server: "https://evil.example" } });
    expect(new URL(((await r.json()) as any).url).origin).toBe(HOST);

    const standard = "https://nowhere.invalid";
    const own = (await send(made("own", { ...CONNECT, server: standard, own_server: true }))).added;
    const connect = async () => (await api(`/api/plugins/${own}/connect`, { method: "POST" })).status;
    expect(await connect()).toBe(424);
    for (const bad of ["http://example.com", "x", 7]) expect((await set("own", bad)).status).toBe(400);
    expect((await set("own", ` ${HOST}/some/page `)).status).toBe(200);
    expect(await place("own")).toEqual({ server: HOST, standard, own: true, code: false });
    expect(await connect()).toBe(200);

    // A newer version of the plugin keeps it; the package's own address, or nothing, goes back to the package's.
    await send(made("own", { ...CONNECT, server: standard, own_server: true }));
    expect((await place("own")).server).toBe(HOST);
    expect((await set("own", "")).status).toBe(200);
    expect((await place("own")).server).toBe(standard);
    // One that stops letting the person choose goes to its own, whatever was set.
    await set("own", HOST);
    await send(made("own", { ...CONNECT, server: standard }));
    expect((await place("own")).server).toBe(standard);

    expect((await set("nothing", HOST)).status).toBe(404);
    expect((await call("/api/plugins/settings/own", { method: "PUT", body: { server: HOST } })).status).toBe(401);
  });
});

describe("what the plugin asks", () => {
  test("goes as it is and comes back as it is", async () => {
    platform.answer = () => new Response('{"agents":["Lodi"]}');
    const r = await ask('{"list":true}');
    expect([r.status, await r.text()]).toEqual([200, '{"agents":["Lodi"]}']);
    expect(platform.seen.at(-1)).toMatchObject({ method: "POST", body: { gadget: { id: gadget.id, language: "en" }, data: { list: true } } });
    await ask("not json");
    expect(platform.seen.at(-1)!.body.data).toBe("not json");
  });

  test("a token that is over is renewed once, even for two requests at a time", async () => {
    platform.live.clear();
    const n = platform.refreshes;
    expect((await Promise.all([ask("a"), ask("b")])).map((r) => r.status)).toEqual([200, 200]);
    expect(platform.refreshes).toBe(n + 1);
  });

  test("too much, too long an answer and an error say so", async () => {
    expect((await ask("x".repeat(2049))).status).toBe(400);
    platform.answer = () => new Response("x".repeat(4097));
    expect(await (await ask("a")).text()).toContain("more than fits");
    platform.answer = () => new Response("no", { status: 500 });
    expect(await (await ask("a")).text()).toContain("error 500");
    platform.answer = () => new Response("ok");
  });
});

describe("what the platform sends", () => {
  test("wakes the gadget, which takes one at a time, in order", async () => {
    const waiting = status({ event: "", wait: 5 });
    await Bun.sleep(80);
    const t = Date.now();
    expect(await (await event(signed({ data: { say: "oi" } }))).json()).toEqual({ gadgets: 1 });
    const one = (await waiting).event;
    expect(Date.now() - t).toBeLessThan(1500);
    expect(one).toMatchObject({ plugin: "talker", data: '{"say":"oi"}' });
    await event(signed({ data: "two" })), await event(signed({ data: "three" }));
    expect((await status({ event: "" })).event.id).toBe(one.id); // not taken: it comes again
    const two = (await status({ event: one.id })).event;
    expect(two.data).toBe("two");
    const three = (await status({ event: two.id })).event;
    expect(three.data).toBe("three");
    expect((await status({ event: three.id })).event).toBeUndefined();
  });

  test("a firmware that does not know events gets none", async () => {
    await event(signed({ data: "x" }));
    expect((await status()).event).toBeUndefined();
    await status({ event: (await status({ event: "" })).event.id });
  });

  test("the same key keeps only the last, the same id arrives once, and what is late is not told", async () => {
    await event(signed({ data: "1", key: "typing" })), await event(signed({ data: "2", key: "typing" }));
    const twice = signed({ data: "once" });
    await event(twice), await event(twice);
    await event(signed({ data: "late", ttl: 1 }));
    await Bun.sleep(1100);
    const got: string[] = [];
    for (let e = (await status({ event: "" })).event; e; e = (await status({ event: e.id })).event) got.push(e.data);
    expect(got).toEqual(["2", "once"]);
  });

  test("only signed, now, in the right shape, and to this person's gadgets", async () => {
    const e = signed({ data: "x" });
    expect((await event({ ...e, body: e.body.replace("x", "y") })).status).toBe(401);
    expect((await event(signed({ data: "x" }, undefined, new Date(Date.now() - 3600_000)))).status).toBe(401);
    expect((await event({ body: e.body, headers: {} as any })).status).toBe(401);
    expect((await event(e, "/api/events/00000000-0000-4000-8000-000000000000")).status).toBe(410);
    expect((await event(signed({ nothing: 1 }))).status).toBe(400);
    expect((await event(signed({ data: "x".repeat(4097) }))).status).toBe(413);
    expect(await (await event(signed({ data: "x", gadget: "another" }))).json()).toEqual({ gadgets: 0 });
    await report([]);
    expect(await (await event(signed({ data: "x" }))).json()).toEqual({ gadgets: 0 }); // no gadget has the plugin
    await report(["talker"]);
  });

  test("a platform in a loop is held back", async () => {
    let last = 202;
    for (let i = 0; i < 130 && last === 202; i++) last = (await event(signed({ data: "x", key: "k" }))).status;
    expect(last).toBe(429);
  });
});

describe("who speaks", () => {
  const at = "/api/plugins/voices/talker";
  const seen = async () => (await (await api(at)).json()) as any;
  const pick = async (speaker: string, voice: string | null) => (await api(at, { method: "PUT", body: { speaker, voice } })).status;
  // The voice that the provider was asked for, for what the gadget sent.
  let nth = 0; // other words each time: the voice of the same ones is kept
  const voiceFor = async (as: string) => {
    fake.calls = [];
    expect((await talkAs(gadget.token, `Oi, ${++nth}.`, `?as=${as}`, "say")).seconds).toBeGreaterThan(0);
    return fake.calls.map((c) => JSON.stringify(c.body)).join("").match(/"voice":"(\w+)"/)?.[1];
  };
  beforeAll(() => void Object.assign(BASES, { gemini: `http://127.0.0.1:${voices.port}/gemini`, elevenlabs: `http://127.0.0.1:${voices.port}/eleven` }));

  test("a platform that tells nobody has nobody to pick for", async () => {
    expect(await seen()).toEqual({ usual: null, speakers: [] });
    platform.about = { speakers: [{ id: "a&b", name: "x" }] };
    expect((await seen()).speakers).toEqual([]);
  });

  test("each has the voice picked for them, and the others the usual one", async () => {
    platform.about = { speakers: [{ id: "bia", name: "Bia" }, { id: "lodi", name: "Lodi", more: 1 }] };
    expect(await pick("bia", "Leda")).toBe(409); // nobody speaks yet
    expect((await api("/api/ai/accounts/speak/gemini", { method: "PUT", body: { key: KEY } })).status).toBe(200);
    expect(await pick("bia", "Leda")).toBe(204);
    expect(await seen()).toEqual({ usual: { provider: "gemini", voice: "Kore" }, speakers: [{ id: "bia", name: "Bia", voice: "Leda" }, { id: "lodi", name: "Lodi", voice: null }] });
    expect(await voiceFor("talker/bia")).toBe("Leda");
    expect(await voiceFor("talker/lodi")).toBe("Kore");
    expect(await voiceFor("other/bia")).toBe("Kore");
    expect(await voiceFor("talker/bia/x")).toBe("Kore");
    fake.calls = [];
    const heard = (await (await api(`${at}/try`, { body: { speaker: "bia", name: "Bia" } })).json()) as any;
    expect(Buffer.from(heard.audio, "base64").subarray(0, 4).toString()).toBe("RIFF");
    expect(JSON.stringify(fake.calls)).toContain("Leda");
  });

  test("a voice of one provider is never asked of another, and comes back with it", async () => {
    const { speak } = (await (await api("/api/ai")).json()) as any;
    expect((await api("/api/ai/accounts/speak/elevenlabs", { method: "PUT", body: { key: KEY } })).status).toBe(200);
    expect((await api("/api/ai", { method: "PATCH", body: { speak: { provider: "elevenlabs", model: "m", voice: "ana" } } })).status).toBe(200);
    expect((await seen()).speakers[0].voice).toBeNull();
    fake.calls = [];
    await talkAs(gadget.token, "Oi.", "?as=talker/bia", "say");
    expect(JSON.stringify(fake.calls)).not.toContain("Leda");
    await api("/api/ai", { method: "PATCH", body: { speak } });
    expect((await seen()).speakers[0].voice).toBe("Leda");
  });

  test("nobody without the login, and back to the usual one", async () => {
    expect((await call(at)).status).toBe(401);
    expect(await pick("a/b", "Leda")).toBe(400);
    expect(await pick("bia", null)).toBe(204);
    expect(await voiceFor("talker/bia")).toBe("Kore");
  });
});

describe("a connection for each gadget", () => {
  test("each one speaks with its own account, and hears only it", async () => {
    const first = gadget, second = await pair();
    await back(permit(await login())); // a new one, with its events a minute still to spend
    await report(["talker"], second.token);
    const shared = platform.events!, token = platform.seen.length;
    const start = async (body: unknown) => ((await (await api(`/api/plugins/${id}/connect`, { body: body as any })).json()) as { url: string }).url;
    expect((await api(`/api/plugins/${id}/connect`, { body: { gadget: "nobody" } })).status).toBe(404);
    expect((await back(permit(await start({ gadget: second.id })))).get("conectado")).toBe("talker");
    const own = platform.events!;
    expect(own.url).not.toBe(shared.url);
    expect(platform.seen.length).toBeGreaterThan(token);
    expect((await connections()).map((c: any) => c.gadget)).toEqual([null, second.id]);

    const to = (e: typeof own, data: string) => { platform.events = e; return event(signed({ data })); };
    expect(await (await to(shared, "for the first")).json()).toEqual({ gadgets: 1 });
    expect(await (await to(own, "for the second")).json()).toEqual({ gadgets: 1 });
    expect((await status({ event: "" }, first.token)).event.data).toBe("for the first");
    expect((await status({ event: "" }, second.token)).event.data).toBe("for the second");

    // Its own ends: it is back to the one of all, which stays as it was.
    expect((await api(`/api/plugins/connections/talker?gadget=${second.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await connections()).map((c: any) => c.gadget)).toEqual([null]);
    expect(await (await to(shared, "for both")).json()).toEqual({ gadgets: 2 });

    // A gadget that leaves the account takes its connection with it.
    await back(permit(await start({ gadget: second.id })));
    const last = platform.events!;
    expect((await api(`/api/devices/${second.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await connections()).map((c: any) => c.gadget)).toEqual([null]);
    expect((await to(last, "x")).status).toBe(410);
    platform.events = shared, platform.revoked.length = 0;
    for (let s = await status({ event: "" }); s.event; ) s = await status({ event: s.event.id });
  });
});

describe("pairing by a code that carries keys", () => {
  const js = `let mine; pockon.plugin({
    pair(code, name, server) { if (code === "alone") throw Object.assign(new Error("no address"), { say: { en: "Write it", "pt-BR": "Falta o endereço de " + server }, needs: "address" }); if (code !== "k".repeat(900)) throw new Error("bad code"); return { token: "never-shown", name } },
    start(kept, secret) { mine = secret }, ask: (d) => (d === "over" ? pockon.over() : mine) })`;
  test("the translator makes it, what it gave is kept encrypted, and only it gets it", async () => {
    await report(["talker", "pairs"]);
    const id = (await send(made("pairs", { server: HOST, pair: {} }, undefined, js))).added;
    const go = (code: string) => api(`/api/plugins/${id}/connect`, { method: "POST", body: { code } });
    const no = await go("wrong");
    expect([no.status, ((await no.json()) as any).error]).toEqual([424, "Não deu para conectar com esse código. Ele vale por pouco tempo: gere outro, cole inteiro e deixe o programa aberto."]);
    // Its own words, when it has them, and what the dashboard has to ask for.
    expect(await (await go("alone")).json()).toEqual({ error: `Falta o endereço de ${HOST}`, code: "NEEDS_ADDRESS" });
    expect((await go("k".repeat(900))).status).toBe(200);
    expect(await (await ask("x", "pairs")).json()).toEqual({ token: "never-shown", name: "Pockon" });
    const [row] = await db.select().from(platformLink).where(eq(platformLink.pluginId, "pairs"));
    expect(JSON.stringify(row)).not.toContain("never-shown");
    expect(JSON.stringify(await (await api("/api/plugins")).json())).not.toContain("never-shown");
    await ask("over", "pairs"), await Bun.sleep(100);
    expect(await (await ask("x", "pairs")).text()).toContain("Connect it again");
    expect((await api("/api/plugins/connections/pairs", { method: "DELETE" })).status).toBe(200);
    await report(["talker"]);
  });
});

describe("the end", () => {
  test("a permission taken away there is told, and connecting again works", async () => {
    platform.live.clear(), platform.refresh.clear();
    expect(await (await ask("a")).text()).toContain("Connect it again");
    expect((await connections())[0].lost).toBe(true);
    await back(permit(await login()));
    expect((await connections())[0].lost).toBe(false);
    expect((await ask("a")).status).toBe(200);
  });

  test("disconnecting tells the platform, and its events stop", async () => {
    const e = signed({ data: "x" });
    expect((await api("/api/plugins/connections/talker", { method: "DELETE" })).status).toBe(200);
    expect(platform.seen.at(-1)!.method).toBe("DELETE");
    expect(platform.revoked).toHaveLength(1);
    expect((await event(e)).status).toBe(410);
    expect(await connections()).toEqual([]);
  });
});
