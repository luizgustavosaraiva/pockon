// Webhooks: made, waiting, its fields picked, saved and tested.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { fill, pieces, uses, without } from "../src/lib/fields";
import { ANSWERS, server } from "./setup";

const at = "2026-12-29T13:42:00Z";
const base = { id: "w1", name: "Erros do site", gadgets: null, ready: false, lastAt: null, noticeAt: null, url: "https://pockon.example/w/abc", title: null, body: "", only: null, fields: [] };
const fields = [{ path: "error.title", value: "Payment refused" }, { path: "error.level", value: "critical" }, { path: "error.count", value: "128" }];
const sent: { path: string; method: string; body: unknown }[] = [];
const asked = globalThis.fetch;
let full: Record<string, unknown>;

beforeEach(() => {
  sent.length = 0;
  full = { ...base };
  server.answer = (path) => (path === "/api/webhooks" ? { webhooks: [base, { ...base, id: "w2", name: "Loja", ready: true, lastAt: at, noticeAt: at }] } : path === "/api/webhooks/w1" ? full : ANSWERS[path]);
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") return asked(to, init);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    sent.push({ path: String(to), method: init.method, body });
    if (String(to).endsWith("/sample")) full = { ...base, lastAt: at, fields };
    if (init.method === "PATCH") full = { ...full, ...body, ready: true };
    return Response.json(full);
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

test("a text with fields inside", () => {
  expect(pieces("Foram {{a.b}} vezes")).toEqual(["Foram ", { path: "a.b" }, " vezes"]);
  expect(uses("{{a.b}}", "a")).toBe(false);
  expect(without("Foram {{a}} vezes {{b}}", "a")).toBe("Foram vezes {{b}}");
  expect(fill("{{a}} {{none}} fim", [{ path: "a", value: "{{b}}" }], 60)).toBe("{{b}} fim");
});

test("the list says how each one is, and a new one opens on its page", async () => {
  await open("/desenvolvedor/api/webhooks", "API");
  expect(await screen.findByText(/esperando o primeiro envio/)).toBeTruthy();
  expect(screen.getByText(/último aviso/)).toBeTruthy();
  await press("Novo webhook");
  await act(async () => void fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: "Erros do site" } }));
  await press("Criar webhook");
  await screen.findByRole("heading", { name: "Erros do site" });
  expect(sent[0]).toEqual({ path: "/api/webhooks", method: "POST", body: { name: "Erros do site", gadgets: null } });
  expect(window.location.pathname).toBe("/desenvolvedor/api/webhooks/w1");
});

test("the example comes, its fields go on the notice, and it is saved and tested", async () => {
  await open("/desenvolvedor/api/webhooks/w1", "Erros do site");
  await screen.findByText("Esperando o primeiro envio");
  await press("Usar um exemplo");
  await press(/error\.title/);
  await press(/error\.count/);
  const preview = screen.getByTestId("preview");
  expect(preview.textContent).toBe("Erros do sitePayment refused128");
  // Tapped again, it leaves.
  await press(/error\.count/);
  expect(preview.textContent).toBe("Erros do sitePayment refused");
  await press(/error\.count/);
  await click(screen.getByRole("switch"));
  await act(async () => void fireEvent.change(screen.getByLabelText("Valor que faz avisar"), { target: { value: "critical" } }));
  await press("Testar no gadget");
  await press("Salvar");
  await waitFor(() =>
    expect(sent.slice(1)).toEqual([
      { path: "/api/webhooks/w1/test", method: "POST", body: { title: "{{error.title}}", body: "{{error.count}}" } },
      { path: "/api/webhooks/w1", method: "PATCH", body: { title: "{{error.title}}", body: "{{error.count}}", only: { path: "error.title", value: "critical" }, gadgets: null } },
    ]),
  );
  await waitFor(() => expect((screen.getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled).toBe(true));
});
