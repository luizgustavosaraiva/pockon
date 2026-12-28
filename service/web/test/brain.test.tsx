// The brain's screens: what it knows, does and did, and each change the person can make to it.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import type { Memory } from "../src/lib/brain";
import { ANSWERS, server } from "./setup";

const at = "2026-12-20T15:00:00.000Z";
const memory = (m: Partial<Memory>): Memory => ({
  id: 1, kind: "fact", subject: "cidade", text: "Mora em Recife.", quote: null, by: "person", trusted: true, confirmed: false, pinned: false,
  state: "active", disputes: null, offer: null, times: 1, uses: 0, usedAt: null, createdAt: at, updatedAt: at, older: 0, ...m,
});
const sent: { path: string; method: string; body: any }[] = [];
let answers: Record<string, unknown> = {};
let reply: (path: string) => Response = () => Response.json({ ok: true });
const asked = globalThis.fetch;

beforeEach(() => {
  sent.length = 0;
  answers = {};
  reply = () => Response.json({ ok: true });
  server.answer = (path) => {
    if (path in answers) return answers[path];
    if (!(path in ANSWERS)) throw new Error(`the test has no answer for ${path}`);
    return ANSWERS[path];
  };
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET" && String(to).startsWith("/api/brain")) {
      sent.push({ path: String(to), method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      return reply(String(to));
    }
    return asked(to, init);
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});

const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
const type = (e: HTMLElement, value: string) => act(async () => void fireEvent.change(e, { target: { value } }));
async function pick(box: HTMLElement, name: string) {
  await act(async () => void fireEvent.keyDown(box, { key: "ArrowDown" }));
  await act(async () => void fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" }));
}
async function open(path: string) {
  window.history.replaceState(null, "", path);
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "CÉREBRO" });
}

test("each tab has its address, and the menu stays on the brain", async () => {
  await open("/cerebro/ajustes");
  expect(screen.getByRole("tab", { name: "Ajustes" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("link", { name: "Cérebro" }).getAttribute("aria-current")).toBe("page");
  await act(async () => void fireEvent.mouseDown(screen.getByRole("tab", { name: "Agenda" }), { button: 0 }));
  await waitFor(() => expect(window.location.pathname).toBe("/cerebro/agenda"));
  expect(await screen.findByText("Nada marcado")).toBeTruthy();
});

test("every tab opens after another, and so does another screen", async () => {
  await open("/cerebro");
  for (const name of ["Memória", "Habilidades", "Serviços", "Agenda", "Placar", "Ajustes", "Conversa"]) {
    await act(async () => void fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 }));
    await waitFor(() => expect(screen.getByRole("tab", { name }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.queryByText("Esta tela falhou")).toBeNull();
  }
  await click(screen.getByRole("link", { name: "IA" }));
  expect(await screen.findByRole("heading", { level: 1, name: "IA" })).toBeTruthy();
});

test("without a model it says where to add one", async () => {
  await open("/cerebro");
  expect(screen.getByRole("link", { name: "Adicionar uma conta de modelo" }).getAttribute("href")).toBe("/ia");
});

test("writing to it: the answer comes in, and what was typed comes back when it fails", async () => {
  await open("/cerebro");
  const box = await screen.findByRole("textbox", { name: "Escrever para o Pockon" });
  reply = () => new Response("Oi, Dona.");
  await type(box, "oi");
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  await waitFor(() => expect(sent).toEqual([{ path: "/api/brain/say", method: "POST", body: { text: "oi" } }]));
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeTruthy());

  reply = () => Response.json({ error: "A conta recusou a chave." }, { status: 400 });
  await type(box, "e agora?");
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  await screen.findByText("A conta recusou a chave.");
  await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("e agora?"));
});

test("an answer shows how it was made, and takes a thumb", async () => {
  const turn = { talk: "t", via: "talk", outside: false, model: null, ms: null, good: null, corrected: false, at, gadget: "Mesa", tools: [], memories: [] };
  answers["/api/brain/turns"] = {
    more: false,
    turns: [
      { ...turn, id: 2, from: "assistant", text: "Recife, 30 graus.", model: "m", ms: 1234, tools: [{ name: "web_search", about: "tempo em Recife", ok: true }], memories: [{ id: 1, text: "Mora em Recife." }] },
      { ...turn, id: 1, from: "person", text: "Que tempo faz?" },
    ],
  };
  await open("/cerebro");
  expect(await screen.findByText("Pesquisou: tempo em Recife")).toBeTruthy();
  expect(screen.getByText("Lembrou: Mora em Recife.")).toBeTruthy();
  // The question comes before its answer, though the service lists the newest first.
  expect(screen.getByText("Que tempo faz?").compareDocumentPosition(screen.getByText("Recife, 30 graus.")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(/1,2 s/)).toBeTruthy();
  await click(screen.getByRole("button", { name: "Resposta ruim" }));
  expect(sent).toEqual([{ path: "/api/brain/turns/2", method: "PATCH", body: { good: false } }]);
  await click(screen.getByRole("button", { name: "Apagar esta fala" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Apagar" }));
  expect(sent[1]).toEqual({ path: "/api/brain/turns/1", method: "DELETE", body: null });
});

test("memories: search without accents, filter, pin, correct and erase", async () => {
  answers["/api/brain/memories"] = {
    memories: [memory({ id: 1, older: 1, quote: "moro em Recife" }), memory({ id: 2, subject: "café", text: "Toma café sem açúcar.", kind: "preference" }), memory({ id: 3, text: "Nota velha.", state: "archived" })],
  };
  answers["/api/brain/memories/1/history"] = { history: [{ id: 9, text: "Mora em Olinda.", quote: null, createdAt: at }] };
  await open("/cerebro/memoria");
  await screen.findByText("Toma café sem açúcar.");
  expect(screen.queryByText("Nota velha.")).toBeNull();
  await type(screen.getByRole("searchbox"), "acucar cafe");
  expect(screen.queryByText("Mora em Recife.")).toBeNull();
  await type(screen.getByRole("searchbox"), "recife");
  await click(screen.getByRole("button", { name: "De onde veio" }));
  expect(await screen.findByText("Mora em Olinda.")).toBeTruthy();
  await click(screen.getByRole("button", { name: "Fixar: entra em toda resposta" }));
  await click(screen.getByRole("button", { name: "Corrigir" }));
  const dialog = await screen.findByRole("dialog");
  await type(within(dialog).getByLabelText("O que lembrar"), "Mora em Natal.");
  await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await click(screen.getByRole("button", { name: "Apagar" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Apagar" }));
  expect(sent).toEqual([
    { path: "/api/brain/memories/1", method: "PATCH", body: { pinned: true } },
    { path: "/api/brain/memories/1", method: "PATCH", body: { kind: "fact", subject: "cidade", text: "Mora em Natal." } },
    { path: "/api/brain/memories/1", method: "DELETE", body: null },
  ]);
  await type(screen.getByRole("searchbox"), "");
  await pick(screen.getByRole("combobox", { name: "Quais memórias mostrar" }), "Arquivadas");
  await click(screen.getByRole("button", { name: "Trazer de volta" }));
  expect(sent[3]!.body).toEqual({ state: "active" });
});

test("what only the person can answer comes first: a repeated wish, and two memories that disagree", async () => {
  answers["/api/brain"] = { ...(ANSWERS["/api/brain"] as object), waiting: { offers: 1, disputed: 1, working: 0, asking: 0, lost: 0 } };
  answers["/api/brain/memories"] = {
    memories: [memory({ id: 1 }), memory({ id: 2, text: "Mora em Natal.", disputes: 1, by: "agent" }), memory({ id: 3, kind: "preference", text: "Quer respostas curtas.", offer: "open" })],
  };
  await open("/cerebro/memoria");
  expect(screen.getByRole("tab", { name: "Memória 2" })).toBeTruthy();
  const two = await screen.findByRole("region", { name: "Qual das duas vale?" });
  expect(within(two).getByText("Mora em Natal.")).toBeTruthy();
  expect(within(two).getByText("Mora em Recife.")).toBeTruthy();
  await click(within(two).getByRole("button", { name: "A segunda" }));
  await click(screen.getByRole("button", { name: "Virar instrução" }));
  expect(sent).toEqual([
    { path: "/api/brain/memories/2/settle", method: "POST", body: { holds: "other" } },
    { path: "/api/brain/memories/3/offer", method: "POST", body: { accept: true } },
  ]);
});

test("a skill can be written, locked and undone", async () => {
  answers["/api/brain/skills"] = { skills: [{ id: "s1", name: "Fechar o caixa", description: "Quando pedir", body: "Some tudo.", learned: true, locked: false, state: "active", uses: 2, usedAt: at, canUndo: true }] };
  await open("/cerebro/habilidades");
  await click(await screen.findByRole("button", { name: /Travar Fechar o caixa/ }));
  await click(screen.getByRole("button", { name: /Desfazer a última mudança/ }));
  await click(screen.getByRole("button", { name: "Escrever uma" }));
  const dialog = await screen.findByRole("dialog");
  await type(within(dialog).getByLabelText("Nome"), "Regar");
  await type(within(dialog).getByLabelText("Quando usar"), "Quando falar das plantas");
  await type(within(dialog).getByLabelText("Passos"), "1. Encha o regador.");
  await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  expect(sent).toEqual([
    { path: "/api/brain/skills/s1", method: "PATCH", body: { locked: true } },
    { path: "/api/brain/skills/s1", method: "PATCH", body: { undo: true } },
    { path: "/api/brain/skills", method: "POST", body: { name: "Regar", description: "Quando falar das plantas", body: "1. Encha o regador." } },
  ]);
});

test("the agenda: a reminder in the person's time zone, a new one, and stopping a work", async () => {
  answers["/api/brain/reminders"] = { reminders: [{ id: 4, text: "Tomar o remédio", act: false, own: false, repeat: "daily", words: "Todo dia, às 08:00", paused: false, newsOnly: true, title: null, nextAt: "2026-12-24T11:00:00.000Z", gadget: null }] };
  answers["/api/brain/works"] = { works: [{ id: 7, title: "Comparar celulares", request: "", own: false, state: "working", doing: "Lendo uma página", tools: [], result: null, why: null, createdAt: at, endedAt: null, gadget: "Mesa" }] };
  await open("/cerebro/agenda");
  expect((await screen.findByText(/Todo dia/)).textContent).toContain("08:00");
  expect(screen.getByText("Lendo uma página")).toBeTruthy();
  await click(screen.getByRole("button", { name: "Parar" }));
  await click(screen.getByRole("button", { name: "Novo lembrete" }));
  const dialog = await screen.findByRole("dialog");
  await type(within(dialog).getByLabelText("O que lembrar"), "Pagar a luz");
  await type(within(dialog).getByLabelText("Quando"), "2026-12-30T09:00");
  await click(within(dialog).getByRole("switch"));
  await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  expect(sent).toEqual([
    { path: "/api/brain/works/7/cancel", method: "POST", body: null },
    { path: "/api/brain/reminders", method: "POST", body: { text: "Pagar a luz", at: "2026-12-30T09:00", repeat: "never", act: true } },
  ]);
});

test("the scorecard says nothing about memory before there is enough to compare", async () => {
  const none = { answers: 0, wrong: 0, good: 0 };
  const score = { weeks: [{ from: "2026-12-14", answers: 20, wrong: 3, good: 1 }], all: { answers: 20, wrong: 3, good: 1 }, withMemory: { answers: 4, wrong: 0, good: 0 }, without: none, usualMs: 1500, tools: { all: 0, failed: 0 }, memories: { all: 4, used: 1, learned: 0 }, skills: { all: 0, used: 0 }, works: { done: 0, failed: 0 } };
  answers["/api/brain/score"] = score;
  await open("/cerebro/placar");
  expect(await screen.findByText("15%")).toBeTruthy();
  expect(screen.getByText("1,5 s")).toBeTruthy();
  expect(screen.getByText(/Ainda não dá para dizer/)).toBeTruthy();
  cleanup();
  answers["/api/brain/score"] = { ...score, withMemory: { answers: 20, wrong: 1, good: 0 }, without: { answers: 10, wrong: 4, good: 0 } };
  await open("/cerebro/placar");
  expect(await screen.findByText("40%")).toBeTruthy();
});

test("settings: each is kept at once, and no quiet hours is one choice", async () => {
  await open("/cerebro/ajustes");
  await click(await screen.findByRole("switch", { name: "Resumo do dia" }));
  await pick(screen.getByRole("combobox", { name: "Silêncio a partir de" }), "Sem horário");
  await pick(screen.getByRole("combobox", { name: "Avisos dele com som, por dia" }), "Nenhum");
  await type(screen.getByLabelText("Como ele deve ser"), "Seja direto.");
  await click(screen.getByRole("button", { name: "Salvar" }));
  expect(sent.map((s) => s.body)).toEqual([{ day: true }, { quietFrom: 0, quietTo: 0 }, { soundsPerDay: 0 }, { instructions: "Seja direto." }]);
  expect(new Set(sent.map((s) => `${s.method} ${s.path}`))).toEqual(new Set(["PATCH /api/brain"]));
});

const tool = (name: string, title: string, more: object = {}) => ({ name, title, about: "", reads: false, erases: false, rule: "ask", chosen: false, changed: false, ...more });
const tasks = { id: "s1", title: "Tarefas", url: "https://mcp.tarefas.com/mcp", how: "login", on: true, lost: false, checkedAt: at, tools: [tool("list", "Ver as tarefas", { reads: true, rule: "free" }), tool("add", "Criar uma tarefa", { changed: true }), tool("erase", "Apagar tudo", { erases: true })] };

test("a service: what each action may do alone is chosen, and it can be turned off and disconnected", async () => {
  answers["/api/brain/services"] = { services: [tasks] };
  await open("/cerebro/servicos?conectado=s1");
  expect(await screen.findByText(/Tarefas está conectado/)).toBeTruthy(); // back from its page, the actions come open
  expect(screen.getByText("1 sem pedir, 2 pedem o seu sim")).toBeTruthy();
  expect(screen.getByText(/voltou a pedir o seu sim/)).toBeTruthy();
  await pick(screen.getByRole("combobox", { name: "O que fazer com Apagar tudo" }), "Não usa");
  await click(screen.getByRole("switch", { name: "Usar Tarefas" }));
  await click(screen.getByRole("button", { name: "Entendi" }));
  expect(screen.queryByText(/^Tarefas está conectado/)).toBeNull();
  await click(screen.getByRole("button", { name: "Desconectar Tarefas" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desconectar" }));
  expect(sent).toEqual([
    { path: "/api/brain/services/s1", method: "PATCH", body: { rules: { erase: "off" } } },
    { path: "/api/brain/services/s1", method: "PATCH", body: { on: false } },
    { path: "/api/brain/services/s1", method: "DELETE", body: null },
  ]);
});

test("connecting a service: found by its name, or by its address, and asking for a key when it needs one", async () => {
  answers["/api/brain/services/find"] = { found: [
    { title: "Notion", about: "Notas", url: "https://mcp.notion.com/mcp", site: "notion.com", own: true, named: true, keyed: false },
    { title: "Notion", about: "", url: "https://outro.dev/mcp", site: "alguem.github.io", own: false, named: false, keyed: false } ] };
  await open("/cerebro/servicos");
  await click(await screen.findByRole("button", { name: "Conectar serviço" }));
  const dialog = await screen.findByRole("dialog"), form = () => act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  await type(within(dialog).getByLabelText("Nome ou endereço"), "notion");
  await form();
  expect(await within(dialog).findByText("Publicado por notion.com")).toBeTruthy();
  expect(within(dialog).getByText("De outra pessoa: alguem.github.io, em outro.dev")).toBeTruthy();
  reply = () => Response.json({ error: "mcp.notion.com não deixa o Pockon entrar sozinho.", code: "client" }, { status: 502 });
  await click(within(dialog).getByRole("button", { name: /Publicado por notion.com/ }));
  await type(await within(dialog).findByLabelText("Chave"), "abc");
  expect(within(dialog).getByRole("alert").textContent).toContain("não deixa o Pockon entrar sozinho");
  answers["/api/brain/services"] = { services: [tasks] };
  reply = () => Response.json({ service: tasks });
  await form();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText(/Tarefas está conectado/)).toBeTruthy();
  expect(sent.map((s) => s.body)).toEqual([{ url: "https://mcp.notion.com/mcp" }, { url: "https://mcp.notion.com/mcp", key: "abc", header: "", clientId: "", clientSecret: "" }]);
});

test("a service that lost its login says so, and the menu of tabs counts it", async () => {
  answers["/api/brain"] = { ...(ANSWERS["/api/brain"] as object), waiting: { offers: 0, disputed: 0, working: 1, asking: 1, lost: 1 } };
  answers["/api/brain/services"] = { services: [{ ...tasks, how: "key", lost: true }] };
  await open("/cerebro/servicos");
  expect(screen.getByRole("tab", { name: "Serviços 1" })).toBeTruthy();
  await click(await screen.findByRole("button", { name: "Conectar de novo" }));
  const dialog = await screen.findByRole("dialog");
  await type(within(dialog).getByLabelText("Chave"), "nova");
  reply = () => Response.json({ service: tasks });
  await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  expect(sent).toEqual([{ path: "/api/brain/services/s1/connect", method: "POST", body: { key: "nova" } }]);
});

test("what waits for a yes shows whole in the conversation, and is answered there", async () => {
  const ask = { title: "Tarefas: Criar uma tarefa", text: "title: Comprar pão", options: ["Negar", "Aprovar"] };
  answers["/api/brain/works"] = { works: [{ id: 9, title: "Criar uma tarefa", request: "", own: false, state: "working", doing: "Esperando o seu sim", tools: [], ask, result: null, why: null, createdAt: at, endedAt: null, gadget: "Mesa" }] };
  await open("/cerebro");
  const card = await screen.findByRole("region", { name: "Tarefas: Criar uma tarefa" });
  expect(within(card).getByText("title: Comprar pão")).toBeTruthy();
  await click(within(card).getByRole("button", { name: "Aprovar" }));
  expect(sent).toEqual([{ path: "/api/brain/works/9/answer", method: "POST", body: { choice: 1 } }]);
});
