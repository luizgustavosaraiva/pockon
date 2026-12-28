// The QR code on a gadget's screen opens /g/<code>: the person sees which gadget it is, and links it with a tap.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { ANSWERS, server } from "./setup";

const sent: { path: string; body: any }[] = [];
const asked = globalThis.fetch;
let codes: string[];
beforeEach(() => {
  sent.length = 0;
  codes = ["820629"];
  server.answer = (path) => ANSWERS[path];
  globalThis.fetch = (async (to: string, init?: RequestInit) => {
    if (init?.method !== "POST" || !String(to).startsWith("/api/devices")) return asked(to, init);
    const body = JSON.parse(String(init.body));
    sent.push({ path: String(to), body });
    if (!codes.includes(body.code)) return Response.json({ error: "Esse código não vale.", code: "WRONG_CODE" }, { status: 404 });
    return Response.json(String(to).endsWith("/look") ? { board: "Waveshare ESP32-S3-Touch-LCD-1.54" } : { device: {} });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  globalThis.fetch = asked;
});
const open = async (path: string) => {
  window.history.replaceState(null, "", path);
  await act(async () => void render(<App {...makeDashboard()} />));
};
const tap = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

test("the link shows the gadget and its code, and only the tap links it", async () => {
  await open("/g/820629");
  await screen.findByRole("heading", { name: "Ligar este gadget à sua conta?" });
  expect(document.body.textContent).toContain("ESP32-S3-Touch-LCD-1.54");
  expect(document.body.textContent).toContain("820 629");
  expect(sent.map((s) => s.path)).toEqual(["/api/devices/pair/look"]);
  fireEvent.change(screen.getByLabelText("Nome (opcional)"), { target: { value: " Mesa " } });
  await tap("Ligar à minha conta");
  await screen.findByRole("heading", { name: "Gadget ligado" });
  expect(sent[1]).toEqual({ path: "/api/devices/pair", body: { code: "820629", name: "Mesa" } });
  await tap("Escolher a IA"); // no AI yet
  expect(window.location.pathname).toBe("/ia");
});

test("with an AI in place nothing is missing", async () => {
  server.answer = (path) => (path === "/api/ai" ? { ...(ANSWERS[path] as object), ready: true } : ANSWERS[path]);
  await open("/g/820629");
  await screen.findByRole("heading", { name: "Ligar este gadget à sua conta?" });
  await tap("Ligar à minha conta");
  await screen.findByRole("heading", { name: "Gadget ligado" });
  expect(screen.queryByRole("button", { name: "Escolher a IA" })).toBeNull();
});

test("a code that ran out asks for the new one", async () => {
  codes = ["111222"];
  await open("/g/820629");
  await screen.findByRole("heading", { name: "Este código venceu" });
  fireEvent.change(screen.getByLabelText("Código"), { target: { value: "111222" } });
  await tap("Continuar");
  await screen.findByRole("heading", { name: "Ligar este gadget à sua conta?" });
  expect(document.body.textContent).toContain("111 222");
});

test("Não é meu leaves without linking", async () => {
  await open("/g/820629");
  await screen.findByRole("heading", { name: "Ligar este gadget à sua conta?" });
  await tap("Não é meu");
  expect(window.location.pathname).toBe("/");
  expect(sent).toHaveLength(1);
});

test("who is not in signs in first, at the same address", async () => {
  server.answer = (path) => (path === "/api/auth/get-session" ? null : ANSWERS[path]);
  await open("/g/820629");
  await screen.findByRole("button", { name: "Entrar" });
  expect(window.location.pathname).toBe("/g/820629");
  expect(sent).toHaveLength(0);
});
