// Changing screens never shows an empty one: not when going back, and not the first time either, however slow the service.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const asked: string[] = [];
let answers = ANSWERS;

beforeEach(() => {
  asked.length = 0;
  answers = { ...ANSWERS };
  server.wait = 0;
  server.answer = (path) => {
    asked.push(path);
    if (!(path in answers)) throw new Error(`the test has no answer for ${path}`);
    return answers[path];
  };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  server.wait = 0;
});

const SCREENS = ["/", "/plugins", "/agentes", "/gravacoes", "/ia", "/desenvolvedor/mcp", "/desenvolvedor/api", "/desenvolvedor/registros"];
const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const click = (path: string) => act(async () => void fireEvent.click(document.querySelector<HTMLAnchorElement>(`a[href="${path}"]`)!));
const page = () => document.querySelector("main main")?.textContent ?? "";

/** Everything the page showed while `what` ran, each different picture once. */
async function seen(what: () => Promise<void>) {
  const all = new Set<string>();
  const watch = new MutationObserver(() => all.add(page()));
  watch.observe(document.body, { subtree: true, childList: true, characterData: true });
  await what();
  watch.disconnect();
  all.add(page());
  return [...all];
}

for (const path of SCREENS)
  test(`${path}: whole on the first visit and on every other`, async () => {
    const from = path === "/agentes" ? "/ia" : "/agentes";
    window.history.replaceState(null, "", from);
    server.wait = 15;
    render(<App {...makeDashboard()} />);
    await screen.findByRole("heading", { level: 1 });
    const before = page();

    const first = await seen(async () => {
      await click(path); // while the service is still answering
      await waitFor(() => expect(window.location.pathname).toBe(path));
      await settle(60);
    });
    const whole = page();
    expect(whole).not.toBe(before);
    expect(first.filter((p) => p !== before)).toEqual([whole]);

    await click(from);
    await settle();
    asked.length = 0;
    const back = await seen(async () => {
      await click(path);
      await settle();
    });
    expect(back.filter((p) => p !== before)).toEqual([whole]);
    expect(asked).toEqual([]); // read seconds ago: nobody is asked again
  });

test("the other screens' data comes as soon as the person is in, once each", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1 });
  await settle();
  for (const path of ["/api/devices", "/api/plugins", "/api/connections", "/api/ai", "/api/keys", "/api/calls", "/api/recordings"])
    expect(asked.filter((a) => a === path)).toEqual([path]);
});

test("who is not in gets the login, and nothing of the account is asked for", async () => {
  answers["/api/auth/get-session"] = null;
  window.history.replaceState(null, "", "/ia");
  render(<App {...makeDashboard()} />);
  await screen.findByLabelText("Senha");
  await settle();
  expect(asked.filter((a) => !["/api/auth/get-session", "/api/state"].includes(a))).toEqual([]);

  answers["/api/auth/sign-in/email"] = { user: {}, token: "t" };
  answers["/api/auth/get-session"] = ANSWERS["/api/auth/get-session"];
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "dona@example.com" } });
  fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "uma-senha-longa" } });
  await act(async () => void fireEvent.submit(document.querySelector("form")!));
  await screen.findByRole("heading", { level: 1 });
  expect(document.title).toBe("IA · Pockon"); // where they were going
});

test("an agent's request asks for the login even when someone is in", async () => {
  window.history.replaceState(null, "", "/entrar?sig=x");
  render(<App {...makeDashboard()} />);
  await screen.findByText(/Um agente quer se conectar/);
  expect(window.location.search).toBe("?sig=x");
});

test("after logging out nothing of the account stays in the page", async () => {
  const dashboard = makeDashboard();
  render(<App {...dashboard} />);
  await screen.findByRole("heading", { level: 1 });
  await settle();
  answers["/api/auth/sign-out"] = { success: true };
  fireEvent.pointerDown(screen.getByLabelText("Sua conta"), { button: 0, ctrlKey: false });
  answers["/api/auth/get-session"] = null;
  await act(async () => void fireEvent.click(await screen.findByText("Sair")));
  await screen.findByLabelText("Senha");
  await settle();
  expect(dashboard.client.getQueryCache().getAll().map((q) => q.queryKey[0])).toEqual(["session"]);
});

test("a service that does not answer says so, and trying again works", async () => {
  answers["/api/auth/get-session"] = null;
  answers["/api/state"] = Response.json({ error: "fora do ar" }, { status: 503 });
  render(<App {...makeDashboard()} />);
  const again = await screen.findByText("Tentar de novo", {}, { timeout: 3000 });
  answers = { ...ANSWERS };
  await act(async () => void fireEvent.click(again));
  await screen.findByRole("heading", { level: 1 });
});
