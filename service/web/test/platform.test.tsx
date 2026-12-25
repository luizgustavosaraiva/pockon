// A plugin's platform on the Plugins screen: connecting, what came of it, and disconnecting.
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
const link = (lost = false) => ({ plugin: "talker", name: "Conversa", server: "https://chat.example", lost, at: "2026-12-23T00:00:00Z" });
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
async function open(path = "/plugins", heading = "Loja") {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
  await screen.findByRole("heading", { name: heading });
}
const accounts = () => screen.queryByRole("region", { name: "Contas" });

test("a plugin with a platform asks to be connected, and a failure stays in the dialog", async () => {
  await open();
  expect(accounts()!.textContent).toContain("Conecte a sua conta em chat.example");
  await click(within(accounts()!).getByRole("button", { name: "Conectar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByRole("link")).toBeNull(); // only one server: nothing to change
  await click(within(dialog).getByRole("button", { name: "Continuar" }));
  await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("chat.example não respondeu."));
  expect(sent).toEqual([{ path: "/api/plugins/talker%401.0.0/connect", method: "POST", body: null }]);
});

test("the gear opens the settings, where the person says which server is theirs", async () => {
  state.packages = [pack(true)];
  await open();
  await click(screen.getAllByRole("link", { name: "Configurações de Conversa" })[0]!);
  const field = (await screen.findByLabelText("Servidor")) as HTMLInputElement;
  expect([window.location.pathname, field.value]).toEqual(["/plugins/talker", "chat.example"]);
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
  await open("/plugins/talker", "Conversa");
  expect(screen.queryByRole("button", { name: "Conectar" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Servidor"), { target: { value: "meu.example" } });
  await click(screen.getByRole("button", { name: "Salvar" }));
  await screen.findByText("Ainda conectado a chat.example. Conecte de novo para usar meu.example.");
  screen.getByRole("button", { name: "Conectar" });
});

test("a plugin with one server only shows it, and one that is not here goes back to the list", async () => {
  await open("/plugins/talker", "Conversa");
  expect((screen.getByLabelText("Servidor") as HTMLInputElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Salvar" })).toBeNull();
  cleanup();
  await open("/plugins/nothing");
  expect(window.location.pathname).toBe("/plugins");
});

test("back from the platform it says how it went, once", async () => {
  state.connections = [link()];
  await open("/plugins?conectado=talker");
  await screen.findByText("Conversa está conectado.");
  expect(window.location.search).toBe("");
  expect(accounts()!.textContent).toContain("Conectado a chat.example");
  expect(within(accounts()!).queryByRole("button", { name: "Conectar" })).toBeNull();
});

test("a connection that ended asks for another, and disconnecting takes it away", async () => {
  state.connections = [link(true)];
  state.gadgets = [];
  await open();
  expect(accounts()!.textContent).toContain("terminou. Conecte de novo.");
  within(accounts()!).getByRole("button", { name: "Conectar" });
  await click(within(accounts()!).getByRole("button", { name: "Desconectar" }));
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desconectar" }));
  await waitFor(() => expect(accounts()).toBeNull());
  expect(sent[0]).toMatchObject({ method: "DELETE", path: "/api/plugins/connections/talker" });
});

test("a plugin that no gadget has asks for nothing", async () => {
  state.gadgets = [gadget([])];
  await open();
  expect(accounts()).toBeNull();
});

const two = (first: unknown[], second: unknown[]) => [{ ...gadget(first), id: "a", name: "Mesa" }, { ...gadget(second), id: "b", name: "Bolsa" }];
const store = () => within(screen.getByRole("heading", { name: "Loja" }).nextElementSibling as HTMLElement);

test("a plugin that every gadget has says where it is, and is not offered again", async () => {
  state.gadgets = two([on], [on]);
  await open();
  expect(store().getByText("Instalado em Mesa e Bolsa")).toBeDefined();
  expect(store().getByText("Já instalado")).toBeDefined();
  expect(store().queryByRole("button", { name: "Instalar" })).toBeNull();
});

test("one gadget has it: only the other can be chosen, and it already is", async () => {
  state.gadgets = two([on], []);
  await open();
  await click(store().getByRole("button", { name: "Instalar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("versão 1.0.0 já instalada")).toBeDefined();
  expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1);
  await click(within(dialog).getByRole("button", { name: "Permitir e instalar" }));
  expect(sent.at(-1)).toEqual({ path: "/api/plugins/talker%401.0.0/install", method: "POST", body: { gadgets: ["b"] } });
});

test("an older version on a gadget is an update, from which version", async () => {
  state.gadgets = two([{ ...on, version: "0.9.0", update: "talker@1.0.0" }], [on]);
  await open();
  await click(store().getByRole("button", { name: "Atualizar" }));
  const dialog = await screen.findByRole("dialog", { name: "Atualizar Conversa?" });
  expect(within(dialog).getByText("atualiza da 0.9.0")).toBeDefined();
  await click(within(dialog).getByRole("button", { name: "Permitir e atualizar" }));
  expect(sent.at(-1)!.body).toEqual({ gadgets: ["a"] });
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
  await open("/plugins/talker", "Vozes");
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
  await open("/plugins/talker", "Conta");
  expect(screen.queryByRole("heading", { name: "Vozes" })).toBeNull();
});
