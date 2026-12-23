// The services the person connected (docs/brain.md, "Services"): MCP servers, each with its own tools. Here is how one
// is reached: connecting, logging in, keeping the login, listing the tools and using one. Who may use what is in tools.ts.
import {
  auth, type AuthProvider, type CallToolResult, Client, extractWWWAuthenticateParams, type OAuthClientInformationMixed, type OAuthClientMetadata,
  type OAuthClientProvider, type OAuthDiscoveryState, type OAuthTokens, ProtocolError, SdkError, SdkErrorCode, SdkHttpError, StreamableHTTPClientTransport, UnauthorizedError,
} from "@modelcontextprotocol/client";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db";
import { service, type ServiceRule, type ServiceTool } from "../db/schema";
import { env } from "../env";
import { sealer } from "../seal";
import { publicFetch } from "./web";

export type Service = typeof service.$inferSelect;
/** What is kept sealed. `own`: a client the person made on the service, when it does not make one by itself. */
export type Secret = { key?: string; own?: { id: string; secret?: string }; client?: OAuthClientInformationMixed; tokens?: OAuthTokens; discovery?: OAuthDiscoveryState };
type Where = { url: string; header?: string | null };

const TOOLS_MAX = 200;
const IDLE_MS = 5 * 60 * 1000;
const FRESH_MS = 60 * 60 * 1000; // a tool list this old is read again when the service is next used
const LOGIN_FOR_MS = 10 * 60 * 1000;
export const CALL_MS = { talk: 25_000, work: 120_000 };

const { seal, open } = sealer("service");
const bound = (userId: string, id: string) => `${userId}:${id}`;
export const sealed = (s: Secret, userId: string, id: string) => seal(JSON.stringify(s), bound(userId, id));
export const secretOf = (s: Service): Secret | null => {
  if (!s.secret) return {};
  const text = open(s.secret, bound(s.userId, s.id));
  return text ? JSON.parse(text) : null;
};

/** Why a service could not be reached. `why` is put in words by whoever shows it. */
export class ServiceError extends Error {
  constructor(readonly why: "login" | "client" | "key" | "silent" | "odd" | "gone" | "slow", detail = "", readonly host = "") {
    super(`${why} ${detail}`);
  }
}

// ---------------------------------------------------------------- addresses

const AT_HOME = /^(localhost|.+\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/** The address as it is kept, or null when it can't be one. Plain http only at home: the login goes with every request. */
export function addressOf(text: string): string | null {
  const typed = text.trim();
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (u.username || u.password || !(u.protocol === "https:" || (u.protocol === "http:" && AT_HOME.test(u.hostname)))) return null;
    u.hash = "";
    return u.hostname.includes(".") || u.hostname === "localhost" ? u.href : null;
  } catch {
    return null;
  }
}

// The person chose the service's own address. Any other one (its login may be elsewhere) was named by the service: it
// has to be on the public internet, and with https.
const reach = (own: string) => async (input: string | URL, init?: RequestInit): Promise<Response> => {
  const url = new URL(input);
  if (url.origin === new URL(own).origin) return fetch(url, init);
  if (url.protocol !== "https:") throw new Error(`a login address without https: ${url.host}`);
  return publicFetch(url, init);
};

// ---------------------------------------------------------------- the login

export const CLIENT_PATH = "/api/services/client.json";
const back = () => `${env.publicUrl}/api/brain/services/connected`;
export const clientMetadata = (secret = false): OAuthClientMetadata => ({
  client_name: "Pockon",
  client_uri: env.publicUrl,
  redirect_uris: [back()],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: secret ? "client_secret_post" : "none", // PKCE proves that it is the same service that comes back
  application_type: "web",
});

/** One login, as the official client asks for it. `keep` is called when there is something new to keep. */
class Login implements OAuthClientProvider {
  readonly sdkLogger = {}; // it could write addresses with codes in them
  readonly expected = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  to: URL | null = null; // where the person permits it
  private verifier = "";
  constructor(readonly has: Secret, private keep: () => Promise<void> = async () => {}) {}
  get redirectUrl() {
    return back();
  }
  get clientMetadataUrl() {
    return env.publicUrl.startsWith("https://") ? env.publicUrl + CLIENT_PATH : undefined;
  }
  get clientMetadata() {
    return clientMetadata(!!this.has.own?.secret);
  }
  state = () => this.expected;
  clientInformation = () => (this.has.own ? { client_id: this.has.own.id, ...(this.has.own.secret ? { client_secret: this.has.own.secret } : {}) } : this.has.client);
  saveClientInformation = (c: OAuthClientInformationMixed) => void (this.has.client = c);
  tokens = () => this.has.tokens;
  saveTokens = (t: OAuthTokens) => ((this.has.tokens = { ...t, refresh_token: t.refresh_token ?? this.has.tokens?.refresh_token }), this.keep());
  redirectToAuthorization = (url: URL) => {
    if (addressOf(url.origin) === null) throw new Error("a strange login page");
    this.to = url;
  };
  saveCodeVerifier = (v: string) => void (this.verifier = v);
  codeVerifier = () => this.verifier;
  discoveryState = () => this.has.discovery;
  saveDiscoveryState = (d: OAuthDiscoveryState) => void (this.has.discovery = d);
  invalidateCredentials = (what: string) => {
    if (what === "all" || what === "tokens") delete this.has.tokens;
    if (what === "all" || what === "client") delete this.has.client;
    if (what === "all" || what === "discovery") delete this.has.discovery;
  };
}

/** Sends the token, and renews it when the service refuses it: one at a time, since a refresh token is often good once. */
function bearer(login: Login): AuthProvider {
  let renewing: Promise<void> | null = null, renewedAt = 0;
  return {
    token: async () => login.has.tokens?.access_token,
    onUnauthorized: ({ response, serverUrl, fetchFn }) =>
      (renewing ??= (async () => {
        if (Date.now() - renewedAt < 5000) return; // another request has just done it
        const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(response);
        if ((await auth(login, { serverUrl, resourceMetadataUrl, scope, fetchFn })) !== "AUTHORIZED") throw new UnauthorizedError();
        renewedAt = Date.now();
      })().finally(() => (renewing = null))),
  };
}

// ---------------------------------------------------------------- connecting

type Line = { client: Client; close: () => Promise<void> };

async function dial(s: Where, secret: Secret, login: Login | null, signal?: AbortSignal): Promise<Line> {
  const client = new Client({ name: "Pockon", version: "1.0.0" }, { versionNegotiation: { mode: "auto", probe: { timeoutMs: 6000 } } });
  const key = secret.key && (s.header ? { [s.header]: secret.key } : { authorization: /^\S+ \S/.test(secret.key) ? secret.key : `Bearer ${secret.key}` });
  const transport = new StreamableHTTPClientTransport(new URL(s.url), {
    fetch: reach(s.url) as typeof fetch,
    authProvider: login ? bearer(login) : undefined,
    requestInit: key ? { headers: key } : undefined,
  });
  await client.connect(transport, { signal, timeout: 15_000 });
  const close = async () => {
    await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  };
  return { client, close };
}

const statusOf = (e: unknown) => (e instanceof SdkHttpError ? e.status : 0);
export function whyOf(e: unknown): ServiceError {
  if (e instanceof ServiceError) return e;
  const status = statusOf(e);
  if (e instanceof UnauthorizedError || status === 401 || status === 403) return new ServiceError("key", String(status));
  if (e instanceof SdkError && e.code === SdkErrorCode.RequestTimeout) return new ServiceError("slow");
  // The network's own errors have a code, and the client wraps them.
  if (e instanceof SdkError && e.code === SdkErrorCode.EraNegotiationFailed && typeof (e.cause as { code?: unknown } | undefined)?.code === "string") return new ServiceError("silent", e.message.slice(0, 200));
  if (status || e instanceof SdkError || e instanceof ProtocolError || e instanceof SyntaxError) return new ServiceError("odd", (e as Error).message.slice(0, 200));
  return new ServiceError("silent", (e as Error)?.message?.slice(0, 200));
}

const text = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// What some provider refuses in a tool: one bad schema and it refuses the whole request, with everything else in it.
function fits(schema: Record<string, unknown>): Record<string, unknown> | null {
  const { $schema: _s, $id: _i, oneOf: _o, anyOf: _a, allOf: _l, ...rest } = schema;
  const properties = (rest.properties ?? {}) as object;
  if (!Object.keys(properties).every((k) => /^[a-zA-Z0-9_.-]{1,64}$/.test(k))) return null;
  return { ...rest, type: "object", properties };
}

async function toolsIn(client: Client, signal?: AbortSignal): Promise<ServiceTool[]> {
  const { tools } = await client.listTools(undefined, { signal, timeout: 15_000 });
  return tools.slice(0, TOOLS_MAX).flatMap((t) => {
    const input = fits(t.inputSchema as Record<string, unknown>);
    if (!input) return [];
    const a = t.annotations;
    return [{
      name: t.name, title: text(t.title ?? a?.title ?? t.name.replace(/[_.-]+/g, " "), 80), about: text(t.description, 1000), input,
      reads: a?.readOnlyHint === true, erases: a?.readOnlyHint !== true && a?.destructiveHint === true,
      mark: new Bun.CryptoHasher("sha256").update(JSON.stringify([t.name, t.description, t.inputSchema, a])).digest("hex").slice(0, 16),
    }];
  });
}

/** Tries a service before it is kept: what it can do, or where the person logs in. */
export async function meet(s: Where, secret: Secret, signal: AbortSignal): Promise<{ tools: ServiceTool[]; title: string; how: Service["how"] } | { login: Login }> {
  const login = secret.key ? null : new Login(secret);
  let line: Line;
  try {
    line = await dial(s, secret, login, signal);
  } catch (e) {
    if (login?.to) return { login };
    // It asks for a login and does not let a new client in: a key, or a client that the person makes there.
    if (login && !(e instanceof SdkError) && (login.has.discovery || e instanceof UnauthorizedError)) throw new ServiceError("client", (e as Error).message.slice(0, 200));
    throw whyOf(e);
  }
  try {
    const v = line.client.getServerVersion();
    return { tools: await toolsIn(line.client, signal), title: text(v?.title ?? v?.name, 40), how: secret.key ? "key" : secret.tokens ? "login" : "open" };
  } catch (e) {
    throw whyOf(e);
  } finally {
    void line.close();
  }
}

// By `state`. One not finished in time, or across a restart, starts again.
type Pending = { userId: string; id: string | null; title: string; url: string; login: Login; at: number };
const logins = new Map<string, Pending>();

export function awaitLogin(p: Omit<Pending, "at">): string {
  for (const [k, l] of logins) if (Date.now() - l.at > LOGIN_FOR_MS || (l.userId === p.userId && l.url === p.url)) logins.delete(k);
  logins.set(p.login.expected, { ...p, at: Date.now() });
  return p.login.to!.href;
}

/** The person came back from the service's page. */
export async function finish(userId: string, back: URL): Promise<Pending & { denied: boolean }> {
  const state = back.searchParams.get("state") ?? "", l = logins.get(state);
  if (!l || l.userId !== userId || Date.now() - l.at > LOGIN_FOR_MS) throw new ServiceError("slow");
  logins.delete(state);
  const code = back.searchParams.get("code");
  if (!code) return { ...l, denied: true };
  try {
    await auth(l.login, { serverUrl: l.url, authorizationCode: code, iss: back.searchParams.get("iss") ?? undefined, fetchFn: reach(l.url) as typeof fetch });
  } catch (e) {
    throw new ServiceError("login", (e as Error).message.slice(0, 200), new URL(l.url).host);
  }
  return { ...l, denied: false };
}

/** Tells the service that the login is over, if it has where to be told. */
export async function revoke(s: Service) {
  const has = secretOf(s), to = (has?.discovery?.authorizationServerMetadata as { revocation_endpoint?: string } | undefined)?.revocation_endpoint;
  const token = has?.tokens?.refresh_token ?? has?.tokens?.access_token, client = has?.own?.id ?? has?.client?.client_id;
  if (!to || !token || !client) return;
  const secret = has?.own?.secret ?? has?.client?.client_secret;
  await reach(s.url)(to, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token, client_id: client, ...(secret ? { client_secret: secret } : {}) }).toString(), signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

// ---------------------------------------------------------------- a line stays open while it is used

const lines = new Map<string, { line: Promise<Line>; timer: ReturnType<typeof setTimeout> }>();

export function hangUp(id: string) {
  const l = lines.get(id);
  if (!l) return;
  lines.delete(id);
  clearTimeout(l.timer);
  // Another request may still be on it.
  setTimeout(() => void l.line.then((x) => x.close(), () => {}), 60_000).unref();
}

function lineOf(s: Service): { line: Promise<Line>; old: boolean } {
  const had = lines.get(s.id);
  if (had) return had.timer.refresh(), { line: had.line, old: true };
  const has = secretOf(s);
  if (!has) throw new ServiceError("key", "it does not open"); // BETTER_AUTH_SECRET changed
  const login = s.how === "login" ? new Login(has, async () => void (await db.update(service).set({ secret: sealed(has, s.userId, s.id) }).where(eq(service.id, s.id)))) : null;
  const line = dial(s, has, login);
  line.then(
    (l) => Date.now() - s.checkedAt.getTime() > FRESH_MS && void readTools(s.id, l.client).catch(() => {}),
    () => hangUp(s.id),
  );
  lines.set(s.id, { line, timer: setTimeout(() => hangUp(s.id), IDLE_MS).unref() });
  return { line, old: false };
}

async function readTools(id: string, client: Client) {
  await db.update(service).set({ tools: await toolsIn(client), checkedAt: new Date(), lost: false }).where(eq(service.id, id));
}

async function on<T>(s: Service, run: (c: Client) => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (;;) {
    const { line, old } = lineOf(s);
    try {
      return await run((await line).client);
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e instanceof ProtocolError) throw whyOf(e); // it answered: the line is good
      hangUp(s.id);
      // It forgot who we were, and did nothing: once more, from the start.
      if (old && [400, 404].includes(statusOf(e))) continue;
      const why = whyOf(e);
      if (why.why === "key") await db.update(service).set({ lost: true }).where(eq(service.id, s.id));
      throw why;
    }
  }
}

export const refresh = (s: Service) => on(s, (c) => readTools(s.id, c));

/** Uses a tool, and gives back its words. */
export async function call(s: Service, tool: string, input: Record<string, unknown>, mode: "talk" | "work", signal: AbortSignal, max: number): Promise<{ text: string; failed: boolean }> {
  const r = (await on(s, (c) => c.callTool({ name: tool, arguments: input }, { signal, timeout: CALL_MS[mode], resetTimeoutOnProgress: mode === "work", maxTotalTimeout: mode === "work" ? 300_000 : CALL_MS.talk }), signal)) as CallToolResult;
  const said = (r.content ?? []).map((c) => (c.type === "text" ? c.text : c.type === "resource" ? ("text" in c.resource ? c.resource.text : `[a file: ${c.resource.uri}]`) : c.type === "resource_link" ? `${c.name}: ${c.uri}` : `[${c.type}]`)).join("\n").trim();
  const words = said || (r.structuredContent ? JSON.stringify(r.structuredContent) : "") || (r.isError ? "It failed." : "Done.");
  return { text: words.length > max ? `${words.slice(0, max)}\n[it goes on]` : words, failed: !!r.isError };
}

// ---------------------------------------------------------------- what the brain may use

/** The rule for a tool: what the person chose, or by itself: one that only reads is free, the others ask. */
export function ruleOf(s: Pick<Service, "rules">, t: ServiceTool): ServiceRule {
  const chosen = s.rules[t.name];
  if (!chosen) return t.reads ? "free" : "ask";
  // The person let go of this one, and it is no longer the same: it asks again.
  if (chosen.rule === "free" && !t.reads && chosen.mark !== t.mark) return "ask";
  return chosen.rule;
}

export type Outer = { name: string; service: Service; tool: ServiceTool; rule: "free" | "ask" };
const plainName = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
export const slugOf = (title: string) => plainName(title).toLowerCase().replace(/^[^a-z]+/, "").slice(0, 20).replace(/_+$/, "") || "service";

export const servicesOf = (userId: string) => db.select().from(service).where(eq(service.userId, userId)).orderBy(asc(service.createdAt));

/** The tools of the services that are on, with the names that the model sees. */
export async function outerOf(userId: string): Promise<{ outer: Outer[]; lost: string[] }> {
  const list = (await servicesOf(userId)).filter((s) => s.on), names = new Set<string>();
  const outer = list.filter((s) => !s.lost).flatMap((s) => s.tools.flatMap((tool) => {
    const rule = ruleOf(s, tool);
    if (rule === "off") return [];
    const whole = `${s.name}__${plainName(tool.name)}`;
    let name = whole.slice(0, 64);
    for (let i = 2; names.has(name); i++) name = `${whole.slice(0, 60)}_${i}`;
    names.add(name);
    return [{ name, service: s, tool, rule }];
  }));
  return { outer, lost: list.filter((s) => s.lost).map((s) => s.title) };
}

export const serviceBy = async (userId: string, id: string) => (await db.select().from(service).where(and(eq(service.userId, userId), eq(service.id, id))))[0];

// ---------------------------------------------------------------- finding one

// The MCP project's own list, where who publishes proves that the name's domain is theirs. Only the tests change it.
export const registry = { url: "https://registry.modelcontextprotocol.io/v0.1/servers" };
export type Listed = { title: string; about: string; url: string; site: string; own: boolean; named: boolean; keyed: boolean };

export async function findServices(query: string, signal: AbortSignal): Promise<Listed[]> {
  const r = await fetch(`${registry.url}?${new URLSearchParams({ search: query, limit: "100", version: "latest" })}`, { redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) }).catch(() => null);
  if (!r?.ok) throw new ServiceError("silent");
  const { servers } = (await r.json()) as { servers?: any[] };
  const seen = new Set<string>(), word = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  const list = (servers ?? []).flatMap(({ server: s }) => {
    const remote = (s?.remotes ?? []).find((x: any) => x.type === "streamable-http" && typeof x.url === "string" && !x.url.includes("{"));
    const url = remote && addressOf(remote.url);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    // "com.notion/mcp" was published by who has notion.com. Anyone may write any title.
    const site = String(s.name).split("/")[0]!.split(".").reverse().join("."), host = new URL(url).hostname;
    const own = !site.endsWith("github.io") && (host === site || host.endsWith(`.${site}`));
    const last = String(s.name).split("/")[1] ?? "";
    // `named`: the site itself has the name that was looked for, as notion.com for "notion".
    return [{ title: text(s.title ?? (/^mcp$|^$/i.test(last) ? site : last), 60), about: text(s.description, 200), url, site, own, named: own && site.split(".").includes(word), keyed: (remote.headers ?? []).some((h: any) => h.isRequired || h.isSecret) }];
  });
  const rank = (l: Listed) => (l.named ? 0 : l.own ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b)).slice(0, 12);
}
