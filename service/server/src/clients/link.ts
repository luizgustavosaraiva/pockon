// The owner's login in agentes.chat, as an app of theirs (its ADR 0119): the person allows it in the browser, and what
// is sent through it is theirs, with their own permissions. No key is copied. Here: the login (OAuth 2.1, PKCE), its
// renewal, and the calls to the tools of its /mcp.
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../db";
import { agentesChat } from "../db/schema";
import { env } from "../env";
import { sealer } from "../seal";

const { seal, open } = sealer("pockon agentes.chat login v1");
export const CALLBACK = "/api/agentes-chat/callback";
const callback = () => env.publicUrl.replace(/\/+$/, "") + CALLBACK;

type Row = typeof agentesChat.$inferSelect;
type Tokens = { access: string; refresh: string; until: number };

/** `ended`: the person took the login away there, or it expired. `refused`: it answered no, with `message` as why. */
export type Reason = "ended" | "refused" | "busy" | "silent" | "notThere";
export class LinkError extends Error {
  constructor(readonly reason: Reason, message: string = reason) {
    super(message);
  }
}

export async function linkOf(userId: string): Promise<Row | undefined> {
  return (await db.select().from(agentesChat).where(eq(agentesChat.userId, userId)))[0];
}

/** The agent that answers when the person holds to talk, or null for Pockon's own assistant. */
export async function agentOf(userId: string): Promise<{ id: string; name: string } | null> {
  const [r] = await db.select().from(agentesChat).where(and(eq(agentesChat.userId, userId), isNotNull(agentesChat.agentId)));
  return r ? { id: r.agentId!, name: r.agentName ?? "" } : null;
}

async function ask(url: string, init: RequestInit, seconds: number, signal?: AbortSignal): Promise<Response> {
  const limit = AbortSignal.timeout(seconds * 1000);
  try {
    // No redirects: the login never goes to another address.
    return await fetch(url, { ...init, redirect: "error", signal: signal ? AbortSignal.any([signal, limit]) : limit });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LinkError("silent");
  }
}
const form = (values: Record<string, string>): RequestInit => ({ method: "POST", body: new URLSearchParams(values) });

// ---------------------------------------------------------------- the login

type Started = { userId: string; baseUrl: string; clientId: string; verifier: string; at: number };
const started = new Map<string, Started>(); // by state; only in this process: a login takes a minute
const LOGIN_MS = 10 * 60 * 1000;

/** Registers this service there and gives the address where the person allows it. */
export async function start(userId: string, address: string): Promise<string> {
  const baseUrl = new URL(address).origin;
  const about = await ask(`${baseUrl}/.well-known/oauth-authorization-server`, {}, 10);
  const meta = (await about.json().catch(() => null)) as { registration_endpoint?: unknown } | null;
  if (!about.ok || meta?.registration_endpoint !== `${baseUrl}/api/oauth/register`) throw new LinkError("notThere");
  const res = await ask(
    `${baseUrl}/api/oauth/register`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Pockon", redirect_uris: [callback()], token_endpoint_auth_method: "none" }),
    },
    10,
  );
  const clientId = ((await res.json().catch(() => null)) as { client_id?: unknown } | null)?.client_id;
  if (!res.ok || typeof clientId !== "string") throw new LinkError("refused", `register ${res.status}`);

  const now = Date.now();
  for (const [k, v] of started) if (now - v.at > LOGIN_MS) started.delete(k);
  const state = randomBytes(24).toString("base64url"), verifier = randomBytes(32).toString("base64url");
  started.set(state, { userId, baseUrl, clientId, verifier, at: now });
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: callback(),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${baseUrl}/mcp`,
    scope: "read write manage", // the person picks there how much of it to give
  });
  return `${baseUrl}/api/oauth/authorize?${query}`;
}

type Answer = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
const tokensOf = (a: Answer): Tokens | null =>
  a.access_token && a.refresh_token
    ? { access: a.access_token, refresh: a.refresh_token, until: Date.now() + (a.expires_in ?? 3600) * 1000 }
    : null;

/** The person came back from there: the login is kept. False when it is not the one this person started. */
export async function finish(userId: string, state: string, code: string, issuer?: string): Promise<boolean> {
  const s = started.get(state);
  if (!s || s.userId !== userId || Date.now() - s.at > LOGIN_MS) return false;
  started.delete(state);
  if (issuer && issuer !== s.baseUrl) return false; // another server's answer (RFC 9207)
  const res = await ask(
    `${s.baseUrl}/api/oauth/token`,
    form({ grant_type: "authorization_code", code, redirect_uri: callback(), client_id: s.clientId, code_verifier: s.verifier, resource: `${s.baseUrl}/mcp` }),
    15,
  );
  const a = (await res.json().catch(() => ({}))) as Answer, tokens = tokensOf(a);
  if (!res.ok || !tokens) throw new LinkError("refused", a.error ?? `token ${res.status}`);
  const before = await linkOf(userId);
  if (before) await revoke(before);
  const same = before?.baseUrl === s.baseUrl;
  const row = {
    baseUrl: s.baseUrl,
    clientId: s.clientId,
    tokens: seal(JSON.stringify(tokens), userId),
    decides: (a.scope ?? "").split(" ").includes("manage"),
    agentId: same ? before.agentId : null, // connected again: the same agent answers
    agentName: same ? before.agentName : null,
  };
  await db.insert(agentesChat).values({ userId, ...row }).onConflictDoUpdate({ target: agentesChat.userId, set: { ...row, updatedAt: new Date() } });
  return true;
}

const opened = (r: Row) => {
  const text = r.tokens && open(r.tokens, r.userId);
  return text ? (JSON.parse(text) as Tokens) : null;
};

async function revoke(r: Row) {
  const t = opened(r);
  if (t) await ask(`${r.baseUrl}/api/oauth/revoke`, form({ token: t.refresh, client_id: r.clientId }), 5).catch(() => {});
}

export async function disconnect(userId: string) {
  const r = await linkOf(userId);
  if (!r) return;
  await db.delete(agentesChat).where(eq(agentesChat.userId, userId));
  await revoke(r);
}

// Each renewal changes both tokens: calls that need one at the same time share it.
const renewing = new Map<string, Promise<string>>();

function renew(r: Row, old: Tokens): Promise<string> {
  const now = renewing.get(r.userId);
  if (now) return now;
  const p = (async () => {
    const res = await ask(`${r.baseUrl}/api/oauth/token`, form({ grant_type: "refresh_token", refresh_token: old.refresh, client_id: r.clientId }), 15);
    const a = (await res.json().catch(() => ({}))) as Answer, tokens = tokensOf(a);
    if (res.ok && tokens) {
      await db.update(agentesChat).set({ tokens: seal(JSON.stringify(tokens), r.userId) }).where(and(eq(agentesChat.userId, r.userId), eq(agentesChat.clientId, r.clientId)));
      return tokens.access;
    }
    if (a.error !== "invalid_grant" && a.error !== "invalid_client") throw new LinkError("silent");
    await db.update(agentesChat).set({ tokens: null }).where(and(eq(agentesChat.userId, r.userId), eq(agentesChat.clientId, r.clientId)));
    throw new LinkError("ended");
  })().finally(() => renewing.delete(r.userId));
  renewing.set(r.userId, p);
  return p;
}

// ---------------------------------------------------------------- the calls

type Rpc = { result?: { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] }; error?: { message?: string } };

/** Calls a tool of its /mcp as the person. `seconds` is how long it may take. */
export async function call<T>(userId: string, tool: string, args: Record<string, unknown>, seconds = 20, signal?: AbortSignal): Promise<T> {
  const r = await linkOf(userId);
  const t = r && opened(r);
  if (!r || !t) throw new LinkError("ended");
  const post = (access: string) =>
    ask(
      `${r.baseUrl}/mcp`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${access}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-06-18",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
      },
      seconds,
      signal,
    );
  let res = await post(t.until - Date.now() > 30_000 ? t.access : await renew(r, t));
  if (res.status === 401) {
    const again = await linkOf(userId); // renewed by another call meanwhile
    const fresh = again && opened(again);
    if (!fresh) throw new LinkError("ended");
    res = await post(fresh.access !== t.access ? fresh.access : await renew(r, fresh));
    if (res.status === 401) throw new LinkError("ended");
  }
  if (res.status === 429) throw new LinkError("busy");
  if (res.status >= 500) throw new LinkError("silent");
  const { result, error } = ((await res.json().catch(() => ({}))) as Rpc) ?? {};
  const text = result?.content?.find((c) => c.type === "text")?.text ?? "";
  if (!res.ok || error || !result || result.isError) throw new LinkError("refused", error?.message ?? (text || `${tool} ${res.status}`));
  if (!result.structuredContent) throw new LinkError("refused", `${tool} gave no data`);
  return result.structuredContent as T;
}
