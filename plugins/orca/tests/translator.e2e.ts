// The translator against a real Orca, in the service's own box: the pairing code, the encrypted line, the agents, what they
// ask and the bots. Orca runs in a container (ORCA_CONTAINER) with the real Claude CLI; only the model is a stand-in
// (model.ts beside this file), that does what the words say: RUN a command, ASK a question, SLOW seconds.
// From service/server: bun test ../../plugins/orca/tests/translator.e2e.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import { callIt, pair, run, stop, type Work } from "../../../service/server/src/translator/run";

const BOX = process.env.ORCA_CONTAINER ?? "pockon-orca-1", AT = process.env.ORCA_URL ?? "ws://127.0.0.1:6768";
const orca = (...args: string[]) => JSON.parse(Bun.spawnSync(["docker", "exec", BOX, "orca-ide", ...args, "--json"]).stdout.toString()).result;
const inBox = (sh: string) => Bun.spawnSync(["docker", "exec", BOX, "sh", "-c", sh]).stdout.toString().trim();
const work: Work = {
  name: "orca", server: "https://relay.onorca.dev", own: true, hosts: (await Bun.file(`${import.meta.dir}/../manifest.json`).json()).connect.pair.hosts, 
  code: `${await Bun.file(`${import.meta.dir}/../translator.js`).text()}
    ops["test-bot"] = async ({ name }) => (await (await open()).ask("bots.create", { name, agent: "claude", permissionMode: "ask", avatar: "mascot:H1" })).bot; // as the person makes one in Orca`,
  login: async () => ({}), kept: null, keep: async (s) => void (work.kept = s), gadgets: async () => [], siblings: async () => [], over: async () => void (ended = true),
  send: async (e: any) => void got.push(e),
};
let ended = false, got: any[] = [], taken = 0;
const ask = async (data: any, id = "g1") => {
  const r = await callIt("orca", "ask", data, { id });
  expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThanOrEqual(4096);
  return r;
};
async function until(fits: (d: any, e: any) => boolean, ms = 15_000): Promise<any> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) while (taken < got.length) { const e = got[taken++]; if (fits(e.data, e)) return e; }
  throw new Error(`it did not come: ${JSON.stringify(got.slice(-6)).slice(0, 1500)}`);
}
const quiet = async (ms: number, fits: (d: any) => boolean) => { const from = got.length; await Bun.sleep(ms); expect(got.slice(from).filter((e) => fits(e.data))).toEqual([]); };

beforeAll(async () => {
  const code = orca("pair", "--mobile", "--address", AT).pairingUrl.match(/code=([^&]+)/)[1];
  const r = await pair(work, code, "quadrado");
  work.server = r.server, work.secret = r.secret;
  run("orca", work);
}, 60_000);
afterAll(() => stop("orca"));

test("a wrong code is refused", async () => {
  const no = (o: any) => pair({ ...work }, typeof o === "string" ? o : `orca://pair?code=${Buffer.from(JSON.stringify(o)).toString("base64url")}`, "g").then(() => "", (e: any) => e.say?.["pt-BR"] ?? e.message);
  const o = { v: 2, deviceToken: "t", publicKeyB64: Buffer.alloc(32, 9).toString("base64"), scope: "mobile" };
  const relay = { directorUrl: "https://relay.onorca.dev", cellUrl: "https://edge.relay.orca.dev", relayHostId: "a".repeat(16), inviteToken: "I".repeat(43) };
  expect(await no("x".repeat(40))).toContain("não é o código de pareamento do Orca");
  expect(await no({ ...o, endpoint: "ws://100.64.0.9:6770" })).toContain("escolha Orca Relay"); // only an address of the computer's network
  expect(await no({ ...o, endpoint: "ws://100.64.0.9:6770", relay: { ...relay, inviteExpiresAt: 1 } })).toContain("não vale mais");
});

let made = "";
test("a new task, spoken: it works in a place of its own and tells what it came to", async () => {
  const { places } = await ask({ op: "places" });
  expect(places[0]).toMatchObject({ title: "projeto", who: "Claude" });
  const r = await ask({ op: "new", place: places[0].id, text: "Corrigir o preço da loja. RUN echo feito" });
  made = r.work;
  expect(r.title).toContain("corrigir-o-preco");
  const e = await until((d) => d.type === "done" && d.work === made, 30_000);
  expect(e.gadget).toBe("g1");
  expect(e.data).toMatchObject({ ok: true, mine: true, who: "Claude", text: "Pronto. feito" });
}, 60_000);

test("the list has it, and its own page", async () => {
  const { works } = await ask({ op: "home" });
  expect(works.find((w: any) => w.id === made)).toMatchObject({ state: "done", who: "Claude" });
  expect(await ask({ op: "work", id: made })).toMatchObject({ chat: true, text: "Pronto. feito" });
  expect(await ask({ op: "work", id: "nobody" })).toEqual({ gone: true });
});

test("a question goes to the gadget they speak from, once, and the answer goes on", async () => {
  await ask({ op: "say", id: made, text: "ASK Qual banco usar?" });
  const e = await until((d) => d.type === "question" && d.work === made);
  expect(e.gadget).toBe("g1");
  expect(e.data.questions).toEqual([{ text: "Qual banco usar?", choices: ["PostgreSQL", "SQLite", "Redis"], free: true }]);
  await quiet(1500, (d) => d.type === "question");
  expect((await ask({ op: "waiting" })).waits).toContainEqual({ id: made, title: expect.any(String), asks: "question" });
  expect(await ask({ op: "answer", id: e.data.id, answers: [{ picks: [1] }] })).toEqual({ ok: true });
  await until((d) => d.type === "decided" && d.id === e.data.id);
  const done = await until((d) => d.type === "done" && d.work === made);
  expect(done.data.text).toContain("SQLite");
  expect(await ask({ op: "answer", id: e.data.id, answers: [{ picks: [0] }] })).toEqual({ gone: true });
}, 60_000);

test("a question answered with the voice", async () => {
  await ask({ op: "say", id: made, text: "ASK Que nome?" });
  const e = await until((d) => d.type === "question");
  await ask({ op: "answer", id: e.data.id, answers: [{ picks: [], text: "Loja da Ana" }] });
  expect((await until((d) => d.type === "done" && d.work === made)).data.text).toContain("Loja da Ana");
}, 60_000);

let bot = "";
test("a bot that asks first: allowed, it runs; denied, it does not", async () => {
  const name = `Boto ${Date.now() % 1000}`;
  bot = (await ask({ op: "test-bot", name })).id;
  await Bun.sleep(6000); // it presents itself first
  expect((await ask({ op: "home" })).bots.find((b: any) => b.id === bot)).toMatchObject({ name, face: "H1" });
  inBox("rm -f ~/sim.txt ~/nao.txt");
  const { work: talk } = await ask({ op: "say", bot, text: "RUN touch ~/sim.txt" });
  const yes = await until((d) => d.type === "approval");
  expect(yes.data).toMatchObject({ does: "run", body: "touch ~/sim.txt", title: name, bot });
  expect(inBox("ls ~/sim.txt 2>/dev/null")).toBe("");
  await ask({ op: "decide", id: yes.data.id, yes: true });
  await until((d) => d.type === "done" && d.work === talk);
  expect(inBox("ls ~/sim.txt")).toContain("sim.txt");
  await ask({ op: "say", bot, text: "RUN touch ~/nao.txt" });
  const no = await until((d) => d.type === "approval");
  await ask({ op: "decide", id: no.data.id, yes: false });
  await until((d) => d.type === "done" && d.work === talk);
  expect(inBox("ls ~/nao.txt 2>/dev/null")).toBe("");
}, 90_000);

test("it can be stopped", async () => {
  await ask({ op: "say", id: made, text: "SLOW 30" });
  await Bun.sleep(1500);
  expect((await ask({ op: "work", id: made })).state).toBe("works");
  await ask({ op: "stop", id: made });
  const e = await until((d) => d.type === "done" && d.work === made);
  expect(e.data.ok).toBe(false);
}, 60_000);

test("the line comes back by itself, and nothing is told twice", async () => {
  const kept = work.kept;
  stop("orca");
  run("orca", { ...work, kept });
  await ask({ op: "home" });
  await quiet(3000, (d) => d.type !== "decided");
}, 30_000);

test("the person takes the gadget away in Orca: it has to be connected again", async () => {
  const all = orca("pair", "devices"), list = all.devices ?? all;
  for (const d of list) Bun.spawnSync(["docker", "exec", BOX, "orca-ide", "pair", "revoke", d.id ?? d.deviceId]);
  for (let i = 0; i < 100 && !ended; i++) await Bun.sleep(100);
  expect(ended).toBe(true);
}, 30_000);

// Goes out to Orca's real relay, with an invite that nobody has: what it says has to be the relay's refusal, not our own list of addresses.
test.skipIf(!process.env.REAL_RELAY)("the package names the address where Orca's relay really is", async () => {
  const o = { v: 2, deviceToken: "t", publicKeyB64: Buffer.alloc(32, 9).toString("base64"), scope: "mobile", endpoint: "ws://100.64.0.9:6770",
    relay: { directorUrl: "https://relay.onorca.dev", cellUrl: "https://edge.relay.orca.dev", relayHostId: "a".repeat(16), inviteToken: "I".repeat(43), inviteExpiresAt: Date.now() + 60_000 } };
  const e = await pair({ ...work }, `orca://pair?code=${Buffer.from(JSON.stringify(o)).toString("base64url")}`, "g").then(() => null, (e: any) => e);
  console.log(e.message);
  expect(e.message).not.toContain("does not name");
}, 60_000);
