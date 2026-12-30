import { tr } from "../i18n";
// Connecting services in the dashboard, /api/brain/services (docs/brain.md, "Services"). The key and the login never
// come back from here.
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { service } from "../db/schema";
import { env } from "../env";
import { addressOf, awaitLogin, findServices, finish, hangUp, meet, refresh, revoke, ruleOf, sealed, type Secret, secretOf, type Service, serviceBy, ServiceError, servicesOf, slugOf } from "./services";

type Vars = { Variables: { user: Session["user"] | null } };
export const servicesApi = new Hono<Vars>();
const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });
const goneMessage = () => tr("error.brain.services_api.couldnt_find_that_service_in");
const SERVICES_MAX = 20;

const WHY: Record<ServiceError["why"], (host: string) => string> = {
  login: (h) => tr("error.brain.services_api.couldnt_sign_in_to_try", { value: h }),
  client: (h) => tr("error.brain.services_api.requires_setup_create_a_key", { value: h }),
  key: (h) => tr("error.brain.services_api.rejected_the_key", { value: h }),
  silent: (h) => tr("error.brain.services_api.didnt_respond_check_the_address", { value: h }),
  odd: (h) => tr("error.brain.services_api.didnt_respond_as_an_mcp", { value: h }),
  gone: (h) => tr("error.brain.services_api.is_no_longer_there", { value: h }),
  slow: (h) => tr("error.brain.services_api.took_too_long_try_again", { value: h }),
};
const failure = (e: unknown, host: string) => {
  if (!(e instanceof ServiceError)) throw e;
  console.warn(`service: ${host}: ${e.message}`);
  return words(WHY[e.why](e.host || host), e.why);
};
const hostOf = (url: string) => new URL(url).host;

const view = (s: Service) => ({
  id: s.id, title: s.title, url: s.url, how: s.how, on: s.on, lost: s.lost, checkedAt: s.checkedAt,
  tools: s.tools.map((t) => ({ name: t.name, title: t.title, about: t.about, reads: t.reads, erases: t.erases, rule: ruleOf(s, t), chosen: !!s.rules[t.name], changed: s.rules[t.name]?.rule === "free" && ruleOf(s, t) === "ask" })),
});

servicesApi.get("/", async (c) => c.json({ services: (await servicesOf(c.get("user")!.id)).map(view) }));

servicesApi.get("/find", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return c.json({ found: [] });
  try {
    return c.json({ found: await findServices(q, c.req.raw.signal) });
  } catch (e) {
    return c.json(failure(e, tr("error.brain.services_api.the_public_service_directory")), 424);
  }
});

/** Keeps a service that answered. An `id` is one that was there and connects again: its rules stay. */
async function keep(userId: string, id: string | null, s: { title: string; url: string; header?: string | null }, secret: Secret, met: { tools: Service["tools"]; title: string; how: Service["how"] }): Promise<Service> {
  const all = await servicesOf(userId), title = (s.title || met.title || hostOf(s.url)).slice(0, 40);
  const uuid = id ?? crypto.randomUUID();
  const kept = { how: met.how, header: s.header ?? null, secret: Object.keys(secret).length ? sealed(secret, userId, uuid) : null, lost: false, tools: met.tools, checkedAt: new Date() };
  hangUp(uuid);
  if (id) return (await db.update(service).set(kept).where(eq(service.id, id)).returning())[0]!;
  const slug = slugOf(title);
  let name = slug;
  for (let i = 2; all.some((x) => x.name === name); i++) name = `${slug.slice(0, 17)}${i}`;
  return (await db.insert(service).values({ id: uuid, userId, name, title, url: s.url, ...kept }).returning())[0]!;
}

const Input = z.object({
  url: z.string().min(3).max(500),
  title: z.string().trim().max(40).default(""),
  key: z.string().trim().max(4000).default(""),
  header: z.string().trim().regex(/^[A-Za-z0-9-]{0,60}$/).default(""),
  clientId: z.string().trim().max(500).default(""),
  clientSecret: z.string().trim().max(1000).default(""),
});

/** Connects, or says where the person logs in (`go`). */
async function connect(userId: string, id: string | null, s: { title: string; url: string; header: string | null }, secret: Secret, signal: AbortSignal) {
  const m = await meet(s, secret, signal);
  if ("login" in m) return { go: awaitLogin({ userId, id, title: s.title, url: s.url, login: m.login }) };
  return { service: view(await keep(userId, id, s, secret, m)) };
}

servicesApi.post("/", async (c) => {
  const userId = c.get("user")!.id, b = Input.safeParse(await c.req.json().catch(() => null));
  const url = b.success ? addressOf(b.data.url) : null;
  if (!b.success || !url) return c.json(words(tr("error.brain.services_api.use_an_https_address_plain")), 400);
  const all = await servicesOf(userId);
  if (all.length >= SERVICES_MAX) return c.json(words(tr("error.brain.services_api.you_can_have_up_to", { value: SERVICES_MAX })), 409);
  if (all.some((s) => s.url === url)) return c.json(words(tr("error.brain.services_api.this_service_is_already_listed")), 409);
  const { key, header, clientId, clientSecret, title } = b.data;
  const secret: Secret = key ? { key } : clientId ? { own: { id: clientId, ...(clientSecret ? { secret: clientSecret } : {}) } } : {};
  try {
    return c.json(await connect(userId, null, { title, url, header: (key && header) || null }, secret, c.req.raw.signal));
  } catch (e) {
    return c.json(failure(e, hostOf(url)), 424);
  }
});

// The browser comes back here from the service's own page.
servicesApi.get("/connected", async (c) => {
  const to = (q: Record<string, string>) => c.redirect(`${env.publicUrl}/cerebro/servicos?${new URLSearchParams(q)}`);
  let host = tr("error.brain.services_api.the_service");
  try {
    const l = await finish(c.get("user")!.id, new URL(c.req.url));
    host = hostOf(l.url);
    if (l.denied) return to({ erro: tr("error.brain.services_api.you_denied_access_to_nothing", { value: host }) });
    const has: Secret = l.login.has, m = await meet({ url: l.url }, has, c.req.raw.signal);
    if ("login" in m) throw new ServiceError("login");
    if (l.id && !(await serviceBy(l.userId, l.id))) throw new ServiceError("login"); // erased meanwhile
    const s = await keep(l.userId, l.id, l, has, m);
    return to({ conectado: s.id });
  } catch (e) {
    return to({ erro: failure(e, host).error });
  }
});

const Change = z.object({
  title: z.string().trim().min(1).max(40),
  on: z.boolean(),
  rules: z.record(z.string().max(200), z.enum(["free", "ask", "off", "own"])), // "own": back to what it is by itself
}).partial().strict();

servicesApi.patch("/:id", async (c) => {
  const s = await serviceBy(c.get("user")!.id, c.req.param("id")), b = Change.safeParse(await c.req.json().catch(() => null));
  if (!s) return c.json(words(goneMessage()), 404);
  if (!b.success) return c.json(words(tr("error.brain.services_api.couldnt_tell_what_to_change")), 400);
  const rules = { ...s.rules };
  for (const [name, rule] of Object.entries(b.data.rules ?? {})) {
    const t = s.tools.find((x) => x.name === name);
    if (!t) return c.json(words(tr("error.brain.services_api.this_action_is_no_longer")), 409);
    if (rule === "own") delete rules[name];
    else rules[name] = { rule, mark: t.mark };
  }
  const [now] = await db.update(service).set({ title: b.data.title ?? s.title, on: b.data.on ?? s.on, rules }).where(eq(service.id, s.id)).returning();
  return c.json({ service: view(now!) });
});

servicesApi.post("/:id/refresh", async (c) => {
  const s = await serviceBy(c.get("user")!.id, c.req.param("id"));
  if (!s) return c.json(words(goneMessage()), 404);
  try {
    await refresh(s);
  } catch (e) {
    return c.json(failure(e, hostOf(s.url)), 424);
  }
  return c.json({ service: view((await serviceBy(s.userId, s.id))!) });
});

// Again, with the same address and the same rules: a new login, or a new key.
servicesApi.post("/:id/connect", async (c) => {
  const s = await serviceBy(c.get("user")!.id, c.req.param("id")), b = z.object({ key: z.string().trim().max(4000).default("") }).safeParse(await c.req.json().catch(() => ({})));
  if (!s) return c.json(words(goneMessage()), 404);
  const had = secretOf(s), key = b.success ? b.data.key : "";
  if (s.how === "key" && !key) return c.json(words(tr("error.brain.services_api.paste_the_new_key")), 400);
  try {
    return c.json(await connect(s.userId, s.id, s, key ? { key } : had?.own ? { own: had.own } : {}, c.req.raw.signal));
  } catch (e) {
    return c.json(failure(e, hostOf(s.url)), 424);
  }
});

servicesApi.delete("/:id", async (c) => {
  const s = await serviceBy(c.get("user")!.id, c.req.param("id"));
  if (!s) return c.json(words(goneMessage()), 404);
  await db.delete(service).where(eq(service.id, s.id));
  hangUp(s.id);
  void revoke(s).catch(() => {});
  return c.json({ ok: true });
});
