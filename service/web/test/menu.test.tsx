// Every item of the menu opens its screen, from any other one, and nothing empties the page.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../src/app";
import { server } from "./setup";

const user = { id: "u1", name: "Dona", email: "dona@example.com", emailVerified: true, createdAt: "2026-12-21T10:00:00Z", updatedAt: "2026-12-21T10:00:00Z" };
const ANSWERS: Record<string, unknown> = {
  "/api/auth/get-session": { user, session: { id: "s1", userId: "u1", token: "t", expiresAt: "2030-01-01T00:00:00Z", createdAt: "2026-12-21T10:00:00Z", updatedAt: "2026-12-21T10:00:00Z" } },
  "/api/state": { hasOwner: true, needsSetupCode: false },
  "/api/devices": { devices: [] },
  "/api/plugins": { packages: [], gadgets: [] },
  "/api/connections": { connections: [], gadgets: [] },
  "/api/voice": { providers: [], ready: false, hear: null, think: null, speak: null },
  "/api/keys": { keys: [] },
  "/api/calls": { calls: [], more: false, today: { calls: 0, failed: 0 } },
};
let broken: string | null = null;
const errors: string[] = [];
const said = console.error;

beforeEach(() => {
  broken = null;
  errors.length = 0;
  console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
  server.answer = (path) => {
    if (!(path in ANSWERS)) throw new Error(`the test has no answer for ${path}`);
    return path === broken ? { packages: 7, devices: 7, calls: 7, keys: 7, connections: 7 } : ANSWERS[path];
  };
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  console.error = said;
});

const MENU = { Dispositivos: "/", Plugins: "/plugins", Agentes: "/agentes", Voz: "/voz", MCP: "/desenvolvedor/mcp", API: "/desenvolvedor/api", Registros: "/desenvolvedor/registros" };
const link = (name: string) => document.querySelector<HTMLAnchorElement>(`a[href="${MENU[name as keyof typeof MENU]}"]`)!;
const open = async (name: string) => {
  await act(async () => void fireEvent.click(link(name)));
  await waitFor(() => expect(link(name).getAttribute("aria-current")).toBe("page"));
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

test("every item opens its screen, from every other one", async () => {
  render(<App />);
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
  render(<App />);
  await screen.findByRole("heading", { level: 1 });
  await open("Voz");
  await act(async () => {
    window.history.replaceState(null, "", "/plugins");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await settle();
  expect(document.title).toBe("Plugins · Pockon");
  expect(document.querySelector("h1")).not.toBeNull();
});

test("a screen that fails says so, and the menu still opens the others", async () => {
  render(<App />);
  await screen.findByRole("heading", { level: 1 });
  broken = "/api/calls";
  await open("Registros");
  await screen.findByText("Esta tela falhou");
  await open("Voz");
  await settle();
  expect(document.title).toBe("Voz · Pockon");
  expect(screen.queryByText("Esta tela falhou")).toBeNull();
  broken = null;
  await open("Registros");
  await settle();
  expect(screen.queryByText("Esta tela falhou")).toBeNull();
});
