import { tr } from "./i18n";
// Registros: every call that came with a key or an agent's login, for the owner to follow what goes on. Kept 30 days, and
// at most the last 5,000 of each account.
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "./db";
import { callLog } from "./db/schema";

const DAYS = 30;
const MOST = 5_000;
const PAGE = 50;

type Call = { via: "api" | "mcp" | "hook" | "webhook"; what: string; status: number; why?: string | null; t0: number };

let cleaned = 0;

// Never holds up nor breaks the call it is about.
export function logged(by: { userId: string; name: string }, { t0, why, ...call }: Call) {
  const row = { ...call, userId: by.userId, by: by.name, why: why?.slice(0, 300) ?? null, ms: Date.now() - t0 };
  void (async () => {
    await db.insert(callLog).values(row);
    if (Date.now() - cleaned < 60 * 60 * 1000) return;
    cleaned = Date.now();
    await db.delete(callLog).where(lt(callLog.at, new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000)));
    const [last] = await db
      .select({ id: callLog.id })
      .from(callLog)
      .where(eq(callLog.userId, by.userId))
      .orderBy(desc(callLog.id))
      .offset(MOST)
      .limit(1);
    if (last) await db.delete(callLog).where(and(eq(callLog.userId, by.userId), lte(callLog.id, last.id)));
  })().catch((e) => console.error("calls: not recorded:", (e as Error).message));
}

const Query = z.object({
  before: z.coerce.number().int().positive().optional(),
  via: z.enum(["api", "mcp", "hook", "webhook"]).optional(),
  failed: z.literal("1").optional(),
});

export const callsApi = new Hono<{ Variables: { user: { id: string } | null } }>();

callsApi.get("/", async (c) => {
  const me = c.get("user");
  if (!me) return c.json({ error: tr("error.app.sign_in_to_continue") }, 401);
  const q = Query.safeParse(c.req.query());
  if (!q.success) return c.json({ error: tr("error.calls.invalid_filter") }, 400);
  const { before, via, failed } = q.data;
  const mine = eq(callLog.userId, me.id);
  const shown = {
    id: callLog.id, via: callLog.via, by: callLog.by, what: callLog.what,
    status: callLog.status, why: callLog.why, ms: callLog.ms, at: callLog.at,
  };
  const rows = await db
    .select(shown)
    .from(callLog)
    .where(and(mine, before ? lt(callLog.id, before) : undefined, via ? eq(callLog.via, via) : undefined, failed ? gte(callLog.status, 400) : undefined))
    .orderBy(desc(callLog.id))
    .limit(PAGE + 1);
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [today] = await db
    .select({ calls: sql<number>`count(*)::int`, failed: sql<number>`(count(*) filter (where ${callLog.status} >= 400))::int` })
    .from(callLog)
    .where(and(mine, gte(callLog.at, day)));
  return c.json({ calls: rows.slice(0, PAGE), more: rows.length > PAGE, today });
});
