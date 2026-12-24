// The owner's AI accounts (docs/voice.md, docs/brain.md): a key for each provider, and who does each part. An account is
// of one kind: a model, which thinks; a voice, which hears and speaks; a decision model, which judges; or a search, which
// finds things on the web. The same provider may be more than one, each with its own key. Served to the dashboard at /api/ai. A key goes in and never comes out: only its last four characters do.
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { type AccountKind, type VoicePart, voiceKey, voiceSettings } from "../db/schema";
import { DECIDE, DECIDE_PROVIDERS, deciders, proveDecide } from "../brain/decide";
import { proveSearch, SEARCH, SEARCH_PROVIDERS } from "../brain/web";
import { sealer } from "../seal";
import { type Access, type Part, PARTS, VoiceError } from "./ask";
import { wav } from "./audio";
import { MODEL_PROVIDERS, type ModelProvider, MODELS, models, prove, think } from "./models";
import { type Effort, EFFORTS } from "./efforts";
import { DEFAULTS, hear, hearers, NAMES, type Provider, PROVIDERS, speak, SPEAKERS, voices, WHERE } from "./providers";
import { whyWords } from "./words";

const { seal, open } = sealer("pockon voice keys v1");

type KeyRow = typeof voiceKey.$inferSelect;
type Does = Partial<Record<Part, { model: string; voice?: string }>>;
const KINDS = ["model", "voice", "decide", "search"] as const;
const KIND: Record<Part, AccountKind> = { hear: "voice", speak: "voice", think: "model", small: "model", work: "model", decide: "decide", search: "search" };
const kindOf = (part: Part) => KIND[part];
/** What a part needs to be chosen whole: a search has no model, and who speaks has a voice. */
const whole = (part: Part, p?: { model: string; voice?: string } | null) => !!p && (part === "search" || !!p.model) && (part !== "speak" || !!p.voice);

// What an account of each provider can do, with the model used until the owner picks another.
const OFFERS: Record<AccountKind, { id: string; name: string; where?: string; does: Does; account?: boolean }[]> = {
  model: MODEL_PROVIDERS.map((id) => {
    const m: { name: string; where?: string; model?: string } = MODELS[id];
    const usual = { model: m.model ?? "" };
    return { id, name: m.name, where: m.where, does: { think: usual, small: usual, work: usual } };
  }),
  voice: PROVIDERS.map((id) => ({ id, name: NAMES[id], where: WHERE[id], does: DEFAULTS[id] })),
  decide: DECIDE_PROVIDERS.map((id) => {
    const d: { name: string; where?: string; model: string; account?: boolean } = DECIDE[id];
    return { id, name: d.name, where: d.where, does: { decide: { model: d.model } }, account: d.account };
  }),
  search: SEARCH_PROVIDERS.map((id) => {
    const p: { name: string; where?: string } = SEARCH[id];
    return { id, name: p.name, where: p.where, does: { search: { model: "" } } };
  }),
};
// The first account of its kind does these by itself. The small model and the one for long work follow who answers.
const FILLED: Part[] = ["hear", "think", "speak", "decide", "search"];
const offer = (kind: string, id: string) => OFFERS[kind as AccountKind]?.find((o) => o.id === id);

const access = (r: KeyRow): Access => ({
  provider: r.provider,
  key: r.keyEncrypted ? open(r.keyEncrypted, `${r.userId}:${r.provider}`) : null,
  baseUrl: r.baseUrl,
  account: r.account,
});

export type Ready = { access: Access; model: string; voice: string; effort?: Effort };
export type Voice = Record<Part, Ready | null>;

/** Who hears, answers and speaks for this owner, with the keys open; null for a part that can't work yet. */
export async function voiceOf(userId: string): Promise<Voice> {
  const [[s], keys] = await Promise.all([
    db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId)),
    db.select().from(voiceKey).where(eq(voiceKey.userId, userId)),
  ]);
  const out: Voice = { hear: null, think: null, speak: null, small: null, work: null, decide: null, search: null };
  for (const part of PARTS) {
    const p = s?.[part], k = p && keys.find((k) => k.kind === kindOf(part) && k.provider === p.provider);
    if (p && k && whole(part, p)) out[part] = { access: access(k), model: p.model, voice: p.voice ?? "", effort: p.effort };
  }
  // Nobody chosen: the fast model of who answers, as light as it comes, and who answers.
  const fast = out.think && (MODELS[out.think.access.provider as ModelProvider] as { model?: string }).model;
  out.small ??= out.think && { ...out.think, model: fast ?? out.think.model, effort: undefined };
  out.work ??= out.think;
  return out;
}

/** The gadget can talk: someone hears and someone answers (without a voice the answer comes in text). */
export async function canTalk(userId: string): Promise<boolean> {
  return (await canDo(userId)).talk;
}
/** `talk`: with the Assistant. `hear`: only who hears, which is all that a plugin needs to get the person's words. */
export async function canDo(userId: string): Promise<{ talk: boolean; hear: boolean }> {
  const v = await voiceOf(userId);
  return { talk: !!v.hear && !!v.think, hear: !!v.hear };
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
  const list = (kind: AccountKind) =>
    OFFERS[kind].map((o) => {
      const k = keys.find((k) => k.kind === kind && k.provider === o.id);
      // A key that no longer opens counts as missing, so the dashboard asks for it again.
      const lost = !!k?.keyEncrypted && access(k).key === null;
      return { ...o, set: !!k && !lost, lost, hint: k?.hint ?? null, baseUrl: k?.baseUrl ?? null, accountId: k?.account ?? null };
    });
  return {
    accounts: { model: list("model"), voice: list("voice"), decide: list("decide"), search: list("search") },
    ...(Object.fromEntries(PARTS.map((p) => [p, s?.[p] ?? null])) as Record<Part, VoicePart | null>),
    ready: await canTalk(userId),
  };
}

const words = (message: string) => ({ error: message });
type Vars = { Variables: { user: Session["user"] | null } };
export const aiApi = new Hono<Vars>();

aiApi.use("*", async (c, next) => {
  if (!c.get("user")) return c.json(words("Entre para continuar."), 401);
  await next();
});

aiApi.get("/", async (c) => c.json(await view(c.get("user")!.id)));

const Key = z.object({
  key: z.string().trim().max(400).regex(/^[\x21-\x7e]*$/).default(""),
  baseUrl: z.url({ protocol: /^https?$/ }).max(200).optional(),
  account: z.string().trim().regex(/^[\w-]{1,64}$/).optional(),
});

aiApi.put("/accounts/:kind/:provider", async (c) => {
  const userId = c.get("user")!.id, provider = c.req.param("provider"), kind = c.req.param("kind") as AccountKind;
  const o = offer(kind, provider);
  if (!o) return c.json(words("Esse provedor não existe."), 404);
  const body = Key.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words("Confira a chave e o endereço: o endereço começa com http:// ou https://."), 400);
  const { key } = body.data, baseUrl = provider === "custom" ? (body.data.baseUrl ?? null) : null;
  if (provider === "custom" ? !baseUrl : !key)
    return c.json(words(provider === "custom" ? "Falta o endereço do servidor." : "Falta a chave."), 400);
  const account = o.account ? (body.data.account ?? null) : null;
  if (o.account && !account) return c.json(words("Falta o número da conta. Ele aparece no painel do provedor."), 400);
  // It is tried before it is kept: a wrong key is told here, not at the first talk. A new address always comes with its
  // key: the one kept is never sent to another address.
  const a: Access = { provider, key: key || null, baseUrl, account };
  try {
    await { model: prove, voice: voices, decide: proveDecide, search: proveSearch }[kind](a, c.req.raw.signal);
  } catch (e) {
    // The person is right there with the key in hand: no need to say where to change it.
    if (e instanceof VoiceError && e.reason === "key") return c.json(words(provider === "custom" ? "Seu servidor recusou a chave." : `${o.name} recusou a chave. Confira se ela foi copiada inteira.`), 400);
    // SearXNG answers people only, until its owner turns on the format for programs.
    if (kind === "search" && provider === "custom" && e instanceof VoiceError && e.reason === "permission")
      return c.json(words("Seu SearXNG não aceita pedidos de programas. Acrescente json em search.formats, no settings.yml dele."), 400);
    return c.json(words(whyWords("pt-BR", e)), 400);
  }
  const row = { keyEncrypted: key ? seal(key, `${userId}:${provider}`) : null, hint: key.length >= 12 ? key.slice(-4) : null, baseUrl, account };
  await db.insert(voiceKey).values({ userId, kind, provider, ...row }).onConflictDoUpdate({ target: [voiceKey.userId, voiceKey.kind, voiceKey.provider], set: { ...row, updatedAt: new Date() } });
  // The first account of its kind does all it can, so one of each is enough to talk.
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const fill: Partial<Record<Part, VoicePart>> = {};
  for (const part of FILLED) {
    const d = o.does[part];
    if (!s?.[part] && d && whole(part, d)) fill[part] = { provider, ...d };
  }
  if (Object.keys(fill).length)
    await db.insert(voiceSettings).values({ userId, ...fill }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...fill, updatedAt: new Date() } });
  changed(userId);
  return c.json(await view(userId));
});

aiApi.delete("/accounts/:kind/:provider", async (c) => {
  const userId = c.get("user")!.id, provider = c.req.param("provider"), kind = z.enum(KINDS).safeParse(c.req.param("kind")).data;
  if (!kind) return c.json(words("Essa conta não existe."), 404);
  await db.delete(voiceKey).where(and(eq(voiceKey.userId, userId), eq(voiceKey.kind, kind), eq(voiceKey.provider, provider)));
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const gone = PARTS.filter((p) => kindOf(p) === kind && s?.[p]?.provider === provider);
  if (gone.length) await db.update(voiceSettings).set(Object.fromEntries(gone.map((p) => [p, null]))).where(eq(voiceSettings.userId, userId));
  changed(userId);
  return c.json(await view(userId));
});

const chosen = <T extends readonly [string, ...string[]]>(ids: T) => z.object({ provider: z.enum(ids), model: z.string().trim().min(1).max(100), voice: z.string().trim().max(100).optional() }).nullable();
const thinks = chosen(MODEL_PROVIDERS).unwrap().extend({ effort: z.enum(EFFORTS).optional() }).nullable();
const Choose = z
  .object({
    hear: chosen(PROVIDERS),
    think: thinks,
    speak: chosen(SPEAKERS),
    small: thinks,
    work: thinks,
    decide: chosen(DECIDE_PROVIDERS),
    search: z.object({ provider: z.enum(SEARCH_PROVIDERS) }).transform((p) => ({ ...p, model: "" })).nullable(),
  })
  .partial();

aiApi.patch("/", async (c) => {
  const userId = c.get("user")!.id;
  const body = Choose.safeParse(await c.req.json().catch(() => null));
  if (!body.success || !Object.keys(body.data).length) return c.json(words("Escolha o provedor e o modelo."), 400);
  if (body.data.speak && !body.data.speak.voice) return c.json(words("Escolha a voz."), 400);
  await db.insert(voiceSettings).values({ userId, ...body.data }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...body.data, updatedAt: new Date() } });
  changed(userId);
  return c.json(await view(userId));
});

// What there is to pick from, as the provider tells it: the models of a model account, the voices of a voice account.
for (const [path, kind, read] of [["models", "model", models], ["voices", "voice", voices], ["hearers", "voice", hearers], ["deciders", "decide", deciders]] as const)
  aiApi.get(`/${path}/:provider`, async (c) => {
    const [k] = await db.select().from(voiceKey)
      .where(and(eq(voiceKey.userId, c.get("user")!.id), eq(voiceKey.kind, kind), eq(voiceKey.provider, c.req.param("provider"))));
    if (!k) return c.json(words("Falta a chave desse provedor."), 404);
    try {
      return c.json({ [path]: await read(access(k), c.req.raw.signal) });
    } catch (e) {
      return c.json(words(whyWords("pt-BR", e)), 400);
    }
  });

// Tries the whole way without the gadget: answers a hello, speaks the answer and hears it back. Says which part failed.
aiApi.post("/test", async (c) => {
  const v = await voiceOf(c.get("user")!.id), signal = c.req.raw.signal;
  const out: { text?: string; audio?: string; heard?: string; failed?: string } = {};
  try {
    if (v.think) {
      out.text = "";
      for await (const p of think(v.think.access, v.think.model, "Responda em uma frase curta, em português do Brasil.", [{ from: "person", text: "Diga que a voz do Pockon está funcionando." }], crypto.randomUUID(), signal, { effort: v.think.effort })) out.text += p;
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
