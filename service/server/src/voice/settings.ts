import { tr, requestLanguage } from "../i18n";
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
import { begin, cancel, code, forgetPlan, look } from "../plans/accounts";
import { installed, type PlanId, stateOf } from "../plans/session";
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
const KIND: Record<Part, AccountKind> = { hear: "voice", speak: "voice", think: "model", small: "model", work: "model", spare: "model", decide: "decide", search: "search" };
const kindOf = (part: Part) => KIND[part];
/** What a part needs to be chosen whole: a search has no model, and who speaks has a voice. */
const whole = (part: Part, p?: { model: string; voice?: string } | null) => !!p && (part === "search" || !!p.model) && (part !== "speak" || !!p.voice);

// What an account of each provider can do, with the model used until the owner picks another.
const OFFERS: Record<AccountKind, { id: string; name: string; where?: string; does: Does; account?: boolean; plan?: boolean }[]> = {
  model: MODEL_PROVIDERS.map((id) => {
    const m: { name: string; where?: string; model?: string; plan?: object } = MODELS[id];
    const usual = { model: m.model ?? "" };
    return { id, get name() { return m.name; }, where: m.where, does: { think: usual, small: usual, work: usual, spare: usual }, plan: !!m.plan };
  }),
  voice: PROVIDERS.map((id) => ({ id, get name() { return NAMES[id]; }, where: WHERE[id], does: DEFAULTS[id] })),
  decide: DECIDE_PROVIDERS.map((id) => {
    const d: { name: string; where?: string; model: string; account?: boolean } = DECIDE[id];
    return { id, get name() { return d.name; }, where: d.where, does: { decide: { model: d.model } }, account: d.account };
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

const isPlan = (provider: string) => !!OFFERS.model.find((o) => o.id === provider)?.plan;
const blocked = (a: Access) => {
  const s = stateOf(a.account ?? "");
  return !!(s.out || s.until);
};

export type Ready = { access: Access; model: string; voice: string; effort?: Effort };
export type Voice = Record<Part, Ready | null>;

/** Who hears, answers and speaks for this owner, with the keys open; null for a part that can't work yet. */
export async function voiceOf(userId: string): Promise<Voice> {
  const [[s], keys] = await Promise.all([
    db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId)),
    db.select().from(voiceKey).where(eq(voiceKey.userId, userId)),
  ]);
  const out: Voice = { hear: null, think: null, speak: null, small: null, work: null, spare: null, decide: null, search: null };
  for (const part of PARTS) {
    const p = s?.[part], k = p && keys.find((k) => k.kind === kindOf(part) && k.provider === p.provider);
    if (p && k && whole(part, p)) out[part] = { access: access(k), model: p.model, voice: p.voice ?? "", effort: p.effort };
  }
  // Nobody chosen: the fast model of who answers, as light as it comes, and who answers.
  const own = out.think && (MODELS[out.think.access.provider as ModelProvider] as { model?: string; quick?: string });
  const fast = own && (own.quick ?? own.model);
  out.small ??= out.think && { ...out.think, model: fast ?? out.think.model, effort: undefined };
  out.work ??= out.think;
  // A plan known to be at its limit, or without its sign-in, is not even tried while there is another.
  if (out.spare) for (const part of ["think", "small", "work"] as const) if (out[part] && isPlan(out[part].access.provider) && blocked(out[part].access)) out[part] = out.spare;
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
      if (o.plan) {
        const s = k?.account ? stateOf(k.account) : {};
        return { ...o, set: !!k && !s.out, lost: !!k && !!s.out, hint: k?.hint ?? null, baseUrl: null, accountId: null, here: installed(o.id as PlanId), until: s.until ? new Date(s.until).toISOString() : null };
      }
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
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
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
  if (!o || o.plan) return c.json(words(tr("error.voice.settings.this_provider_doesnt_exist")), 404);
  const body = Key.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.voice.settings.check_the_key_and_address")), 400);
  const { key } = body.data, baseUrl = provider === "custom" ? (body.data.baseUrl ?? null) : null;
  if (provider === "custom" ? !baseUrl : !key)
    return c.json(words(provider === "custom" ? tr("error.voice.settings.enter_the_server_address") : tr("error.voice.settings.enter_the_key")), 400);
  const account = o.account ? (body.data.account ?? null) : null;
  if (o.account && !account) return c.json(words(tr("error.voice.settings.enter_the_account_id_from")), 400);
  // It is tried before it is kept: a wrong key is told here, not at the first talk. A new address always comes with its
  // key: the one kept is never sent to another address.
  const a: Access = { provider, key: key || null, baseUrl, account };
  try {
    await { model: prove, voice: voices, decide: proveDecide, search: proveSearch }[kind](a, c.req.raw.signal);
  } catch (e) {
    // The person is right there with the key in hand: no need to say where to change it.
    if (e instanceof VoiceError && e.reason === "key") return c.json(words(provider === "custom" ? tr("error.voice.settings.your_server_rejected_the_key") : tr("error.voice.settings.rejected_the_key_make_sure", { value: o.name })), 400);
    // SearXNG answers people only, until its owner turns on the format for programs.
    if (kind === "search" && provider === "custom" && e instanceof VoiceError && e.reason === "permission")
      return c.json(words(tr("error.voice.settings.your_searxng_blocks_requests_from")), 400);
    return c.json(words(whyWords(requestLanguage(), e)), 400);
  }
  await keep(userId, kind, provider, { keyEncrypted: key ? seal(key, `${userId}:${provider}`) : null, hint: key.length >= 12 ? key.slice(-4) : null, baseUrl, account });
  return c.json(await view(userId));
});

async function keep(userId: string, kind: AccountKind, provider: string, row: { keyEncrypted: string | null; hint: string | null; baseUrl: string | null; account: string | null }) {
  const o = offer(kind, provider)!;
  const first = !(await db.select().from(voiceKey).where(and(eq(voiceKey.userId, userId), eq(voiceKey.kind, kind), eq(voiceKey.provider, provider)))).length;
  await db.insert(voiceKey).values({ userId, kind, provider, ...row }).onConflictDoUpdate({ target: [voiceKey.userId, voiceKey.kind, voiceKey.provider], set: { ...row, updatedAt: new Date() } });
  // The first account of its kind does all it can, so one of each is enough to talk.
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const fill: Partial<Record<Part, VoicePart>> = {};
  for (const part of FILLED) {
    const d = o.does[part];
    if (!s?.[part] && d && whole(part, d)) fill[part] = { provider, ...d };
  }
  // A plan that just came in answers from now on, and who answered stays for when it is at its limit.
  if (isPlan(provider) && o.does.think && s?.think && first) {
    fill.think = { provider, ...o.does.think };
    if (!s.spare) fill.spare = s.think;
  }
  if (Object.keys(fill).length)
    await db.insert(voiceSettings).values({ userId, ...fill }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...fill, updatedAt: new Date() } });
  changed(userId);
}

// A plan has no key: the person signs in on its maker's own page (docs/ai-plans.md).
const planOf = (id: string) => (isPlan(id) ? (id as PlanId) : null);
const accountOf = async (userId: string, id: PlanId) =>
  (await db.select().from(voiceKey).where(and(eq(voiceKey.userId, userId), eq(voiceKey.kind, "model"), eq(voiceKey.provider, id))))[0]?.account;

aiApi.post("/plans/:plan", async (c) => {
  const userId = c.get("user")!.id, id = planOf(c.req.param("plan"));
  if (!id) return c.json(words(tr("error.voice.settings.this_plan_doesnt_exist")), 404);
  if (!installed(id)) return c.json(words(tr("error.voice.settings.this_server_doesnt_have_the")), 409);
  const s = await begin(userId, id, async (account, plan) => {
    const old = await accountOf(userId, id);
    await keep(userId, "model", id, { keyEncrypted: null, hint: plan || null, baseUrl: null, account });
    if (old) void forgetPlan(id, old).catch((e) => console.warn(`${id}: ${(e as Error).message}`));
  });
  return s.state === "failed" ? c.json(words(s.error!), 424) : c.json(s);
});
aiApi.get("/plans/:plan", (c) => {
  const id = planOf(c.req.param("plan")), s = id && look(c.get("user")!.id, id);
  return s ? c.json(s) : c.json(words(tr("error.voice.settings.this_sign_in_session_ended")), 404);
});
aiApi.put("/plans/:plan/code", async (c) => {
  const id = planOf(c.req.param("plan")), body = z.object({ code: z.string().trim().regex(/^[\x21-\x7e]{4,2000}$/) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json(words(tr("error.voice.settings.paste_the_full_code_from")), 400);
  const s = id && code(c.get("user")!.id, id, body.data.code);
  return s ? c.json(s) : c.json(words(tr("error.voice.settings.this_sign_in_session_ended")), 404);
});
aiApi.delete("/plans/:plan", (c) => {
  const id = planOf(c.req.param("plan"));
  if (id) cancel(c.get("user")!.id, id, c.req.query("id"));
  return c.json({ ok: true });
});

aiApi.delete("/accounts/:kind/:provider", async (c) => {
  const userId = c.get("user")!.id, provider = c.req.param("provider"), kind = z.enum(KINDS).safeParse(c.req.param("kind")).data;
  if (!kind) return c.json(words(tr("error.voice.settings.this_account_doesnt_exist")), 404);
  const plan = kind === "model" ? planOf(provider) : null, account = plan && (await accountOf(userId, plan));
  await db.delete(voiceKey).where(and(eq(voiceKey.userId, userId), eq(voiceKey.kind, kind), eq(voiceKey.provider, provider)));
  const [s] = await db.select().from(voiceSettings).where(eq(voiceSettings.userId, userId));
  const gone = PARTS.filter((p) => kindOf(p) === kind && s?.[p]?.provider === provider);
  if (plan && account) await forgetPlan(plan, account).catch((e) => console.warn(`${plan}: ${(e as Error).message}`));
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
    spare: thinks,
    decide: chosen(DECIDE_PROVIDERS),
    search: z.object({ provider: z.enum(SEARCH_PROVIDERS) }).transform((p) => ({ ...p, model: "" })).nullable(),
  })
  .partial();

aiApi.patch("/", async (c) => {
  const userId = c.get("user")!.id;
  const body = Choose.safeParse(await c.req.json().catch(() => null));
  if (!body.success || !Object.keys(body.data).length) return c.json(words(tr("error.voice.settings.choose_a_provider_and_model")), 400);
  if (body.data.speak && !body.data.speak.voice) return c.json(words(tr("error.plugins.speakers.choose_a_voice")), 400);
  await db.insert(voiceSettings).values({ userId, ...body.data }).onConflictDoUpdate({ target: voiceSettings.userId, set: { ...body.data, updatedAt: new Date() } });
  changed(userId);
  return c.json(await view(userId));
});

// What there is to pick from, as the provider tells it: the models of a model account, the voices of a voice account.
for (const [path, kind, read] of [["models", "model", models], ["voices", "voice", voices], ["hearers", "voice", hearers], ["deciders", "decide", deciders]] as const)
  aiApi.get(`/${path}/:provider`, async (c) => {
    const [k] = await db.select().from(voiceKey)
      .where(and(eq(voiceKey.userId, c.get("user")!.id), eq(voiceKey.kind, kind), eq(voiceKey.provider, c.req.param("provider"))));
    if (!k) return c.json(words(tr("error.voice.settings.enter_a_key_for_this")), 404);
    try {
      return c.json({ [path]: await read(access(k), c.req.raw.signal) });
    } catch (e) {
      return c.json(words(whyWords(requestLanguage(), e)), 400);
    }
  });

// Tries the whole way without the gadget: answers a hello, speaks the answer and hears it back. Says which part failed.
aiApi.post("/test", async (c) => {
  const v = await voiceOf(c.get("user")!.id), signal = c.req.raw.signal;
  const out: { text?: string; audio?: string; heard?: string; failed?: string } = {};
  try {
    if (v.think) {
      out.text = "";
      for await (const p of think(v.think.access, v.think.model, tr("error.voice.settings.respond_in_one_short_sentence"), [{ from: "person", text: tr("error.voice.settings.say_that_pockons_voice_is") }], crypto.randomUUID(), signal, { effort: v.think.effort })) out.text += p;
    }
    if (v.speak) {
      const parts: Uint8Array[] = [];
      let rate = 0;
      for await (const s of speak(v.speak.access, v.speak.model, v.speak.voice, out.text || tr("error.voice.settings.pockons_voice_is_working"), requestLanguage(), signal)) parts.push(s.pcm), (rate = s.rate);
      const pcm = Buffer.concat(parts), file = wav(new Int16Array(new Uint8Array(pcm.subarray(0, pcm.length & ~1)).buffer), rate);
      out.audio = Buffer.from(file).toString("base64");
      if (v.hear) out.heard = await hear(v.hear.access, v.hear.model, file, requestLanguage(), signal);
    }
  } catch (e) {
    out.failed = whyWords(requestLanguage(), e);
  }
  return c.json(out);
});
