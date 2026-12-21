import { beforeAll, describe, expect, test } from "bun:test";
import { migrateDb } from "../src/db";
import { forGadget } from "../src/messages";
import { call, ownerCookie } from "./helpers";

let cookie = "";
let key = "";

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  const made = await call("/api/keys", { cookie, body: { name: "Claude Code" } });
  expect(made.status).toBe(201);
  key = (await made.json()).key;
});

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", battery: 80, ...extra } });

async function pairedGadget(name: string) {
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status(reg.token, { wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code, name } })).status).toBe(200);
  await status(reg.token); // online
  return reg as { id: string; token: string };
}

const api = (path: string, body?: unknown, method?: string) => call(`/api/v1${path}`, { token: key, body, method });

describe("API keys", () => {
  test("a request without a key, or with a wrong one, is refused with how to fix it", async () => {
    const none = await call("/api/v1/gadgets");
    expect(none.status).toBe(401);
    expect((await none.json()).error).toContain("Integrações");
    expect((await call("/api/v1/gadgets", { token: "pk_wrong" })).status).toBe(401);
  });

  test("the dashboard lists keys without the key itself, and deleting one stops it", async () => {
    const made = await (await call("/api/keys", { cookie, body: { name: "ERP" } })).json();
    const list = (await (await call("/api/keys", { cookie })).json()).keys;
    const row = list.find((k: { id: string }) => k.id === made.id);
    expect(row.prefix).toBe(made.key.slice(0, 10));
    expect(JSON.stringify(list)).not.toContain(made.key);
    expect((await call("/api/v1/gadgets", { token: made.key })).status).toBe(200);
    expect((await call(`/api/keys/${made.id}`, { cookie, method: "DELETE" })).status).toBe(200);
    expect((await call("/api/v1/gadgets", { token: made.key })).status).toBe(401);
  });
});

describe("notices and approvals", () => {
  test("a notice reaches a waiting gadget at once, and leaves once seen", async () => {
    const g = await pairedGadget("Mesa");
    const t = Date.now();
    const waiting = status(g.token, { wait: 10, have: [] });
    await Bun.sleep(150);
    const sent = await api("/notify", { gadget: g.id, title: "Testes terminaram", text: "142 passaram." });
    expect(sent.status).toBe(201);
    const { messages } = await (await waiting).json();
    expect(Date.now() - t).toBeLessThan(3000);
    expect(messages).toEqual([
      { id: expect.any(String), kind: "notice", from: "Claude Code", title: "Testes terminaram", text: "142 passaram." },
    ]);
    // Holding it, nothing new: the request waits.
    const t2 = Date.now();
    await status(g.token, { wait: 1, have: [messages[0].id] });
    expect(Date.now() - t2).toBeGreaterThanOrEqual(900);
    const after = await (await status(g.token, { have: [messages[0].id], seen: [messages[0].id] })).json();
    expect(after.messages).toEqual([]);
  });

  test("an approval waits for the tap and returns the option chosen", async () => {
    const g = await pairedGadget("Bolso");
    const asking = api("/ask", { gadget: "bolso", title: "Rodar npm publish?", options: ["Negar", "Aprovar"] });
    let got: { id: string; options: string[] } | undefined;
    for (let i = 0; i < 40 && !got; i++, await Bun.sleep(50))
      got = (await (await status(g.token)).json()).messages.find((m: { kind: string }) => m.kind === "ask");
    expect(got!.options).toEqual(["Negar", "Aprovar"]);
    await status(g.token, { have: [got!.id], answers: [{ id: got!.id, choice: 1 }] });
    const result = await (await asking).json();
    expect(result).toMatchObject({ status: "answered", choice: "Aprovar", index: 1, gadget: { id: g.id, name: "Bolso" } });
    expect((await (await api(`/ask/${result.id}`)).json()).status).toBe("answered");
  });

  test("without an answer the approval times out and leaves the gadget", async () => {
    const g = await pairedGadget("Cozinha");
    const r = await (await api("/ask", { gadget: g.id, title: "Liberar?", timeoutSec: 10, wait: false })).json();
    expect(r.status).toBe("pending");
    const { messages } = await (await status(g.token)).json();
    expect(messages.length).toBe(1);
    const late = await (await api(`/ask/${r.id}?wait=12`)).json();
    expect(late.status).toBe("timeout");
    expect((await (await status(g.token)).json()).messages).toEqual([]);
  }, 20000);

  test("the first answer closes the approval on the other gadgets; a cancel closes it everywhere", async () => {
    const a = await pairedGadget("A");
    const b = await pairedGadget("B");
    const r = await (await api("/ask", { title: "Os dois?", wait: false })).json();
    const ma = (await (await status(a.token)).json()).messages.find((m: { title: string }) => m.title === "Os dois?");
    const mb = (await (await status(b.token)).json()).messages.find((m: { title: string }) => m.title === "Os dois?");
    expect(ma && mb).toBeTruthy();
    const waitingB = status(b.token, { wait: 10, have: [mb.id] });
    await Bun.sleep(100);
    await status(a.token, { answers: [{ id: ma.id, choice: 0 }] });
    expect((await (await waitingB).json()).messages.find((m: { id: string }) => m.id === mb.id)).toBeUndefined();
    expect((await (await api(`/ask/${r.id}`)).json()).choice).toBe("Negar");

    const r2 = await (await api("/ask", { title: "Cancelar?", wait: false })).json();
    expect((await (await api(`/ask/${r2.id}`, undefined, "DELETE")).json()).cancelled).toBe(true);
    expect((await (await api(`/ask/${r2.id}`)).json()).status).toBe("cancelled");
  });

  test("bad requests say what is wrong", async () => {
    const r = await api("/ask", { title: "x", options: ["um", "dois", "três"] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("options");
    expect((await api("/notify", { title: "x", gadget: "nenhum" })).status).toBe(404);
  });
});

test("text is brought to what the gadget's fonts draw", () => {
  expect(forGadget("“Olá” — pedido do Muñoz 🚀 ok")).toBe('"Olá" – pedido do Munoz ok');
});
