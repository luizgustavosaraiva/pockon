// The MCP login (docs/mcp.md): an agent opens the browser, the person taps "Permitir", and no key is copied. The
// protocol (registration, codes, tokens) is @better-auth/mcp's, set up in auth.ts. Here is what is Pockon's: what the
// consent screen shows, who a token speaks for, and the list of connected agents, any of which can be cut at once.
import { requireMcpAuth } from "@better-auth/mcp";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { and, asc, eq, lt, notExists } from "drizzle-orm";
import { Hono } from "hono";
import { auth, MCP_RESOURCE, oauthOn, type Session } from "./auth";
import { db } from "./db";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "./db/oauth";
import { forGadget, SCOPES, type Sender } from "./messages";

// An agent's name as the gadget shows it. Claude Code calls itself "Claude Code (pockon)": the rest is noise here.
export function agentName(raw: string | null): string {
  const name = forGadget((raw ?? "").replace(/\s*\([^)]*\)\s*$/, "")).trim();
  return name.slice(0, 24).trim() || "Agente";
}

// Who the token of a request speaks for, or the answer that sends the agent to the login. The consent is read on every
// request, so an agent disconnected in the dashboard stops at once and not when its token ends.
export async function oauthSender(request: Request): Promise<Sender | Response> {
  let sender: Sender | null = null;
  const refused = await requireMcpAuth(
    auth,
    async (_req, claims) => {
      sender = await consentOf(String(claims.sub ?? ""), String(claims.azp ?? ""), String(claims.scope ?? "").split(" "));
      return new Response(null);
    },
    { resource: MCP_RESOURCE, challengeScopes: [...SCOPES, "offline_access"] },
  )(request);
  if (sender) return sender;
  return refused.ok ? challenge("invalid_token") : refused;
}

export const challenge = (error?: string) =>
  Response.json(
    { error: "Acesso ausente ou encerrado. Entre de novo pelo agente, ou crie uma chave no painel, em Integrações." },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": oauthOn
          ? `Bearer ${error ? `error="${error}", ` : ""}resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", MCP_RESOURCE)}", scope="${SCOPES.join(" ")} offline_access"`
          : 'Bearer realm="Pockon"',
      },
    },
  );

async function consentOf(userId: string, clientId: string, scopes: string[]): Promise<Sender | null> {
  const [row] = await db
    .select({ consent: oauthConsent, name: oauthClient.name })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)));
  if (!row) return null;
  const { consent } = row;
  if (!consent.lastUsedAt || Date.now() - consent.lastUsedAt.getTime() > 60_000)
    await db.update(oauthConsent).set({ lastUsedAt: new Date() }).where(eq(oauthConsent.id, consent.id));
  return {
    userId,
    name: agentName(row.name),
    keyId: `oauth:${clientId}`,
    scopes: SCOPES.filter((s) => scopes.includes(s) && consent.scopes.includes(s)),
  };
}

// Anyone may register an agent (that is how the protocol starts), so those nobody allowed within a day are erased.
export async function forgetUnusedClients() {
  await db
    .delete(oauthClient)
    .where(
      and(
        lt(oauthClient.createdAt, new Date(Date.now() - 24 * 60 * 60 * 1000)),
        notExists(db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.clientId, oauthClient.clientId))),
      ),
    );
}

type DashVars = { Variables: { user: Session["user"] | null; session: Session["session"] | null } };
export const connectionsApi = new Hono<DashVars>();

connectionsApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json({ error: "Entre para continuar." }, 401);
  await next();
});

// What the consent screen shows, from the signed request in its address: a changed or old one is refused.
connectionsApi.get("/request", async (c) => {
  const all = new URL(c.req.url).searchParams;
  const signed = new Set(["sig", "ba_param", ...all.getAll("ba_param")]);
  const query = new URLSearchParams([...all].filter(([k]) => signed.has(k)));
  const { secret } = await auth.$context;
  const [client] = (await verifyOAuthQueryParams(query.toString(), secret))
    ? await db.select().from(oauthClient).where(eq(oauthClient.clientId, query.get("client_id") ?? ""))
    : [];
  if (!client) return c.json({ error: "Este pedido venceu ou não é válido. Volte ao agente e conecte de novo." }, 400);
  const to = new URL(query.get("redirect_uri") ?? "invalid:");
  const asked = (query.get("scope") ?? "").split(" ").filter(Boolean);
  return c.json({
    name: agentName(client.name),
    // The name is what the agent says of itself; where the answer goes is what the person can check.
    local: ["localhost", "127.0.0.1", "[::1]"].includes(to.hostname),
    destination: to.host || to.href,
    scopes: asked.length ? asked : (client.scopes ?? []),
  });
});

connectionsApi.get("/", async (c) => {
  const rows = await db
    .select({ consent: oauthConsent, name: oauthClient.name })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, c.get("user")!.id))
    .orderBy(asc(oauthConsent.createdAt));
  return c.json({
    connections: rows.map(({ consent, name }) => ({
      id: consent.id,
      name: agentName(name),
      scopes: SCOPES.filter((s) => consent.scopes.includes(s)),
      createdAt: consent.createdAt.toISOString(),
      lastUsedAt: consent.lastUsedAt?.toISOString() ?? null,
    })),
  });
});

connectionsApi.delete("/:id", async (c) => {
  const userId = c.get("user")!.id;
  const gone = await db.transaction(async (tx) => {
    const [row] = await tx
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.id, c.req.param("id")), eq(oauthConsent.userId, userId)))
      .returning({ clientId: oauthConsent.clientId });
    if (!row) return false;
    await tx.delete(oauthAccessToken).where(and(eq(oauthAccessToken.clientId, row.clientId), eq(oauthAccessToken.userId, userId)));
    await tx.delete(oauthRefreshToken).where(and(eq(oauthRefreshToken.clientId, row.clientId), eq(oauthRefreshToken.userId, userId)));
    return true;
  });
  return gone ? c.json({ ok: true }) : c.json({ error: "Esse agente não está conectado à sua conta." }, 404);
});
