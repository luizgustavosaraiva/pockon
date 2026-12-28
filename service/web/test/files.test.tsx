// Arquivos: folders, a file with its versions, what is sent, asked for, deleted and brought back.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const at = "2026-12-28T11:02:00Z";
const file = { id: "a", name: "Vendas.xlsx", folder: "Relatórios", kind: "sheet", size: 24600, at, by: "agent", from: "Relatório das 8h" };
const sent: { path: string; method: string; body: unknown }[] = [];
const asked = globalThis.fetch;
let none: boolean;

beforeEach(() => {
  (sent.length = 0), (none = false);
  server.answer = (path) =>
    path === "/api/files" ? (none ? Response.json({ error: "Este servidor ainda não tem o computador do agente." }, { status: 404 }) : { folders: ["Relatórios", "Relatórios/2026"], files: [file, { ...file, id: "b", name: "Notas.md", folder: "", kind: "text", by: "person", from: null }], used: 11_300_000, limit: 1024 ** 3, trash: 1 })
    : path === "/api/files/a" ? { ...file, text: null, rows: [["Produto", "Total"], ["Café", "10"]], versions: [{ id: 3, at, by: "agent", from: null, size: 1 }, { id: 2, at, by: "person", from: null, size: 1 }] }
    : path === "/api/files/trash" ? { files: [{ id: 9, name: "Velho.txt", size: 10, at }] }
    : ANSWERS[path];
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") return asked(to, init);
    sent.push({ path: String(to), method: init.method, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    return Response.json({ ok: true });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});
const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
const press = async (name: string | RegExp) => click(await screen.findByRole("button", { name }));
async function open(path: string, heading: string) {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
  await screen.findByRole("heading", { name: heading });
}

test("folders open one inside the other, and a file is sent to the one that is open", async () => {
  await open("/arquivos", "ARQUIVOS");
  await screen.findByRole("link", { name: /Notas\.md/ });
  expect(screen.queryByRole("link", { name: /Vendas\.xlsx/ })).toBeNull();
  await click(screen.getByRole("link", { name: /^Relatórios/ }));
  expect(await screen.findByRole("link", { name: /Vendas\.xlsx/ })).toBeTruthy();
  expect(screen.getByRole("link", { name: /^2026/ })).toBeTruthy();
  const f = new File(["x"], "novo.csv");
  await act(async () => void fireEvent.change(screen.getByLabelText("Escolher arquivos para enviar"), { target: { files: [f] } }));
  await waitFor(() => expect(sent).toEqual([{ path: `/api/files?path=${encodeURIComponent("Relatórios/novo.csv")}`, method: "PUT", body: f }]));
});

test("a file: its sheet, a change asked for, an older version, and the trash", async () => {
  await open("/arquivos/a", "Vendas.xlsx");
  expect(screen.getByRole("cell", { name: "Café" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Baixar" }).getAttribute("href")).toBe("/api/files/a/content");
  await press("Pedir uma mudança");
  await act(async () => void fireEvent.change(await screen.findByLabelText("O que mudar"), { target: { value: "Some por mês" } }));
  await press("Pedir");
  await press("Voltar a esta");
  await press("Apagar");
  await press("Apagar");
  await waitFor(() => expect(sent.map((s) => [s.method, s.path, s.body])).toEqual([["POST", "/api/files/a/ask", { text: "Some por mês" }], ["POST", "/api/files/restore/2", undefined], ["DELETE", "/api/files/a", undefined]]));
});

test("what was deleted comes back from the trash", async () => {
  await open("/arquivos", "ARQUIVOS");
  await press("Lixeira (1)");
  await screen.findByText("Velho.txt");
  await press("Restaurar");
  expect(sent.at(-1)).toMatchObject({ path: "/api/files/restore/9", method: "POST" });
});

test("a server without the agent's computer says so", async () => {
  none = true;
  await open("/arquivos", "ARQUIVOS");
  expect(await screen.findByText("Este servidor ainda não tem o computador do agente.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Enviar arquivo/ })).toBeNull();
});
