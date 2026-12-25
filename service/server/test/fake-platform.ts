// A platform that a plugin connects to, as docs/connecting-a-platform.md asks: a login (OAuth, with PKCE and a client
// that registers itself) and one address for the messages. It checks everything the service sends.
import { createHash, randomUUID } from "node:crypto";
import { Webhook } from "standardwebhooks";

type Seen = { method: string; token: string; body: any };
export const platform = {
  seen: [] as Seen[],
  events: null as null | { url: string; secret: string },
  answer: (_m: any): Response => new Response("ok"),
  about: null as unknown, // the GET: what it tells of itself
  accepts: true, // the PUT
  refreshes: 0,
  revoked: [] as string[],
  live: new Set<string>(), // tokens good now
  refresh: new Set<string>(), // each one good once
};
const codes = new Map<string, { challenge: string; client: string; redirect: string }>();
const clients = new Set<string>();
const fail = (error: string, status = 400) => Response.json({ error }, { status });

function tokens() {
  const access = `at-${randomUUID()}`;
  platform.live.add(access);
  const refresh = `rt-${randomUUID()}`;
  platform.refresh.add(refresh);
  return Response.json({ access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600 });
}

export const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    const url = new URL(req.url), at = `http://127.0.0.1:${server.port}`;
    if (url.pathname === "/.well-known/oauth-authorization-server")
      return Response.json({
        issuer: at,
        authorization_endpoint: `${at}/login`,
        token_endpoint: `${at}/token`,
        registration_endpoint: `${at}/register`,
        revocation_endpoint: `${at}/revoke`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/register") {
      const b = (await req.json()) as any;
      if (b.client_name !== "Pockon" || b.token_endpoint_auth_method !== "none") return fail("invalid_client_metadata");
      const client_id = randomUUID();
      clients.add(client_id);
      return Response.json({ ...b, client_id }, { status: 201 });
    }
    if (url.pathname === "/token" || url.pathname === "/revoke") {
      const f = new URLSearchParams(await req.text());
      if (!clients.has(f.get("client_id") ?? "")) return fail("invalid_client", 401);
      if (url.pathname === "/revoke") return platform.revoked.push(f.get("token")!), new Response(null, { status: 200 });
      if (f.get("grant_type") === "refresh_token") {
        platform.refreshes++;
        return platform.refresh.delete(f.get("refresh_token") ?? "") ? tokens() : fail("invalid_grant");
      }
      const c = codes.get(f.get("code") ?? "");
      codes.delete(f.get("code") ?? "");
      const right = c && c.client === f.get("client_id") && c.redirect === f.get("redirect_uri") &&
        createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") === c.challenge;
      return right ? tokens() : fail("invalid_grant");
    }
    if (url.pathname === "/api/pockon") {
      const token = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
      if (!platform.live.has(token)) return new Response(null, { status: 401 });
      const text = await req.text(), body = text ? JSON.parse(text) : null;
      platform.seen.push({ method: req.method, token, body });
      if (req.method === "PUT") {
        if (!platform.accepts) return new Response(null, { status: 500 });
        platform.events = body.events;
      }
      if (req.method === "GET") return platform.about === null ? new Response(null, { status: 404 }) : Response.json(platform.about);
      return req.method === "POST" ? platform.answer(body) : new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  },
});
export const HOST = `http://127.0.0.1:${server.port}`;

/** The person on the platform's page: permits, or not. Returns the address the browser goes back to. */
export function permit(login: string, yes = true) {
  const q = new URL(login).searchParams;
  if (q.get("code_challenge_method") !== "S256" || !clients.has(q.get("client_id")!)) throw new Error("a bad login request");
  const back = new URL(q.get("redirect_uri")!), code = randomUUID();
  back.searchParams.set("state", q.get("state")!);
  if (yes) codes.set(code, { challenge: q.get("code_challenge")!, client: q.get("client_id")!, redirect: q.get("redirect_uri")! }), back.searchParams.set("code", code);
  else back.searchParams.set("error", "access_denied");
  return back;
}

/** An event, signed as the service told the platform to. */
export function signed(body: unknown, id = randomUUID() as string, at = new Date()) {
  const text = JSON.stringify(body);
  return {
    body: text,
    headers: { "webhook-id": id, "webhook-timestamp": String(Math.floor(at.getTime() / 1000)), "webhook-signature": new Webhook(platform.events!.secret).sign(id, at, text) },
  };
}
