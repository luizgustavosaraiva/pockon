// The IA screen: accounts of five kinds, each with its own key, and what each one does.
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
      { id: "claudecode", name: "Plano do Claude", plan: true, here: true, does: { think: { model: "sonnet" }, spare: { model: "sonnet" } }, ...blank },
      { id: "codex", name: "Plano do ChatGPT", plan: true, here: false, does: { think: { model: "gpt-6-luna" }, spare: { model: "gpt-6-luna" } }, ...blank },
    ],
    hear: [
      { id: "elevenlabs", name: "ElevenLabs", does: { hear: { model: "scribe_v3" } }, ...blank },
      { id: "groq", name: "Groq", does: { hear: { model: "turbo" } }, ...blank },
      { id: "custom", name: "Servidor próprio", does: { hear: { model: "whisper-1" } }, ...blank },
    ],
    speak: [{ id: "elevenlabs", name: "ElevenLabs", does: { speak: { model: "flash", voice: "" } }, ...blank }],
    decide: [{ id: "cloudflare", name: "Cloudflare", account: true, accountId: null, does: { decide: { model: "clef" } }, ...blank }],
    search: [
      { id: "brave", name: "Brave", does: { search: { model: "" } }, ...blank },
      { id: "custom", name: "SearXNG", does: { search: { model: "" } }, ...blank },
    ],
  },
  included: { parts: [] as string[], voiceGone: null as number | null },
  local: { tinyasr: true, parakeet: { here: true, ready: false, got: null as number | null, total: 671_648_100, error: null as string | null } },
  hear: { provider: "local", model: "tinyasr" } as unknown,
  think: null as unknown,
  speak: null as unknown,
  small: null as unknown,
  work: null as unknown,
  spare: null as unknown,
  decide: null as unknown,
  search: null as unknown,
  ready: false,
});
let state = start();
let entry: { id: string; state: string; url: string } | null = null;
const sent: { path: string; method: string; body: any }[] = [];
const asked = globalThis.fetch;

beforeEach(() => {
  state = start();
  entry = null;
  sent.length = 0;
  server.answer = (path) => {
    if (path === "/api/ai") return state;
    if (path === "/api/ai/plans/claudecode") return entry;
    if (path === "/api/ai/models/claudecode") return { models: [{ id: "sonnet", name: "Sonnet 5.6" }] };
    if (path === "/api/ai/models/groq") return { models: [{ id: "fast-1", name: "Fast 1", efforts: [] }, { id: "big-2", name: "Big 2", efforts: ["low", "high", "max"] }] };
    if (path === "/api/ai/models/anthropic") return { models: [{ id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }] };
    if (path === "/api/ai/deciders/cloudflare") return { models: [{ id: "clef", name: "Clef" }] };
    if (path === "/api/ai/hearers/elevenlabs") return { hearers: [{ id: "scribe_v3", name: "scribe_v3" }, { id: "scribe_v2", name: "scribe_v2" }] };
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
      if (String(to).startsWith("/api/ai/plans/claudecode")) {
        if (init.method === "POST") entry = { id: "e1", state: "waiting", url: "https://claude.ai/oauth/authorize?x=1" };
        if (init.method === "PUT") {
          entry = { ...entry!, state: "done" };
          state = structuredClone(state);
          Object.assign(state.accounts.model.find((a) => a.id === "claudecode")!, { set: true, hint: "Max" });
          state.think = { provider: "claudecode", model: "sonnet" };
        }
        return Response.json(entry);
      }
      if (String(to) === "/api/ai/local/parakeet") {
        state = structuredClone(state);
        state.local.parakeet.got = init.method === "POST" ? 120_000_000 : null;
        return Response.json(state);
      }
      const [, kind, id] = /accounts\/(\w+)\/(\w+)/.exec(String(to)) ?? [];
      state = structuredClone(state);
      if (id) Object.assign(state.accounts[kind as "model"].find((a) => a.id === id)!, { set: true, hint: "wxyz" });
      else Object.assign(state, body);
      if (kind === "hear") state.hear = { provider: id, model: body.model ?? "scribe_v3" };
      if (kind === "speak") state.speak = { provider: id, model: "flash", voice: "ana" };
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
async function pickProvider(dialog: HTMLElement, name: string, label = "Provedor") {
  await act(async () => void fireEvent.keyDown(within(dialog).getByRole("combobox", { name: label }), { key: "ArrowDown" }));
  await act(async () => void fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" }));
}
async function addKey(button: string, provider: string, key: string) {
  await click(screen.getByRole("button", { name: button }));
  const dialog = await screen.findByRole("dialog");
  if (button === "Adicionar modelo") await click(within(dialog).getByRole("button", { name: /Chave de API/ }));
  await pickProvider(dialog, provider);
  const field = dialog.querySelector<HTMLInputElement>("#ai-key")!;
  await act(async () => void fireEvent.change(field, { target: { value: key } }));
  await act(async () => void fireEvent.submit(field.closest("form")!));
  return dialog;
}

test("a model account goes to its own kind, and the model is picked from its list", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  await addKey("Adicionar modelo", "Groq", "a-key");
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

test("each model offers its own levels, and another model drops one it does not have", async () => {
  Object.assign(state.accounts.model.find((a) => a.id === "groq")!, { set: true });
  state.think = { provider: "groq", model: "big-2" };
  render(<App {...makeDashboard()} />);
  const effort = await screen.findByRole("combobox", { name: "Esforço: Quem responde" });
  await waitFor(() => expect((effort as HTMLButtonElement).disabled).toBe(false));
  expect(effort.textContent).toContain("Automático");
  await act(async () => void fireEvent.keyDown(effort, { key: "ArrowDown" }));
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Automático", "Baixo", "Alto", "Máximo"]);
  await act(async () => void fireEvent.keyDown(screen.getByRole("option", { name: "Alto" }), { key: "Enter" }));
  expect(sent.at(-1)!.body).toEqual({ think: { provider: "groq", model: "big-2", effort: "high" } });
  await screen.findByText(/demora mais a começar/);
  await click(screen.getByRole("combobox", { name: "Modelo" }));
  await click(await screen.findByText("Fast 1"));
  expect(sent.at(-1)!.body).toEqual({ think: { provider: "groq", model: "fast-1" } });
  await screen.findByText("Este modelo não tem níveis de esforço para escolher.");
  expect((screen.getByRole("combobox", { name: "Esforço: Quem responde" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a refused key says why, stays in the dialog and never goes to another provider", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  const dialog = await addKey("Adicionar modelo", "Groq", "wrong");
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

test("a decision account at Cloudflare asks for the account's number, and nobody decides until it is chosen", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  await click(screen.getByRole("button", { name: "Adicionar decisão" }));
  const dialog = await screen.findByRole("dialog");
  await act(async () => void fireEvent.change(dialog.querySelector("#ai-key")!, { target: { value: "a-key" } }));
  const save = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Salvar" });
  expect(save.disabled).toBe(true);
  await act(async () => void fireEvent.change(within(dialog).getByLabelText("Número da conta (Account ID)"), { target: { value: "abc123" } }));
  await act(async () => void fireEvent.submit(save.closest("form")!));
  expect(sent).toEqual([{ path: "/api/ai/accounts/decide/cloudflare", method: "PUT", body: { key: "a-key", account: "abc123" } }]);
  await waitFor(() => expect(within(section("Decisão")).getByText("Ninguém: o modelo rápido e a regra fixa")).toBeTruthy());
  expect(sent).toHaveLength(1);
});

test("a search has no model to pick: the provider is enough", async () => {
  Object.assign(state.accounts.search[0]!, { set: true, hint: "wxyz" });
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  await act(async () => void fireEvent.keyDown(within(section("Busca")).getByRole("combobox"), { key: "ArrowDown" }));
  await act(async () => void fireEvent.keyDown(await screen.findByRole("option", { name: "Brave" }), { key: "Enter" }));
  expect(sent[0]!.method).toBe("PATCH");
  expect(sent[0]!.body.search.provider).toBe("brave");
  expect(within(section("Busca")).queryByLabelText("Modelo")).toBeNull();
});

test("a plan: its maker's page opens, the code comes back, and it answers from then on", async () => {
  render(<App {...makeDashboard()} />);
  await click(await screen.findByRole("button", { name: "Adicionar modelo" }));
  const dialog = await screen.findByRole("dialog");
  expect((within(dialog).getByRole("button", { name: /ChatGPT/ }) as HTMLButtonElement).disabled).toBe(true); // its program is not here
  await click(within(dialog).getByRole("button", { name: /^Claude/ }));
  expect((await screen.findByRole("link", { name: /Abrir a página da Anthropic/ })).getAttribute("href")).toBe("https://claude.ai/oauth/authorize?x=1");
  const field = document.querySelector<HTMLInputElement>("#plan-code")!;
  await act(async () => void fireEvent.change(field, { target: { value: " the-code " } }));
  await act(async () => void fireEvent.submit(field.closest("form")!));
  expect(sent.at(-1)).toEqual({ path: "/api/ai/plans/claudecode/code", method: "PUT", body: { code: "the-code" } });
  await screen.findByText("Plano do Claude conectado", {}, { timeout: 4000 });
  await screen.findByText("Plano Max");
  await click(screen.getByRole("button", { name: "Pronto" }));
  expect(sent.some((s) => s.method === "DELETE")).toBe(false); // a finished sign-in is not given up
  within(section("Modelo")).getByText("Max · conectado neste servidor");
  within(section("Modelo")).getByText("Se o plano chegar ao limite");
});

test("leaving the sign-in gives it up, and only that one", async () => {
  render(<App {...makeDashboard()} />);
  await click(await screen.findByRole("button", { name: "Adicionar modelo" }));
  await click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Claude/ }));
  await screen.findByRole("link", { name: /Abrir a página/ });
  await click(screen.getByRole("button", { name: "Voltar" }));
  await screen.findByText("Com o que o seu Pockon vai pensar?");
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ path: "/api/ai/plans/claudecode?id=e1", method: "DELETE" }));
});

const open = async (kind: "Transcrição" | "Voz", button: string) => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  await click(within(section(kind)).getByRole("button", { name: button }));
  return screen.findByRole("dialog");
};

test("transcription is ready with no key, and another provider is picked in a list", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1, name: "IA" });
  within(section("Transcrição")).getByText("Leve (TinyASR)");
  within(section("Transcrição")).getByText("Necessária");
  within(section("Voz")).getByText("Opcional");
  await click(within(section("Transcrição")).getByRole("button", { name: "Trocar" }));
  const dialog = await screen.findByRole("dialog");
  await act(async () => void fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Quem transcreve" }), { key: "ArrowDown" }));
  expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Leve (TinyASR)", "Precisa (Parakeet)", "ElevenLabs", "Groq", "Servidor próprio"]);
  await act(async () => void fireEvent.keyDown(screen.getByRole("option", { name: "ElevenLabs" }), { key: "Enter" }));
  const field = dialog.querySelector<HTMLInputElement>("#ai-key")!;
  await act(async () => void fireEvent.change(field, { target: { value: "a-key" } }));
  await act(async () => void fireEvent.submit(field.closest("form")!));
  expect(sent).toEqual([{ path: "/api/ai/accounts/hear/elevenlabs", method: "PUT", body: { key: "a-key" } }]);
  await waitFor(() => expect(within(section("Transcrição")).getByText("chave terminada em wxyz")).toBeTruthy());
  expect(within(section("Voz")).queryByText("chave terminada em wxyz")).toBeNull(); // the voice is another account
  await waitFor(() => expect(within(section("Transcrição")).getByRole("combobox", { name: "Modelo" }).textContent).toBe("scribe_v3"));
});

test("a server of one's own is told its address, key and which model transcribes", async () => {
  const dialog = await open("Transcrição", "Trocar");
  await pickProvider(dialog, "Servidor próprio", "Quem transcreve");
  await act(async () => void fireEvent.change(within(dialog).getByLabelText("Endereço"), { target: { value: "https://ia.example.com/v1" } }));
  await act(async () => void fireEvent.change(within(dialog).getByLabelText("Modelo de transcrição"), { target: { value: "large-v3" } }));
  await act(async () => void fireEvent.submit(dialog.querySelector("form")!));
  expect(sent).toEqual([{ path: "/api/ai/accounts/hear/custom", method: "PUT", body: { key: "", baseUrl: "https://ia.example.com/v1", model: "large-v3" } }]);
});

test("Parakeet comes with one tap, shows how far it got, and can be given up", async () => {
  const dialog = await open("Transcrição", "Trocar");
  await pickProvider(dialog, "Precisa (Parakeet)", "Quem transcreve");
  await click(within(dialog).getByRole("button", { name: "Baixar e usar (672 MB)" }));
  expect(sent).toEqual([{ path: "/api/ai/local/parakeet", method: "POST", body: null }]);
  await within(dialog).findByText("Baixando: 120 de 672 MB");
  await click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(sent[1]).toEqual({ path: "/api/ai/local/parakeet", method: "DELETE", body: null });
  await within(dialog).findByRole("button", { name: "Baixar e usar (672 MB)" });
});

test("the voice may use the key of the transcription, and may be turned off", async () => {
  Object.assign(state.accounts.hear[0]!, { set: true, hint: "wxyz" });
  state.hear = { provider: "elevenlabs", model: "scribe_v3" };
  const dialog = await open("Voz", "Adicionar voz");
  within(dialog).getByText("Usar a mesma chave da transcrição");
  await click(within(dialog).getByRole("button", { name: "Usar" }));
  expect(sent).toEqual([{ path: "/api/ai/accounts/speak/elevenlabs", method: "PUT", body: { from: "hear" } }]);
  await waitFor(() => expect(within(section("Voz")).getByText("chave terminada em wxyz")).toBeTruthy());
  await click(within(section("Voz")).getByRole("button", { name: "Trocar" }));
  const again = await screen.findByRole("dialog");
  await pickProvider(again, "Ninguém: só texto", "Quem lê");
  await click(within(again).getByRole("button", { name: "Desligar a voz" }));
  expect(sent[1]).toEqual({ path: "/api/ai", method: "PATCH", body: { speak: null } });
});

const VOICES = [{ id: "Daniel", name: "Daniel", gender: "male" }, { id: "Larissa", name: "Larissa", gender: "female", near: true }];
async function brought(voices: object[], voiceGone: number | null = 34) {
  Object.assign(state.included, { parts: ["hear", "speak", "search"], voiceGone });
  Object.assign(state, { hear: { provider: "one", model: "m" }, speak: { provider: "one", model: "m", voice: "Daniel" } });
  const answer = server.answer;
  server.answer = (path) => (path === "/api/ai/voices/one" ? { voices } : answer(path));
  render(<App {...makeDashboard()} />);
  return screen.findByRole("region", { name: "Já incluído" });
}

test("what the server brings asks for no key, and the voice is picked among those of whoever speaks there", async () => {
  const box = await brought(VOICES);
  for (const name of ["Transcrição", "Voz", "Busca"]) expect(screen.queryByRole("region", { name })).toBeNull();
  section("Decisão"); // not brought: still theirs to add
  await click(await within(box).findByRole("button", { name: "Voz: Daniel. Trocar" }));
  within(box).getByPlaceholderText("Procurar entre 2 vozes");
  expect(within(box).getAllByRole("option").map((o) => o.textContent)).toEqual(["LarissaFeminina", "DanielMasculina"]); // those from here first
  await act(async () => void fireEvent.change(within(box).getByPlaceholderText("Procurar entre 2 vozes"), { target: { value: "masculina" } }));
  await click(within(box).getByRole("option", { name: /Daniel/ }));
  expect(sent).toEqual([{ path: "/api/ai", method: "PATCH", body: { speak: { voice: "Daniel" } } }]);
});

test("a voice is heard before it is picked, and hearing it picks nothing", async () => {
  const box = await brought(VOICES);
  await click(await within(box).findByRole("button", { name: "Voz: Daniel. Trocar" }));
  await click(within(box).getByRole("button", { name: "Ouvir Larissa" }));
  expect(sent).toEqual([{ path: "/api/ai/voices/try", method: "POST", body: { voice: "Larissa" } }]);
});

test("one that tells no voices has its name typed, and no limit shows no month", async () => {
  const box = await brought([], null);
  expect(within(box).queryByText("Voz usada neste mês")).toBeNull();
  await click(await within(box).findByRole("button", { name: "Voz: Daniel. Trocar" }));
  const field = await within(box).findByRole("textbox", { name: "Voz" });
  await act(async () => void fireEvent.change(field, { target: { value: "alloy" } }));
  await act(async () => void fireEvent.blur(field));
  expect(sent.at(-1)!.body).toEqual({ speak: { voice: "alloy" } });
});

test("the month's voice says when it is over and that the answers still come", async () => {
  const box = await brought(VOICES, 100);
  expect(within(box).getByRole("meter").getAttribute("aria-valuenow")).toBe("100");
  within(box).getByText(/A voz deste mês acabou\. As respostas continuam na tela do gadget, e a voz volta em 1º de [a-zç]+\./);
});
