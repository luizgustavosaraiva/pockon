// The translator against a real Tucano, through the whole service: the package, the pairing code, the box and the gadget's
// own requests. It needs a Tucano with TUCANO_FAKE_ENGINES=1 in a container (TUCANO_CONTAINER) and the service's test
// database. From service/server: bun test ../../plugins/tucano/tests/translator.e2e.ts
import { beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { app } from "../../../service/server/src/app";
import { migrateDb } from "../../../service/server/src/db";
import { call, ORIGIN, ownerCookie } from "../../../service/server/test/helpers";

const BOX = process.env.TUCANO_CONTAINER ?? "pockon-tucano", AT = process.env.TUCANO_URL ?? "http://127.0.0.1:7337";
const file = readFileSync(`${import.meta.dir}/../build/tucano.pockon`);
let cookie = "", gadget = { id: "", token: "" }, taken: string | undefined, tuca = "", lia = "", agents: any[] = [];
const got: any[] = [];
const code = () => Bun.spawnSync(["docker", "exec", BOX, "node", "out/main/server.js", "pair"]).stdout.toString().match(/[?&]code=([\w-]{16,64})/)![1]!;
const api = (path: string, init: Parameters<typeof call>[1] = {}) => call(path, { cookie, ...init });
const status = async (extra = {}) => (await call("/api/device/status", { token: gadget.token, body: { version: "0.4.0", model: "waveshare-154", language: "pt-BR", ...extra } })).json() as any;
async function ask(data: unknown) {
  const r = await app.fetch(new Request(`${ORIGIN}/api/device/plugin/tucano`, { method: "POST", headers: { authorization: `Bearer ${gadget.token}` }, body: JSON.stringify(data) }));
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text}`);
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4096);
  return JSON.parse(text);
}
/** The next message for the plugin that fits, as the gadget takes them: one by one. */
async function until(fits: (m: any) => boolean, ms = 8_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) {
    const s = await status({ event: taken ?? "" }), e = s.event;
    if (!e || e.id === taken) continue;
    taken = e.id;
    const m = JSON.parse(e.data);
    got.push(m);
    if (fits(m)) return m;
  }
  throw new Error(`it did not come; there came ${JSON.stringify(got.slice(-6)).slice(0, 1500)}`);
}

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  gadget = (await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  expect((await api("/api/devices/pair", { body: { code: (await status({ wantCode: true })).code } })).status).toBe(200);
  await call("/api/device/plugins", { token: gadget.token, body: { chip: 9, api: [0, 9], free: 7e6, largest: 7e6, list: [{ id: "tucano", version: "0.1.0", name: "Tucano", state: "on", signed: false, size: 9000 }] } });
}, 30_000);

test("a wrong code is refused, the right one connects", async () => {
  const r = (await (await app.fetch(new Request(`${ORIGIN}/api/plugins`, { method: "POST", headers: { origin: ORIGIN, cookie }, body: file }))).json()) as any;
  await api("/api/plugins/settings/tucano", { method: "PUT", body: { server: AT } });
  expect((await api(`/api/plugins/${r.added}/connect`, { method: "POST" })).status).toBe(400);
  expect((await api(`/api/plugins/${r.added}/connect`, { body: { code: "x".repeat(24) } })).status).toBe(424);
  expect((await api(`/api/plugins/${r.added}/connect`, { body: { code: `${AT}/?code=${code()}` } })).status).toBe(200);
}, 40_000);

test("who they are, Tuca first", async () => {
  agents = (await ask({ op: "agents" })).agents;
  console.log(agents.map((a) => `${a.name} (${a.look.finish})`).join(", "));
  expect(agents[0].look.finish).toBe("tuca");
  // Tucano writes an outline again when it saves the agent: its drawing in the package has to be found all the same.
  const known = new Set(JSON.parse(readFileSync(`${import.meta.dir}/../tools/characters.json`, "utf8")).map((c: any) => c.id));
  const PACKS: Record<string, string> = { flat: "flat", glass: "glass", plush: "fur" };
  for (const { name, look } of agents.filter((a) => known.has(a.look.id))) {
    const pack = readFileSync(`${import.meta.dir}/../assets/${PACKS[look.finish]}.pack`), has: number[] = [];
    for (let i = 0; i < pack.readUInt32LE(4); i++) has.push(pack.readUInt32LE(16 + 16 * i));
    expect(has.includes(look.of) || `${name}: ${look.id} is not in the package`).toBe(true);
  }
  tuca = agents[0].id, lia = agents[1].id; // Tuca keeps to his script with the fake engine; the others follow the test phrases
}, 30_000);

test("a talk: said once, answered once", async () => {
  const say = { op: "say", agent: tuca, key: "k1", text: "Oi, tudo bem?" };
  await ask(say), await ask(say);
  const m = await until((m) => m.type === "reply");
  console.log(JSON.stringify(m).slice(0, 300));
  expect(m.agent).toBe(tuca);
  const last = await ask({ op: "last", agent: tuca });
  expect(last).toMatchObject({ asked: "Oi, tudo bem?", text: m.text, at: { in: 0 } });
  // The hours are the ones of the gadget's place, wherever Tucano runs; a clock that no place has is left alone.
  const sent = Date.now(), minutes = (ahead: number) => Math.floor(sent / 60000 + 4 * 1440 + ahead + 10080) % 10080;
  const time = async (clock?: number) => ((await ask({ op: "last", agent: tuca, clock })) as { at: { time: string; weekday: number } }).at;
  const base = await time(minutes(0));
  const of = (t: { time: string }) => Number(t.time.slice(0, 2)) * 60 + Number(t.time.slice(3));
  for (const ahead of [-180, 330, 345, 840, -600]) expect((of(await time(minutes(ahead))) - of(base) + 2880) % 1440).toBe((ahead + 1440) % 1440);
  expect(await time(minutes(3000))).toEqual(await time());
}, 60_000);

test("what it is doing is told while it works, and nothing of it after the answer", async () => {
  const from = got.length, began = Date.now(), dbs = agents[1].id;
  await ask({ op: "say", agent: dbs, key: "work1", text: `lembre e procure: o porteiro guarda a chave ${Date.now()}` }); // what it knows already is no work
  await until((m) => m.type === "progress" && m.text, 6_000);
  const told = Date.now() - began;
  await until((m) => m.type === "reply", 15_000);
  console.log(`first said after ${told} ms:`, JSON.stringify(got.slice(from).map((m) => m.text ?? m.type)));
  expect(got.slice(from).every((m) => m.type !== "progress" || m.agent === dbs)).toBe(true);
  // A long one with nothing to say of it is not a stream of messages.
  const quiet = got.length;
  await ask({ op: "say", agent: dbs, key: "work2", text: "oi, demore 4s" });
  await until((m) => m.type === "reply", 15_000);
  expect(got.slice(quiet).filter((m) => m.type === "progress").length).toBeLessThanOrEqual(3);
  await expect(until((m) => m.type === "progress", 2500)).rejects.toThrow();
}, 60_000);

test("a question, answered on the gadget, wakes the agent", async () => {
  await ask({ op: "say", agent: lia, key: "k2", text: "me ajuda a decidir" });
  const q = await until((m) => m.type === "question");
  console.log(JSON.stringify(q).slice(0, 900));
  await ask({ op: "answer", id: q.id, answers: q.questions.map((x: any) => (x.choices.length ? (x.many ? { picks: [0] } : { pick: 0 }) : { text: "Pode ser" })) });
  const m = await until((m) => m.type === "reply" || m.type === "ended");
  console.log(JSON.stringify(m).slice(0, 400));
  expect(m.type).toBe("reply");
}, 60_000);

test("a question left with no answer closes in the app, and calls nobody", async () => {
  await ask({ op: "say", agent: lia, key: "k2b", text: "me ajuda a decidir" });
  const q = await until((m) => m.type === "question");
  expect(q.drop).toBe(true);
  await ask({ op: "drop", id: q.id });
  await expect(ask({ op: "answer", id: q.id, answers: [{ pick: 0 }] })).rejects.toThrow();
  await expect(until((m) => m.type === "reply", 5_000)).rejects.toThrow();
}, 60_000);

test("a question is answered, or left, on the gadget where it was asked", async () => {
  for (const op of ["answer", "drop"]) {
    await ask({ op: "say", agent: lia, key: `two${op}`, text: "me ajuda a decidir" });
    const q = await until((m) => m.type === "question");
    await ask({ op, id: q.id, answers: q.questions.map((x: any) => (x.choices.length ? (x.many ? { picks: [0] } : { pick: 0 }) : { text: "Pode ser" })) });
  }
}, 90_000);

/** A device of the person's beside the gadget: their Tucano's own app. */
async function app2(link = code()) {
  const { key } = (await (await fetch(`${AT}/pair`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: link, name: "e2e", platform: "test" }) })).json()) as { key: string };
  const headers = { cookie: `tucano=${key}` }, stream = (await fetch(`${AT}/events`, { headers })).body!.getReader(), text = new TextDecoder();
  const waits = new Map<number, (m: any) => void>();
  let id = "", left = "", n = 0;
  void (async () => {
    for (let r = await stream.read(); !r.done; r = await stream.read()) {
      const parts = (left + text.decode(r.value, { stream: true })).split("\n\n");
      left = parts.pop()!;
      for (const p of parts) {
        const data = p.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        if (p.startsWith("event: hello")) id = data;
        else if (data) { const m = JSON.parse(data); waits.get(m.id)?.(m); }
      }
    }
  })().catch(() => {});
  while (!id) await Bun.sleep(20);
  return (method: string, params: unknown = {}) =>
    new Promise<any>((yes, no) => {
      waits.set(++n, (m) => (m.error ? no(new Error(m.error)) : yes(m.result)));
      void fetch(`${AT}/rpc?c=${id}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ id: n, method, params }) });
    });
}

test("an approval of a real tool, refused and then accepted", async () => {
  const rpc = await app2();
  expect(Bun.spawnSync(["docker", "cp", `${import.meta.dir}/fake-tasks.cjs`, `${BOX}:/tmp/fake-tasks.cjs`]).exitCode).toBe(0);
  let s = await rpc("snapshot");
  const connector = s.connectors.find((c: any) => c.name === "Tarefas")?.id ?? (await rpc("addConnector", { input: { name: "Tarefas", kind: "stdio", command: "node", args: ["/tmp/fake-tasks.cjs"] } }));
  s = await rpc("snapshot");
  await rpc("saveAgent", { agent: { ...s.agents.find((a: any) => a.id === lia), grants: { [connector]: "read_write" } }, channelIds: [] });
  for (const yes of [false, true]) {
    await ask({ op: "say", agent: lia, key: `ap${yes}`, text: "apague a tarefa 7, conferindo" });
    const card = await until((m) => m.type === "approval");
    console.log(JSON.stringify(card).slice(0, 500));
    expect(card).toMatchObject({ agent: lia, decide: true });
    await ask({ op: "decide", id: card.id, yes });
    await until((m) => m.type === "decided" && m.id === card.id);
    expect((await rpc("snapshot")).approvals.find((a: any) => a.id === card.id)?.state ?? "gone").not.toBe("pending");
  }
}, 60_000);

test("a routine that the agent set up, turned off on the gadget", async () => {
  const rpc = await app2(), name = `Resumo ${Date.now() % 1e6}`;
  await ask({ op: "say", agent: tuca, key: "k5", text: `chame schedule_routine com ${JSON.stringify({ name, request: "Resuma as vendas", days: ["mon", "tue", "wed", "thu", "fri"], time: "09:00" })}` });
  const card = await until((m) => m.type === "routine");
  console.log(JSON.stringify(card));
  expect(card).toMatchObject({ title: name, when: "De segunda a sexta, às 09:00", next: { time: "09:00" }, decide: true });
  const enabled = async () => (await rpc("snapshot")).routines.find((r: any) => r.id === card.id).enabled;
  expect(await enabled()).toBe(true);
  await ask({ op: "card", id: card.id, yes: false });
  expect(await enabled()).toBe(false);
}, 40_000);

test("what Tuca may change by himself is done already; access waits for the person", async () => {
  const rpc = await app2(), nina = async () => (await rpc("snapshot")).agents.find((a: any) => a.handle === "nina");
  await rpc("updateSettings", { patch: { tucaApplyNow: true } });
  await rpc("saveAgent", { agent: { ...(await nina()), browser: false }, channelIds: [] });
  for (const yes of [false, true]) {
    await ask({ op: "say", agent: tuca, key: `br${yes}`, text: "a nina precisa de navegador" });
    const card = await until((m) => m.type === "settings");
    console.log(JSON.stringify(card));
    expect(card).toMatchObject({ agent: tuca, decide: true, changes: [{ who: "Nina", field: "browser", from: { is: "off" }, to: { is: "on" } }] });
    expect(card.id.length).toBeLessThan(40);
    await ask({ op: "card", id: card.id, yes });
    await until((m) => m.type === "decided" && m.id === card.id);
    expect(!!(await nina()).browser).toBe(yes);
  }
  await rpc("saveAgent", { agent: { ...(await nina()), browser: false }, channelIds: [] });
  // A routine that he put in by himself: it is on, and may be turned off. No card asks for what is done.
  const from = got.length;
  await ask({ op: "say", agent: tuca, key: "rd", text: "quero um resumo diário" });
  const card = await until((m) => m.type === "routine");
  await ask({ op: "card", id: card.id, yes: false });
  expect((await rpc("snapshot")).routines.find((r: any) => r.id === card.id).enabled).toBe(false);
  await rpc("removeRoutine", { id: card.id });
  expect(got.slice(from).filter((m) => ["settings", "team", "open_app", "proposal"].includes(m.type))).toEqual([]);
}, 60_000);

test("with everything left to the person: a team, a new agent, and what only the app shows", async () => {
  const rpc = await app2(), names = async () => (await rpc("snapshot")).agents.filter((a: any) => !a.archived && !a.deleted).map((a: any) => a.name);
  await rpc("updateSettings", { patch: { tucaApplyNow: false } });
  try {
    if (!(await rpc("snapshot")).connectors.some((c: any) => c.name === "Planilha")) await rpc("addConnector", { input: { name: "Planilha", kind: "stdio", command: "node", args: ["/tmp/fake-tasks.cjs"] } });
    const before = await names();
    await ask({ op: "say", agent: tuca, key: "tm", text: "monte um time de conteúdo" });
    const card = await until((m) => m.type === "team");
    console.log(JSON.stringify(card));
    expect(card.agents.map((a: any) => a.name)).toEqual(["Escriba", "Revisora"]);
    expect(card.gets).toContain("Planilha");
    const other = await until((m) => m.type === "open_app"); // the routine of one of them
    expect(await names()).toEqual(before);
    await ask({ op: "card", id: card.id, yes: true });
    await until((m) => m.type === "decided" && m.id === card.id);
    expect(await names()).toEqual([...before, "Escriba", "Revisora"]);
    expect((await ask({ op: "agents" })).agents.map((a: any) => a.name)).toContain("Escriba");
    await rpc("dismissProposals", { messageId: other.id.split(":")[0] });
    await until((m) => m.type === "decided" && m.id === other.id);
    await rpc("undoProposals", { messageId: other.id.split(":")[0] });
    expect(await names()).toEqual(before);

    let born;
    for (let i = 0; i < 3 && !born; i++) { // he may ask something first
      await ask({ op: "say", agent: tuca, key: `sp${i}`, text: "quero alguém para o suporte, com os tickets dos clientes" });
      const m = await until((m) => ["proposal", "question", "reply"].includes(m.type));
      if (m.type === "proposal") born = m;
      if (m.type === "question") {
        await ask({ op: "answer", id: m.id, answers: m.questions.map((x: any) => (x.choices.length ? (x.many ? { picks: [0] } : { pick: 0 }) : { text: "Pode ser" })) });
        born = await until((m) => m.type === "proposal").catch(() => undefined);
      }
    }
    console.log(JSON.stringify(born).slice(0, 900));
    expect(born).toMatchObject({ agent: tuca, name: "Rafa", look: { finish: "plain" }, decide: true });
    await ask({ op: "create", id: born.id, yes: true });
    await until((m) => m.type === "decided" && m.id === born.id);
    expect(await names()).toEqual([...before, "Rafa"]);
    await rpc("undoProposal", { messageId: born.id, draft: true });
    expect(await names()).toEqual(before);
  } finally {
    await rpc("updateSettings", { patch: { tucaApplyNow: true } });
  }
}, 90_000);

test("what is asked on one gadget does not show on the other", async () => {
  const mineIs = gadget, mineTook = taken;
  const other = (await (await call("/api/device/register", { body: { board: "b2", model: "waveshare-amoled-175c", version: "0.4.0" } })).json()) as typeof gadget;
  gadget = other, taken = undefined;
  expect((await api("/api/devices/pair", { body: { code: (await status({ wantCode: true })).code } })).status).toBe(200);
  await call("/api/device/plugins", { token: other.token, body: { chip: 9, api: [0, 9], free: 7e6, largest: 7e6, list: [{ id: "tucano", version: "0.1.0", name: "Tucano", state: "on", signed: false, size: 9000 }] } });
  const quiet = async () => {
    for (let i = 0; i < 20; i++, await Bun.sleep(100)) {
      const e = (await status({ event: taken ?? "" })).event;
      if (e && e.id !== taken) taken = e.id, expect(["agents", "decided"]).toContain(JSON.parse(e.data).type);
    }
  };
  await ask({ op: "say", agent: lia, key: "two1", text: "oi, do segundo" }); // said on the second: only it hears
  await until((m) => m.type === "reply" && m.agent === lia);
  const itTook = taken;
  gadget = mineIs, taken = mineTook, await quiet();
  await ask({ op: "say", agent: lia, key: "two2", text: "me ajuda a decidir" }); // a question, on the first
  const q = await until((m) => m.type === "question");
  const nowTook = taken;
  gadget = other, taken = itTook, await quiet();
  gadget = mineIs, taken = nowTook;
  await ask({ op: "drop", id: q.id });
}, 90_000);

/** Somebody else, invited to the same Tucano: codes of their own, and their own way in. */
async function guest(rpc: Awaited<ReturnType<typeof app2>>) {
  const name = `Ana ${Date.now() % 1e6}`, invite = await rpc("createInvite", { role: "member", name });
  const r = await fetch(`${AT}/join`, { method: "POST", headers: { "content-type": "application/json", origin: AT }, body: JSON.stringify({ code: invite.code, name }) });
  const { key, error } = (await r.json()) as { key?: string; error?: string };
  if (!key) throw new Error(`join: ${r.status} ${error}`);
  return async () => ((await (await fetch(`${AT}/pair/new`, { method: "POST", headers: { cookie: `tucano=${key}`, origin: AT } })).json()) as { code: string }).code;
}

test("each gadget with a connection of its own: another person's agents, and nothing of one on the other", async () => {
  const mineIs = gadget, mineTook = taken, rpc = await app2();
  const other = (await (await call("/api/device/register", { body: { board: "b3", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  gadget = other, taken = undefined;
  expect((await api("/api/devices/pair", { body: { code: (await status({ wantCode: true })).code } })).status).toBe(200);
  await api(`/api/devices/${other.id}`, { method: "PATCH", body: { name: "da Ana" } });
  await call("/api/device/plugins", { token: other.token, body: { chip: 9, api: [0, 9], free: 7e6, largest: 7e6, list: [{ id: "tucano", version: "0.1.0", name: "Tucano", state: "on", signed: false, size: 9000 }] } });
  const pkg = ((await (await api("/api/plugins")).json()) as any).packages.find((p: any) => p.plugin === "tucano").id;
  const link = await guest(rpc), ana = await app2(await link());
  expect((await api(`/api/plugins/${pkg}/connect`, { body: { gadget: other.id, code: await link() } })).status).toBe(200);
  expect(((await (await api("/api/plugins")).json()) as any).connections.filter((c: any) => c.plugin === "tucano").map((c: any) => c.gadget)).toEqual([null, other.id]);
  // In her Tucano it is one device among hers, with the gadget's name.
  expect((await ana("myDevices")).map((d: any) => d.label)).toContain("Pockon da Ana · gadget");

  // Both ask the same agent at once: each has a talk of their own with it, and each gets only its answer.
  const hers = (await ask({ op: "agents" })).agents.find((a: any) => a.id === lia) ? lia : (await ask({ op: "agents" })).agents[1].id;
  await ask({ op: "say", agent: hers, key: "ana1", text: "oi, aqui é a Ana" });
  const herTook = taken;
  gadget = mineIs, taken = mineTook;
  await ask({ op: "say", agent: lia, key: "eu1", text: "oi, aqui sou eu" });
  await until((m) => m.type === "reply");
  expect((await ask({ op: "last", agent: lia })).asked).toBe("oi, aqui sou eu");
  const nowTook = taken;
  gadget = other, taken = herTook;
  await until((m) => m.type === "reply");
  expect((await ask({ op: "last", agent: hers })).asked).toBe("oi, aqui é a Ana");
  gadget = mineIs, taken = nowTook;
}, 90_000);

test("two gadgets, each with a connection of its own, to the same account: what is asked on one is told on it alone", async () => {
  const one = gadget, oneTook = taken, rpc = await app2();
  const two = (await (await call("/api/device/register", { body: { board: "b4", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  gadget = two, taken = undefined;
  expect((await api("/api/devices/pair", { body: { code: (await status({ wantCode: true })).code } })).status).toBe(200);
  await call("/api/device/plugins", { token: two.token, body: { chip: 9, api: [0, 9], free: 7e6, largest: 7e6, list: [{ id: "tucano", version: "0.1.0", name: "Tucano", state: "on", signed: false, size: 9000 }] } });
  const pkg = ((await (await api("/api/plugins")).json()) as any).packages.find((p: any) => p.plugin === "tucano").id;
  expect((await api(`/api/plugins/${pkg}/connect`, { body: { gadget: two.id, code: code() } })).status).toBe(200);
  const speak = (m: any) => ["reply", "question", "ended"].includes(m.type);
  const ofTwo = { is: two, took: taken as string | undefined }, ofOne = { is: one, took: oneTook };
  const on = async <T>(g: typeof ofOne, run: () => Promise<T>) => {
    gadget = g.is, taken = g.took;
    try { return await run(); } finally { g.took = taken; }
  };
  const quiet = (g: typeof ofOne, ms = 6000) => on(g, () => expect(until(speak, ms)).rejects.toThrow());
  await on(ofTwo, () => ask({ op: "agents" })); // its line is there
  // One, then the other, in the same talk.
  for (const [here, there, key] of [[ofOne, ofTwo, "a"], [ofTwo, ofOne, "b"]] as const) {
    await on(here, () => ask({ op: "say", agent: lia, key: `same${key}`, text: `oi, sou o gadget ${key}` }));
    expect(await on(here, () => until(speak))).toMatchObject({ type: "reply", agent: lia });
    await quiet(there);
  }
  // A question too, and what comes after the answer.
  await on(ofOne, () => ask({ op: "say", agent: lia, key: "sameq", text: "me ajuda a decidir" }));
  const q = await on(ofOne, () => until(speak));
  expect(q.type).toBe("question");
  await quiet(ofTwo);
  await on(ofOne, () => ask({ op: "answer", id: q.id, answers: q.questions.map((x: any) => (x.choices.length ? (x.many ? { picks: [0] } : { pick: 0 }) : { text: "Pode ser" })) }));
  expect((await on(ofOne, () => until(speak))).type).toBe("reply");
  await quiet(ofTwo);
  // Said in the app after that: both hear of it, as two phones do.
  await rpc("sendMessage", { conversationId: await rpc("openDm", { agentId: lia }), text: "oi, daqui do app" });
  for (const g of [ofOne, ofTwo]) expect((await on(g, () => until(speak, 15_000))).type).toBe("reply");
  gadget = two; // the rest is of one gadget
  expect((await api(`/api/devices/${two.id}`, { method: "DELETE" })).status).toBe(200);
  gadget = one, taken = ofOne.took;
}, 180_000);

test("what Tucano tells a phone, it tells the gadget: talks that were never on it", async () => {
  const rpc = await app2(), s = await rpc("snapshot");
  // Agents the gadget never spoke to in this run.
  const far = agents.filter((a) => a.id !== tuca && a.id !== lia).slice(0, 2).map((a) => a.id);
  expect(far.length).toBe(2);
  const dm = await rpc("openDm", { agentId: far[0] });
  const connector = s.connectors.find((c: any) => c.name === "Tarefas").id;
  // Asked in the app.
  await rpc("sendMessage", { conversationId: dm, text: "oi, tudo bem?" });
  expect(await until((m) => m.type === "reply", 15_000)).toMatchObject({ agent: far[0] });
  // A question asked there, answered here.
  await rpc("sendMessage", { conversationId: dm, text: "me ajuda a decidir" });
  const q = await until((m) => m.type === "question", 15_000);
  expect(q.agent).toBe(far[0]);
  await ask({ op: "answer", id: q.id, answers: q.questions.map((x: any) => (x.choices.length ? (x.many ? { picks: [0] } : { pick: 0 }) : { text: "Pode ser" })) });
  await until((m) => m.type === "reply" && m.agent === far[0], 15_000);
  // An approval and a routine, of another agent.
  await rpc("saveAgent", { agent: { ...s.agents.find((a: any) => a.id === far[1]), grants: { [connector]: "read_write" } }, channelIds: [] });
  const dm2 = await rpc("openDm", { agentId: far[1] });
  await rpc("sendMessage", { conversationId: dm2, text: "apague a tarefa 7, conferindo" });
  const card = await until((m) => m.type === "approval", 15_000);
  expect(card).toMatchObject({ agent: far[1], decide: true });
  await ask({ op: "decide", id: card.id, yes: false });
  await until((m) => m.type === "reply" && m.agent === far[1], 15_000);
  const name = `Fechamento ${Date.now() % 1e6}`;
  await rpc("saveRoutine", { routine: { name, agentId: far[0], conversationId: dm, prompt: "diga oi", schedule: { days: [1], time: "09:00" }, enabled: true } });
  const id = (await rpc("snapshot")).routines.find((r: any) => r.name === name).id, from = got.length;
  await rpc("runRoutine", { id });
  await until((m) => m.type === "reply" && m.agent === far[0], 20_000);
  // Each came once.
  await expect(until(() => false, 4000)).rejects.toThrow();
  expect(got.slice(from).filter((m) => m.type === "reply" || m.type === "news").length).toBe(1);
}, 110_000);

test("what the person reads in the app as it comes does not call them on the gadget", async () => {
  const rpc = await app2(), agent = agents.filter((a) => a.id !== tuca && a.id !== lia)[0].id, dm = await rpc("openDm", { agentId: agent });
  // The page is open on it, as the app marks it.
  const reads = setInterval(() => void rpc("markRead", { conversationId: dm }).catch(() => {}), 150), from = got.length;
  await rpc("sendMessage", { conversationId: dm, text: "oi, tudo bem?" });
  await expect(until(() => false, 9000)).rejects.toThrow();
  clearInterval(reads);
  expect(got.slice(from).filter((m) => ["reply", "news"].includes(m.type))).toEqual([]);
}, 40_000);

test("the menu: what waits, and its card", async () => {
  await ask({ op: "say", agent: lia, key: "menu1", text: "me ajuda a decidir" });
  const q = await until((m) => m.type === "question");
  const menu = (await ask({ op: "list", of: "menu" })).rows;
  expect(menu.map((r: any) => r.id)).toEqual(["waits", "talks", "routines", "today"]);
  const { rows } = await ask({ op: "list", of: "waits" });
  expect(menu[0]).toMatchObject({ title: "Esperam você", note: "Para decidir", end: rows.length });
  expect(rows.find((r: any) => r.id === q.id)).toMatchObject({ agent: lia, title: q.questions[0].text, note: "Pergunta", tone: "yellow" });
  expect(await ask({ op: "open", id: q.id })).toEqual(q);
  await ask({ op: "drop", id: q.id });
  await Bun.sleep(500);
  await expect(ask({ op: "open", id: q.id })).rejects.toThrow();
  expect((await ask({ op: "list", of: "waits" })).rows.some((r: any) => r.id === q.id)).toBe(false);
}, 40_000);

test("the menu: a channel, read and spoken to", async () => {
  const rpc = await app2(), name = `e2e-${Date.now() % 1e6}`;
  await rpc("createChannel", { name, agentIds: [lia] });
  const channel = async () => (await rpc("snapshot")).conversations.find((c: any) => c.kind === "channel" && c.name === name);
  const id = (await channel()).id, row = async () => (await ask({ op: "list", of: "talks" })).rows.find((r: any) => r.id === id);
  await ask({ op: "say", talk: id, key: "ch1", text: "@lia oi, pessoal" });
  const m = await until((m) => m.type === "reply" && m.talk === id, 20_000);
  expect(m.agent).toBe(lia);
  const t = await ask({ op: "talk", id });
  console.log(JSON.stringify(t).slice(0, 500));
  expect(t).toMatchObject({ title: name, agent: "" });
  expect(t.lines[0]).toMatchObject({ by: "Você", me: true, text: "@lia oi, pessoal" });
  expect(t.lines.at(-1).by).toBe(agents.find((a) => a.id === lia).name);
  await Bun.sleep(500);
  expect((await channel()).unread ?? 0).toBe(0);
  expect(await row()).toMatchObject({ mark: "talks", title: `# ${name}` });
  expect((await ask({ op: "list", of: "today" })).rows.some((r: any) => r.id === id && r.agent === lia)).toBe(true);
}, 60_000);

test("the menu: a routine, off, on and run now", async () => {
  const rpc = await app2(), dm = await rpc("openDm", { agentId: lia }), name = `Menu ${Date.now() % 1e6}`;
  await rpc("saveRoutine", { routine: { name, agentId: lia, conversationId: dm, prompt: "diga oi", schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: "09:00" }, enabled: true } });
  const row = async () => (await ask({ op: "list", of: "routines" })).rows.find((r: any) => r.title === name);
  const { id, note } = await row();
  expect(note).toMatch(/^(Hoje|Amanhã), às \d\d:00$/);
  expect(await ask({ op: "routine", id })).toMatchObject({ agent: lia, title: name, when: "Todo dia, às 09:00", was: "Ainda não rodou", on: true });
  await ask({ op: "turn", id, on: false });
  expect(await row()).toMatchObject({ note: "Desligada", tone: "dim" });
  await ask({ op: "turn", id, on: true });
  await ask({ op: "run", id });
  await until((m) => m.type === "reply" && m.agent === lia, 20_000);
  expect((await ask({ op: "routine", id })).was).toBe("Última vez: hoje, deu certo");
  await rpc("removeRoutine", { id });
}, 60_000);

test("a job that stopped goes on from the gadget, and is told again", async () => {
  await ask({ op: "say", agent: lia, key: "bad1", text: "acabou o limite" });
  const e = await until((m) => m.type === "ended", 20_000);
  console.log(JSON.stringify(e));
  expect(e.agent).toBe(lia), expect(["failed", "waiting"]).toContain(e.status);
  expect((await ask({ op: "list", of: "today" })).rows.find((r: any) => r.id === e.id)).toMatchObject({ title: "Falhou", tone: "red" });
  expect((await ask({ op: "stopped", id: e.id })).why.length).toBeGreaterThan(3);
  await ask({ op: "go", id: e.id });
  await until((m) => m.agent === lia && ["ended", "reply"].includes(m.type), 20_000);
}, 60_000);

test("stopping", async () => {
  await ask({ op: "say", agent: lia, key: "k3", text: "demore 20 s" });
  await Bun.sleep(1500);
  await ask({ op: "stop", agent: lia });
  expect((await until((m) => m.type === "ended", 10_000)).status).toBe("stopped");
}, 40_000);

test("connected again, nothing old comes twice", async () => {
  const before = got.length;
  const p = ((await (await api("/api/plugins")).json()) as any).packages.find((x: any) => x.plugin === "tucano");
  expect(p.connect).toMatchObject({ code: true, own: true });
  expect((await api(`/api/plugins/${p.id}/connect`, { body: { code: code() } })).status).toBe(200);
  expect((await ask({ op: "agents" })).agents.length).toBe(agents.length);
  await expect(until(() => true, 2000)).rejects.toThrow();
  expect(got.length).toBe(before);
  const voices = (await (await api("/api/plugins/voices/tucano")).json()) as any;
  expect(voices.speakers[0]).toMatchObject({ id: tuca });
}, 20_000);
