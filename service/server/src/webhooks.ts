import { tr } from "./i18n";
// Webhooks (docs/webhooks.md): an address for each system, which posts there whatever JSON it already sends. The person
// picks in the dashboard which fields go on the notice, and may have it tell only when one of them has a value. Nothing
// here knows any platform: a body is only a list of fields.
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { logged } from "./calls";
import { db } from "./db";
import { type Field, webhook } from "./db/schema";
import { env } from "./env";
import { checkChoice, forGadget, GadgetChoice, gadgetsFor, type Sender, SendError, sendNotice } from "./messages";
import { sealer } from "./seal";

const BODY_MAX = 256 * 1024;
const FIELDS_MAX = 1000, DEPTH_MAX = 12, VALUE_MAX = 300;
export const WEBHOOKS_MAX = 50; // of an account
// What one address takes, told or not: one that leaked must not fill the log or the database.
export const TAKEN_PER_MINUTE = 60;
const TITLE_MAX = 60, TEXT_MAX = 280; // what a notice holds (messages.ts)

const { seal, open } = sealer("webhook");
const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");
const words = (error: string, code?: string) => ({ error, ...(code ? { code } : {}) });
type Row = typeof webhook.$inferSelect;

// ---------------------------------------------------------------- the fields and the notice

/** The values of a body, each with its path: {error: {title}, tags: [a]} has "error.title" and "tags.0". */
export function fieldsOf(body: unknown): Field[] {
  const out: Field[] = [];
  const walk = (v: unknown, path: string, depth: number) => {
    if (out.length >= FIELDS_MAX || v === null || v === undefined) return;
    if (typeof v === "object") {
      if (depth < DEPTH_MAX) for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, depth + 1);
      return;
    }
    // Postgres takes no NUL, and braces would close the field in a template.
    const name = (path || "value").replace(/[\0{}]/g, "").slice(0, 200);
    out.push({ path: name, value: String(v).replaceAll("\0", "").slice(0, VALUE_MAX) });
  };
  walk(body, "", 0);
  return out;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** A text with {{field}} inside, as it goes to the gadget. A field that did not come is nothing. */
export function fill(template: string, fields: Field[], max: number): string {
  const by = new Map(fields.map((f) => [f.path, f.value] as const));
  return cut(forGadget(template.replace(/\{\{([^{}]+)\}\}/g, (_, path: string) => by.get(path.trim()) ?? "")), max);
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const noticeOf = (h: { name: string; title: string; body: string }, fields: Field[]) => ({
  title: fill(h.title, fields, TITLE_MAX).replace(/\s*\n\s*/g, " ") || forGadget(h.name),
  text: fill(h.body, fields, TEXT_MAX),
});

const senderOf = (h: Row): Sender => ({ userId: h.userId, name: h.name, keyId: h.id, scopes: ["notify"], gadgets: h.gadgets });

async function tell(h: Row, notice: { title: string; text: string }) {
  if (!(await gadgetsFor(senderOf(h))).length)
    throw new SendError(tr("error.webhooks.choose"), "NO_GADGET", 409);
  await sendNotice(senderOf(h), notice);
}

// ---------------------------------------------------------------- what comes in, POST /w/<secret>

async function read(req: Request): Promise<unknown> {
  const raw = await req.text(), type = req.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded")) {
    const form = Object.fromEntries(new URLSearchParams(raw));
    // Some systems post their JSON inside a form, in one field.
    return Object.fromEntries(Object.entries(form).map(([k, v]) => [k, /^\s*[[{]/.test(v) ? parse(v) ?? v : v]));
  }
  const json = parse(raw);
  return json === undefined ? (raw.trim() ? { text: raw } : undefined) : json;
}
function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const taken = new Map<string, number[]>();
function tooMany(id: string) {
  const now = Date.now(), recent = (taken.get(id) ?? []).filter((t) => now - t < 60_000);
  taken.set(id, recent);
  if (recent.length >= TAKEN_PER_MINUTE) return true;
  recent.push(now);
  return false;
}

export const webhooksIn = new Hono();

webhooksIn.post(
  "/:secret",
  bodyLimit({ maxSize: BODY_MAX, onError: (c) => c.json(words("The body is over 256 KB.", "TOO_LARGE"), 413) }),
  async (c) => {
    const t0 = Date.now();
    const [h] = await db.select().from(webhook).where(eq(webhook.tokenHash, sha256(c.req.param("secret"))));
    if (!h) return c.json(words("There is no webhook at this address.", "NOT_FOUND"), 404);
    if (tooMany(h.id)) return c.json(words(`Up to ${TAKEN_PER_MINUTE} requests a minute.`, "TOO_MANY"), 429);
    const log = (what: string, status: number, why?: string) => logged({ userId: h.userId, name: h.name }, { via: "webhook", what, status, why, t0 });
    const fields = fieldsOf(await read(c.req.raw));
    if (!fields.length) {
      log("empty", 400, tr("error.webhooks.no_fields_received"));
      return c.json(words("The body has no fields.", "EMPTY"), 400);
    }
    const now = new Date();
    await db.update(webhook).set({ last: fields, lastAt: now }).where(eq(webhook.id, h.id));
    // Until the person makes the notice there is nothing to tell: what came waits for them in the dashboard.
    if (h.title === null) return log("kept", 202), c.json({ status: "kept" }, 202);
    if (h.onlyPath && !fields.some((f) => f.path === h.onlyPath && same(f.value, h.onlyValue ?? "")))
      return log("skipped", 202), c.json({ status: "skipped" }, 202);
    try {
      await tell(h, noticeOf({ name: h.name, title: h.title, body: h.body }, fields));
    } catch (e) {
      if (!(e instanceof SendError)) throw e;
      log("notice", e.status, e.message);
      return c.json(words(e.message, e.code), e.status);
    }
    await db.update(webhook).set({ noticeAt: now }).where(eq(webhook.id, h.id));
    log("notice", 201);
    return c.json({ status: "sent" }, 201);
  },
);
webhooksIn.all("/*", (c) => c.json(words("This address takes POST requests.", "POST_ONLY"), 405, { allow: "POST" }));

// ---------------------------------------------------------------- the dashboard's side, /api/webhooks

export const webhooksApi = new Hono<{ Variables: { user: { id: string } | null } }>();

webhooksApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  await next();
});

const shown = (h: Row) => ({
  id: h.id,
  name: h.name,
  gadgets: h.gadgets,
  ready: h.title !== null,
  lastAt: h.lastAt?.toISOString() ?? null,
  noticeAt: h.noticeAt?.toISOString() ?? null,
});
// Null when it no longer opens (seal.ts): the address still works, and only a new webhook shows one again.
const address = (h: Row) => {
  const secret = open(h.sealed, h.id);
  return secret && `${env.publicUrl}/w/${secret}`;
};
const whole = (h: Row) => ({
  ...shown(h),
  url: address(h),
  title: h.title,
  body: h.body,
  only: h.onlyPath ? { path: h.onlyPath, value: h.onlyValue ?? "" } : null,
  fields: h.last ?? [],
});

const Name = z.string().transform(forGadget).pipe(z.string().min(1).max(24));
const Notice = { title: z.string().trim().min(1).max(500), body: z.string().max(2000) };
const Change = z
  .object({
    name: Name,
    gadgets: GadgetChoice,
    ...Notice,
    only: z.object({ path: z.string().min(1).max(200), value: z.string().trim().min(1).max(VALUE_MAX) }).nullable(),
  })
  .partial();

const mine = async (userId: string, id: string) => (await db.select().from(webhook).where(and(eq(webhook.id, id), eq(webhook.userId, userId))))[0];
const missing = () => words(tr("error.webhooks.webhook_not_found_in_your"));

webhooksApi.get("/", async (c) => {
  const rows = await db.select().from(webhook).where(eq(webhook.userId, c.get("user")!.id)).orderBy(asc(webhook.createdAt));
  return c.json({ webhooks: rows.map(shown) });
});

webhooksApi.post("/", async (c) => {
  const body = z.object({ name: Name, gadgets: GadgetChoice.optional() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.webhooks.enter_a_name_of_1")), 400);
  const userId = c.get("user")!.id;
  if ((await db.$count(webhook, eq(webhook.userId, userId))) >= WEBHOOKS_MAX) return c.json(words(tr("error.webhooks.each_account_allows_up_to", { value: WEBHOOKS_MAX })), 409);
  try {
    const gadgets = await checkChoice(userId, body.data.gadgets ?? null);
    const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(30))).toString("base64url");
    const id = crypto.randomUUID();
    const [h] = await db
      .insert(webhook)
      .values({ id, userId, name: body.data.name, gadgets, tokenHash: sha256(secret), sealed: seal(secret, id) })
      .returning();
    return c.json(whole(h!), 201);
  } catch (e) {
    if (e instanceof SendError) return c.json(words(e.message, e.code), e.status);
    throw e;
  }
});

webhooksApi.get("/:id", async (c) => {
  const h = await mine(c.get("user")!.id, c.req.param("id"));
  return h ? c.json(whole(h)) : c.json(missing(), 404);
});

webhooksApi.patch("/:id", async (c) => {
  const body = Change.safeParse(await c.req.json().catch(() => null));
  if (!body.success) {
    const at = body.error.issues[0]?.path[0];
    return c.json(words(at === "title" ? tr("error.webhooks.enter_a_notice_title") : at === "only" ? tr("error.webhooks.enter_the_value_that_triggers") : at === "gadgets" ? tr("error.messages.choose_at_least_one_gadget") : tr("error.webhooks.check_the_notice_fields")), 400);
  }
  const userId = c.get("user")!.id, { only, gadgets, ...rest } = body.data;
  try {
    const set = {
      ...rest,
      ...(gadgets !== undefined ? { gadgets: await checkChoice(userId, gadgets) } : {}),
      ...(only !== undefined ? { onlyPath: only?.path ?? null, onlyValue: only?.value ?? null } : {}),
    };
    if (!Object.keys(set).length) return c.json(words(tr("error.webhooks.nothing_to_change")), 400);
    const [h] = await db.update(webhook).set(set).where(and(eq(webhook.id, c.req.param("id")), eq(webhook.userId, userId))).returning();
    return h ? c.json(whole(h)) : c.json(missing(), 404);
  } catch (e) {
    if (e instanceof SendError) return c.json(words(e.message, e.code), e.status);
    throw e;
  }
});

// An example in the place of the first request, for who wants to see how it works before touching the other system.
export const SAMPLE = { service: "online-store", error: { get title() { return tr("error.webhooks.sample"); }, level: "critical", count: 128, url: "https://example.com/errors/8841" } };
webhooksApi.post("/:id/sample", async (c) => {
  const [h] = await db
    .update(webhook)
    .set({ last: fieldsOf(SAMPLE), lastAt: new Date() })
    .where(and(eq(webhook.id, c.req.param("id")), eq(webhook.userId, c.get("user")!.id)))
    .returning();
  return h ? c.json(whole(h)) : c.json(missing(), 404);
});

// The notice as it is on the screen, saved or not, with what came last.
webhooksApi.post("/:id/test", async (c) => {
  const body = z.object(Notice).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.webhooks.enter_a_notice_title")), 400);
  const h = await mine(c.get("user")!.id, c.req.param("id"));
  if (!h) return c.json(missing(), 404);
  try {
    await tell(h, noticeOf({ name: h.name, ...body.data }, h.last ?? []));
    return c.json({ ok: true });
  } catch (e) {
    if (e instanceof SendError) return c.json(words(e.message, e.code), e.status);
    throw e;
  }
});

webhooksApi.delete("/:id", async (c) => {
  const gone = await db.delete(webhook).where(and(eq(webhook.id, c.req.param("id")), eq(webhook.userId, c.get("user")!.id))).returning({ id: webhook.id });
  return gone.length ? c.json({ ok: true }) : c.json(missing(), 404);
});
