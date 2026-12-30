// The Plugins screens: the store, a plugin's page and the installed ones. And a plugin's platform: connecting, what came of it, and disconnecting.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const pack = (own: boolean) => ({
  id: "talker@1.0.0", mine: true, source: null, plugin: "talker", name: "Conversa", version: "1.0.0", author: "Alguém",
  icon: ".".repeat(256), size: 9000, signed: false, permissions: [], connect: { server: "https://chat.example", standard: "https://chat.example", own },
});
const on = { id: "talker", version: "1.0.0", name: "Talker", state: "on", signed: false, size: 9000, update: null };
const gadget = (list: unknown[]) => ({ id: "g", name: "Mesa", version: "0.4.0", plugins: { free: 1e6, list }, jobs: [] });
const link = (lost = false, gadget: string | null = null) => ({ plugin: "talker", gadget, name: "Conversa", server: "https://chat.example", lost, at: "2026-12-23T00:00:00Z" });
let state: any;
const sent: { path: string; method: string; body: any }[] = [];
const asked = globalThis.fetch;

beforeEach(() => {
  state = { packages: [pack(false)], gadgets: [gadget([on])], connections: [] };
  sent.length = 0;
  server.answer = (path) => (path === "/api/plugins" ? state : ANSWERS[path]);
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") return asked(to, init);
    sent.push({ path: String(to), method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (init.method === "PUT") {
      const { server: typed } = JSON.parse(String(init.body));
      if (typed === "x") return Response.json({ error: "Confira o endereço." }, { status: 400 });
      const connect = { ...state.packages[0].connect, server: !typed ? "https://chat.example" : typed.includes("://") ? typed : `https://${typed}` };
      return Response.json((state = { ...state, packages: [{ ...state.packages[0], connect }] }));
    }
    if (init.method === "DELETE") return Response.json((state = { ...state, connections: [] }));
    return Response.json({ error: "chat.example não respondeu." }, { status: 502 });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});

const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
async function open(path = "/plugins/instalados", heading = "PLUGINS") {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
  await screen.findByRole("heading", { name: heading });
}
const card = (name = "Conversa") => screen.queryByRole("listitem", { name });
const onGadget = (gadget: string) => within(within(card()!).getByRole("listitem", { name: gadget }));

test("a plugin with a platform asks to be connected, and a failure stays in the dialog", async () => {
  await open();
  expect(card()!.textContent).toContain("Falta conectar a sua conta");
  await click(within(card()!).getByRole("button", { name: "Conectar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByRole("link")).toBeNull(); // only one server: nothing to change
  await click(within(dialog).getByRole("button", { name: "Continuar" }));
  await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("chat.example não respondeu."));
  expect(sent).toEqual([{ path: "/api/plugins/talker%401.0.0/connect", method: "POST", body: { gadget: "g" } }]);
});

test("Ajustes opens the settings, where the person says which server is theirs", async () => {
  state.packages = [pack(true)];
  await open();
  await click(screen.getByRole("link", { name: "Ajustes de Conversa" }));
  const field = (await screen.findByLabelText("Servidor")) as HTMLInputElement;
  expect([window.location.pathname, field.value]).toEqual(["/plugins/talker/ajustes", "chat.example"]);
  const save = () => screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement;
  expect(save().disabled).toBe(true);

  fireEvent.change(field, { target: { value: "x" } });
  await click(save());
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Confira o endereço."));

  fireEvent.change(field, { target: { value: "http://192.168.1.5:3000" } });
  await click(save());
  await screen.findByText("Conecte a sua conta em http://192.168.1.5:3000 para ele funcionar.");
  expect(sent.at(-1)).toEqual({ path: "/api/plugins/settings/talker", method: "PUT", body: { server: "http://192.168.1.5:3000" } });

  await click(screen.getByRole("button", { name: "Usar o padrão" }));
  await screen.findByText("Conecte a sua conta em chat.example para ele funcionar.");
  expect((screen.getByLabelText("Servidor") as HTMLInputElement).value).toBe("chat.example");
  expect(screen.queryByRole("button", { name: "Usar o padrão" })).toBeNull();
});

test("another server asks to connect again, and says where it is connected still", async () => {
  state.packages = [pack(true)];
  state.connections = [link()];
  await open("/plugins/talker/ajustes", "Conversa");
  expect(screen.queryByRole("button", { name: "Conectar" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Servidor"), { target: { value: "meu.example" } });
  await click(screen.getByRole("button", { name: "Salvar" }));
  await screen.findByText("Ainda conectado a chat.example. Conecte de novo para usar meu.example.");
  screen.getByRole("button", { name: "Conectar" });
});

test("a plugin with one server only shows it, and one that is not here goes back to the list", async () => {
  await open("/plugins/talker/ajustes", "Conversa");
  expect((screen.getByLabelText("Servidor") as HTMLInputElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
  cleanup();
  await open("/plugins/nothing/ajustes");
  expect(window.location.pathname).toBe("/plugins/instalados");
  cleanup();
  await open("/plugins/nothing");
  expect(window.location.pathname).toBe("/plugins");
});

test("back from the platform it says how it went, once", async () => {
  state.connections = [link()];
  await open("/plugins/instalados?conectado=talker");
  await screen.findByText("Conversa está conectado.");
  expect(window.location.search).toBe("");
  expect(card()!.textContent).toContain("Conectado a chat.example");
  expect(within(card()!).queryByRole("button", { name: "Conectar" })).toBeNull();
});

test("a connection that ended asks for another", async () => {
  state.connections = [link(true)];
  state.gadgets = [];
  await open();
  expect(card()!.textContent).toContain("terminou");
  within(card()!).getByRole("button", { name: "Conectar" });
});

test("an account whose plugin is not here any more can still be left", async () => {
  Object.assign(state, { packages: [], gadgets: [], connections: [link()] });
  await open();
  await click(within(card()!).getByRole("button", { name: "Desconectar" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desconectar" }));
  await waitFor(() => expect(card()).toBeNull());
  expect(sent[0]).toMatchObject({ method: "DELETE", path: "/api/plugins/connections/talker" });
});

const shop = (more = {}) => ({
  category: "agents", tagline: "Fale com todos", about: "Conversa com quem você quiser.", does: ["Falar"], needs: ["Uma conta"],
  banner: "/api/plugins/x/pictures/banner?v=1", hero: null, screens: [{ url: "/api/plugins/x/pictures/round-1?v=1", round: true }], ...more,
});
const inStore = (more = {}) => ({ ...pack(false), mine: false, signed: true, permissions: [{ id: "voice:play", words: "Falar em voz alta" }], shop: shop(), ...more });
const two = (first: unknown[], second: unknown[]) => [{ ...gadget(first), id: "a", name: "Mesa" }, { ...gadget(second), id: "b", name: "Bolsa" }];
const offered = (name: string) => within((screen.getByRole("link", { name }) as HTMLElement).closest("li")!);

test("the store has its plugins by what they are for, a highlight and a search", async () => {
  const bright = shop({ category: "tools", hero: "/api/plugins/y/pictures/hero?v=1", headline: "Reto de verdade", pitch: "Veja na hora." });
  state.packages = [inStore(), inStore({ id: "y", plugin: "rule", name: "Régua", shop: bright }), { ...pack(false), id: "z", plugin: "own", name: "Meu" }];
  await open("/plugins");
  expect(within(screen.getByRole("region", { name: "Para seus agentes" })).getByText("Fale com todos")).toBeDefined();
  expect(within(screen.getByRole("region", { name: "Jogos e ferramentas" })).getByRole("link", { name: "Régua" })).toBeDefined();
  expect(screen.queryByRole("link", { name: "Meu" })).toBeNull(); // the person's own is not in the store
  const highlight = within(screen.getByRole("region", { name: "Destaque" }));
  expect(highlight.getByRole("heading", { name: "Reto de verdade" })).toBeDefined();
  expect(highlight.getByRole("link", { name: "Ver plugin" }).getAttribute("href")).toBe("/plugins/rule");
  fireEvent.change(screen.getByLabelText("Buscar plugins"), { target: { value: "REGUA" } });
  expect(screen.queryByRole("region", { name: "Destaque" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Conversa" })).toBeNull();
  expect(screen.getByRole("link", { name: "Régua" })).toBeDefined();
  fireEvent.change(screen.getByLabelText("Buscar plugins"), { target: { value: "nada" } });
  expect(screen.getByText("Nenhum plugin com “nada”.")).toBeDefined();
});

test("a plugin's page says what it is and asks for, and installs it", async () => {
  state.packages = [inStore()];
  state.gadgets = [gadget([])];
  await open("/plugins");
  await click(screen.getByRole("link", { name: "Conversa" }));
  await screen.findByRole("heading", { name: "Conversa", level: 1 });
  for (const words of ["Conversa com quem você quiser.", "Falar em voz alta", "Uma conta", "9 KB", "Revisado pelo Pockon"]) expect(screen.getByText(words)).toBeDefined();
  expect(screen.getByRole("img", { name: "Tela 1 de Conversa" }).getAttribute("src")).toContain("round-1");
  await click(screen.getByRole("button", { name: "Instalar no gadget" }));
  await click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Permitir e instalar" }));
  expect(sent.at(-1)).toEqual({ path: "/api/plugins/talker%401.0.0/install", method: "POST", body: { gadgets: ["g"] } });
});

test("a plugin with nothing for the store still shows, with its icon", async () => {
  state.packages = [inStore({ shop: undefined })];
  await open("/plugins");
  expect(within(screen.getByRole("region", { name: "Outros" })).getByText("Por Alguém")).toBeDefined();
});

test("a plugin that every gadget has is not offered again", async () => {
  state.packages = [inStore()];
  state.gadgets = two([on], [on]);
  await open("/plugins");
  expect(offered("Conversa").getByText("Instalado")).toBeDefined();
  expect(offered("Conversa").queryByRole("button")).toBeNull();
});

test("one gadget has it: only the other can be chosen, and it already is", async () => {
  state.packages = [inStore()];
  state.gadgets = two([on], []);
  await open("/plugins");
  await click(offered("Conversa").getByRole("button", { name: "Instalar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("versão 1.0.0 já instalada")).toBeDefined();
  expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1);
  await click(within(dialog).getByRole("button", { name: "Permitir e instalar" }));
  expect(sent.at(-1)).toEqual({ path: "/api/plugins/talker%401.0.0/install", method: "POST", body: { gadgets: ["b"] } });
});

test("each gadget says how the plugin stands on it, and what there is to do", async () => {
  state.gadgets = two([{ ...on, version: "0.9.0", update: "talker@1.0.0" }], []);
  await open();
  expect(onGadget("Bolsa").getByText("Não instalado")).toBeDefined();
  onGadget("Bolsa").getByRole("button", { name: "Instalar" });
  expect(onGadget("Mesa").getByText("Versão 1.0.0 disponível")).toBeDefined();
  expect(screen.getByRole("tab", { name: "Instalados 1 atualização" })).toBeDefined();
  await click(onGadget("Mesa").getByRole("button", { name: "Atualizar" }));
  const dialog = await screen.findByRole("dialog", { name: "Atualizar Conversa?" });
  await click(within(dialog).getByRole("button", { name: "Permitir e atualizar" }));
  expect(sent.at(-1)!.body).toEqual({ gadgets: ["a"] });
});

test("removing asks first, and what is on its way shows on its gadget", async () => {
  state.gadgets = two([on], []);
  state.gadgets[1].jobs = [{ plugin: "talker", name: "Talker", what: "install", state: "asked", why: null }];
  await open();
  expect(onGadget("Bolsa").getByText("Instalando Conversa")).toBeDefined();
  expect(onGadget("Bolsa").queryByRole("button", { name: "Instalar" })).toBeNull();
  await click(onGadget("Mesa").getByRole("button", { name: "Remover Conversa de Mesa" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover" }));
  expect(sent.at(-1)).toMatchObject({ method: "DELETE", path: "/api/plugins/on/a/talker" });
});

test("with nothing installed, the way to the store", async () => {
  Object.assign(state, { packages: [inStore()], gadgets: [gadget([])] });
  await open();
  expect(card()).toBeNull();
  await click(screen.getByRole("link", { name: "Ver a loja" }));
  await screen.findByRole("region", { name: "Para seus agentes" });
});

test("the same version sent again: the person hears that it is already there", async () => {
  await open();
  server.answer = (path) => (path === "/api/plugins" ? state : ANSWERS[path]);
  const fetched = globalThis.fetch;
  globalThis.fetch = (async (to: string, init?: RequestInit) =>
    init?.method === "POST" ? Response.json({ ...state, added: "talker@1.0.0" }) : fetched(to, init)) as typeof fetch;
  await act(async () => void fireEvent.change(screen.getByLabelText("Arquivo do plugin"), { target: { files: [new File(["x"], "talker.pockon")] } }));
  const dialog = await screen.findByRole("dialog", { name: "Conversa já está instalado" });
  expect(within(dialog).queryByRole("button", { name: /Permitir/ })).toBeNull();
});

test("each one who speaks gets a voice, and a choice that is refused goes back", async () => {
  state.connections = [link()];
  const speakers = [{ id: "bia", name: "Bia", voice: null as string | null }, { id: "lodi", name: "Lodi", voice: "Puck" }];
  server.answer = (path) =>
    path === "/api/plugins" ? state
    : path === "/api/plugins/voices/talker" ? { usual: { provider: "gemini", voice: "Kore" }, speakers }
    : path === "/api/ai/voices/gemini" ? { voices: ["Kore", "Leda", "Puck"].map((id) => ({ id, name: id })) }
    : ANSWERS[path];
  let refuse = false;
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") return asked(to, init);
    const body = JSON.parse(String(init.body));
    sent.push({ path: String(to), method: init.method, body });
    if (refuse) return Response.json({ error: "Agora não." }, { status: 502 });
    speakers.find((s) => s.id === body.speaker)!.voice = body.voice;
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  await open("/plugins/talker/ajustes", "Vozes");
  const of = (name: string) => screen.getByRole("combobox", { name: `Voz de ${name}` });
  await waitFor(() => expect(of("Bia").textContent).toBe("De costume (Kore)"));
  expect(of("Lodi").textContent).toBe("Puck");
  const pick = async (name: string, voice: string) => {
    await act(async () => void fireEvent.keyDown(of(name), { key: "Enter" }));
    await click(await screen.findByRole("option", { name: voice }));
  };
  await pick("Bia", "Leda");
  await waitFor(() => expect(of("Bia").textContent).toBe("Leda"));
  expect(sent).toEqual([{ path: "/api/plugins/voices/talker", method: "PUT", body: { speaker: "bia", voice: "Leda" } }]);
  refuse = true;
  await pick("Lodi", "De costume (Kore)");
  await waitFor(() => expect(of("Lodi").textContent).toBe("Puck"));
});

test("a plugin where nobody else speaks has no section for it", async () => {
  state.connections = [link()];
  server.answer = (path) => (path === "/api/plugins" ? state : path === "/api/plugins/voices/talker" ? { usual: null, speakers: [] } : ANSWERS[path]);
  await open("/plugins/talker/ajustes", "Conta");
  expect(screen.queryByRole("heading", { name: "Vozes" })).toBeNull();
});

test("two gadgets, two accounts: the one that is missing is said, picked and connected", async () => {
  Object.assign(state, { gadgets: [gadget([on]), { ...gadget([on]), id: "h", name: "Bolso" }], connections: [link(false, "g")] });
  await open();
  expect(card()!.textContent).toContain("Falta conectar Bolso");
  await click(within(card()!).getByRole("button", { name: "Conectar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("combobox", { name: "Para qual gadget?" }).textContent).toBe("Só Bolso");
  await click(within(dialog).getByRole("button", { name: "Continuar" }));
  await waitFor(() => expect(sent.at(-1)!.body).toEqual({ gadget: "h" }));
});

test("the settings tell the accounts apart, and one ends without the other", async () => {
  Object.assign(state, { gadgets: [gadget([on]), { ...gadget([on]), id: "h", name: "Bolso" }], connections: [link(), link(false, "h")] });
  await open("/plugins/talker/ajustes", "CONFIGURAÇÕES");
  const all = screen.getByRole("listitem", { name: "Todos os gadgets" }), one = screen.getByRole("listitem", { name: "Bolso" });
  expect(all.textContent).toContain("Conectado a chat.example");
  expect(screen.getByRole("button", { name: "Conectar Mesa a outra conta" })).toBeDefined();
  await click(within(one).getByRole("button", { name: "Desconectar Bolso" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desconectar" }));
  expect(sent.at(-1)).toMatchObject({ path: "/api/plugins/connections/talker?gadget=h", method: "DELETE" });
});

const STEPS = [{ do: "Abra o Conversa.", more: "Escreva o seu nome." }, { do: "Copie o link." }];
const coded = (own = true) => ({
  ...pack(own), connect: { ...pack(own).connect, code: true, ...(own ? { hosted: "https://{name}.pro.example" } : {}) },
  shop: { category: "agents", tagline: "a", about: "b", steps: STEPS, banner: null, hero: null, screens: [] },
});
const typeIn = (field: HTMLElement, value: string) => act(async () => void fireEvent.change(field, { target: { value } }));
async function connecting() {
  await open();
  await click(within(card()!).getByRole("button", { name: "Conectar" }));
  return within(await screen.findByRole("dialog"));
}

test("a link is all it takes to connect: the address comes in it", async () => {
  state.packages = [coded()];
  const d = await connecting();
  expect(d.getAllByRole("listitem").map((x) => x.querySelector("strong")!.textContent)).toEqual(STEPS.map((s) => s.do));
  expect(d.queryByLabelText("Endereço")).toBeNull();
  await typeIn(d.getByLabelText("Link do app"), " talker://connect?url=https%3A%2F%2Fana.pro.example&code=ABC ");
  d.getByText("✓ Conversa encontrado: ana.pro.example");
  await click(d.getByRole("button", { name: "Conectar" }));
  await waitFor(() => d.getByText("chat.example não respondeu."));
  expect(sent).toEqual([
    { path: "/api/plugins/settings/talker", method: "PUT", body: { server: "ana.pro.example" } },
    { path: "/api/plugins/talker%401.0.0/connect", method: "POST", body: { code: "ABC", gadget: "g" } },
  ]);
});

test("a code alone asks for the address, and nothing goes without it", async () => {
  state.packages = [coded()];
  const d = await connecting();
  await typeIn(d.getByLabelText("Link do app"), "ABC");
  await click(d.getByRole("button", { name: "Conectar" }));
  expect(d.getByRole("alert").textContent).toContain("Escreva o endereço do seu Conversa");
  expect(sent).toEqual([]);
  await typeIn(d.getByLabelText("Endereço"), "ana.pro.example");
  await click(d.getByRole("button", { name: "Conectar" }));
  await waitFor(() => expect(sent.map((x) => x.body)).toEqual([{ server: "ana.pro.example" }, { code: "ABC", gadget: "g" }]));
});

test("a pairing goes whole, with no address, and asks for one only when its plugin does", async () => {
  state.packages = [{ ...coded(), connect: { ...coded().connect, pair: true } }];
  const go = globalThis.fetch;
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    const r = await go(to, init);
    return init?.method === "POST" ? Response.json({ error: "Escreva também o endereço.", code: "NEEDS_ADDRESS" }, { status: 424 }) : r;
  }) as typeof fetch;
  const d = await connecting(), field = d.getByLabelText("Link ou código");
  await typeIn(field, "talker://pair?code=ABC");
  await click(d.getByRole("button", { name: "Conectar" }));
  await waitFor(() => expect(d.getByRole("alert").textContent).toBe("Escreva também o endereço."));
  expect(sent.map((x) => x.body)).toEqual([{ code: "talker://pair?code=ABC", gadget: "g" }]);
  await typeIn(d.getByLabelText("Endereço"), "ana.pro.example");
  await click(d.getByRole("button", { name: "Conectar" }));
  await waitFor(() => expect(sent.slice(1).map((x) => x.body)).toEqual([{ server: "ana.pro.example" }, { code: "talker://pair?code=ABC", gadget: "g" }]));
});

test("a platform with one address never asks for it", async () => {
  state.packages = [coded(false)];
  const d = await connecting();
  await typeIn(d.getByLabelText("Link do app"), "ABC");
  expect(d.queryByRole("button", { name: "Escrever o endereço" })).toBeNull();
  await click(d.getByRole("button", { name: "Conectar" }));
  await waitFor(() => expect(sent.map((x) => x.body)).toEqual([{ code: "ABC", gadget: "g" }]));
});

test("its page says how to connect, and opens the person's own server by their name", async () => {
  state.packages = [coded()];
  const opened: string[] = [], was = window.open;
  window.open = ((to: string) => (opened.push(to), null)) as typeof window.open;
  try {
    await open("/plugins/talker", "Conversa");
    screen.getByRole("heading", { name: "Como conectar" });
    const go = screen.getByRole("button", { name: "Abrir o Conversa" }) as HTMLButtonElement, name = screen.getByLabelText("Seu nome em pro.example");
    expect(go.disabled).toBe(true);
    await typeIn(name, "ana b");
    expect(go.disabled).toBe(true);
    for (const typed of ["Ana", "https://ana.pro.example/chat"]) await typeIn(name, typed), await click(go);
    expect(opened).toEqual(["https://ana.pro.example", "https://ana.pro.example"]);
  } finally {
    window.open = was;
  }
});
