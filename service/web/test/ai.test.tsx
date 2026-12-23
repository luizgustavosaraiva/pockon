// The IA screen: a model account and a voice account, each with its own key, and what each one does.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const blank = { set: false, lost: false, hint: null, baseUrl: null };
const start = () => ({
  accounts: {
    model: [
      { id: "anthropic", name: "Anthropic", where: "https://example.com/keys", does: { think: { model: "claude-haiku-5-5" } }, ...blank },
      { id: "groq", name: "Groq", does: { think: { model: "" } }, ...blank },
    ],
    voice: [{ id: "elevenlabs", name: "ElevenLabs", does: { hear: { model: "scribe_v3" }, speak: { model: "flash", voice: "" } }, ...blank }],
  },
  hear: null as unknown,
  think: null as unknown,
  speak: null as unknown,
  ready: false,
});
let state = start();
const sent: { path: string; method: string; body: any }[] = [];
const asked = globalThis.fetch;

beforeEach(() => {
  state = start();
  sent.length = 0;
  server.answer = (path) => {
    if (path === "/api/ai") return state;
    if (path === "/api/ai/models/groq") return { models: [{ id: "fast-1", name: "Fast 1" }, { id: "big-2", name: "Big 2" }] };
    if (path === "/api/ai/models/anthropic") return { models: [{ id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }] };
    if (path.startsWith("/api/ai/voices/")) return { voices: [{ id: "ana", name: "Ana" }] };
    if (!(path in ANSWERS)) throw new Error(`the test has no answer for ${path}`);
    return ANSWERS[path];
  };
  // What the service does with each change.
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET" && String(to).startsWith("/api/ai")) {
      const body = init.body ? JSON.parse(String(init.body)) : null;
      sent.push({ path: String(to), method: init.method, body });
      if (body?.key === "wrong") return Response.json({ error: "Groq recusou a chave. Troque em IA, no painel." }, { status: 400 });
      const [, kind, id] = /accounts\/(\w+)\/(\w+)/.exec(String(to)) ?? [];
      state = structuredClone(state);
      if (id) Object.assign(state.accounts[kind as "model"].find((a) => a.id === id)!, { set: true, hint: "wxyz" });
      else Object.assign(state, body);
      return Response.json(state);
    }
    return asked(to, init);
  }) as typeof fetch;
  window.history.replaceState(null, "", "/ia");
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});

const click = (e: HTMLElement) => act(async () => void fireEvent.click(e));
const section = (name: string) => screen.getByRole("region", { name });
async function pickProvider(dialog: HTMLElement, name: string) {
  await act(async () => void fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Provedor" }), { key: "ArrowDown" }));
  await act(async () => void fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" }));
}
async function addKey(button: string, provider: string, key: string) {
  await click(screen.getByRole("button", { name: button }));
  const dialog = await screen.findByRole("dialog");
  await pickProvider(dialog, provider);
  const field = dialog.querySelector<HTMLInputElement>("#ai-key")!;
  await act(async () => void fireEvent.change(field, { target: { value: key } }));
  await act(async () => void fireEvent.submit(field.closest("form")!));
  return dialog;
}

test("a model account goes to its own kind, and the model is picked from its list", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  await addKey("Adicionar conta de modelo", "Groq", "a-key");
  expect(sent).toEqual([{ path: "/api/ai/accounts/model/groq", method: "PUT", body: { key: "a-key" } }]);
  await waitFor(() => expect(within(section("Modelo")).getByText("chave terminada em wxyz")).toBeTruthy());
  expect(within(section("Voz")).queryByText("chave terminada em wxyz")).toBeNull();

  // The only account is already picked; it has no usual model, so nothing is kept until one is chosen.
  const picker = within(section("Modelo")).getByRole("combobox", { name: "Modelo" });
  expect(picker.textContent).toBe("Escolha o modelo");
  expect(sent).toHaveLength(1);
  await click(picker);
  await click(await screen.findByText("Big 2"));
  expect(sent[1]).toEqual({ path: "/api/ai", method: "PATCH", body: { think: { provider: "groq", model: "big-2" } } });
  await waitFor(() => expect(within(section("Modelo")).getByRole("combobox", { name: "Modelo" }).textContent).toBe("Big 2"));
});

test("a refused key says why, stays in the dialog and never goes to another provider", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  const dialog = await addKey("Adicionar conta de modelo", "Groq", "wrong");
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Groq recusou a chave");
  await pickProvider(dialog, "Anthropic");
  expect(dialog.querySelector<HTMLInputElement>("#ai-key")!.value).toBe("");
  expect(within(dialog).queryByRole("alert")).toBeNull();
});

test("a model that is not in the list can be typed", async () => {
  Object.assign(state.accounts.model[0]!, { set: true });
  state.think = { provider: "anthropic", model: "claude-haiku-5-5" };
  render(<App {...makeDashboard()} />);
  const picker = await screen.findByRole("combobox", { name: "Modelo" });
  await waitFor(() => expect(picker.textContent).toBe("Claude Haiku 5.5"));
  await click(picker);
  const search = await screen.findByPlaceholderText("Procurar ou escrever o modelo");
  await act(async () => void fireEvent.change(search, { target: { value: "claude-next" } }));
  await click(await screen.findByText("Usar “claude-next”"));
  expect(sent[0]!.body).toEqual({ think: { provider: "anthropic", model: "claude-next" } });
});

test("the old address still opens it", async () => {
  window.history.replaceState(null, "", "/voz");
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  expect(window.location.pathname).toBe("/ia");
});
