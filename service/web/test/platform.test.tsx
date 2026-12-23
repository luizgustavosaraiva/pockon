// A plugin's platform on the Plugins screen: connecting, what came of it, and disconnecting.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const pack = (own: boolean) => ({
  id: "talker@1.0.0", mine: true, source: null, plugin: "talker", name: "Conversa", version: "1.0.0", author: "Alguém",
  icon: ".".repeat(256), size: 9000, signed: false, permissions: [], connect: { host: "chat.example", own },
});
const on = { id: "talker", version: "1.0.0", name: "Talker", state: "on", signed: false, size: 9000, update: null };
const gadget = (list: unknown[]) => ({ id: "g", name: "Mesa", version: "0.4.0", plugins: { free: 1e6, list }, jobs: [] });
const link = (lost = false) => ({ plugin: "talker", name: "Conversa", host: "chat.example", lost, at: "2026-12-23T00:00:00Z" });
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
    if (init.method === "DELETE") return Response.json((state = { ...state, connections: [] }));
    return Response.json({ error: "chat.example não respondeu." }, { status: 502 });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});

const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
async function open(path = "/plugins") {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
  await screen.findByRole("heading", { name: "Loja" });
}
const accounts = () => screen.queryByRole("region", { name: "Contas" });

test("a plugin with a platform asks to be connected, and a failure stays in the dialog", async () => {
  await open();
  expect(accounts()!.textContent).toContain("Conecte a sua conta em chat.example");
  await click(within(accounts()!).getByRole("button", { name: "Conectar" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByLabelText("Endereço")).toBeNull();
  await click(within(dialog).getByRole("button", { name: "Continuar" }));
  await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toBe("chat.example não respondeu."));
  expect(sent).toEqual([{ path: "/api/plugins/talker%401.0.0/connect", method: "POST", body: {} }]);
});

test("a server of one's own can be typed when the plugin allows it", async () => {
  state.packages = [pack(true)];
  await open();
  await click(within(accounts()!).getByRole("button", { name: "Conectar" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Endereço"), { target: { value: "http://192.168.1.5:3000" } });
  await click(within(dialog).getByRole("button", { name: "Continuar" }));
  await waitFor(() => expect(sent[0]?.body).toEqual({ server: "http://192.168.1.5:3000" }));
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
