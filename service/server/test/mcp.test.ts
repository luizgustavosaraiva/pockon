// The MCP server with the official client, over the service's real routes.
import { beforeAll, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { OPEN_ASKS_MAX, PER_MINUTE } from "../src/messages";
import { call, ORIGIN, ownerCookie } from "./helpers";

let cookie = "";
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
});

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", battery: 80, ...extra } });

async function gadget(name: string) {
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status(reg.token, { wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code, name } })).status).toBe(200);
  await status(reg.token);
  return reg as { id: string; token: string };
}

async function agent(name: string, scopes?: string[]) {
  const { key } = await (await call("/api/keys", { cookie, body: { name, ...(scopes ? { scopes } : {}) } })).json();
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: async (url, init) => app.fetch(new Request(url, init)),
    }),
  );
  return client;
}

const use = async (c: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await c.callTool({ name, arguments: args });
  const text = (r.content as { text: string }[])[0]!.text;
  return { error: !!r.isError, text, data: r.structuredContent as Record<string, any> };
};

const waitAsk = async (token: string, title: string) => {
  for (let i = 0; i < 60; i++, await Bun.sleep(50)) {
    const m = (await (await status(token)).json()).messages.find((m: { title: string }) => m.title === title);
    if (m) return m as { id: string; from: string; options: string[] };
  }
  throw new Error(`${title} never reached the gadget`);
};

describe("MCP", () => {
  test("without a valid key, or from another site's page, nothing answers", async () => {
    const post = (headers: Record<string, string>) =>
      app.fetch(new Request(`${ORIGIN}/mcp`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }));
    expect((await post({})).status).toBe(401);
    expect((await post({ authorization: "Bearer pk_wrong" })).status).toBe(401);
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
  });

  test("a notice shows on the gadget with the key's name", async () => {
    const g = await gadget("Mesa MCP");
    const c = await agent("Claude Code");
    expect((await use(c, "pockon_gadgets")).data.gadgets.map((x: { name: string }) => x.name)).toContain("Mesa MCP");
    expect((await use(c, "pockon_notify", { title: "Testes “prontos” 🚀", gadget: "Mesa MCP" })).error).toBe(false);
    expect((await waitAsk(g.token, 'Testes "prontos"')).from).toBe("Claude Code");
    const wrong = await use(c, "pockon_notify", { title: "x", gadget: "nenhum" });
    expect(wrong.error).toBe(true);
    expect(wrong.text).toContain("nenhum");
  });

  test("an approval returns the option tapped; no answer is said not to be an approval", async () => {
    const g = await gadget("Bolso MCP");
    const c = await agent("Codex");
    const asking = use(c, "pockon_ask", { title: "Publicar?", text: "npm publish", gadget: g.id });
    const m = await waitAsk(g.token, "Publicar?");
    expect(m.options).toEqual(["Negar", "Aprovar"]);
    await status(g.token, { answers: [{ id: m.id, choice: 1 }] });
    expect((await asking).data).toMatchObject({ status: "answered", choice: "Aprovar" });

    const late = use(c, "pockon_ask", { title: "Tarde?", timeoutSec: 10, gadget: g.id });
    const r = await late;
    expect(r.data.status).toBe("timeout");
    expect(r.data.next).toContain("Not approved");
  }, 20000);

  test("a key that only informs has no approval tools, and the API refuses it too", async () => {
    const c = await agent("ERP", ["notify"]);
    const names = (await c.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(["pockon_gadgets", "pockon_notify"]);
    const { key } = await (await call("/api/keys", { cookie, body: { name: "ERP 2", scopes: ["notify"] } })).json();
    const r = await call("/api/v1/ask", { token: key, body: { title: "Pode?", wait: false } });
    expect(r.status).toBe(403);
  });

  test("a key cannot flood the gadget", async () => {
    await gadget("Cheio");
    const make = async (name: string) => (await (await call("/api/keys", { cookie, body: { name } })).json()).key as string;
    const a = await make("Laço");
    for (let i = 0; i < OPEN_ASKS_MAX; i++)
      expect((await call("/api/v1/ask", { token: a, body: { title: `P${i}`, wait: false } })).status).toBe(200);
    expect((await call("/api/v1/ask", { token: a, body: { title: "mais uma", wait: false } })).status).toBe(429);
    const b = await make("Laço 2");
    for (let i = 0; i < PER_MINUTE; i++)
      expect((await call("/api/v1/notify", { token: b, body: { title: `N${i}` } })).status).toBe(201);
    expect((await call("/api/v1/notify", { token: b, body: { title: "mais um" } })).status).toBe(429);
    expect((await call("/api/v1/notify", { token: await make("Outra"), body: { title: "livre" } })).status).toBe(201);
  });
});
