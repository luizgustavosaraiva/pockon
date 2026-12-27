// The translator against a real agentes.chat, through the whole service: the package, the login the person allows, the box
// and the gadget's own requests. Nothing of the platform's is changed: it is reached by its own MCP. It needs an
// agentes.chat for tests (see platform.ts) at AGENTES_URL and the service's test database.
// From service/server: bun test ../../plugins/agentes-chat/tests/translator.e2e.ts
import { beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { app } from "../../../service/server/src/app";
import { migrateDb } from "../../../service/server/src/db";
import { call, ORIGIN, ownerCookie } from "../../../service/server/test/helpers";
import { must, until as wait, workspace } from "./platform";

const AT = process.env.AGENTES_URL ?? "http://localhost:3400";
const file = readFileSync(`${import.meta.dir}/../build/agentes-chat.pockon`);
let cookie = "", gadget = { id: "", token: "" }, taken: string | undefined, w: Awaited<ReturnType<typeof workspace>>, lodi = "", key = 0;
const got: any[] = [];
const api = (path: string, init: Parameters<typeof call>[1] = {}) => call(path, { cookie, ...init });
const status = async (extra = {}) => (await call("/api/device/status", { token: gadget.token, body: { version: "0.4.0", model: "waveshare-154", language: "pt-BR", ...extra } })).json() as any;
async function ask(data: unknown) {
  const r = await app.fetch(new Request(`${ORIGIN}/api/device/plugin/agentes-chat`, { method: "POST", headers: { authorization: `Bearer ${gadget.token}` }, body: JSON.stringify(data) }));
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${text}`);
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4096);
  return JSON.parse(text);
}
/** The platform takes 20 messages a minute from an app: a test that would be one too many waits. Not all go by here. */
const said: number[] = [];
async function say(text: string) {
  const wait = said.length >= 12 ? said.at(-12)! + 61_000 - Date.now() : 0;
  if (wait > 0) await Bun.sleep(wait);
  said.push(Date.now());
  return ask({ op: "say", agent: lodi, key: `k${++key}-${lodi.slice(0, 8)}-${Date.now()}`, text });
}
/** The next message for the plugin that fits, as the gadget takes them: one by one. */
async function until(fits: (m: any) => boolean, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) {
    const e = (await status({ event: taken ?? "" })).event;
    if (!e || e.id === taken) continue;
    taken = e.id;
    const m = JSON.parse(e.data);
    got.push(m);
    if (fits(m)) return m;
  }
  throw new Error(`it did not come; there came ${JSON.stringify(got.slice(-6)).slice(0, 1500)}`);
}
const is = (type: string) => (m: any) => m.type === type;

beforeAll(async () => {
  await migrateDb();
  w = await workspace(AT);
  lodi = w.lodi;
  cookie = await ownerCookie();
  gadget = (await (await call("/api/device/register", { body: { board: "b", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  expect((await api("/api/devices/pair", { body: { code: (await status({ wantCode: true })).code } })).status).toBe(200);
  await call("/api/device/plugins", { token: gadget.token, body: { chip: 9, api: [0, 10], free: 7e6, largest: 7e6, list: [{ id: "agentes-chat", version: "0.5.0", name: "agentes.chat", state: "on", signed: false, size: 9000 }] } });
}, 40_000);

test("the person allows it on the platform's own page, and it is connected", async () => {
  const r = (await (await app.fetch(new Request(`${ORIGIN}/api/plugins`, { method: "POST", headers: { origin: ORIGIN, cookie }, body: file }))).json()) as any;
  await api("/api/plugins/settings/agentes-chat", { method: "PUT", body: { server: AT } });
  const go = await api(`/api/plugins/${r.added}/connect`, { method: "POST" }), { url } = (await go.json()) as any;
  expect(go.status).toBe(200);
  const page = await w.person(url), req = new URL(page.location, AT).searchParams.get("req");
  const { redirectTo } = must("consent", await w.person(`/api/app/authorize/${req}`, { decision: "allow", orgId: w.org, access: "manage" })).data;
  const back = await api(redirectTo.slice(new URL(redirectTo).origin.length));
  expect(back.headers.get("location")).toBe("/plugins/instalados?conectado=agentes-chat");
}, 30_000);

// Colors of a person's own, with the two ends that agentes.chat draws them from (gradientOf, packages/ui/src/agent/engine.js).
const ENDS: Record<string, [string, string]> = {"#8a2be2": ["#c99cf1", "#8a2be2"], "#ffe600": ["#dbc600", "#9e8f00"], "#00ffd0": ["#00dbb3", "#00a385"], "#101010": ["#8a8a8a", "#474747"], "#ff5a1f": ["#ffac8f", "#ff561a"], "#7f7f7f": ["#c1c1c1", "#7f7f7f"]};

test("who they are, Lodi first, as they are drawn there", async () => {
  for (const [color, ends] of Object.entries(ENDS)) {
    must("color", await w.person(`${w.agents}/${lodi}`, { appearance: { color, eyes: "round", accessory: "none" } }, "PATCH"));
    await Bun.sleep(3100); // a list is good for three seconds
    const { agents } = await ask({ op: "agents" });
    expect(agents[0]).toMatchObject({ id: lodi, name: "Lodi", look: { color, eyes: "round", ends } });
    expect(agents.some((a: any) => a.name === "Dev")).toBe(true);
  }
}, 40_000);

test("a talk: said once, answered once, and it is the last one", async () => {
  const one = { op: "say", agent: lodi, key: `twice-${Date.now()}`, text: "Como está o relatório de vendas?" };
  await ask(one), await ask(one);
  const m = await until(is("reply"));
  expect(m).toMatchObject({ agent: lodi, text: expect.stringContaining("**pronto**") });
  expect(await ask({ op: "last", agent: lodi })).toMatchObject({ asked: one.text, text: m.text, at: { in: 0 } });
  await Bun.sleep(1500);
  const { messages } = await w.tool("read_conversation", { channel_id: (await w.tool("list_channels", { kind: "dms" })).dms[0].id, limit: 4 });
  expect(messages.filter((x: any) => x.author.kind === "person").at(-1).via).toBe("Pockon");
}, 40_000);

test("a question with options, answered by its name", async () => {
  await say("Publica a versão nova");
  const m = await until(is("question"));
  expect(m.questions).toEqual([{ text: "Publico a versão nova hoje?", choices: ["Sim", "Agora não"] }]);
  await ask({ op: "answer", id: m.id, answers: [{ text: "Sim." }] });
  expect((await until(is("reply"))).agent).toBe(lodi);
}, 40_000);

test("a question left with no answer closes in the app", async () => {
  await say("Publica a versão nova");
  const m = await until(is("question"));
  expect(m.drop).toBe(true);
  await ask({ op: "drop", id: m.id });
  const waiting = (await w.tool("read_workspace", { what: "notifications", query: "waiting" })).notifications.items;
  expect(waiting.some((n: any) => n.source.messageId === m.id)).toBe(false);
  await expect(ask({ op: "drop", id: m.id })).rejects.toThrow();
  expect((await until(is("reply"))).agent).toBe(lodi); // it goes on without the answer
}, 40_000);

test("words said here just after an answer in the app are not lost", async () => {
  await say("Publica a versão nova");
  const m = await until(is("question"));
  const n = (await w.tool("read_workspace", { what: "notifications", query: "waiting" })).notifications.items.find((n: any) => n.source.messageId === m.id);
  await w.tool("approvals", { action: "answer_question", question_id: n.source.questionId, choice: "Sim" });
  await ask({ op: "answer", id: m.id, answers: [{ text: "Como está o relatório?" }] });
  // They may go into the work that is already on, and one answer be for both.
  await until(is("reply"));
  expect((await ask({ op: "last", agent: lodi })).asked).toBe("Como está o relatório?");
}, 40_000);

test("several choices at once, the suggested one told", async () => {
  await say("Prepara o envio");
  const m = await until(is("question"));
  expect(m.questions.map((q: any) => [q.choices.length, q.suggested])).toEqual([[3, 0], [2, undefined]]);
  await ask({ op: "answer", id: m.id, answers: [{ pick: 1 }, { pick: 0 }] });
  expect((await until(is("reply"))).agent).toBe(lodi);
}, 40_000);

test("choices answered in the person's own words", async () => {
  await say("Prepara o envio");
  const m = await until(is("question"));
  await ask({ op: "answer", id: m.id, answers: [{ pick: 1 }, { text: "Primavera" }] });
  await until((m) => m.type === "reply" || m.type === "question");
}, 40_000);

test("an approval, whole, and what comes after the yes", async () => {
  await say("O que falta para hoje?");
  const m = await until(is("approval"));
  expect(m).toMatchObject({ title: "Enviar o relatório?", detail: "A equipe de vendas espera o relatório de hoje e ele sai no nome da loja.", decide: true });
  expect(m.body).toStartWith("Vai para a equipe de vendas, hoje, às 9h.");
  await ask({ op: "decide", id: m.id, yes: true });
  expect((await until(is("reply"))).text).toBe("Enviei o relatório.");
}, 40_000);

test("an approval decided in the app leaves the gadget", async () => {
  await say("O que falta para hoje?");
  const m = await until(is("approval"));
  await w.tool("approvals", { action: "refuse", approval_ids: [m.id] });
  expect((await until(is("decided"), 25_000)).id).toBe(m.id);
}, 60_000);

/** One more gadget of the same person, with the plugin on. */
async function another() {
  const g = (await (await call("/api/device/register", { body: { board: "b2", model: "waveshare-154", version: "0.4.0" } })).json()) as typeof gadget;
  let had: string | undefined;
  const its = async (extra = {}) => (await call("/api/device/status", { token: g.token, body: { version: "0.4.0", model: "waveshare-154", language: "pt-BR", ...extra } })).json() as any;
  expect((await api("/api/devices/pair", { body: { code: (await its({ wantCode: true })).code } })).status).toBe(200);
  await call("/api/device/plugins", { token: g.token, body: { chip: 9, api: [0, 10], free: 7e6, largest: 7e6, list: [{ id: "agentes-chat", version: "0.5.0", name: "agentes-chat", state: "on", signed: false, size: 9000 }] } });
  return async (type: string, id: string) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await Bun.sleep(100)) {
      const e = (await its({ event: had ?? "" })).event;
      if (!e || e.id === had) continue;
      had = e.id;
      const m = JSON.parse(e.data);
      if (m.type === type && m.id === id) return;
    }
    throw new Error(`the other gadget did not get ${type} ${id}`);
  };
}

test("what is decided on one gadget leaves the person's others", async () => {
  const other = await another();
  await say("O que falta para hoje?");
  const m = await until(is("approval"));
  await other("approval", m.id);
  await ask({ op: "decide", id: m.id, yes: false });
  await other("decided", m.id);
  await until(is("reply")); // it ends before the next one
  await say("Publica a versão nova");
  const q = await until(is("question"));
  await other("question", q.id);
  await ask({ op: "answer", id: q.id, answers: [{ pick: 0 }] });
  await other("decided", q.id);
  await until(is("reply"));
}, 60_000);

test("an event goes to the calendar with a yes, and an older one of the same name stays where it is", async () => {
  const proposals = async () => (await w.tool("read_workspace", { what: "calendar", to: new Date(Date.now() + 60 * 86400_000).toISOString() })).calendar.proposals.filter((p: any) => p.status === "pending").map((p: any) => p.id);
  await say("Marca a reunião");
  const old = await until(is("event"));
  await until(is("reply"));
  await say("Marca a reunião");
  const m = await until(is("event"));
  expect(m).toMatchObject({ title: "Reunião de vendas", decide: true, start: { in: 2, time: "15:00" }, end: { time: "16:00" } });
  expect(m.id).not.toBe(old.id);
  await ask({ op: "card", id: m.id, yes: true });
  expect(await proposals()).toEqual([old.id]);
  await ask({ op: "card", id: old.id, yes: false });
  expect(await proposals()).toEqual([]);
}, 60_000);

test("a vote", async () => {
  await say("Onde a equipe almoça?");
  const m = await until(is("question"));
  expect(m.vote).toBeDefined();
  expect(m.questions[0].choices).toHaveLength(3);
  expect(await until(is("ended"))).toMatchObject({ agent: lodi, status: "done" }); // else the gadget thinks for ever
  expect(ask({ op: "answer", id: m.id, answers: [{ text: "Em casa" }] })).rejects.toThrow();
  await ask({ op: "answer", id: m.id, answers: [{ pick: 1 }] });
}, 40_000);

test("a new agent is shown, and created in the app", async () => {
  await say("Os clientes esperam muito, o que você acha?");
  const m = await until(is("proposal"));
  expect(m).toMatchObject({ name: "Vital", why: "Os clientes esperam muito.", decide: false });
  await w.tool("agent_lifecycle", { action: "deny_proposal", message_id: m.id });
  expect((await until(is("decided"), 25_000)).id).toBe(m.id);
}, 60_000);

test("a stop, for whoever waits no more", async () => {
  await say("Pensa com calma");
  await Bun.sleep(1200);
  await ask({ op: "stop", agent: lodi });
  expect(await until(is("ended"))).toMatchObject({ agent: lodi, status: "stopped" });
  await wait("the work to end", () => w.tool("list_recent_tasks", { scope: "working" }), (r: any) => r.tasks.length === 0);
  await Bun.sleep(500);
  // What the platform wrote of the stop is not the agent's words, and the hour is the one of the gadget, three behind UTC.
  const now = new Date(Date.now() - 180 * 60_000), clock = (now.getUTCDay() * 24 + now.getUTCHours()) * 60 + now.getUTCMinutes();
  const last = await ask({ op: "last", agent: lodi, clock });
  expect(last.text ?? "").not.toContain("topped");
  const [h, m] = last.at.time.split(":").map(Number), late = (now.getUTCHours() * 60 + now.getUTCMinutes() - h * 60 - m + 1440) % 1440;
  expect(late).toBeLessThan(3);
}, 40_000);

test("another look is told without asking", async () => {
  must("color", await w.person(`${w.agents}/${lodi}`, { appearance: { color: "rose", eyes: "round", accessory: "none" } }, "PATCH"));
  await until(is("agents"), 40_000);
}, 60_000);
