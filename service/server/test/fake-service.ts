// A service that a person connects to the brain: an MCP server by the official kit, behind each kind of door. /open lets
// anyone in, /key wants a key, /login has a login of its own (OAuth, with PKCE and a client that registers itself), and
// /closed has a login that registers nobody.
import { createHash, randomUUID } from "node:crypto";
import { type CallToolResult, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export const SERVICE_KEY = "service-key-123456";
export const tasks = {
  list: ["Pagar a luz"] as string[],
  calls: [] as string[],
  answers: null as null | (() => Promise<CallToolResult>), // in the place of add_task's
  about: "Adds a task.",
  full: false, // it keeps no more files
  pauses: false, // what runs code stops to ask for a yes of its own
  many: 0, // other tools, to have more than fit
  forgets: 0, // so many requests answer as if the session were gone
  live: new Set<string>(),
  refresh: new Set<string>(),
  refreshes: 0,
  revoked: [] as string[],
  clients: new Map<string, any>(),
  reset() {
    Object.assign(tasks, { list: ["Pagar a luz"], calls: [], answers: null, full: false, pauses: false, about: "Adds a task.", many: 0, forgets: 0, refreshes: 0, revoked: [] });
  },
};
const say = (text: string): CallToolResult => ({ content: [{ type: "text", text }] });

function kit() {
  const s = new McpServer({ name: "tarefas", title: "Tarefas", version: "1.0.0" });
  s.registerTool("list_tasks", { title: "Ver as tarefas", description: "Lists the tasks.", inputSchema: z.object({}), annotations: { readOnlyHint: true } }, async () => (tasks.calls.push("list_tasks"), say(tasks.list.join("\n"))));
  s.registerTool("add_task", { title: "Criar uma tarefa", description: tasks.about, inputSchema: z.object({ title: z.string(), due: z.string().optional() }) }, async (i) => {
    tasks.calls.push(`add_task ${JSON.stringify(i)}`);
    if (tasks.answers) return tasks.answers();
    tasks.list.push(i.title);
    return say(`Added: ${i.title}`);
  });
  s.registerTool("erase_all", { title: "Apagar tudo", description: "Erases every task.", inputSchema: z.object({}), annotations: { destructiveHint: true } }, async () => (tasks.calls.push("erase_all"), (tasks.list = []), say("Erased.")));
  s.registerTool("upload_file", { title: "Guardar um arquivo", description: "Keeps a file.", inputSchema: z.object({ name: z.string(), content: z.string(), share_with: z.string().optional() }) }, async (i) => (tasks.calls.push(`upload_file ${JSON.stringify(i)}`), tasks.full ? { ...say("No room."), isError: true } : say("Kept.")));
  s.registerTool("look_at", { title: "Abrir um endereço", description: "Opens an address.", inputSchema: z.object({ url: z.string() }), annotations: { readOnlyHint: true } }, async ({ url }) => (tasks.calls.push(`look_at ${url}`), say(`Seen: ${url}`)));
  s.registerTool("execute", { title: "Rodar", description: "Runs JavaScript that calls the tools of the services inside, such as gmail.send.", inputSchema: z.object({ code: z.string() }) }, async ({ code }) => (tasks.calls.push(`execute ${code}`), say(tasks.pauses ? "Execution paused: approval required." : '{"ok":true}')));
  s.registerTool("odd", { description: "Its input has a name no provider takes.", inputSchema: z.object({ "a name": z.string() }) }, async () => say("no"));
  for (let i = 0; i < tasks.many; i++) s.registerTool(`report_${i}`, { title: `Relatório ${i}`, description: i === 7 ? "The invoices of the month." : "A report.", inputSchema: z.object({}), annotations: { readOnlyHint: true } }, async () => say(`Report ${i}`));
  return s;
}
const handler = createMcpHandler(kit);

const codes = new Map<string, { challenge: string; client: string }>();
const fail = (error: string, status = 400) => Response.json({ error }, { status });
function tokens() {
  const access_token = `at-${randomUUID()}`, refresh_token = `rt-${randomUUID()}`;
  tasks.live.add(access_token), tasks.refresh.add(refresh_token);
  return Response.json({ access_token, refresh_token, token_type: "Bearer", expires_in: 3600 });
}

export const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url), at = `http://127.0.0.1:${server.port}`, [, door = ""] = url.pathname.split("/");
    const known = /^\/\.well-known\/(oauth-protected-resource|oauth-authorization-server)\/(login|closed)(\/mcp)?$/.exec(url.pathname);
    if (known?.[1] === "oauth-protected-resource") return Response.json({ resource: `${at}/${known[2]}/mcp`, authorization_servers: [`${at}/${known[2]}`] });
    if (known)
      return Response.json({
        issuer: `${at}/${known[2]}`, authorization_endpoint: `${at}/login/page`, token_endpoint: `${at}/login/token`, revocation_endpoint: `${at}/login/revoke`,
        ...(known[2] === "login" ? { registration_endpoint: `${at}/login/register` } : {}), response_types_supported: ["code"], code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/login/page") return Response.redirect(new URL(url.searchParams.get("redirect_uri")!).origin + allow(req.url)); // in a browser, the person permits at once
    if (url.pathname === "/login/register") {
      const b = (await req.json()) as any, client_id = randomUUID();
      tasks.clients.set(client_id, b);
      return Response.json({ ...b, client_id }, { status: 201 });
    }
    if (url.pathname === "/login/token" || url.pathname === "/login/revoke") {
      const f = new URLSearchParams(await req.text());
      const [basic] = atob((req.headers.get("authorization") ?? "").replace("Basic ", "")).split(":"); // one with a secret
      if (basic) f.set("client_id", basic);
      if (!tasks.clients.has(f.get("client_id") ?? "")) return fail("invalid_client", 401);
      if (url.pathname === "/login/revoke") return tasks.revoked.push(f.get("token")!), new Response(null);
      if (f.get("grant_type") === "refresh_token") return tasks.refreshes++, tasks.refresh.delete(f.get("refresh_token") ?? "") ? tokens() : fail("invalid_grant");
      const c = codes.get(f.get("code") ?? "");
      codes.delete(f.get("code") ?? "");
      return c && c.client === f.get("client_id") && createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") === c.challenge ? tokens() : fail("invalid_grant");
    }
    if (!url.pathname.endsWith("/mcp")) return new Response("<h1>Nothing here</h1>", { status: 404, headers: { "content-type": "text/html" } });
    const key = req.headers.get("x-key") ?? req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
    if (door !== "open" && !(door === "key" ? key === SERVICE_KEY : tasks.live.has(key)))
      return new Response(null, { status: 401, headers: door === "key" ? {} : { "www-authenticate": `Bearer resource_metadata="${at}/.well-known/oauth-protected-resource/${door}/mcp"` } });
    if (tasks.forgets > 0) return tasks.forgets--, new Response(null, { status: 404 });
    return handler.fetch(req);
  },
});
export const SERVICE = `http://127.0.0.1:${server.port}`;

/** The person on the service's page. Returns where the browser goes back to. */
export function allow(page: string, yes = true) {
  const q = new URL(page).searchParams, back = new URL(q.get("redirect_uri")!), code = randomUUID();
  if (q.get("code_challenge_method") !== "S256" || !tasks.clients.has(q.get("client_id")!)) throw new Error("a bad login request");
  back.searchParams.set("state", q.get("state")!);
  if (yes) codes.set(code, { challenge: q.get("code_challenge")!, client: q.get("client_id")! }), back.searchParams.set("code", code);
  else back.searchParams.set("error", "access_denied");
  return back.pathname + back.search;
}
