// Gadgets: the gadget's own API (it registers, then sends its status every minute and, while it has no owner, gets
// the pairing code it shows) and the dashboard's (pairing with that code, the list, renaming, removing).
import { and, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "./auth";
import { db } from "./db";
import { device, user } from "./db/schema";

// How often the gadget sends its status, and how long without it before the dashboard shows it offline.
export const STATUS_EVERY_S = 60;
const ONLINE_FOR_MS = (STATUS_EVERY_S * 2 + 30) * 1000;
// A pairing code lives 10 minutes; the gadget gets a new one when less than a minute is left.
const CODE_TTL_MS = 10 * 60 * 1000;
const CODE_RENEW_MS = 60 * 1000;
// Wrong codes allowed per person in 10 minutes: a 6-digit code can't be guessed in 10 tries.
const PAIR_TRIES = 10;
const PAIR_WINDOW_MS = 10 * 60 * 1000;

const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

function randomToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
}

function randomCode(): string {
  // Uniform over 000000-999999: values past the last whole million are drawn again.
  const max = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (n < max) return String(n % 1_000_000).padStart(6, "0");
  }
}

const words = (message: string, code?: string) => ({ error: message, ...(code ? { code } : {}) });

// ---------------------------------------------------------------- the gadget's API

const Register = z.object({ board: z.string().min(1).max(80), version: z.string().min(1).max(40) });
const Status = z.object({
  version: z.string().min(1).max(40),
  battery: z.number().int().min(0).max(100).nullish(),
  charging: z.boolean().nullish(),
  ssid: z.string().max(32).nullish(),
  rssi: z.number().int().min(-127).max(0).nullish(),
  ip: z.string().max(45).nullish(),
  // True while the pairing screen is open: only then is a code made.
  wantCode: z.boolean().optional(),
});

export const gadgetApi = new Hono();

gadgetApi.post("/register", async (c) => {
  const body = Register.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Pedido inválido: falta a placa ou a versão."), 400);
  const token = randomToken();
  const id = crypto.randomUUID();
  await db.insert(device).values({ id, tokenHash: sha256(token), ...body.data });
  return c.json({ id, token, statusEvery: STATUS_EVERY_S }, 201);
});

gadgetApi.post("/status", async (c) => {
  const token = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const [d] = token ? await db.select().from(device).where(eq(device.tokenHash, sha256(token))) : [];
  if (!d) return c.json(words("Gadget desconhecido: registre de novo.", "UNKNOWN_DEVICE"), 401);
  const body = Status.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Estado inválido."), 400);
  const s = body.data;
  const now = new Date();
  const update: Partial<typeof device.$inferInsert> = {
    version: s.version,
    battery: s.battery ?? null,
    charging: s.charging ?? null,
    wifiSsid: s.ssid ?? null,
    wifiRssi: s.rssi ?? null,
    ip: s.ip ?? null,
    lastSeenAt: now,
  };
  let code: string | null = null;
  let codeExpiresIn = 0;
  if (!d.ownerId && s.wantCode) {
    // A code is shown in full only when it is made: the database keeps its hash. The gadget keeps showing the code it
    // has until it is told it expires, so a new one is made only near the end.
    const left = d.pairCodeExpiresAt ? d.pairCodeExpiresAt.getTime() - now.getTime() : 0;
    if (left < CODE_RENEW_MS || !d.pairCodeHash) {
      for (let tries = 0; tries < 5 && !code; tries++) {
        const fresh = randomCode();
        const taken = await db
          .select({ id: device.id })
          .from(device)
          .where(and(eq(device.pairCodeHash, sha256(fresh)), gt(device.pairCodeExpiresAt, now)));
        if (!taken.length) code = fresh;
      }
      if (code) {
        update.pairCodeHash = sha256(code);
        update.pairCodeExpiresAt = new Date(now.getTime() + CODE_TTL_MS);
        codeExpiresIn = CODE_TTL_MS / 1000;
      }
    }
  }
  await db.update(device).set(update).where(eq(device.id, d.id));
  const owner = d.ownerId
    ? (await db.select({ name: user.name }).from(user).where(eq(user.id, d.ownerId)))[0]?.name
    : undefined;
  return c.json({
    paired: !!d.ownerId,
    ...(owner ? { owner, name: d.name } : {}),
    ...(code ? { code, codeExpiresIn } : {}),
    statusEvery: STATUS_EVERY_S,
  });
});

// ---------------------------------------------------------------- the dashboard's API

type Vars = { Variables: { user: Session["user"] | null } };
export const dashboardApi = new Hono<Vars>();

dashboardApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words("Entre para continuar."), 401);
  await next();
});

const view = (d: typeof device.$inferSelect, now = Date.now()) => ({
  id: d.id,
  name: d.name ?? `Pockon ${d.id.slice(0, 4).toUpperCase()}`,
  board: d.board,
  version: d.version,
  battery: d.battery,
  charging: d.charging,
  wifi: d.wifiSsid ? { ssid: d.wifiSsid, rssi: d.wifiRssi } : null,
  ip: d.ip,
  online: !!d.lastSeenAt && now - d.lastSeenAt.getTime() < ONLINE_FOR_MS,
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  pairedAt: d.pairedAt?.toISOString() ?? null,
});

dashboardApi.get("/", async (c) => {
  const rows = await db.select().from(device).where(eq(device.ownerId, c.get("user")!.id)).orderBy(device.pairedAt);
  return c.json({ devices: rows.map((d) => view(d)) });
});

const wrongTries = new Map<string, { n: number; until: number }>();

const Pair = z.object({ code: z.string(), name: z.string().trim().max(40).optional() });

dashboardApi.post("/pair", async (c) => {
  const me = c.get("user")!;
  const now = Date.now();
  const tries = wrongTries.get(me.id);
  if (tries && tries.until > now && tries.n >= PAIR_TRIES)
    return c.json(words("Muitos códigos errados. Espere alguns minutos e tente de novo.", "TOO_MANY_TRIES"), 429);
  const body = Pair.safeParse(await c.req.json().catch(() => null));
  const code = body.success ? body.data.code.replace(/\D/g, "") : "";
  if (code.length !== 6) return c.json(words("O código tem 6 números. Confira na tela do gadget.", "BAD_CODE"), 400);
  const [d] = await db
    .select()
    .from(device)
    .where(and(eq(device.pairCodeHash, sha256(code)), gt(device.pairCodeExpiresAt, new Date(now)), isNull(device.ownerId)));
  if (!d) {
    const t = tries && tries.until > now ? tries : { n: 0, until: now + PAIR_WINDOW_MS };
    t.n++;
    wrongTries.set(me.id, t);
    return c.json(
      words("Esse código não vale. Confira na tela do gadget: ele muda a cada 10 minutos.", "WRONG_CODE"),
      404,
    );
  }
  wrongTries.delete(me.id);
  const [paired] = await db
    .update(device)
    .set({ ownerId: me.id, name: body.data?.name || null, pairedAt: new Date(now), pairCodeHash: null, pairCodeExpiresAt: null })
    .where(and(eq(device.id, d.id), isNull(device.ownerId)))
    .returning();
  if (!paired) return c.json(words("Esse gadget acabou de ser ligado a outra conta."), 409);
  return c.json({ device: view(paired) });
});

const Rename = z.object({ name: z.string().trim().min(1).max(40) });

dashboardApi.patch("/:id", async (c) => {
  const body = Rename.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("O nome precisa ter de 1 a 40 letras."), 400);
  const [d] = await db
    .update(device)
    .set({ name: body.data.name })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning();
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
  return c.json({ device: view(d) });
});

// Removing a gadget from the account: it stays registered and shows a new code the next time its screen asks.
dashboardApi.delete("/:id", async (c) => {
  const [d] = await db
    .update(device)
    .set({ ownerId: null, name: null, pairedAt: null })
    .where(and(eq(device.id, c.req.param("id")), eq(device.ownerId, c.get("user")!.id)))
    .returning({ id: device.id });
  if (!d) return c.json(words("Gadget não encontrado na sua conta."), 404);
  return c.json({ ok: true });
});
