import { tr, requestLanguage } from "../i18n";
// Who speaks in a plugin (docs/connecting-a-platform.md, Who speaks): its platform tells their ids and names, and the
// person picks a voice for each, of the account that speaks. The gadget sends only the id with the words. Nobody here
// knows who they are.
import { and, eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { Session } from "../auth";
import { db } from "../db";
import { pluginVoice } from "../db/schema";
import { wav } from "../voice/audio";
import { speak } from "../voice/providers";
import { type Voice, voiceOf } from "../voice/settings";
import { whyWords } from "../voice/words";
import { askPlatform } from "./platform";

const SPEAKERS_MAX = 64;
const Id = z.string().regex(/^[\w-]{1,40}$/); // as the gadget takes it: gadget/include/pockon/plugin.h, say_as
const Plugin = z.string().regex(/^[\w-]{1,23}$/);
const Told = z.object({ speakers: z.array(z.object({ id: Id, name: z.string().trim().min(1).max(80) })).max(SPEAKERS_MAX) });
const words = (message: string) => ({ error: message });

/** The voices as `v`, with the one picked for who speaks: `as` is plugin/who, as the gadget sends it. */
export async function speakingAs(userId: string, v: Voice, as: string | undefined): Promise<Voice> {
  const [plugin, who, more] = (as ?? "").split("/");
  if (!v.speak || !plugin || !who || more !== undefined) return v;
  const [p] = await db.select().from(pluginVoice).where(and(eq(pluginVoice.userId, userId), eq(pluginVoice.pluginId, plugin), eq(pluginVoice.speaker, who)));
  // A voice is of one provider: after the person changes who speaks, those of the other one wait there.
  return p?.provider === v.speak.access.provider ? { ...v, speak: { ...v.speak, voice: p.voice } } : v;
}

type Vars = { Variables: { user: Session["user"] | null } };
/** At /api/plugins/voices, behind the login of pluginsApi. */
export const speakersApi = new Hono<Vars>();

async function view(c: Context<Vars>, plugin: string) {
  const userId = c.get("user")!.id;
  const [told, v, picked] = await Promise.all([
    askPlatform(userId, plugin),
    voiceOf(userId),
    db.select().from(pluginVoice).where(and(eq(pluginVoice.userId, userId), eq(pluginVoice.pluginId, plugin))),
  ]);
  const of = v.speak?.access.provider;
  return {
    usual: v.speak && { provider: v.speak.access.provider, voice: v.speak.voice },
    // A platform where only one speaks answers something else, or nothing: there is nobody to pick for.
    speakers: [...new Map(told.flatMap((t) => Told.safeParse(t).data?.speakers ?? []).map((s) => [s.id, s])).values()].map((s) => ({ ...s, voice: picked.find((p) => p.speaker === s.id && p.provider === of)?.voice ?? null })),
  };
}

const plugin = (c: Context) => Plugin.safeParse(c.req.param("plugin")).data ?? "";

speakersApi.get("/:plugin", async (c) => {
  try {
    return c.json(await view(c, plugin(c)));
  } catch (e) {
    return c.json(words((e as Error).message), 424);
  }
});

const Pick = z.object({ speaker: Id, voice: z.string().trim().min(1).max(100).nullable() });
speakersApi.put("/:plugin", async (c) => {
  const body = Pick.safeParse(await c.req.json().catch(() => null)), pluginId = plugin(c), userId = c.get("user")!.id;
  if (!body.success || !pluginId) return c.json(words(tr("error.plugins.speakers.choose_a_voice")), 400);
  const { speaker, voice } = body.data;
  if (!voice) {
    await db.delete(pluginVoice).where(and(eq(pluginVoice.userId, userId), eq(pluginVoice.pluginId, pluginId), eq(pluginVoice.speaker, speaker)));
    return c.body(null, 204);
  }
  const v = await voiceOf(userId);
  if (!v.speak) return c.json(words(tr("error.plugins.speakers.choose_who_speaks_under_ai")), 409);
  const provider = v.speak.access.provider;
  await db.insert(pluginVoice).values({ userId, pluginId, speaker, provider, voice })
    .onConflictDoUpdate({ target: [pluginVoice.userId, pluginVoice.pluginId, pluginVoice.speaker], set: { provider, voice } });
  return c.body(null, 204);
});

// How one of them sounds, before it is heard on the gadget.
const Try = z.object({ speaker: Id, name: z.string().trim().min(1).max(80) });
speakersApi.post("/:plugin/try", async (c) => {
  const body = Try.safeParse(await c.req.json().catch(() => null)), userId = c.get("user")!.id;
  if (!body.success) return c.json(words(tr("error.plugins.speakers.choose_who_to_listen_to")), 400);
  const v = await speakingAs(userId, await voiceOf(userId), `${plugin(c)}/${body.data.speaker}`);
  if (!v.speak) return c.json(words(tr("error.plugins.speakers.choose_who_speaks_under_ai")), 409);
  const parts: Uint8Array[] = [];
  let rate = 0;
  try {
    for await (const s of speak(v.speak.access, v.speak.model, v.speak.voice, `Oi! Eu sou ${body.data.name}.`, "pt-BR", c.req.raw.signal)) parts.push(s.pcm), (rate = s.rate);
  } catch (e) {
    return c.json(words(whyWords(requestLanguage(), e)), 424);
  }
  const pcm = Buffer.concat(parts);
  if (pcm.length < 2) return c.json(words(tr("error.plugins.speakers.no_audio_received_try_again")), 424);
  return c.json({ audio: Buffer.from(wav(new Int16Array(new Uint8Array(pcm.subarray(0, pcm.length & ~1)).buffer), rate)).toString("base64") });
});
