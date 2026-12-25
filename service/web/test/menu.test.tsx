// Every item of the menu opens its screen, from any other one, and nothing empties the page.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

let broken: { path: string; answer: () => unknown } | null = null;
const errors: string[] = [];
const said = console.error;

beforeEach(() => {
  broken = null;
  errors.length = 0;
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  server.answer = (path) => {
    if (!(path in ANSWERS)) throw new Error(`the test has no answer for ${path}`);
    return path === broken?.path ? broken.answer() : ANSWERS[path];
  };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  console.error = said;
});

const MENU = { Dispositivos: "/", Plugins: "/plugins", Agentes: "/agentes", "Gravações": "/gravacoes", IA: "/ia", MCP: "/desenvolvedor/mcp", API: "/desenvolvedor/api", Registros: "/desenvolvedor/registros" };
const link = (name: string) => document.querySelector<HTMLAnchorElement>(`a[href="${MENU[name as keyof typeof MENU]}"]`)!;
const open = async (name: string) => {
  await act(async () => void fireEvent.click(link(name)));
  await waitFor(() => expect(link(name).getAttribute("aria-current")).toBe("page"));
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

test("every item opens its screen, from every other one", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1 });
  const names = Object.keys(MENU);
  for (const from of names)
    for (const to of names) {
      await open(from);
      await open(to);
      await settle();
      expect(document.querySelector("h1")).not.toBeNull();
      expect(document.title).toBe(`${to} · Pockon`);
    }
  expect(errors.filter((e) => /hook|error occurred/i.test(e))).toEqual([]);
});

test("back and forward in the browser change the screen too", async () => {
  render(<App {...makeDashboard()} />);
  await screen.findByRole("heading", { level: 1 });
  await open("IA");
  await act(async () => {
    window.history.replaceState(null, "", "/plugins");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await settle();
  expect(document.title).toBe("Plugins · Pockon");
  expect(document.querySelector("h1")).not.toBeNull();
});

// Two ways to fail: the service refuses, and an answer that breaks the screen itself.
for (const [name, path, answer] of [
  ["Registros", "/api/calls", () => Response.json({ error: "Deu ruim." }, { status: 500 })],
  ["Plugins", "/api/plugins", () => ({ packages: 7, gadgets: [] })],
] as const)
  test(`${name} fails: it says so in its place, the menu still works, and it comes back`, async () => {
    broken = { path, answer };
    render(<App {...makeDashboard()} />);
    await screen.findByRole("heading", { level: 1 });
    await open(name);
    await screen.findByText("Esta tela falhou", {}, { timeout: 3000 });
    await open("IA");
    await settle();
    expect(document.title).toBe("IA · Pockon");
    expect(screen.queryByText("Esta tela falhou")).toBeNull();
    await open(name);
    const again = await screen.findByText("Tentar de novo", {}, { timeout: 3000 });
    broken = null;
    await act(async () => void fireEvent.click(again));
    await waitFor(() => expect(screen.queryByText("Esta tela falhou")).toBeNull());
    expect(document.querySelector("h1")).not.toBeNull();
  });
