import { tr } from "../i18n";
// The model accounts: who thinks the answer. Most follow OpenAI's format, so another one is one line here. Anthropic
// goes through its own SDK, Gemini through its own format. Checked on the providers' own pages on 2026-12-23.
import Anthropic, { APIConnectionError, APIError } from "@anthropic-ai/sdk";
import { type Access, ask, type Choice, events, geminiParts, json, reasonOf, trim, VoiceError } from "./ask";
import { claude as claudeCode, claudeModels } from "../plans/claude";
import { codex, codexModels } from "../plans/codex";
import { type PlanId, planThink, type Start } from "../plans/session";
import { catalogue, type Effort, levels } from "./efforts";

type Model = {
  name: string;
  base: string; // only the tests change it
  where?: string; // the page where the person makes the key
  model?: string; // used until the owner picks another: fast and cheap, since the person is waiting to hear it
  format?: "anthropic" | "gemini"; // OpenAI's when not said
  // How hard to think, in OpenAI's format: `reasoning_effort` when not said here. Without a level chosen, `body` goes.
  effort?: (e: Effort) => Record<string, unknown>;
  body?: Record<string, unknown>;
  headers?: (talk: string) => Record<string, string>; // `talk` names the conversation: the same in all its turns
  // Its list of models is open to anyone, so it does not prove the key: this address does.
  proof?: { path: string; init: () => RequestInit };
  // A plan the person pays, thought by its maker's own program: it has no address or key (docs/ai-plans.md).
  plan?: { start: Start; models: (account: string) => Promise<Choice[]> };
  quick?: string; // for the small tasks, when it is not `model`
};

// A question without a model: a good key is told that the model is missing, a wrong one is refused. It costs nothing.
const empty = { path: "/chat/completions", init: () => json({}) };

// These turn it off with a switch, and take the level apart from it.
const switched = (e: Effort) => (e === "none" ? { thinking: { type: "disabled" } } : { thinking: { type: "enabled" }, reasoning_effort: e });

export const MODELS = {
  claudecode: { get name() { return tr("error.voice.models.claude_plan"); }, base: "", model: "sonnet", quick: "haiku", plan: { start: claudeCode, models: claudeModels } },
  codex: { get name() { return tr("error.voice.models.chatgpt_plan"); }, base: "", model: "gpt-6-luna", plan: { start: codex, models: codexModels } },
  anthropic: { name: "Anthropic", base: "https://api.anthropic.com", where: "https://platform.claude.com/settings/keys", model: "claude-haiku-5-5", format: "anthropic" },
  openai: { name: "OpenAI", base: "https://api.openai.com/v1", where: "https://platform.openai.com/api-keys", model: "gpt-6-luna" },
  gemini: { name: "Gemini", base: "https://generativelanguage.googleapis.com/v1beta", where: "https://aistudio.google.com/apikey", model: "gemini-3.5-flash-lite", format: "gemini" },
  // It thinks before answering unless told not to: too long to wait for in a talk.
  deepseek: { name: "DeepSeek", base: "https://api.deepseek.com", where: "https://platform.deepseek.com/api_keys", model: "deepseek-flash", body: { thinking: { type: "disabled" } }, effort: switched },
  opencode: { name: "OpenCode", base: "https://opencode.ai/inference/openai/v1", where: "https://opencode.ai/console", model: "glm-5.3-flash", proof: empty },
  // The subscription, at an address of its own. It asks each program for its name and the conversation's, and every text
  // model answers in OpenAI's format: https://opencode.ai/docs/go
  opencodego: { name: "OpenCode Go", base: "https://opencode.ai/inference/go/openai/v1", where: "https://opencode.ai/console", model: "glm-5.3-flash", proof: empty, headers: (talk) => ({ "x-opencode-session": talk, "user-agent": "pockon/1.0" }) },
  // It asks for the conversation's name.
  commandcode: { name: "Command Code", base: "https://api.commandcode.ai/provider/v1", where: "https://commandcode.ai/studio", model: "deepseek/deepseek-v4.1-flash", proof: empty, headers: (talk) => ({ "CommandCode-Session-Id": talk }) },
  openrouter: { name: "OpenRouter", base: "https://openrouter.ai/api/v1", where: "https://openrouter.ai/settings/keys", model: "deepseek/deepseek-v4.1-flash-1214", proof: { path: "/key", init: () => ({}) }, effort: (e) => ({ reasoning: { effort: e } }) },
  groq: { name: "Groq", base: "https://api.groq.com/openai/v1", where: "https://console.groq.com/keys" },
  mistral: { name: "Mistral", base: "https://api.mistral.ai/v1", where: "https://console.mistral.ai/api-keys" },
  xai: { name: "xAI", base: "https://api.x.ai/v1", where: "https://console.x.ai" },
  kimi: { name: "Kimi", base: "https://api.moonshot.ai/v1", where: "https://platform.kimi.ai/console/api-keys", effort: (e) => (e === "none" ? { thinking: { type: "disabled" } } : { reasoning_effort: e }) },
  zai: { name: "Z.ai", base: "https://api.z.ai/api/paas/v4", where: "https://z.ai/manage-apikey/apikey-list", effort: switched },
  custom: { get name() { return tr("error.voice.models.custom_server"); }, base: "" },
} satisfies Record<string, Model>;
export type ModelProvider = keyof typeof MODELS;
export const MODEL_PROVIDERS = Object.keys(MODELS) as [ModelProvider, ...ModelProvider[]];

// A tool the model may use, its input in JSON Schema, and a use of it. An input that is not JSON comes as undefined.
export type Tool = { name: string; description: string; input: Record<string, unknown> };
export type Call = { id: string; name: string; input: unknown };
// `raw` is the model's own turn as its provider sent it: it goes back untouched, with the thinking that belongs to it.
export type Turn =
  | { from: "person" | "assistant"; text: string }
  | { from: "calls"; text: string; calls: Call[]; raw: unknown }
  | { from: "results"; results: { id: string; name: string; text: string; failed?: boolean }[] };
/** What the model wants done before it goes on. */
export type Wants = { calls: Call[]; raw: unknown } | undefined;
/** `effort`: the level the owner chose for this model. `usual`: what suits the moment when nobody chose, for those that
 * all take it. */
export type Extra = { tools?: Tool[]; effort?: Effort; usual?: "low" | "medium"; seconds?: number };
/** Who chose one of these chose to wait for it. */
export const HARD: Effort[] = ["high", "xhigh", "max"];

const of = (a: Access): Model => MODELS[a.provider as ModelProvider];
const base = (a: Access) => trim(a.provider === "custom" ? (a.baseUrl ?? "") : of(a).base);

/** Anthropic's own SDK, and why it failed in our words. */
async function anthropic<T>(a: Access, url: string, headers: Record<string, string>, signal: AbortSignal, seconds: number, run: (c: Anthropic) => Promise<T>) {
  // Only the owner's key: never one found in this server's environment. No redirect, as in ask().
  const c = new Anthropic({ baseURL: url, apiKey: a.key ?? "", authToken: null, defaultHeaders: headers, timeout: seconds * 1000, maxRetries: 1, fetchOptions: { redirect: "error" } });
  try {
    return await run(c);
  } catch (e) {
    if (signal.aborted || e instanceof VoiceError) throw e;
    if (e instanceof APIConnectionError) throw new VoiceError("think", a.provider, "silent");
    if (e instanceof APIError) throw new VoiceError("think", a.provider, reasonOf(a.provider, e.status ?? 0, e.message), String(e.status ?? ""));
    throw e;
  }
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return undefined;
  }
};

async function* claude(a: Access, url: string, headers: Record<string, string>, model: string, system: string, turns: Turn[], signal: AbortSignal, x: Extra): AsyncGenerator<string, Wants> {
  const seconds = x.seconds ?? 60;
  const messages = turns.map((t): Anthropic.MessageParam => {
    if (t.from === "calls") return { role: "assistant", content: t.raw as Anthropic.ContentBlockParam[] };
    if (t.from === "results")
      return { role: "user", content: t.results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.text, ...(r.failed ? { is_error: true } : {}) })) };
    return { role: t.from === "person" ? "user" : "assistant", content: t.text };
  });
  // The SDK's calls end before the pieces do, so each step goes through anthropic() for its errors.
  const stream = await anthropic(a, url, headers, signal, seconds, async (c) =>
    c.messages.stream(
      {
        model,
        max_tokens: x.effort && HARD.includes(x.effort) ? 32_000 : 8000, // the thinking counts too
        system,
        messages,
        ...(x.tools?.length ? { tools: x.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input as Anthropic.Tool.InputSchema })) } : {}),
        // Little thinking when nobody chose: the person is waiting. The small 4.5 models have no such choice, and those
        // before 5 only think when told to.
        ...(x.effort === "none"
          ? { thinking: { type: "disabled" as const } }
          : x.effort
            ? { output_config: { effort: x.effort as Anthropic.OutputConfig["effort"] }, ...(/-4-5/.test(model) ? {} : { thinking: { type: "adaptive" as const } }) }
            : /(haiku|sonnet)-4-5/.test(model)
              ? {}
              : { output_config: { effort: x.usual ?? ("low" as const) } }),
      },
      { signal },
    ),
  );
  const pieces = stream[Symbol.asyncIterator]();
  let ended = false;
  const typed = new Map<number, string>(); // each tool's input, as it was written
  try {
    for (;;) {
      const { done, value: e } = await anthropic(a, url, headers, signal, seconds, () => pieces.next());
      if (done) break;
      if (e.type === "content_block_delta" && e.delta.type === "text_delta") yield e.delta.text;
      if (e.type === "content_block_delta" && e.delta.type === "input_json_delta") typed.set(e.index, (typed.get(e.index) ?? "") + e.delta.partial_json);
      if (e.type === "message_delta" && e.delta.stop_reason === "refusal") throw new VoiceError("think", a.provider, "refused");
    }
    ended = true;
    const whole = await anthropic(a, url, headers, signal, seconds, () => stream.finalMessage());
    // Cut off in the middle of a call: what it asked for may not be whole.
    if (whole.stop_reason !== "tool_use") return;
    const calls = whole.content.flatMap((b, i) => (b.type === "tool_use" ? [{ id: b.id, name: b.name, input: typed.has(i) ? parsed(typed.get(i)!) : b.input }] : []));
    return calls.length ? { calls, raw: whole.content } : undefined;
  } finally {
    if (!ended) stream.abort(); // enough was said: nothing more is written, nor paid for
  }
}

const withHeaders = (init: RequestInit, more: Record<string, string>): RequestInit => ({ ...init, headers: { ...(init.headers as Record<string, string>), ...more } });

// OpenAI's newer models use tools only through its Responses API, unless they do not think at all. The two that resell them
// have the same door. https://developers.openai.com/api/docs/guides/reasoning
const RESELL = ["opencode", "opencodego", "commandcode"];
const byResponses = (a: Access, model: string) => a.provider === "openai" || (RESELL.includes(a.provider) && /^gpt-\d/.test(model));

async function* responses(a: Access, url: string, headers: Record<string, string>, model: string, system: string, turns: Turn[], signal: AbortSignal, x: Extra): AsyncGenerator<string, Wants> {
  const res = await ask(a, "think", `${url}/responses`, withHeaders(json({
    model,
    stream: true,
    store: false, // nothing of the talk stays there: what it thought comes sealed, and goes back with the results
    instructions: system,
    input: turns.flatMap((t): unknown[] => {
      if (t.from === "calls") return t.raw as unknown[];
      if (t.from === "results") return t.results.map((r) => ({ type: "function_call_output", call_id: r.id, output: r.text }));
      return [{ role: t.from === "person" ? "user" : "assistant", content: t.text }];
    }),
    ...(x.tools?.length ? { tools: x.tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.input, strict: false })) } : {}),
    ...(x.effort ? { reasoning: { effort: x.effort } } : {}),
  }), headers), signal, x.seconds ?? 60);
  const items: any[] = [];
  let whole = false, said = false, refused = false;
  for await (const e of events(res)) {
    if (e.type === "response.output_text.delta") (said = true), yield e.delta;
    else if (e.type === "response.refusal.delta") refused = true;
    else if (e.type === "response.output_item.done") items.push(e.item);
    else if (e.type === "response.completed") whole = true;
    else if (e.type === "error" || e.type === "response.failed") {
      const why = e.type === "error" ? e : e.response?.error;
      throw new VoiceError("think", a.provider, reasonOf(a.provider, why?.code === "rate_limit_exceeded" ? 429 : 0, JSON.stringify(why ?? {})), "stream");
    }
  }
  if (refused && !said) throw new VoiceError("think", a.provider, "refused");
  const calls = items.filter((i) => i.type === "function_call").map((i) => ({ id: i.call_id, name: i.name, input: parsed(i.arguments) }));
  // Cut off in the middle: what it asked for may not be whole.
  if (!whole || !calls.length) return;
  // Thinking that did not come sealed is not kept there either: sent back, it would not be found.
  return { calls, raw: items.filter((i) => i.type !== "reasoning" || i.encrypted_content) };
}

/** The answer, in pieces as it is written, and at its end what the model wants done. `talk` names the conversation: the
 * same in all its turns. */
export async function* think(a: Access, model: string, system: string, turns: Turn[], talk: string, signal: AbortSignal, x: Extra = {}): AsyncGenerator<string, Wants> {
  const p = of(a), seconds = x.seconds ?? 60;
  if (p.plan) return yield* planThink(a.provider as PlanId, p.plan.start, a.account ?? "", model, system, turns, signal, { ...x, effort: x.effort === "none" ? undefined : x.effort });
  const headers = p.headers?.(talk) ?? {};
  if (p.format === "anthropic") return yield* claude(a, base(a), headers, model, system, turns, signal, x);
  // Command Code answers for Claude only in Anthropic's format.
  if (a.provider === "commandcode" && model.startsWith("claude-")) return yield* claude(a, base(a).replace(/\/v1$/, ""), headers, model, system, turns, signal, x);

  if (byResponses(a, model)) return yield* responses(a, base(a), headers, model, system, turns, signal, x);

  if (p.format === "gemini") {
    const res = await ask(a, "think", `${base(a)}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, json({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((t) => {
        if (t.from === "calls") return { role: "model", parts: t.raw };
        if (t.from === "results")
          return { role: "user", parts: t.results.map((r) => ({ functionResponse: { ...(r.id ? { id: r.id } : {}), name: r.name, response: r.failed ? { error: r.text } : { output: r.text } } })) };
        return { role: t.from === "person" ? "user" : "model", parts: [{ text: t.text }] };
      }),
      ...(x.tools?.length ? { tools: [{ functionDeclarations: x.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.input })) }] } : {}),
      ...(x.effort ? { generationConfig: { thinkingConfig: { thinkingLevel: x.effort.toUpperCase() } } } : {}),
    }), signal, seconds);
    const raw: any[] = []; // every part, with the signatures of its thinking
    for await (const e of events(res))
      for (const part of geminiParts(e)) {
        raw.push(part);
        if (part.text && !part.thought) yield part.text;
      }
    const calls = raw.filter((r) => r.functionCall).map((r) => ({ id: r.functionCall.id ?? "", name: r.functionCall.name, input: r.functionCall.args ?? {} }));
    return calls.length ? { calls, raw } : undefined;
  }

  const res = await ask(a, "think", `${base(a)}/chat/completions`, withHeaders(json({
    model,
    stream: true,
    messages: [
      { role: "system", content: system },
      ...turns.flatMap((t): unknown[] => {
        if (t.from === "calls") return [t.raw];
        if (t.from === "results") return t.results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.text }));
        return [{ role: t.from === "person" ? "user" : "assistant", content: t.text }];
      }),
    ],
    ...(x.tools?.length ? { tools: x.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input } })) } : {}),
    ...(x.effort ? (p.effort?.(x.effort) ?? { reasoning_effort: x.effort }) : p.body),
  }), headers), signal, seconds);
  const asked: { id: string; name: string; args: string }[] = [];
  let text = "", thought = "", why = "";
  for await (const e of events(res)) {
    // One that answers for others may only find out in the middle that the other failed.
    if (e?.error) throw new VoiceError("think", a.provider, reasonOf(a.provider, Number(e.error.code) || 0, JSON.stringify(e.error)), "stream");
    const choice = e?.choices?.[0], d = choice?.delta;
    why = choice?.finish_reason ?? why;
    if (d?.reasoning_content) thought += d.reasoning_content; // some want it back with what they asked for
    for (const c of d?.tool_calls ?? []) {
      const at = (asked[c.index ?? 0] ??= { id: "", name: "", args: "" });
      if (c.id) at.id = c.id;
      if (c.function?.name) at.name = c.function.name;
      at.args += c.function?.arguments ?? "";
    }
    // Mistral's come in parts when it thinks: only what it says is for the person.
    const piece = Array.isArray(d?.content) ? d.content.map((c: any) => (c.type === "text" ? c.text : "")).join("") : d?.content;
    if (piece) (text += piece), yield piece;
  }
  const whole = asked.filter((c) => c?.name);
  if (!whole.length || why === "length") return;
  for (const c of whole) c.id ||= crypto.randomUUID();
  return {
    calls: whole.map((c) => ({ id: c.id, name: c.name, input: parsed(c.args) })),
    raw: {
      role: "assistant",
      content: text || null,
      ...(thought ? { reasoning_content: thought } : {}),
      // Written again when it was not JSON: the provider would refuse its own words.
      tool_calls: whole.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: parsed(c.args) === undefined ? "{}" : c.args || "{}" } })),
    },
  };
}

/** A whole answer at once, in JSON, for what the brain does by itself. Null when it is not what was asked for. */
export async function answerJson<T>(a: Access, model: string, system: string, text: string, read: (j: unknown) => T | null, signal: AbortSignal, seconds = 30, effort?: Effort): Promise<T | null> {
  let out = "";
  for await (const piece of think(a, model, `${system}\nAnswer with one JSON object and nothing else.`, [{ from: "person", text }], crypto.randomUUID(), signal, { seconds, effort })) out += piece;
  const from = out.indexOf("{"), to = out.lastIndexOf("}");
  const j = from >= 0 && to > from ? parsed(out.slice(from, to + 1)) : undefined;
  return j === undefined ? null : read(j);
}

/** Refuses a key that does not work, before it is kept. */
export async function prove(a: Access, signal: AbortSignal) {
  const { proof, headers } = of(a);
  if (!proof) return void (await models(a, signal));
  try {
    await ask(a, "think", `${base(a)}${proof.path}`, withHeaders(proof.init(), headers?.(crypto.randomUUID()) ?? {}), signal, 15);
  } catch (e) {
    // "Which model?" is the answer a good key gets.
    if (e instanceof VoiceError && (e.reason === "odd" || e.reason === "model")) return;
    throw e;
  }
}

// The lists also carry what does not talk.
const SILENT = /embed|whisper|transcri|tts|speech|audio|realtime|live|image|dall-e|sora|veo|imagen|moderation|rerank|guard|ocr/i;

/** What OpenCode and OpenRouter say in their own lists; undefined when it is not there. */
function told(m: any): Effort[] | undefined {
  const r = m.capabilities?.reasoning;
  if (r) return r.supported ? levels(r.effort) : [];
  if (Array.isArray(m.reasoning?.supported_efforts)) return levels([...m.reasoning.supported_efforts, ...(m.reasoning.mandatory === false ? ["none"] : [])]);
  return Array.isArray(m.supported_parameters) && !m.supported_parameters.includes("reasoning") ? [] : undefined;
}

function anthropicLevels(c: Anthropic.ModelInfo["capabilities"]): Effort[] | undefined {
  if (!c) return;
  const list = c.effort.supported ? levels(Object.entries(c.effort).flatMap(([k, v]) => (v && typeof v === "object" && v.supported ? [k] : []))) : [];
  return c.thinking.supported && c.thinking.types.disabled?.supported && list.length ? ["none", ...list] : list;
}

/** The models to pick from, by name, each with the levels it has. An empty list: type its name. */
export async function models(a: Access, signal: AbortSignal): Promise<Choice[]> {
  const p = of(a);
  if (p.plan) return p.plan.models(a.account ?? "");
  let list: Choice[];
  if (p.format === "anthropic") {
    list = await anthropic(a, base(a), {}, signal, 15, async (c) => {
      const all: Choice[] = [];
      for await (const m of c.models.list({ limit: 1000 }, { signal })) all.push({ id: m.id, name: m.display_name, efforts: anthropicLevels(m.capabilities) });
      return all;
    });
  } else if (p.format === "gemini") {
    const j = (await (await ask(a, "think", `${base(a)}/models?pageSize=1000`, {}, signal, 15)).json()) as any;
    list = (j.models ?? [])
      .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m: any) => ({ id: String(m.name).replace(/^models\//, ""), name: String(m.displayName ?? m.name) }));
  } else {
    try {
      const j = (await (await ask(a, "think", `${base(a)}/models`, {}, signal, 15)).json()) as any;
      list = (j.data ?? j.models ?? [])
        .filter((m: any) => m?.id && (m.type ?? "chat") === "chat" && (m.architecture?.output_modalities ?? ["text"]).includes("text"))
        .map((m: any) => ({ id: String(m.id), name: String(m.name ?? m.id), efforts: told(m) }));
    } catch (e) {
      // A server of one's own may have no list; one that refuses the key or does not answer still says so.
      if (a.provider === "custom" && e instanceof VoiceError && e.reason !== "key" && e.reason !== "silent") return [];
      throw e;
    }
  }
  list = list.filter((m) => a.provider === "custom" || !SILENT.test(m.id)).sort((x, y) => x.name.localeCompare(y.name));
  if (list.every((m) => m.efforts)) return list;
  const known = await catalogue();
  return list.map((m) => ({ ...m, efforts: m.efforts ?? known(a.provider, m.id) }));
}
