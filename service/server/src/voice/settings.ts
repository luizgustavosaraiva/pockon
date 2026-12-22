// The owner's choices for talking to the gadget (docs/voice.md): a key for each provider, and who hears, answers and
// speaks. Served to the dashboard at /api/voice. A key goes in and never comes out: only its last four characters do.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { type VoicePart, voiceKey, voiceSettings } from "../db/schema";
import { env } from "../env";
import { wav } from "./audio";
import { type Access, DEFAULTS, hear, NAMES, type Part, PARTS, type Provider, PROVIDERS, speak, think, voices } from "./providers";
import { whyWords } from "./words";

// AES-256-GCM with a key made from BETTER_AUTH_SECRET, which is not in the database: a copy of the database alone opens
// nothing. The owner and the provider are bound to it, so a row copied over another does not open either.
const secret = Buffer.from(hkdfSync("sha256", env.authSecret, "", "pockon voice keys v1", 32));

function seal(text: string, bound: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret, iv).setAAD(Buffer.from(bound));
  return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}

// Null when it does not open: BETTER_AUTH_SECRET changed, and the owner types the key again.
function open(sealed: string, bound: string): string | null {
  const b = Buffer.from(sealed, "base64");
  try {
    const d = createDecipheriv("aes-256-gcm", secret, b.subarray(0, 12)).setAAD(Buffer.from(bound)).setAuthTag(b.subarray(-16));
    return d.update(b.subarray(12, -16), undefined, "utf8") + d.final("utf8");
  } catch {
    return null;
  }
}

type KeyRow = typeof voiceKey.$inferSelect;
const access = (r: KeyRow): Access => ({
  provider: r.provider as Provider,
  key: r.keyEncrypted ? open(r.keyEncrypted, `${r.userId}:${r.provider}`) : null,
  baseUrl: r.baseUrl,
});

export type Ready = { access: Access; model: string; voice: string };
export type Voice = Record<Part, Ready | null>;

/** Who hears, answers and speaks for this owner, with the keys open; null for a part that can't work yet. */
export async function voiceOf(userId: string): Promise<Voice> {
  const [[s], keys] = await Promise.all([
    db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId)),
    db.select().from(voiceKey).where(eq(voiceKey.userId, userId)),
  ]);
  const out: Voice = { hear: null, think: null, speak: null };
  for (const part of PARTS) {
    const p = s?.[part], k = p && keys.find((k) => k.provider === p.provider);
    if (p?.model && k && (part !== "speak" || p.voice)) out[part] = { access: access(k), model: p.model, voice: p.voice ?? "" };
  }
  return out;
}

/** The gadget can talk: someone hears and someone answers (without a voice the answer comes in text). */
export async function canTalk(userId: string): Promise<boolean> {
  const v = await voiceOf(userId);
  return !!v.hear && !!v.think;
}

const listeners: ((userId: string) => void)[] = [];
/** Told when an owner's choices change, so the gadgets hear about it at once. */
export const onVoiceChange = (f: (userId: string) => void) => void listeners.push(f);
const changed = (userId: string) => listeners.forEach((f) => f(userId));

async function view(userId: string) {
  const [[s], keys] = await Promise.all([
    db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId)),
    db.select().from(voiceKey).where(eq(voiceKey.userId, userId)),
  ]);
  return {
    providers: PROVIDERS.map((id) => {
      const k = keys.find((k) => k.provider === id);
      // A key that no longer opens counts as missing, so the dashboard asks for it again.
      const lost = !!k?.keyEncrypted && access(k).key === null;
      return { id, name: NAMES[id], does: DEFAULTS[id], set: !!k && !lost, lost, hint: k?.hint ?? null, baseUrl: k?.baseUrl ?? null };
    }),
    hear: s?.hear ?? null,
    think: s?.think ?? null,
    speak: s?.speak ?? null,
    ready: await canTalk(userId),
  };
}

const words = (message: string) => ({ error: message });
type Vars = { Variables: { user: Session["user"] | null } };
export const voiceApi = new Hono<Vars>();

voiceApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words("Entre para continuar."), 401);
  await next();
});

voiceApi.get("/", async (c) => c.json(await view(c.get("user")!.id)));

const Key = z.object({
  key: z.string().trim().max(400).regex(/^[\x21-\x7e]*$/).default(""),
  baseUrl: z.url({ protocol: /^https?$/ }).max(200).optional(),
});

voiceApi.put("/keys/:provider", async (c) => {
  const userId = c.get("user")!.id;
  const provider = c.req.param("provider") as Provider;
  if (!PROVIDERS.includes(provider)) return c.json(words("Esse provedor não existe."), 404);
  const body = Key.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Confira a chave e o endereço: o endereço começa com http:// ou https://."), 400);
  const { key } = body.data, baseUrl = provider === "custom" ? (body.data.baseUrl ?? null) : null;
  if (provider === "custom" ? !baseUrl : !key)
    return c.json(words(provider === "custom" ? "Falta o endereço do servidor." : "Falta a chave."), 400);
  // It is tried before it is kept: a wrong key is told here, not at the first talk. A new address always comes with its
  // key: the one kept is never sent to another address.
  const a: Access = { provider, key: key || null, baseUrl };
  try {
    await voices(a, c.req.raw.signal);
  } catch (e) {
    return c.json(words(whyWords("pt-BR", e)), 400);
  }
  const row = { keyEncrypted: key ? seal(key, `${userId}:${provider}`) : null, hint: key.length >= 12 ? key.slice(-4) : null, baseUrl };
  await db.insert(voiceKey).values({ userId, provider, ...row }).onConflictDoUpdate({ target: [voiceKey.userId, voiceKey.provider], set: { ...row, updatedAt: new Date() } });
  // The first key does all it can, so one key is enough to talk.
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const fill: Partial<Record<Part, VoicePart>> = {};
  for (const part of PARTS) {
    const d = DEFAULTS[provider][part];
    if (!s?.[part] && d?.model && (part !== "speak" || d.voice)) fill[part] = { provider, ...d };
  }
  if (Object.keys(fill).length)
    await db.insert(voiceSettings).values({ userId, ...fill }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...fill, updatedAt: new Date() } });
  changed(userId);
  return c.json(await view(userId));
});

voiceApi.delete("/keys/:provider", async (c) => {
  const userId = c.get("user")!.id, provider = c.req.param("provider");
  await db.delete(voiceKey).where(and(eq(voiceKey.userId, userId), eq(voiceKey.provider, provider)));
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const gone = PARTS.filter((p) => s?.[p]?.provider === provider);
  if (gone.length) await db.update(voiceSettings).set(Object.fromEntries(gone.map((p) => [p, null]))).where(eq(voiceSettings.userId, userId));
  changed(userId);
  return c.json(await view(userId));
});

const Chosen = z.object({ provider: z.enum(PROVIDERS), model: z.string().trim().min(1).max(100), voice: z.string().trim().max(100).optional() }).nullable();
const Choose = z.object({ hear: Chosen, think: Chosen, speak: Chosen }).partial();

voiceApi.patch("/", async (c) => {
  const userId = c.get("user")!.id;
  const body = Choose.safeParse(await c.req.json().catch(() => null));
  if (!body.success || !Object.keys(body.data).length) return c.json(words("Escolha o provedor e o modelo."), 400);
  for (const part of PARTS) {
    const p = body.data[part];
    if (p && !DEFAULTS[p.provider][part]) return c.json(words(`${NAMES[p.provider]} não faz isso.`), 400);
    if (part === "speak" && p && !p.voice) return c.json(words("Escolha a voz."), 400);
  }
  await db.insert(voiceSettings).values({ userId, ...body.data }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...body.data, updatedAt: new Date() } });
  changed(userId);
  return c.json(await view(userId));
});

voiceApi.get("/voices/:provider", async (c) => {
  const [k] = await db.select().from(voiceKey)
    .where(and(eq(voiceKey.userId, c.get("user")!.id), eq(voiceKey.provider, c.req.param("provider"))));
  if (!k) return c.json(words("Falta a chave desse provedor."), 404);
  try {
    return c.json({ voices: await voices(access(k), c.req.raw.signal) });
  } catch (e) {
    return c.json(words(whyWords("pt-BR", e)), 400);
  }
});

// Tries the whole way without the gadget: answers a hello, speaks the answer and hears it back. Says which part failed.
voiceApi.post("/test", async (c) => {
  const v = await voiceOf(c.get("user")!.id), signal = c.req.raw.signal;
  const out: { text?: string; audio?: string; heard?: string; failed?: string } = {};
  try {
    if (v.think) {
      out.text = "";
      for await (const p of think(v.think.access, v.think.model, "Responda em uma frase curta, em português do Brasil.", [{ from: "person", text: "Diga que a voz do Pockon está funcionando." }], signal)) out.text += p;
    }
    if (v.speak) {
      const parts: Uint8Array[] = [];
      let rate = 0;
      for await (const s of speak(v.speak.access, v.speak.model, v.speak.voice, out.text || "A voz do Pockon está funcionando.", signal)) parts.push(s.pcm), (rate = s.rate);
      const pcm = Buffer.concat(parts), file = wav(new Int16Array(new Uint8Array(pcm.subarray(0, pcm.length & ~1)).buffer), rate);
      out.audio = Buffer.from(file).toString("base64");
      if (v.hear) out.heard = await hear(v.hear.access, v.hear.model, file, "pt-BR", signal);
    }
  } catch (e) {
    out.failed = whyWords("pt-BR", e);
  }
  return c.json(out);
});
