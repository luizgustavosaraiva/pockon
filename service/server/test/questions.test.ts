// Questions with a list of answers, or in one's own words (docs/api.md): the API, MCP and Claude Code's hook.
import { beforeAll, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { call, ORIGIN, ownerCookie } from "./helpers";

let cookie = "", key = "";
type Got = { id: string; kind: string; from: string; title: string; text: string; options: string[]; question?: { notes?: string[]; many?: boolean; say?: boolean; part?: string } };
const status = async (token: string, extra: Record<string, unknown> = {}) =>
  (await (await call("/api/device/status", { token, body: { version: "9.0.0", battery: 80, picks: true, ...extra } })).json()) as { messages: Got[] };
const api = (path: string, body?: unknown) => call(`/api/v1${path}`, { token: key, body });

async function gadget(name: string, picks = true) {
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "9.0.0" } })).json();
  const { code } = (await status(reg.token, { wantCode: true, picks })) as unknown as { code: string };
  expect((await call("/api/devices/pair", { cookie, body: { code, name } })).status).toBe(200);
  await status(reg.token, { picks });
  return reg as { id: string; token: string };
}
// The question open on the gadget, once it comes.
async function comes(token: string, text: string) {
  for (let i = 0; i < 80; i++, await Bun.sleep(25)) {
    const m = (await status(token)).messages.find((m) => m.text === text);
    if (m) return m;
  }
  throw new Error(`"${text}" never reached the gadget`);
}
const gone = async (token: string, id: string) => {
  for (let i = 0; i < 40; i++, await Bun.sleep(25)) if (!(await status(token)).messages.some((m) => m.id === id)) return true;
  return false;
};

let g: { id: string; token: string };
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  key = (await (await call("/api/keys", { cookie, body: { name: "Claude Code" } })).json()).key;
  g = await gadget("Mesa das perguntas");
});

describe("the API", () => {
  const five = ["Postgres", "SQLite", "MySQL", "O que já existe", "Decida você"].map((label, i) => ({ label, ...(i ? {} : { note: "O de sempre" }) }));

  test("five answers, and the one picked comes back", async () => {
    const asking = api("/question", { gadget: g.id, question: "Qual banco de dados?", options: five });
    const m = await comes(g.token, "Qual banco de dados?");
    expect(m).toMatchObject({ kind: "ask", from: "Claude Code", title: "Qual banco de dados?", options: five.map((o) => o.label), question: { notes: ["O de sempre", "", "", "", ""], say: true } });
    await status(g.token, { answers: [{ id: m.id, picks: [3] }] });
    expect(await (await asking).json()).toMatchObject({ status: "answered", picks: [3], choices: ["O que já existe"], said: null, gadget: { id: g.id } });
  });

  test("several, or one's own words; what the question does not take is not an answer", async () => {
    const asking = api("/question", { gadget: g.id, question: "O que testar?", options: five, many: true, say: false });
    const m = await comes(g.token, "O que testar?");
    for (const bad of [{ picks: [] }, { picks: [7] }, { said: "tudo" }, {}]) await status(g.token, { answers: [{ id: m.id, ...bad }] });
    expect((await status(g.token)).messages.map((x) => x.id)).toContain(m.id);
    await status(g.token, { answers: [{ id: m.id, picks: [2, 0, 2] }] });
    expect(await (await asking).json()).toMatchObject({ picks: [0, 2], choices: ["Postgres", "MySQL"] });

    const open = api("/question", { gadget: g.id, question: "Como se chama?" });
    const o = await comes(g.token, "Como se chama?");
    expect(o.options).toEqual([]);
    await status(g.token, { answers: [{ id: o.id, said: "Projeto Tucum " }] });
    expect(await (await open).json()).toMatchObject({ status: "answered", picks: [], choices: [], said: "Projeto Tucum" });
  });

  test("one of one only, nothing to answer with, and a gadget that cannot show it", async () => {
    expect((await api("/question", { question: "E aí?", say: false })).status).toBe(400);
    expect((await api("/question", { question: "x".repeat(281) })).status).toBe(400);
    const old = await gadget("Antigo", false);
    const r = await api("/question", { gadget: old.id, question: "Qual?" });
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("OLD_GADGET");
    const asked = await (await api("/question", { gadget: g.id, question: "Uma só?", options: five, wait: false })).json();
    expect(asked.status).toBe("pending");
    const m = await comes(g.token, "Uma só?");
    await status(g.token, { answers: [{ id: m.id, picks: [0, 1] }] });
    expect((await (await api(`/ask/${asked.id}`)).json()).status).toBe("pending");
    await call(`/api/v1/ask/${asked.id}`, { token: key, method: "DELETE" });
  });
});

test("MCP: an agent asks, and reads what was said", async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } }, fetch: async (url, init) => app.fetch(new Request(url, init)) }));
  const asking = client.callTool({ name: "pockon_question", arguments: { gadget: g.id, question: "Qual cor?", options: [{ label: "Azul" }, { label: "Verde" }, { label: "Preto" }] } });
  const m = await comes(g.token, "Qual cor?");
  await status(g.token, { answers: [{ id: m.id, said: "Amarelo, igual ao logo" }] });
  expect((await asking).structuredContent).toMatchObject({ status: "answered", said: "Amarelo, igual ao logo", next: expect.stringContaining("follow it") });
  await client.close();
});

describe("Claude Code", () => {
  const Q = (question: string, multiSelect = false) => ({ question, header: "Escolha", multiSelect, options: [{ label: "PostgreSQL", description: "O de sempre" }, { label: "SQLite “leve”", description: "Um arquivo" }, { label: "Redis", description: "Na memória" }] });
  const hook = (event: string, tool_input: unknown, more: Record<string, unknown> = {}) => api("/hooks/claude-code", { hook_event_name: event, session_id: "s1", tool_name: "AskUserQuestion", tool_input, ...more });

  test("its questions, one after the other, answered with its own words for the options", async () => {
    const questions = [Q("Qual banco?"), Q("Quais testar?", true)];
    const asking = hook("PermissionRequest", { questions });
    const one = await comes(g.token, "Qual banco?");
    expect(one.question).toMatchObject({ part: "1 de 2", say: true });
    expect(one.options[1]).toBe('SQLite "leve"');
    await status(g.token, { answers: [{ id: one.id, picks: [1] }] });
    const two = await comes(g.token, "Quais testar?");
    await status(g.token, { answers: [{ id: two.id, picks: [0, 2] }] });
    expect(await (await asking).json()).toEqual({
      hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { questions, answers: { "Qual banco?": "SQLite “leve”", "Quais testar?": "PostgreSQL, Redis" } } } },
    });
  });

  test("answered on the computer, it leaves the gadget and decides nothing; another session's does not take it", async () => {
    const questions = [Q("No computador?")];
    const asking = hook("PermissionRequest", { questions });
    const m = await comes(g.token, "No computador?");
    const done = { questions, answers: { "No computador?": "Redis" } };
    await hook("PostToolUse", done, { session_id: "s2" });
    await Bun.sleep(100);
    expect((await status(g.token)).messages.map((x) => x.id)).toContain(m.id);
    await hook("PostToolUse", done);
    expect(await (await asking).json()).toEqual({});
    expect(await gone(g.token, m.id)).toBe(true);
  });

  test("a command allowed on the computer leaves the gadget too", async () => {
    const run = { tool_name: "Bash", session_id: "s3" };
    const asking = hook("PermissionRequest", { command: "bun test" }, run);
    const m = await comes(g.token, "bun test");
    await hook("PostToolUse", { command: "bun test" }, run);
    expect(await (await asking).json()).toEqual({});
    expect(await gone(g.token, m.id)).toBe(true);
  });

  test("what does not fit is for the computer", async () => {
    expect(await (await hook("PermissionRequest", { questions: [Q("x".repeat(300))] })).json()).toEqual({});
    expect(await (await hook("PermissionRequest", { questions: "?" })).json()).toEqual({});
  });
});
