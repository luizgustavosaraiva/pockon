// agentes.chat as far as this service uses it (src/clients/link.ts): the login of an AI app (its ADR 0119) and the
// tools send_to_agent, wait_for_reply, list_agents, read_approvals and approvals, in its own formats.
import { createHash } from "node:crypto";

type Task = { status: string; reply?: { untrusted_text: string }; approval_id?: string };
export const chat = {
  scope: "read write manage",
  access: "", // the one that works now
  refresh: "",
  n: 0,
  renewals: 0,
  revoked: [] as string[],
  tasks: {} as Record<string, Task>,
  sent: [] as Record<string, unknown>[],
  next: { status: "done", reply: { untrusted_text: "**Tudo certo.** O deploy terminou." } } as Task,
  approval: { id: "ap1", status: "pending", title: "Publicar o site", untrusted_text: "Sobe a versão 2 em produção.", params: {} as Record<string, unknown>, can_decide: true },
  decided: [] as Record<string, unknown>[],
  down: false,
};
const codes = new Map<string, { challenge: string; redirect: string }>();
const agents = [
  { id: "lodi", name: "Lodi", handle: "lodi", role: "Braço direito", can_message: true },
  { id: "caio", name: "Caio", handle: "caio", role: null, can_message: true },
  { id: "mudo", name: "Mudo", handle: "mudo", role: "x", can_message: false },
];
const issue = () => {
  chat.access = `aga_${++chat.n}`;
  chat.refresh = `agf_${chat.n}`;
  return Response.json({ access_token: chat.access, refresh_token: chat.refresh, token_type: "Bearer", expires_in: 3600, scope: chat.scope });
};
const refuse = (error: string) => Response.json({ error }, { status: 400 });

function tool(name: string, a: any): Record<string, unknown> | string {
  if (name === "list_agents") {
    const from = Number(a.cursor ?? 0); // two a page, so the pages are followed too
    return { agents: agents.slice(from, from + 2), next_cursor: from + 2 < agents.length ? String(from + 2) : null };
  }
  if (name === "send_to_agent") {
    chat.sent.push(a);
    const task_id = `t${chat.sent.length}`;
    chat.tasks[task_id] = { ...chat.next };
    return { task_id, status: "still_running" };
  }
  if (name === "wait_for_reply") return chat.tasks[a.task_id] ? { task_id: a.task_id, ...chat.tasks[a.task_id] } : "Not found: No task with this id.";
  if (name === "read_approvals") return { ...chat.approval };
  if (name === "approvals") {
    chat.decided.push(a);
    chat.approval.status = a.action === "approve" ? "approved" : "refused";
    for (const t of Object.values(chat.tasks))
      if (t.status === "waiting_approval") Object.assign(t, { status: "done", approval_id: undefined, reply: { untrusted_text: "Publicado." } });
    return { approvals: [chat.approval], skipped: [] };
  }
  return `Unknown tool ${name}`;
}

export const chatServer = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname: path, origin } = new URL(req.url);
    if (chat.down) return new Response("?", { status: 502 });
    if (path === "/.well-known/oauth-authorization-server") return Response.json({ issuer: origin, registration_endpoint: `${origin}/api/oauth/register` });
    if (path === "/api/oauth/register") return Response.json({ client_id: "agcl_1", ...((await req.json()) as object) }, { status: 201 });
    if (path === "/api/oauth/authorize") return Response.redirect(allow(req.url), 302);
    if (path === "/api/oauth/revoke") return chat.revoked.push(String((await req.formData()).get("token"))), new Response();
    if (path === "/api/oauth/token") {
      const f = Object.fromEntries(await req.formData()) as Record<string, string>;
      if (f.grant_type === "refresh_token") {
        if (f.refresh_token !== chat.refresh) return refuse("invalid_grant");
        chat.renewals++;
        await Bun.sleep(20);
        return issue();
      }
      const c = codes.get(f.code!);
      codes.delete(f.code!);
      const ok = c && c.redirect === f.redirect_uri && c.challenge === createHash("sha256").update(f.code_verifier!).digest("base64url");
      return ok && f.resource === `${origin}/mcp` ? issue() : refuse("invalid_grant");
    }
    if (path === "/mcp") {
      if (req.headers.get("authorization") !== `Bearer ${chat.access}`) return Response.json({ jsonrpc: "2.0", id: 1, error: { code: -32010, message: "Authorization required" } }, { status: 401 });
      if (!req.headers.get("accept")?.includes("text/event-stream")) return new Response("?", { status: 406 });
      const { id, params } = (await req.json()) as any;
      const r = tool(params.name, params.arguments);
      const result = typeof r === "string" ? { isError: true, content: [{ type: "text", text: r }] } : { content: [], structuredContent: r };
      return Response.json({ jsonrpc: "2.0", id, result });
    }
    return new Response("?", { status: 404 });
  },
});

/** The person presses "Autorizar" there: the address they come back to. */
export function allow(authorize: string): string {
  const q = new URL(authorize).searchParams, code = `c${Math.random()}`;
  codes.set(code, { challenge: q.get("code_challenge")!, redirect: q.get("redirect_uri")! });
  return `${q.get("redirect_uri")}?${new URLSearchParams({ code, state: q.get("state")!, iss: new URL(authorize).origin })}`;
}
