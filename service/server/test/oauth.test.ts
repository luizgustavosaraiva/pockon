// The browser login of the MCP server, with the official client: it finds the login by itself, the test plays the
// browser and the person.
import { beforeAll, describe, expect, test } from "bun:test";
import { Client, type OAuthClientProvider, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { app } from "../src/app";
import { db, migrateDb } from "../src/db";
import { oauthClient } from "../src/db/oauth";
import { agentName } from "../src/oauth";
import { call, cookieOf, ORIGIN, OWNER, ownerCookie } from "./helpers";

let cookie = "";
let gadget: { id: string; token: string };
beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  gadget = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status({ wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code, name: "OAuth" } })).status).toBe(200);
});

const status = (extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token: gadget.token, body: { version: "0.1.0", battery: 80, ...extra } });
const web = async (url: string | URL | Request, init?: RequestInit) => app.fetch(new Request(url, init));

class Agent implements OAuthClientProvider {
  redirectUrl = "http://localhost:43110/callback";
  info?: any;
  saved?: any;
  verifier = "";
  asked?: URL;
  constructor(public name: string) {}
  get clientMetadata() {
    return {
      client_name: this.name,
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  clientInformation() { return this.info; }
  saveClientInformation(i: unknown) { this.info = i; }
  tokens() { return this.saved; }
  saveTokens(t: unknown) { this.saved = t; }
  redirectToAuthorization(u: URL) { this.asked = u; }
  saveCodeVerifier(v: string) { this.verifier = v; }
  codeVerifier() { return this.verifier; }
  transport = () => new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), { authProvider: this, fetch: web });
  async connect() {
    const c = new Client({ name: "test", version: "1.0.0" });
    await c.connect(this.transport());
    return c;
  }
}

// Opens the address the agent asked for, as the browser does, and returns where it lands.
async function open(agent: Agent, withCookie = cookie) {
  const res = await app.fetch(new Request(agent.asked!, { headers: withCookie ? { cookie: withCookie } : {} }));
  expect(res.status).toBe(302);
  return new URL(res.headers.get("location")!, ORIGIN);
}

async function ask(agent: Agent) {
  await expect(agent.connect()).rejects.toBeInstanceOf(UnauthorizedError);
  expect(agent.asked).toBeDefined();
}

const decide = (page: URL, accept: boolean, scope?: string) =>
  call("/api/auth/oauth2/consent", { cookie, body: { accept, ...(scope ? { scope } : {}), oauth_query: page.search.slice(1) } });

const pick = (page: URL, gadgets: unknown) =>
  call(`/api/connections/request${page.search}`, { cookie, method: "PUT", body: { gadgets } });

async function allow(agent: Agent, scope?: string, gadgets: string[] | null = null) {
  await ask(agent);
  const page = await open(agent);
  expect(page.pathname).toBe("/permitir");
  expect((await pick(page, gadgets)).status).toBe(200);
  const res = await decide(page, true, scope);
  expect(res.status).toBe(200);
  const back = new URL((await res.json()).url);
  expect(back.origin).toBe("http://localhost:43110");
  await agent.transport().finishAuth(back.searchParams);
  return agent.connect();
}

const connections = async () =>
  (await (await call("/api/connections", { cookie })).json()).connections as { id: string; name: string; scopes: string[]; lastUsedAt: string | null }[];
const drop = async (name: string) => {
  const c = (await connections()).find((c) => c.name === name)!;
  expect((await call(`/api/connections/${c.id}`, { cookie, method: "DELETE" })).status).toBe(200);
};

describe("agent login through the browser", () => {
  test("an agent finds the login from the refusal", async () => {
    const res = await web(`${ORIGIN}/mcp`, { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    const meta = res.headers.get("www-authenticate")!.match(/resource_metadata="([^"]+)"/)![1]!;
    const resource = await (await web(meta)).json();
    expect(resource).toMatchObject({ resource: `${ORIGIN}/mcp`, scopes_supported: ["notify", "ask"] });
    const issuer = new URL(resource.authorization_servers[0]);
    const server = await web(`${ORIGIN}/.well-known/oauth-authorization-server${issuer.pathname}`);
    expect(server.headers.get("access-control-allow-origin")).toBe("*");
    expect(await server.json()).toMatchObject({ registration_endpoint: `${ORIGIN}/api/auth/oauth2/register`, code_challenge_methods_supported: ["S256"] });
    expect((await web(`${ORIGIN}/.well-known/nothing`)).status).toBe(404);
  });

  test("allowed once, the agent reaches the gadget under its own name", async () => {
    const agent = new Agent("Claude Code (pockon)");
    const client = await allow(agent);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("pockon_ask");
    const r = await client.callTool({ name: "pockon_notify", arguments: { title: "Pelo navegador" } });
    expect(r.isError).toBeFalsy();
    const { messages } = await (await status()).json();
    expect(messages.find((m: { title: string }) => m.title === "Pelo navegador").from).toBe("Claude Code");
    const [c] = await connections();
    expect(c).toMatchObject({ name: "Claude Code", scopes: ["notify", "ask"] });
    expect(c!.lastUsedAt).not.toBeNull();

    // The token renews by itself, and still does after the dashboard's own login ends.
    const first = agent.saved;
    expect(first.refresh_token).toBeString();
    const other = cookieOf(await call("/api/auth/sign-in/email", { body: { email: OWNER.email, password: OWNER.password } }));
    await call("/api/auth/sign-out", { cookie, body: {} });
    cookie = other;
    agent.saved = { ...first, access_token: "gone" };
    await (await agent.connect()).listTools();
    expect(agent.saved.access_token).not.toBe("gone");

    // Disconnected in the dashboard: neither the token nor its renewal works.
    const { access_token, refresh_token } = agent.saved;
    await drop("Claude Code");
    const call1 = await web(`${ORIGIN}/mcp`, { method: "POST", headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" }, body: "{}" });
    expect(call1.status).toBe(401);
    const renew = await web(`${ORIGIN}/api/auth/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token, client_id: agent.info.client_id }),
    });
    expect(renew.status).toBeGreaterThanOrEqual(400);
    expect(await connections()).toHaveLength(0);
  });

  test("the consent screen says who asks and where the answer goes", async () => {
    const agent = new Agent("Codex");
    await ask(agent);
    const page = await open(agent);
    const shown = await call(`/api/connections/request${page.search}`, { cookie });
    expect(await shown.json()).toMatchObject({ name: "Codex", local: true, destination: "localhost:43110" });
    expect((await call(`/api/connections/request${page.search}`)).status).toBe(401);
    const changed = new URLSearchParams(page.search);
    changed.set("redirect_uri", "https://evil.example/");
    expect((await call(`/api/connections/request?${changed}`, { cookie })).status).toBe(400);
  });

  test("denied: the agent hears it and gets nothing", async () => {
    const agent = new Agent("Negado");
    await ask(agent);
    const res = await decide(await open(agent), false);
    const back = new URL((await res.json()).url);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("code")).toBeNull();
    expect((await connections()).some((c) => c.name === "Negado")).toBe(false);
  });

  test("allowed only to notify, it has no approvals", async () => {
    const client = await allow(new Agent("ERP"), "notify offline_access");
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(["pockon_gadgets", "pockon_notify"]);
    await drop("ERP");
  });

  describe("the gadgets each agent reaches", () => {
    let second: { id: string; token: string };
    const statusOf = async (g: { token: string }) =>
      (await (await call("/api/device/status", { token: g.token, body: { version: "0.1.0" } })).json()).messages as { title: string }[];
    const add = async (g: { token: string }, name: string) => {
      const { code } = await (await call("/api/device/status", { token: g.token, body: { version: "0.1.0", wantCode: true } })).json();
      expect((await call("/api/devices/pair", { cookie, body: { code, name } })).status).toBe(200);
    };
    // Only this file's gadgets: in one run the account keeps the ones that other files left on it.
    const listed = async (c: Client) =>
      ((await c.callTool({ name: "pockon_gadgets", arguments: {} })).structuredContent as { gadgets: { name: string }[] }).gadgets
        .map((g) => g.name).filter((name) => ["OAuth", "Segundo", "Voltou"].includes(name));
    const notify = (c: Client, args: Record<string, unknown>) => c.callTool({ name: "pockon_notify", arguments: args });
    const change = async (name: string, gadgets: unknown) => {
      const c = (await connections()).find((c) => c.name === name)!;
      return call(`/api/connections/${c.id}`, { cookie, method: "PATCH", body: { gadgets } });
    };
    beforeAll(async () => {
      second = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
      await add(second, "Segundo");
    });

    test("an agent sees and reaches only the ones picked", async () => {
      const c = await allow(new Agent("Um"), undefined, [second.id]);
      expect(await listed(c)).toEqual(["Segundo"]);
      expect((await notify(c, { title: "Só no segundo" })).isError).toBeFalsy();
      expect((await statusOf(second)).map((m) => m.title)).toContain("Só no segundo");
      expect((await statusOf(gadget)).map((m) => m.title)).not.toContain("Só no segundo");
      for (const other of ["OAuth", gadget.id]) {
        const r = await notify(c, { title: "Fora", gadget: other });
        expect(r.isError).toBe(true);
        expect(JSON.stringify(r.content)).toContain("liberado para este agente");
      }

      // Changed in the dashboard, it holds from the next request, on the same connection.
      expect((await change("Um", [gadget.id])).status).toBe(200);
      expect(await listed(c)).toEqual(["OAuth"]);
      expect((await change("Um", null)).status).toBe(200);
      expect(await listed(c)).toEqual(["OAuth", "Segundo"]);
      expect((await connections()).find((x) => x.name === "Um")).toMatchObject({ gadgets: null });
      await drop("Um");
    });

    test("nothing picked, another account's gadget or a consent without a pick give nothing", async () => {
      const agent = new Agent("Nada");
      await ask(agent);
      const page = await open(agent);
      for (const bad of [[], ["nao-existe"], undefined, "todos"]) expect((await pick(page, bad)).status).toBe(400);
      const stranger = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
      expect((await pick(page, [stranger.id])).status).toBe(400);
      expect((await call(`/api/connections/request${page.search}`, { method: "PUT", body: { gadgets: null } })).status).toBe(401);

      const res = await decide(page, true);
      await agent.transport().finishAuth(new URL((await res.json()).url).searchParams);
      const c = await agent.connect();
      expect(await listed(c)).toEqual([]);
      expect((await notify(c, { title: "Nenhum" })).isError).toBe(true);
      await drop("Nada");
    });

    test("a gadget taken off the account and added again must be picked again; \"all\" takes it in", async () => {
      const one = await allow(new Agent("Escolhido"), undefined, [second.id]);
      const all = await allow(new Agent("Todos"));
      const key = await (await call("/api/keys", { cookie, body: { name: "Chave", gadgets: [second.id] } })).json();
      expect(key.gadgets).toEqual([second.id]);
      const byKey = async () =>
        (await (await call("/api/v1/gadgets", { token: key.key })).json()).gadgets.map((g: { name: string }) => g.name);
      expect(await byKey()).toEqual(["Segundo"]);

      expect((await call(`/api/devices/${second.id}`, { cookie, method: "DELETE" })).status).toBe(200);
      await add(second, "Voltou");
      expect(await listed(one)).toEqual([]);
      expect(await byKey()).toEqual([]);
      expect((await call("/api/v1/notify", { token: key.key, body: { title: "x" } })).status).toBe(409);
      expect(await listed(all)).toEqual(["OAuth", "Voltou"]);

      expect((await call(`/api/keys/${key.id}`, { cookie, method: "PATCH", body: { gadgets: [gadget.id] } })).status).toBe(200);
      expect(await byKey()).toEqual(["OAuth"]);
      expect((await call(`/api/keys/${key.id}`, { cookie, method: "PATCH", body: { gadgets: [] } })).status).toBe(400);
      await drop("Escolhido");
      await drop("Todos");
    });
  });

  test("without a session the login comes first, and goes on to the consent", async () => {
    const agent = new Agent("Gemini CLI");
    await ask(agent);
    const page = await open(agent, "");
    expect(page.pathname).toBe("/entrar");
    const res = await call("/api/auth/sign-in/email", {
      body: { email: OWNER.email, password: OWNER.password, oauth_query: page.search.slice(1) },
    });
    expect(res.status).toBe(200);
    expect(new URL((await res.json()).url, ORIGIN).pathname).toBe("/permitir");
  });

  test("an answer cannot go to an address the agent did not register", async () => {
    const agent = new Agent("Troca");
    await ask(agent);
    agent.asked!.searchParams.set("redirect_uri", "https://evil.example/callback");
    const to = await open(agent);
    expect(to.origin).toBe(ORIGIN);
  });

  test("agents nobody allowed are forgotten after a day", async () => {
    const agent = new Agent("Esquecido");
    await ask(agent);
    const mine = eq(oauthClient.clientId, agent.info.client_id);
    await db.update(oauthClient).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(mine);
    await ask(new Agent("Outro"));
    expect(await db.select().from(oauthClient).where(mine)).toHaveLength(0);
  });

  test("names fit the gadget", () => {
    expect(agentName("Claude Code (plugin:x)")).toBe("Claude Code");
    expect(agentName(null)).toBe("Agente");
    expect(agentName("x".repeat(80))).toHaveLength(24);
  });
});
