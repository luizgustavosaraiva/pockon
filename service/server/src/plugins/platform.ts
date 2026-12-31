import { tr, requestLanguage, wordsIn } from "../i18n";
// A plugin and its platform (docs/connecting-a-platform.md). The package says only where the platform is; the person
// presses "Conectar", the platform opens and they permit there (OAuth, by oauth4webapi). From then on the service passes
// messages on, both ways, and never knows what they mean: what the plugin asks goes to the platform with the person's
// token, and what the platform sends comes signed (Standard Webhooks) and waits for the gadget's next status answer.
import { and, ne, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import * as oauth from "oauth4webapi";
import { Webhook } from "standardwebhooks";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { device, platformEvent, platformLink, platformTranslator, pluginSetting } from "../db/schema";
import { env } from "../env";
import { gadgetOf } from "../gadget";
import { newer } from "../releases";
import { sealer } from "../seal";
import { serverOf } from "../address";
import { forgetVoice } from "../voice/kept";
import { Away, callIt, isRunning, pair, run, stop } from "../translator/run";
import { type Connect, type Package, translatorOf } from "./package";

const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });
const { seal, open } = sealer("platform");
type Link = typeof platformLink.$inferSelect;
type Device = typeof device.$inferSelect;
type Tokens = { access: string; refresh?: string; until?: number; header?: string; secret?: unknown }; // header: a login by code, whole; secret: what a pairing gave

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

type Translator = { code: string; version: string; signed: boolean };
type Login = { userId: string; gadget: string | null; about: Package; translator: Translator | null; connect: Connect; server: string; as: oauth.AuthorizationServer; client: oauth.Client; verifier: string; at: number };
const logins = new Map<string, Login>(); // by `state`; one that is not finished in time, or across a restart, starts again

const speak = (host: string) => tr("error.plugins.platform.rejected_the_connection_check_the", { value: host });

/** Where to send the person's browser. Throws words to show. */
async function begin(userId: string, about: Package, translator: Translator | null, server: string, gadget: string | null): Promise<string> {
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
    logins.set(state, { userId, gadget, about, translator, connect: about.connect!, server, as, client, verifier, at: Date.now() });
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

/** The connections of a plugin: of one gadget, or (null) the one of all that have none of their own. */
const linksOf = (userId: string, plugin: string, gadget: string | null) =>
  and(eq(platformLink.userId, userId), eq(platformLink.pluginId, plugin), gadget ? eq(platformLink.deviceId, gadget) : isNull(platformLink.deviceId));

/** The connection that a gadget uses: its own, or the one of all. */
async function linkOf(d: Device, plugin: string) {
  const at = and(eq(platformLink.userId, d.ownerId!), eq(platformLink.pluginId, plugin), or(eq(platformLink.deviceId, d.id), isNull(platformLink.deviceId)));
  const [l] = await db.select().from(platformLink).where(at).orderBy(sql`${platformLink.deviceId} is null`).limit(1);
  return l;
}

/** Puts a connection in the place of the one before, which it gives back. */
const replace = (userId: string, plugin: string, gadget: string | null, id: string | null, row?: typeof platformLink.$inferInsert, t?: Translator) =>
  db.transaction(async (tx) => {
    const before = await tx.delete(platformLink).where(and(linksOf(userId, plugin, gadget), id ? eq(platformLink.id, id) : undefined)).returning();
    if (row) await tx.insert(platformLink).values(row);
    if (row && t) await tx.insert(platformTranslator).values({ linkId: row.id, ...t });
    // What still waited for this gadget came from the account of all: it is not this one's.
    if (row && gadget) {
      const old = tx.select({ id: platformLink.id }).from(platformLink).where(linksOf(userId, plugin, null));
      await tx.delete(platformEvent).where(and(eq(platformEvent.deviceId, gadget), inArray(platformEvent.linkId, old)));
    }
    for (const b of before) stop(b.id);
    return before[0];
  });

async function translated(row: typeof platformLink.$inferInsert, t: Translator) {
  await replace(row.userId, row.pluginId, row.deviceId ?? null, null, row, t);
  await startTranslator(row.id);
}

/** What the platform calls it, among the person's other devices there. */
const called = (d: Device | null) => (!d ? "Pockon" : d.name ? `Pockon ${d.name}`.slice(0, 60) : `Pockon ${d.id.slice(0, 4).toUpperCase()}`);

/** A login by the code that the platform shows (package.ts, CodeLogin). Throws words to show. */
async function byCode(userId: string, about: Package, t: Translator, server: string, typed: string, gadget: Device | null) {
  const host = new URL(server).host, how = about.connect!.code!;
  // The person may paste the whole link that the platform shows, with the code in it.
  const code = (URL.canParse(typed) && new URL(typed).searchParams.get("code")) || typed;
  let r: Response, key: unknown;
  try {
    r = await fetch(server + how.path, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(PATIENCE_MS),
      headers: { "content-type": "application/json", origin: server },
      body: JSON.stringify(Object.fromEntries(Object.entries(how.send).map(([k, v]) => [k, v === "{code}" ? code : v === "{gadget}" ? called(gadget) : v]))),
    });
    key = r.ok ? (asJson((await readUpTo(r.body, BODY_MAX))?.toString("utf8") ?? "") as Record<string, unknown> | null)?.[how.key] : null;
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw new Error(tr("error.plugins.platform.didnt_respond_check_the_address", { value: host }));
  }
  if (!r.ok && r.status < 500) throw new Error(tr("error.plugins.platform.code_rejected_codes_expire_quickly"));
  if (typeof key !== "string" || !/^[\x21-\x7e]{1,2000}$/.test(key)) throw new Error(speak(host));
  const at = bound(userId, about.id);
  await translated(
    {
      id: crypto.randomUUID(), userId, pluginId: about.id, deviceId: gadget?.id ?? null, server, path: about.connect!.path, name: about.names[requestLanguage()] ?? about.names.en!,
      clientId: "", // no OAuth here
      tokens: seal(JSON.stringify({ access: how.value.replace("{key}", () => key as string), header: how.header } satisfies Tokens), at), secret: seal("", at),
    },
    t,
  );
}

/** A pairing (package.ts, Pairing): the plugin's translator makes it with the code, and what it gives is kept for it. */
async function byPairing(userId: string, about: Package, t: Translator, server: string, code: string, gadget: Device | null) {
  let made: Awaited<ReturnType<typeof pair>>;
  try {
    made = await pair({ name: `${about.id} ${t.version}`, server, code: t.code, hosts: about.connect!.pair!.hosts, own: about.connect!.own_server }, code, called(gadget));
  } catch (e) {
    console.error(`platform: ${about.id}: pairing: ${(e as Error).message}`);
    const { say, needs } = e as { say?: Record<string, unknown>; needs?: unknown }, why = say?.[requestLanguage()] ?? say?.en;
    throw Object.assign(
      new Error(typeof why === "string" && why ? why.slice(0, 300) : tr("error.plugins.platform.couldnt_connect_with_that_code")),
      needs === "address" ? { code: "NEEDS_ADDRESS" } : {},
    );
  }
  const at = bound(userId, about.id);
  await translated(
    {
      id: crypto.randomUUID(), userId, pluginId: about.id, deviceId: gadget?.id ?? null, server: made.server, path: about.connect!.path, name: about.names[requestLanguage()] ?? about.names.en!,
      clientId: "", hosts: about.connect!.pair!.hosts,
      tokens: seal(JSON.stringify({ access: "", secret: made.secret } satisfies Tokens), at), secret: seal("", at),
    },
    t,
  );
}

/** The person came back from the platform. */
async function finish(userId: string, url: URL): Promise<string> {
  const state = url.searchParams.get("state") ?? "", l = logins.get(state);
  if (!l || l.userId !== userId || Date.now() - l.at > LOGIN_FOR_MS) throw new Error(tr("error.plugins.platform.connection_timed_out_try_again"));
  logins.delete(state);
  const host = new URL(l.server).host;
  let tokens: Tokens;
  try {
    const params = oauth.validateAuthResponse(l.as, l.client, url, state);
    tokens = tokensOf(
      await oauth.processAuthorizationCodeResponse(l.as, l.client, await oauth.authorizationCodeGrantRequest(l.as, l.client, oauth.None(), params, redirectUri(), l.verifier, http())),
    );
  } catch (e) {
    if (e instanceof oauth.AuthorizationResponseError && e.error === "access_denied") throw new Error(tr("error.brain.services_api.you_denied_access_to_nothing", { value: host }));
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw new Error(speak(host));
  }
  const id = crypto.randomUUID(), secret = `whsec_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")}`;
  const receives = l.about.permissions.includes("messages:receive");
  const at = bound(userId, l.about.id);
  const row = {
    id, userId, pluginId: l.about.id, deviceId: l.gadget, server: l.server, path: l.connect.path, name: l.about.names[requestLanguage()] ?? l.about.names.en!,
    clientId: l.client.client_id, tokens: seal(JSON.stringify(tokens), at), secret: seal(secret, at),
  };
  // Kept before the platform hears the address: its first event may come before its answer. What waited came from the
  // connection before, and leaves with it.
  if (l.translator) return await translated(row, l.translator), l.about.id;
  const before = await replace(userId, l.about.id, l.gadget, null, row);
  const r = await fetch(l.server + l.connect.path, {
    method: "PUT",
    redirect: "error",
    signal: AbortSignal.timeout(PATIENCE_MS),
    headers: { authorization: `Bearer ${tokens.access}`, "content-type": "application/json" },
    body: JSON.stringify({ plugin: l.about.id, events: receives ? { url: `${env.publicUrl}/api/events/${id}`, secret } : null }),
  }).catch((e: Error) => e);
  if (r instanceof Error || !r.ok) {
    await replace(userId, l.about.id, l.gadget, id, before); // the one before still works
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

// ---------------------------------------------------------------- translators

async function startTranslator(id: string) {
  const [r] = await db.select().from(platformLink).innerJoin(platformTranslator, eq(platformTranslator.linkId, platformLink.id)).where(eq(platformLink.id, id));
  if (!r || r.platform_link.lost) return;
  const t = r.platform_translator;
  run(id, {
    name: `${r.platform_link.pluginId} ${t.version}`,
    server: r.platform_link.server,
    code: t.code,
    kept: t.kept,
    hosts: r.platform_link.hosts ?? undefined,
    secret: tokensIn(r.platform_link)?.secret,
    over: () => lose(r.platform_link),
    fixed: !!tokensIn(r.platform_link)?.header,
    async login(over) {
      const [l] = await db.select().from(platformLink).where(eq(platformLink.id, id));
      const had = l && !l.lost ? tokensIn(l) : null;
      if (!l || !had) return null;
      if (had.secret !== undefined) return over ? lose(l) : {};
      if (had.header) return over ? lose(l) : { [had.header]: had.access };
      const late = had.until !== undefined && had.until < Date.now() + 30_000;
      const token = over || late ? await renew(l) : had.access;
      return token ? { authorization: `Bearer ${token}` } : null;
    },
    async send(said) {
      const e = Event.safeParse(said);
      if (!e.success) throw new Error(`send: ${z.prettifyError(e.error)}`);
      const [l] = await db.select().from(platformLink).where(eq(platformLink.id, id));
      const why = l && (await deliver(l, e.data, crypto.randomUUID())).error;
      if (why) throw new Error(`send: ${why}`);
    },
    async gadgets() {
      const [l] = await db.select().from(platformLink).where(eq(platformLink.id, id));
      return l ? (await withPlugin(l)).map((d) => ({ id: d.id, name: d.name, language: d.language })) : [];
    },
    async siblings() {
      const [l] = await db.select().from(platformLink).innerJoin(platformTranslator, eq(platformTranslator.linkId, platformLink.id)).where(eq(platformLink.id, id));
      if (!l) return [];
      const { userId, pluginId, server } = l.platform_link;
      // One that nobody reviewed hears nothing from a reviewed one, nor the other way round.
      const all = await db.select({ id: platformLink.id }).from(platformLink).innerJoin(platformTranslator, eq(platformTranslator.linkId, platformLink.id))
        .where(and(eq(platformLink.userId, userId), eq(platformLink.pluginId, pluginId), eq(platformLink.server, server), eq(platformTranslator.signed, l.platform_translator.signed), ne(platformLink.id, id)));
      return all.map((x) => x.id);
    },
    async keep(state) {
      await db.update(platformTranslator).set({ kept: state }).where(eq(platformTranslator.linkId, id));
    },
  });
}

/** A newer package of a connected plugin: its translator takes the place of the one that runs. One that nobody reviewed
 *  never takes the place of a reviewed one: it would get the person's login. */
export async function renewTranslators(about: Package, file: () => Promise<Uint8Array | undefined>, userId?: string) {
  if (!about.translates) return;
  const rows = await db
    .select({ id: platformLink.id, version: platformTranslator.version, signed: platformTranslator.signed })
    .from(platformLink)
    .innerJoin(platformTranslator, eq(platformTranslator.linkId, platformLink.id))
    .where(and(eq(platformLink.pluginId, about.id), userId ? eq(platformLink.userId, userId) : undefined));
  const old = rows.filter((r) => newer(about.version, r.version) && (about.signed || !r.signed));
  const bytes = old.length ? await file() : undefined, code = bytes && translatorOf(bytes);
  if (!code) return;
  for (const r of old) {
    await db.update(platformTranslator).set({ code, version: about.version, signed: about.signed }).where(eq(platformTranslator.linkId, r.id));
    if (about.signed && about.connect?.pair) await db.update(platformLink).set({ hosts: about.connect.pair.hosts }).where(eq(platformLink.id, r.id));
    await startTranslator(r.id);
  }
}

/** All of them, when the service starts. */
export async function startTranslators() {
  for (const r of await db.select({ id: platformTranslator.linkId }).from(platformTranslator)) if (!isRunning(r.id)) await startTranslator(r.id);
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
  fr: {
    connect: "Connectez ce plugin dans le dashboard, sous Plugins.",
    again: "La connexion a expiré. Reconnectez ce plugin dans le dashboard, sous Plugins.",
    away: (h: string) => `${h} n'a pas répondu. Réessayez.`,
    error: (h: string, n: number) => `${h} a renvoyé l'erreur ${n}.`,
    long: (h: string) => `${h} a envoyé trop de données.`,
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
  if (!d) return c.json(words(tr("error.devices.unknown_gadget_register_again"), "UNKNOWN_DEVICE"), 401);
  if (!d.ownerId) return c.json(words(tr("error.plugins.platform.this_gadget_has_no_owner")), 409);
  const say = SAY[wordsIn(d.language)];
  const data = await readUpTo(c.req.raw.body, ASK_MAX);
  if (!data?.length) return c.json(words(tr("error.plugins.platform.empty_or_oversized_request")), 400);
  const l = await linkOf(d, c.req.param("id"));
  if (!l) return c.text(say.connect, 424);
  if (l.lost) return c.text(say.again, 424);
  const host = new URL(l.server).host;
  if (isRunning(l.id))
    try {
      const said = await callIt(l.id, "ask", asJson(data.toString("utf8")), { id: d.id, name: d.name, language: d.language });
      const answer = Buffer.from(typeof said === "string" ? said : JSON.stringify(said ?? null));
      if (answer.length > DATA_MAX) return c.text(say.long(host), 424);
      return new Response(new Uint8Array(answer), { headers: { "content-type": "application/octet-stream" } });
    } catch (e) {
      // Its own words are for the log: they are in no language of the person's.
      if (!(e instanceof Away)) console.error(`translator: ${l.pluginId}: ${(e as Error).message}`);
      const [now] = await db.select({ lost: platformLink.lost }).from(platformLink).where(eq(platformLink.id, l.id));
      return now?.lost ? c.text(say.again, 424) : c.text(say.away(host), 424);
    }
  try {
    const r = await toPlatform(l, "POST", JSON.stringify({ gadget: { id: d.id, name: d.name, language: d.language }, data: asJson(data.toString("utf8")) }));
    if (!r) return c.text(say.again, 424);
    if (!r.ok) return c.text(say.error(host, r.status), 424);
    const answer = await readUpTo(r.body, DATA_MAX);
    if (!answer) return c.text(say.long(host), 424);
    return new Response(new Uint8Array(answer), { headers: { "content-type": "application/octet-stream" } });
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    return c.text(say.away(host), 424);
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
  const r = await deliver(l, body.data, c.req.header("webhook-id")!.slice(0, 200));
  if (r.error !== undefined) return c.json({ error: r.error }, r.status, r.status === 429 ? { "retry-after": "10" } : {});
  return c.json({ gadgets: r.gadgets }, 202);
});

/** The gadgets that this connection is for and that have the plugin on. */
async function withPlugin(l: Link) {
  const on = (await db.select().from(device).where(and(eq(device.ownerId, l.userId), l.deviceId ? eq(device.id, l.deviceId) : undefined)))
    .filter((d) => d.plugins?.list.some((p) => p.id === l.pluginId && p.state === "on"));
  if (l.deviceId || !on.length) return on;
  const own = await db.select({ id: platformLink.deviceId }).from(platformLink)
    .where(and(eq(platformLink.userId, l.userId), eq(platformLink.pluginId, l.pluginId), isNotNull(platformLink.deviceId)));
  return on.filter((d) => !own.some((o) => o.id === d.id));
}

type Delivered = { gadgets: number; error?: undefined } | { error: string; status: 413 | 429 };

/** Keeps an event for the person's gadgets that have the plugin on. */
async function deliver(l: Link, e: z.infer<typeof Event>, messageId: string): Promise<Delivered> {
  const data = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
  // Whole in the gadget's hands, and escaped in the answer that takes it there (gadget/src/cloud.c, REPLY_LEN).
  if (Buffer.byteLength(data) > DATA_MAX || Buffer.byteLength(JSON.stringify(data)) > 2 * DATA_MAX + 2) return { error: `"data" goes up to ${DATA_MAX} bytes.`, status: 413 };
  const recent = (sent.get(l.id) ?? []).filter((t) => Date.now() - t < 60_000);
  if (recent.length >= PER_MINUTE) return { error: `Up to ${PER_MINUTE} events a minute.`, status: 429 };
  sent.set(l.id, [...recent, Date.now()]);

  const to = (await withPlugin(l)).filter((d) => !e.gadget || d.id === e.gadget);
  const expiresAt = new Date(Date.now() + e.ttl * 1000);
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
  return { gadgets: to.length };
}

// ---------------------------------------------------------------- the dashboard's side

/** What the plugin's platform tells of itself (GET), as JSON, on each of its connections. */
export async function askPlatform(userId: string, plugin: string): Promise<unknown[]> {
  const links = await db.select().from(platformLink).where(and(eq(platformLink.userId, userId), eq(platformLink.pluginId, plugin))).orderBy(asc(platformLink.createdAt));
  const told = await Promise.allSettled(links.filter((l) => !l.lost).map(askOne));
  const said = told.flatMap((t) => (t.status === "fulfilled" ? [t.value] : [])), wrong = told.find((t) => t.status === "rejected");
  if (wrong && !said.length) throw wrong.reason;
  return said;
}

async function askOne(l: Link): Promise<unknown> {
  const host = new URL(l.server).host;
  const away = () => new Error(tr("error.plugins.away", { host }));
  if (isRunning(l.id))
    return callIt(l.id, "speakers").then((speakers) => ({ speakers }), () => {
      throw away();
    });
  let answer: Buffer | null;
  try {
    const r = await toPlatform(l, "GET");
    if (!r?.ok) return null;
    answer = await readUpTo(r.body, BODY_MAX);
  } catch (e) {
    console.error(`platform: ${host}: ${(e as Error).message}`);
    throw away();
  }
  return answer && asJson(answer.toString("utf8"));
}

export async function connectionsOf(userId: string) {
  const rows = await db.select().from(platformLink).where(eq(platformLink.userId, userId)).orderBy(asc(platformLink.createdAt));
  return rows.map((l) => ({ plugin: l.pluginId, gadget: l.deviceId, name: l.name, server: l.server, lost: l.lost || !tokensIn(l), at: l.createdAt.toISOString() }));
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
  if (!body.success) return c.json(words(tr("error.plugins.platform.check_the_address")), 400);
  if (!about.connect?.own_server) return c.json(words(tr("error.plugins.platform.this_plugin_doesnt_allow_changing")), 400);
  const typed = body.data.server.trim(), server = typed ? serverOf(typed) : new URL(about.connect.server).origin;
  if (!server) return c.json(words(tr("error.plugins.platform.check_the_address_outside_your")), 400);
  const userId = c.get("user")!.id;
  if (server === new URL(about.connect.server).origin)
    await db.delete(pluginSetting).where(and(eq(pluginSetting.userId, userId), eq(pluginSetting.pluginId, about.id)));
  else
    await db.insert(pluginSetting).values({ userId, pluginId: about.id, server })
      .onConflictDoUpdate({ target: [pluginSetting.userId, pluginSetting.pluginId], set: { server } });
  return null;
}

const Typed = z.object({ code: z.string().trim().min(1).max(4096) }); // a pairing code may carry keys
const For = z.object({ gadget: z.string().max(64).optional() });

/** Starts it: `about` is the package whose platform it is. */
export async function connect(c: Context<Vars>, about: Package, file: () => Promise<Uint8Array | undefined>) {
  if (!about.connect) return c.json(words(tr("error.plugins.platform.this_plugin_doesnt_connect_to")), 404);
  const server = placeOf(about.connect, about.id, await serversOf(c.get("user")!.id));
  const userId = c.get("user")!.id;
  // The body is only read here: a login by its page has none, or only the gadget.
  const body: unknown = await c.req.json().catch(() => ({}));
  const id = For.safeParse(body).data?.gadget;
  const [gadget = null] = id ? await db.select().from(device).where(and(eq(device.id, id), eq(device.ownerId, userId))) : [];
  if (id && !gadget) return c.json(words(tr("error.plugins.platform.this_gadget_is_no_longer")), 404);
  try {
    const bytes = about.translates ? await file() : undefined, js = bytes && translatorOf(bytes);
    if (about.translates && !js) throw new Error(tr("error.plugins.index.this_plugin_is_no_longer"));
    const t = js ? { code: js, version: about.version, signed: about.signed } : null;
    if (!about.connect.code && !about.connect.pair) return c.json({ url: await begin(userId, about, t, server, gadget?.id ?? null) });
    const typed = Typed.safeParse(body);
    if (!typed.success) return c.json(words(tr("error.plugins.platform.enter_the_code_shown_on"), "NEEDS_CODE"), 400);
    await (about.connect.pair ? byPairing : byCode)(userId, about, t!, server, typed.data.code, gadget);
    return c.json({ url: `/plugins/instalados?conectado=${about.id}` });
  } catch (e) {
    return c.json(words((e as Error).message, (e as { code?: string }).code === "NEEDS_ADDRESS" ? "NEEDS_ADDRESS" : "NOT_CONNECTED"), 424);
  }
}

/** The browser comes back here from the platform, and goes on to the dashboard. */
export async function connected(c: Context<Vars>) {
  const back = new URL("/plugins/instalados", env.publicUrl);
  try {
    back.searchParams.set("conectado", await finish(c.get("user")!.id, new URL(c.req.url)));
  } catch (e) {
    back.searchParams.set("erro", (e as Error).message);
  }
  return c.redirect(back.pathname + back.search);
}

/** The platform hears it too, when it answers; here it ends in any case. */
export async function disconnect(userId: string, plugin: string, gadget: string | null) {
  const [l] = await db.delete(platformLink).where(linksOf(userId, plugin, gadget)).returning();
  if (l) await forgetVoice(userId), await end(l);
}

/** A gadget that leaves the account takes its own connections with it. */
export async function leave(gadget: string) {
  for (const l of await db.delete(platformLink).where(eq(platformLink.deviceId, gadget)).returning()) await forgetVoice(l.userId), await end(l);
}

async function end(l: Link) {
  const translated = isRunning(l.id);
  stop(l.id);
  const t = tokensIn(l);
  if (!t || !l.clientId) return; // a login by code has nowhere to be given back: the person takes it out there

  try {
    if (!translated) await fetch(l.server + l.path, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(PATIENCE_MS), headers: { authorization: `Bearer ${t.access}` } });
    const as = await discover(l.server);
    if (as.revocation_endpoint) await oauth.processRevocationResponse(await oauth.revocationRequest(as, { client_id: l.clientId }, oauth.None(), t.refresh ?? t.access, http()));
  } catch (e) {
    console.error(`platform: ${new URL(l.server).host}: ${(e as Error).message}`);
  }
}
