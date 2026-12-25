// A plugin and its platform (docs/connecting-a-platform.md). The package says only where the platform is; the person
// presses "Conectar", the platform opens and they permit there (OAuth, by oauth4webapi). From then on the service passes
// messages on, both ways, and never knows what they mean: what the plugin asks goes to the platform with the person's
// token, and what the platform sends comes signed (Standard Webhooks) and waits for the gadget's next status answer.
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import * as oauth from "oauth4webapi";
import { Webhook } from "standardwebhooks";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { device, platformEvent, platformLink, pluginSetting } from "../db/schema";
import { env } from "../env";
import { gadgetOf } from "../gadget";
import { sealer } from "../seal";
import type { Connect, Package } from "./package";

const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });
const { seal, open } = sealer("platform");
type Link = typeof platformLink.$inferSelect;
type Device = typeof device.$inferSelect;
type Tokens = { access: string; refresh?: string; until?: number };

const ASK_MAX = 2048, DATA_MAX = 4096; // as in the gadget: gadget/include/pockon/ask.h
const BODY_MAX = 32 * 1024;
const WAITING_MAX = 32; // events waiting for one gadget: past that the oldest leaves
const PER_MINUTE = 120; // events a connection may send
const TTL_S = 60 * 60, TTL_MAX_S = 24 * 60 * 60;
const LOGIN_FOR_MS = 10 * 60 * 1000;
const PATIENCE_MS = 15_000; // the gadget gives up at 20 s

let wake: (id: string) => void = () => {};
/** Called when a gadget has an event to take, so its waiting request answers at once. */
export function onPlatformEvent(fn: (device: string) => void) {
  wake = fn;
}

// ---------------------------------------------------------------- addresses

// Only at home may it be plain http, as in the gadget (gadget/src/cloud.c): the person's token goes with every request.
function atHome(host: string) {
  return /^(localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(host);
}

/** The server's address as it is kept: only the origin. Null when it can't be one. */
export function serverOf(text: string): string | null {
  const typed = text.trim();
  try {
    const u = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (u.username || u.password || (u.protocol === "http:" && !atHome(u.hostname))) return null;
    return u.hostname.includes(".") || u.hostname === "localhost" ? u.origin : null;
  } catch {
    return null;
  }
}

const redirectUri = () => `${env.publicUrl}/api/plugins/connected`;
const http = () => ({ [oauth.allowInsecureRequests]: true, signal: AbortSignal.timeout(PATIENCE_MS) }); // serverOf decides about http

// Everything the platform names is on its own server or on https: a login page never sends the token somewhere plain.
function checked(as: oauth.AuthorizationServer) {
  for (const u of [as.authorization_endpoint, as.token_endpoint, as.registration_endpoint, as.revocation_endpoint])
    if (u && (!URL.canParse(u) || serverOf(new URL(u).origin) !== new URL(u).origin)) throw new Error(`strange address: ${u}`);
  return as;
}

async function discover(server: string) {
  const issuer = new URL(server);
  return checked(await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { ...http(), algorithm: "oauth2" })));
}

// ---------------------------------------------------------------- "Conectar"

type Login = { userId: string; about: Package; connect: Connect; server: string; as: oauth.AuthorizationServer; client: oauth.Client; verifier: string; at: number };
const logins = new Map<string, Login>(); // by `state`; one that is not finished in time, or across a restart, starts again

const speak = (host: string) => `${host} não aceitou a conexão. Confira se é o endereço certo e se ele já tem o Pockon.`;

/** Where to send the person's browser. Throws words to show. */
async function begin(userId: string, about: Package, server: string): Promise<string> {
  const host = new URL(server).host;
  try {
    const as = await discover(server);
    if (!as.authorization_endpoint || !as.token_endpoint || !as.registration_endpoint) throw new Error("the login is incomplete");
    const scope = about.connect!.scopes.join(" ");
    const client = await oauth.processDynamicClientRegistrationResponse(
      await oauth.dynamicClientRegistrationRequest(
        as,
        {
          client_name: "Pockon",
          client_uri: env.publicUrl,
          redirect_uris: [redirectUri()],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none", // PKCE proves it is the same service that comes back
          ...(scope ? { scope } : {}),
        },
        http(),
      ),
    );
    const verifier = oauth.generateRandomCodeVerifier(), state = oauth.generateRandomState();
    for (const [k, l] of logins) if (Date.now() - l.at > LOGIN_FOR_MS || (l.userId === userId && l.about.id === about.id)) logins.delete(k);
    logins.set(state, { userId, about, connect: about.connect!, server, as, client, verifier, at: Date.now() });
    const to = new URL(as.authorization_endpoint);
    const ask = { client_id: client.client_id, redirect_uri: redirectUri(), response_type: "code", state, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", ...(scope ? { scope } : {}) };
    for (const [k, v] of Object.entries(ask)) to.searchParams.set(k, v);
    return to.href;
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw new Error(speak(host));
  }
}

const tokensOf = (t: oauth.TokenEndpointResponse, before?: Tokens): Tokens => ({
  access: t.access_token,
  refresh: t.refresh_token ?? before?.refresh,
  ...(t.expires_in ? { until: Date.now() + t.expires_in * 1000 } : {}),
});
const bound = (userId: string, plugin: string) => `${userId}:${plugin}`;

/** The person came back from the platform. */
async function finish(userId: string, url: URL): Promise<string> {
  const state = url.searchParams.get("state") ?? "", l = logins.get(state);
  if (!l || l.userId !== userId || Date.now() - l.at > LOGIN_FOR_MS) throw new Error("A conexão demorou demais. Tente de novo.");
  logins.delete(state);
  const host = new URL(l.server).host;
  let tokens: Tokens;
  try {
    const params = oauth.validateAuthResponse(l.as, l.client, url, state);
    tokens = tokensOf(
      await oauth.processAuthorizationCodeResponse(l.as, l.client, await oauth.authorizationCodeGrantRequest(l.as, l.client, oauth.None(), params, redirectUri(), l.verifier, http())),
    );
  } catch (e) {
    if (e instanceof oauth.AuthorizationResponseError && e.error === "access_denied") throw new Error(`Você não permitiu em ${host}. Nada mudou.`);
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw new Error(speak(host));
  }
  const id = crypto.randomUUID(), secret = `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")}`;
  const receives = l.about.permissions.includes("messages:receive");
  const at = bound(userId, l.about.id);
  const row = {
    id, userId, pluginId: l.about.id, server: l.server, path: l.connect.path, name: l.about.names["pt-BR"] ?? l.about.names.en!,
    clientId: l.client.client_id, tokens: seal(JSON.stringify(tokens), at), secret: seal(secret, at),
  };
  // Kept before the platform hears the address: its first event may come before its answer. What waited came from the
  // connection before, and leaves with it.
  const replace = (id: string | null, row?: typeof platformLink.$inferInsert) =>
    db.transaction(async (tx) => {
      const same = and(eq(platformLink.userId, userId), eq(platformLink.pluginId, l.about.id), id ? eq(platformLink.id, id) : undefined);
      const before = await tx.delete(platformLink).where(same).returning();
      if (row) await tx.insert(platformLink).values(row);
      return before[0];
    });
  const before = await replace(null, row);
  const r = await fetch(l.server + l.connect.path, {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.timeout(PATIENCE_MS),
    headers: { authorization: `Bearer ${tokens.access}`, "content-type": "application/json" },
    body: JSON.stringify({ plugin: l.about.id, events: receives ? { url: `${env.publicUrl}/api/events/${id}`, secret } : null }),
  }).catch((e: Error) => e);
  if (r instanceof Error || !r.ok) {
    await replace(id, before); // the one before still works
    console.error(`platform: ${host}: ${r instanceof Error ? r.message : `it answered ${r.status}`}`);
    throw new Error(speak(host));
  }
  return l.about.id;
}

// ---------------------------------------------------------------- the token

const renewing = new Map<string, Promise<string | null>>(); // a refresh token is often good only once: one at a time

function tokensIn(l: Link): Tokens | null {
  const t = open(l.tokens, bound(l.userId, l.pluginId));
  return t ? JSON.parse(t) : null;
}

async function lose(l: Link) {
  await db.update(platformLink).set({ lost: true }).where(eq(platformLink.id, l.id));
  return null;
}

function renew(l: Link): Promise<string | null> {
  const going = renewing.get(l.id);
  if (going) return going;
  const go = (async () => {
    const [now] = await db.select().from(platformLink).where(eq(platformLink.id, l.id));
    const had = now && tokensIn(now);
    if (!now || !had) return now ? lose(now) : null;
    if (now.tokens !== l.tokens) return had.access; // another request renewed it meanwhile
    if (!had.refresh) return lose(now);
    const as = await discover(now.server), client = { client_id: now.clientId };
    try {
      const fresh = tokensOf(await oauth.processRefreshTokenResponse(as, client, await oauth.refreshTokenGrantRequest(as, client, oauth.None(), had.refresh, http())), had);
      await db.update(platformLink).set({ tokens: seal(JSON.stringify(fresh), bound(now.userId, now.pluginId)), lost: false }).where(eq(platformLink.id, now.id));
      return fresh.access;
    } catch (e) {
      if (e instanceof oauth.ResponseBodyError && e.status < 500) return lose(now); // the person took the permission away there
      throw e;
    }
  })().finally(() => renewing.delete(l.id));
  renewing.set(l.id, go);
  return go;
}

/** A request to the platform with the person's token, renewed when it is over. Null when the person has to connect again. */
async function toPlatform(l: Link, method: string, body?: string): Promise<Response | null> {
  const had = tokensIn(l);
  if (!had) return lose(l);
  const go = (token: string) =>
    fetch(l.server + l.path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE_MS),
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body,
    });
  const old = had.until !== undefined && had.until < Date.now() + 30_000;
  let token = old ? await renew(l) : had.access;
  if (!token) return null;
  let r = await go(token);
  if (r.status !== 401 || old) return r.status === 401 ? lose(l) : r;
  token = await renew(l);
  if (!token) return null;
  r = await go(token);
  return r.status === 401 ? lose(l) : r;
}

// Reads at most `max` bytes; null past them.
async function readUpTo(body: ReadableStream<Uint8Array> | null, max: number): Promise<Buffer | null> {
  const parts: Uint8Array[] = [];
  let n = 0;
  if (body) for await (const p of body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += p.length) > max) return null;
    parts.push(p);
  }
  return Buffer.concat(parts);
}

// ---------------------------------------------------------------- from the gadget: what the plugin asks

const SAY = {
  en: {
    connect: "Connect this plugin in the dashboard, under Plugins.",
    again: "The connection ended. Connect it again in the dashboard, under Plugins.",
    away: (h: string) => `${h} did not answer. Try again.`,
    error: (h: string, n: number) => `${h} answered with error ${n}.`,
    long: (h: string) => `${h} sent more than fits here.`,
  },
  "pt-BR": {
    connect: "Conecte este plugin no painel, em Plugins.",
    again: "A conexão acabou. Conecte de novo no painel, em Plugins.",
    away: (h: string) => `${h} não respondeu. Tente de novo.`,
    error: (h: string, n: number) => `${h} respondeu com erro ${n}.`,
    long: (h: string) => `${h} mandou mais do que cabe aqui.`,
  },
};

const asJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

export const gadgetPlatform = new Hono();

// The answer goes as it came. What went wrong goes as words, in the gadget's language, for the plugin to show.
gadgetPlatform.post("/plugin/:id", async (c) => {
  const d = await gadgetOf(c);
  if (!d) return c.json(words("Gadget desconhecido: registre de novo.", "UNKNOWN_DEVICE"), 401);
  if (!d.ownerId) return c.json(words("Esse gadget não tem dono."), 409);
  const say = SAY[d.language === "pt-BR" ? "pt-BR" : "en"];
  const data = await readUpTo(c.req.raw.body, ASK_MAX);
  if (!data?.length) return c.json(words("Pedido vazio ou grande demais."), 400);
  const [l] = await db.select().from(platformLink).where(and(eq(platformLink.userId, d.ownerId), eq(platformLink.pluginId, c.req.param("id"))));
  if (!l) return c.text(say.connect, 424);
  if (l.lost) return c.text(say.again, 424);
  const host = new URL(l.server).host;
  try {
    const r = await toPlatform(l, "POST", JSON.stringify({ gadget: { id: d.id, name: d.name, language: d.language }, data: asJson(data.toString("utf8")) }));
    if (!r) return c.text(say.again, 424);
    if (!r.ok) return c.text(say.error(host, r.status), 502);
    const answer = await readUpTo(r.body, DATA_MAX);
    if (!answer) return c.text(say.long(host), 502);
    return new Response(new Uint8Array(answer), { headers: { "content-type": "application/octet-stream" } });
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    return c.text(say.away(host), 502);
  }
});

/** The next event for this gadget, for its status answer; `taken` is the one it already has. */
export async function nextEvent(d: Device, taken?: string) {
  if (taken) await db.delete(platformEvent).where(and(eq(platformEvent.id, taken), eq(platformEvent.deviceId, d.id)));
  if (!d.ownerId) return undefined;
  const [e] = await db
    .select({ id: platformEvent.id, plugin: platformLink.pluginId, data: platformEvent.data })
    .from(platformEvent)
    .innerJoin(platformLink, eq(platformLink.id, platformEvent.linkId))
    .where(and(eq(platformEvent.deviceId, d.id), eq(platformLink.userId, d.ownerId), sql`${platformEvent.expiresAt} > now()`))
    .orderBy(asc(platformEvent.seq))
    .limit(1);
  return e;
}

// ---------------------------------------------------------------- from the platform: events

const Event = z.object({
  data: z.unknown().refine((d) => d !== undefined && d !== null),
  gadget: z.string().max(64).optional(), // one gadget; without it, all that have the plugin
  key: z.string().min(1).max(64).optional(), // one that still waits, with the same key, is replaced by this
  ttl: z.number().int().min(1).max(TTL_MAX_S).default(TTL_S), // seconds it is worth waiting for a gadget that is off
});

const sent = new Map<string, number[]>();

export const eventsApi = new Hono();

eventsApi.post("/:id", async (c) => {
  const id = c.req.param("id");
  const [l] = z.uuid().safeParse(id).success ? await db.select().from(platformLink).where(eq(platformLink.id, id)) : [];
  // 410: Standard Webhooks' way to say that nobody listens here any more, and to stop.
  if (!l) return c.json({ error: "This connection is over." }, 410);
  const raw = await readUpTo(c.req.raw.body, BODY_MAX);
  if (!raw) return c.json({ error: `The body goes up to ${BODY_MAX} bytes.` }, 413);
  const secret = open(l.secret, bound(l.userId, l.pluginId));
  if (!secret) return c.json({ error: "The person has to connect again." }, 410);
  try {
    new Webhook(secret).verify(raw.toString("utf8"), Object.fromEntries(["webhook-id", "webhook-timestamp", "webhook-signature"].map((h) => [h, c.req.header(h) ?? ""])));
  } catch {
    return c.json({ error: "The signature does not match. See https://www.standardwebhooks.com" }, 401);
  }
  const body = Event.safeParse(asJson(raw.toString("utf8")));
  if (!body.success) return c.json({ error: z.prettifyError(body.error) }, 400);
  const e = body.data, data = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
  // Whole in the gadget's hands, and escaped in the answer that takes it there (gadget/src/cloud.c, REPLY_LEN).
  if (Buffer.byteLength(data) > DATA_MAX || Buffer.byteLength(JSON.stringify(data)) > 2 * DATA_MAX + 2) return c.json({ error: `"data" goes up to ${DATA_MAX} bytes.` }, 413);
  const recent = (sent.get(l.id) ?? []).filter((t) => Date.now() - t < 60_000);
  if (recent.length >= PER_MINUTE) return c.json({ error: `Up to ${PER_MINUTE} events a minute.` }, 429, { "retry-after": "10" });
  sent.set(l.id, [...recent, Date.now()]);

  const mine = await db.select().from(device).where(eq(device.ownerId, l.userId));
  const to = mine.filter((d) => (!e.gadget || d.id === e.gadget) && d.plugins?.list.some((p) => p.id === l.pluginId && p.state === "on"));
  const messageId = c.req.header("webhook-id")!.slice(0, 200), expiresAt = new Date(Date.now() + e.ttl * 1000);
  for (const d of to) {
    await db.transaction(async (tx) => {
      await tx.delete(platformEvent).where(and(eq(platformEvent.deviceId, d.id), lt(platformEvent.expiresAt, new Date())));
      // Sent again by a platform that did not hear the answer: it is already here.
      const [fresh] = await tx
        .insert(platformEvent)
        .values({ id: crypto.randomUUID(), linkId: l.id, deviceId: d.id, messageId, key: e.key, data, expiresAt })
        .onConflictDoNothing({ target: [platformEvent.linkId, platformEvent.deviceId, platformEvent.messageId] })
        .returning({ seq: platformEvent.seq });
      if (!fresh) return;
      if (e.key) await tx.delete(platformEvent).where(and(eq(platformEvent.linkId, l.id), eq(platformEvent.deviceId, d.id), eq(platformEvent.key, e.key), lt(platformEvent.seq, fresh.seq)));
      const over = await tx.select({ id: platformEvent.id }).from(platformEvent).where(eq(platformEvent.deviceId, d.id)).orderBy(sql`${platformEvent.seq} desc`).offset(WAITING_MAX);
      if (over.length) await tx.delete(platformEvent).where(inArray(platformEvent.id, over.map((o) => o.id)));
    });
    wake(d.id);
  }
  return c.json({ gadgets: to.length }, 202);
});

// ---------------------------------------------------------------- the dashboard's side

/** What the plugin's platform tells of itself (GET), as JSON; null when it is not connected, or tells nothing. */
export async function askPlatform(userId: string, plugin: string): Promise<unknown> {
  const [l] = await db.select().from(platformLink).where(and(eq(platformLink.userId, userId), eq(platformLink.pluginId, plugin)));
  if (!l || l.lost) return null;
  const host = new URL(l.server).host;
  let answer: Buffer | null;
  try {
    const r = await toPlatform(l, "GET");
    if (!r?.ok) return null;
    answer = await readUpTo(r.body, BODY_MAX);
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw new Error(`${host} não respondeu. Tente de novo.`);
  }
  return answer && asJson(answer.toString("utf8"));
}

export async function connectionsOf(userId: string) {
  const rows = await db.select().from(platformLink).where(eq(platformLink.userId, userId)).orderBy(asc(platformLink.createdAt));
  return rows.map((l) => ({ plugin: l.pluginId, name: l.name, server: l.server, lost: l.lost || !tokensIn(l), at: l.createdAt.toISOString() }));
}

type Vars = { Variables: { user: Session["user"] | null } };

/** The servers the person set, by plugin. */
export async function serversOf(userId: string) {
  const rows = await db.select().from(pluginSetting).where(eq(pluginSetting.userId, userId));
  return new Map(rows.map((r) => [r.pluginId, r.server]));
}

/** Where a plugin's platform is for this person: the server they set, while the package lets them, or the package's. */
export const placeOf = (connect: Connect, id: string, servers: Map<string, string>) =>
  (connect.own_server && servers.get(id)) || new URL(connect.server).origin;

const Settings = z.object({ server: z.string().max(200) });

/** The settings of a plugin. An empty address, or the package's own, goes back to the package's. Null when it is kept. */
export async function setPlugin(c: Context<Vars>, about: Package) {
  const body = Settings.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Confira o endereço."), 400);
  if (!about.connect?.own_server) return c.json(words("Esse plugin não deixa trocar de servidor."), 400);
  const typed = body.data.server.trim(), server = typed ? serverOf(typed) : new URL(about.connect.server).origin;
  if (!server) return c.json(words("Confira o endereço. Fora da sua rede, ele precisa ser https."), 400);
  const userId = c.get("user")!.id;
  if (server === new URL(about.connect.server).origin)
    await db.delete(pluginSetting).where(and(eq(pluginSetting.userId, userId), eq(pluginSetting.pluginId, about.id)));
  else
    await db.insert(pluginSetting).values({ userId, pluginId: about.id, server })
      .onConflictDoUpdate({ target: [pluginSetting.userId, pluginSetting.pluginId], set: { server } });
  return null;
}

/** Starts it: `about` is the package whose platform it is. */
export async function connect(c: Context<Vars>, about: Package) {
  if (!about.connect) return c.json(words("Esse plugin não se conecta a uma plataforma."), 404);
  const server = placeOf(about.connect, about.id, await serversOf(c.get("user")!.id));
  try {
    return c.json({ url: await begin(c.get("user")!.id, about, server) });
  } catch (e) {
    return c.json(words((e as Error).message, "NOT_CONNECTED"), 502);
  }
}

/** The browser comes back here from the platform, and goes on to the dashboard. */
export async function connected(c: Context<Vars>) {
  const back = new URL("/plugins", env.publicUrl);
  try {
    back.searchParams.set("conectado", await finish(c.get("user")!.id, new URL(c.req.url)));
  } catch (e) {
    back.searchParams.set("erro", (e as Error).message);
  }
  return c.redirect(back.pathname + back.search);
}

/** The platform hears it too, when it answers; here it ends in any case. */
export async function disconnect(userId: string, plugin: string) {
  const [l] = await db.delete(platformLink).where(and(eq(platformLink.userId, userId), eq(platformLink.pluginId, plugin))).returning();
  if (!l) return;
  const t = tokensIn(l);
  if (!t) return;
  try {
    await fetch(l.server + l.path, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(PATIENCE_MS), headers: { authorization: `Bearer ${t.access}` } });
    const as = await discover(l.server);
    if (as.revocation_endpoint) await oauth.processRevocationResponse(await oauth.revocationRequest(as, { client_id: l.clientId }, oauth.None(), t.refresh ?? t.access, http()));
  } catch (e) {
    console.error(`platform: ${new URL(l.server).host}: ${(e as Error).message}`);
  }
}
