// Gravações: the minutes, the sound that is kept or erased, and what did not come out.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const ready = {
  id: "a", title: "Reunião de vendas", at: "2026-12-25T17:05:00Z", seconds: 754, gadget: "Mesa", state: "ready", why: null, audio: "asked", audioEnds: "2027-01-01T17:20:00Z",
  summary: "A equipe falou da loja nova.", decisions: ["Lançar na sexta."], tasks: [{ who: "Bia", what: "revisar os preços" }, { who: null, what: "avisar a equipe" }], words: [{ at: 65, text: "Vamos lançar na sexta." }],
};
let one: any, keep: string, fails: string | null;
const sent: { path: string; method: string; body: any }[] = [];
const asked = globalThis.fetch;

beforeEach(() => {
  (one = ready), (keep = "ask"), (fails = null), (sent.length = 0);
  server.answer = (path) => (path === "/api/recordings" ? { keep, recordings: one ? [one] : [] } : path === "/api/recordings/a" ? (one ?? Response.json({ error: "Não encontrei essa gravação na sua conta." }, { status: 404 })) : ANSWERS[path]);
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") return asked(to, init);
    const body = JSON.parse(String(init.body));
    sent.push({ path: String(to), method: init.method, body });
    if (fails) return Response.json({ error: fails }, { status: 409 });
    if (String(to).endsWith("/keep")) keep = body.keep;
    else if (String(to).endsWith("/audio")) one = { ...one, audio: body.keep ? "kept" : "gone", audioEnds: null };
    else if (String(to).endsWith("/minutes")) one = { ...one, state: "writing", why: null };
    else one = null;
    return Response.json({ ok: true });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});
const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
const button = (name: string) => screen.findByRole("button", { name });
async function open(path: string, heading: string) {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
  await screen.findByRole("heading", { name: heading });
}

test("the list opens the minutes, whole", async () => {
  await open("/gravacoes", "GRAVAÇÕES");
  const row = screen.getByRole("link", { name: /Reunião de vendas/ });
  expect(row.textContent).toContain("12 min · Mesa");
  expect(row.textContent).toContain("Guardar o áudio?");
  await click(row);
  await screen.findByRole("heading", { name: "Tarefas" });
  const text = document.querySelector("main main")!.textContent!;
  for (const s of ["A equipe falou da loja nova.", "Lançar na sexta.", "Bia: revisar os preços", "avisar a equipe", "1:05", "Vamos lançar na sexta.", "o áudio é apagado em 1 de janeiro"]) expect(text).toContain(s);
  expect(document.querySelector("audio")!.getAttribute("src")).toBe("/api/recordings/a/audio");
});

test("only the text: the sound leaves the page and the minutes stay", async () => {
  await open("/gravacoes/a", "Reunião de vendas");
  await click(await button("Só o texto"));
  await waitFor(() => expect(document.querySelector("audio")).toBeNull());
  expect(sent).toEqual([{ path: "/api/recordings/a/audio", method: "PUT", body: { keep: false } }]);
  expect(screen.queryByText("Guardar o áudio?")).toBeNull();
  expect(screen.getByText("Vamos lançar na sexta.")).toBeTruthy();
});

test("a sound that was kept can still be erased, and a refusal says why", async () => {
  await open("/gravacoes/a", "Reunião de vendas");
  await click(await button("Guardar"));
  const erase = await button("Apagar o áudio");
  fails = "O áudio desta gravação não está mais aqui.";
  await click(erase);
  await screen.findByText(fails);
});

test("minutes that did not come out say why, and are made again", async () => {
  one = { ...ready, state: "failed", why: "Acabou o crédito de Groq. Confira a conta lá.", summary: "", words: [] };
  await open("/gravacoes/a", "Reunião de vendas");
  expect(screen.getByText(one.why)).toBeTruthy();
  await click(await button("Tentar de novo"));
  await screen.findByText("Fazendo a ata…");
  expect(sent[0]).toMatchObject({ path: "/api/recordings/a/minutes", method: "POST" });
});

test("erasing asks first, and goes back to the list", async () => {
  await open("/gravacoes/a", "Reunião de vendas");
  await click(await button("Apagar"));
  expect(sent).toEqual([]);
  await click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Apagar" }));
  await screen.findByText("Nenhuma gravação ainda");
  expect(sent[0]).toMatchObject({ path: "/api/recordings/a", method: "DELETE" });
});
