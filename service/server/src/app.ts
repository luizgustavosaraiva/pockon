import { tr, preferred, withLanguage } from "./i18n";
// The HTTP routes: the login's, the dashboard's API and the built dashboard itself.
import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { auth, hasOwner, type Session } from "./auth";
import { CLIENT_PATH, clientMetadata } from "./brain/services";
import { brainApi } from "./brain/api";
import { callsApi } from "./calls";
import { computerStatus } from "./computer";
import { dashboardApi, gadgetApi } from "./devices";
import { keysApi, publicApi } from "./messages";
import { env } from "./env";
import { hooks } from "./hooks";
import { mcp } from "./mcp";
import { connectionsApi, forgetUnusedClients } from "./oauth";
import { filesApi } from "./files";
import { gadgetPlugins, pluginsApi } from "./plugins";
import { eventsApi, gadgetPlatform } from "./plugins/platform";
import { storeStatus } from "./plugins/store";
import { gadgetRecordings, recordingsApi } from "./recordings";
import { releasesStatus } from "./releases";
import { aiApi } from "./voice/settings";
import { webhooksApi, webhooksIn } from "./webhooks";

type Vars = { Variables: { user: Session["user"] | null; session: Session["session"] | null } };

export const app = new Hono<Vars>();
app.use("*", (c, next) => withLanguage(preferred(c.req.header("Accept-Language")), next));
// A browser that opened it with https once never tries this address without it again, for half a year.
if (env.publicUrl.startsWith("https:"))
  app.use("*", async (c, next) => {
    await next();
    c.header("Strict-Transport-Security", "max-age=15552000");
  });

// The gadget's API comes first and has no login session: a gadget sends its own token.
app.route("/api/device", gadgetApi);
app.route("/api/device", gadgetPlugins);
app.route("/api/device", gadgetPlatform);
app.route("/api/device", gadgetRecordings);
// A platform's events: each one signed, with no login session.
app.route("/api/events", eventsApi);
// The public API (docs/api.md) has no login session either: an API key.
publicApi.route("/hooks", hooks);
app.route("/api/v1", publicApi);
// What other systems send as they already do: the secret is in the address (docs/webhooks.md).
app.route("/w", webhooksIn);
// The same for agents that speak MCP (docs/mcp.md), with the same keys.
app.all("/mcp", (c) => mcp(c.req.raw));

// How an agent finds the login (RFC 8414 and 9728). Public, and read by agents that run in a browser too. What is not
// there is a 404: never the dashboard's page.
app.get("/.well-known/*", async (c) => {
  const res = await auth.handler(c.req.raw);
  if (!res.ok) return c.json({ error: tr("error.app.this_path_doesnt_exist") }, 404);
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(res.body, { status: res.status, headers });
});

app.use("/api/*", async (c, next) => {
  const s = await auth.api.getSession({ headers: c.req.raw.headers });
  c.set("user", s?.user ?? null);
  c.set("session", s?.session ?? null);
  await next();
});

// The owner's account needs the setup code (SETUP_CODE). It goes in the sign-up's body as "setupCode".
app.post("/api/auth/sign-up/email", async (c, next) => {
  if (!env.setupCode || (await hasOwner())) return next();
  const body = (await c.req.raw
    .clone()
    .json()
    .catch(() => ({}))) as { setupCode?: unknown };
  if (!sameText(String(body.setupCode ?? ""), env.setupCode))
    return c.json(
      { code: "BAD_SETUP_CODE", message: tr("error.app.incorrect_setup_code_check_setup") },
      403,
    );
  return next();
});

// Whoever finds the dashboard open must not take the account away: a new e-mail needs the password too.
app.post("/api/auth/change-email", async (c, next) => {
  const body = (await c.req.raw.clone().json().catch(() => ({}))) as { password?: unknown };
  const right = await auth.api
    .verifyPassword({ body: { password: String(body.password ?? "") }, headers: c.req.raw.headers })
    .then((r) => r.status, () => false);
  if (!right) return c.json({ code: "INVALID_PASSWORD", message: tr("error.app.incorrect_password") }, 400);
  return next();
});

app.post("/api/auth/oauth2/register", async (_c, next) => {
  await forgetUnusedClients();
  return next();
});

app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.get("/api/health", async (c) => c.json({ ok: true, releases: releasesStatus(), store: storeStatus(), computer: await computerStatus() }));

// What the login screen needs before anyone is in: whether to ask for an account or for the owner's first one.
app.get("/api/state", async (c) => {
  const owner = await hasOwner();
  return c.json({ hasOwner: owner, needsSetupCode: !owner && !!env.setupCode });
});

app.get("/api/me", (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: tr("error.app.sign_in_to_continue") }, 401);
  return c.json({ id: user.id, name: user.name, email: user.email });
});

app.route("/api/devices", dashboardApi);
app.route("/api/keys", keysApi);
app.route("/api/connections", connectionsApi);
app.route("/api/calls", callsApi);
app.route("/api/ai", aiApi);
app.route("/api/brain", brainApi);
app.route("/api/plugins", pluginsApi);
app.route("/api/recordings", recordingsApi);
app.route("/api/files", filesApi);
app.route("/api/webhooks", webhooksApi);

// Who Pockon is, for a service that asks for this in the place of a registration (docs/brain.md, "Services").
app.get(CLIENT_PATH, (c) => c.json({ client_id: env.publicUrl + CLIENT_PATH, ...clientMetadata() }));

app.all("/api/*", (c) => c.json({ error: tr("error.app.this_path_doesnt_exist") }, 404));

// The dashboard: files from web/dist, and index.html for any other path, so its own routes open on reload.
app.get("*", async (c) => {
  // Only an address that could be one of our files is looked for on the disk. Robots try all sorts of others: too long, with
  // code inside, or badly written.
  const path = new URL(c.req.url).pathname;
  if (/^\/[\w./-]{1,200}$/.test(path) && !path.includes("..")) {
    const file = Bun.file(env.webDir + path);
    if (await file.exists()) {
      const cache = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
      return new Response(file, { headers: { "Cache-Control": cache } });
    }
  }
  const index = Bun.file(`${env.webDir}/index.html`);
  if (!(await index.exists())) return c.text(tr("error.app.the_dashboard_hasnt_been_built"), 503);
  return new Response(index, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      // No other site can show the dashboard inside it and have the owner tap "Permitir" without knowing.
      "Content-Security-Policy": "frame-ancestors 'none'",
    },
  });
});

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
