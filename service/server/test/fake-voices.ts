// The providers as far as the Assistant uses them (src/voice/providers.ts, src/voice/models.ts), in their own formats:
// Gemini, OpenAI, ElevenLabs, Anthropic, and those that follow OpenAI's (any other first folder). They hear
// `fake.heard`, answer `fake.answer` and speak a tone; a wrong key is refused the way each one refuses.
export const KEY = "good-key-1234567890-wxyz";
export const RATE = 24_000;

export const fake = {
  heard: "Que horas são?",
  answer: "São nove e meia. Quer que eu avise às dez, para você não perder a reunião com a equipe do projeto?",
  refuse: "" as "" | "credit" | "busy", // what the speaking part answers
  slow: 0, // milliseconds that a sentence of voice takes
  room: 9, // voices it makes at once; one more is refused
  voices: { now: 0, most: 0 },
  job: "completed", // how Soniox ends a transcription
  think: "" as "" | "credit" | "refusal" | "midway" | "effort", // how the answering part fails
  calls: [] as { path: string; method?: string; key: string | null; body: any; bytes?: number; talk?: string | null }[],
};

// Half a second a sentence, 16-bit mono PCM.
export const tone = (seconds: number, rate: number) =>
  Int16Array.from({ length: seconds * rate }, (_, i) => 9000 * Math.sin((2 * Math.PI * 440 * i) / rate));

const sse = (list: unknown[]) =>
  new Response(list.map((x) => `data: ${JSON.stringify(x)}\r\n\r\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
const gem = (parts: unknown[]) => ({ candidates: [{ content: { parts } }] });
const pieces = (s: string) => s.match(/[\s\S]{1,7}/g) ?? [];

async function voiced(pcm: Uint8Array<ArrayBuffer>, full: object) {
  const v = fake.voices;
  if (v.now >= fake.room) return Response.json(full, { status: 429 });
  v.most = Math.max(v.most, ++v.now);
  // The start comes early and the rest little by little, as from the real ones.
  const half = pcm.length >> 1;
  return new Response(new ReadableStream({
    async start(out) {
      await Bun.sleep(fake.slow / 4);
      out.enqueue(pcm.slice(0, half));
      await Bun.sleep((fake.slow * 3) / 4);
      v.now--;
      out.enqueue(pcm.slice(half)), out.close();
    },
  }));
}

// models.dev, as far as it is read.
const effort = (...values: string[]) => ({ reasoning: true, reasoning_options: [{ type: "effort", values }] });
const CATALOGUE = {
  google: { models: { "gemini-3.5-flash-lite": effort("minimal", "low", "medium", "high") } },
  deepseek: { models: { "deepseek-flash": { reasoning: true, reasoning_options: [{ type: "toggle" }, { type: "effort", values: ["low", "high", "max"] }] } } },
  zai: { models: { "glm-5.3-flash": effort("low", "high", "max") } },
  openai: { models: { "gpt-4.1": { reasoning: false }, "gpt-6-luna": effort("none", "low", "medium", "high", "xhigh", "max") } },
  commandcode: { models: { "deepseek-flash": effort("low", "default", "max") } },
};

const LIST = [
  { id: "glm-5.3-flash", name: "GLM 5.3 Flash", type: "chat", capabilities: { reasoning: { supported: true, effort: ["low", "high", "max"] } } },
  { id: "deepseek-flash" },
  { id: "jev-1.14", type: "decision" },
  { id: "text-embedding-3-small" },
  { id: "painter", architecture: { output_modalities: ["image"] } },
];

// Anthropic's stream: thinking first, with nothing in it to say.
function claude(model: string) {
  const text = fake.think === "refusal" ? "" : fake.answer;
  const list: any[] = [
    { type: "message_start", message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "s" } },
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
    ...pieces(text).map((t) => ({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: t } })),
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: text ? "end_turn" : "refusal", stop_sequence: null }, usage: { output_tokens: 9 } },
    { type: "message_stop" },
  ];
  return new Response(list.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

export const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname: path } = new URL(req.url);
    const key = req.headers.get("x-goog-api-key") ?? req.headers.get("x-api-key") ?? req.headers.get("xi-api-key") ?? req.headers.get("authorization")?.replace("Bearer ", "") ?? null;
    const type = req.headers.get("content-type") ?? "";
    const form = type.startsWith("multipart/") ? await req.formData() : null;
    const body = form ? Object.fromEntries(form) : type.includes("json") ? await req.json() : null;
    if (path === "/catalogue.json") return Response.json(CATALOGUE);
    fake.calls.push({ path, method: req.method, key, body, bytes: form ? (form.get("file") as File).size : undefined, talk: req.headers.get("commandcode-session-id") ?? req.headers.get("x-opencode-session"), agent: req.headers.get("user-agent") });
    // These show their models to anyone.
    if (/^\/(opencode|opencodego|commandcode\/v1|openrouter)\/models$/.test(path)) return Response.json({ data: LIST });
    if (path === "/opencodego/chat/completions" && !req.headers.get("x-opencode-session")) return Response.json({ type: "error", error: { type: "MissingSessionID" } }, { status: 400 });
    if (key === "no-plan" && path.startsWith("/opencodego")) return Response.json({ type: "error", error: { type: "EntitlementError", message: "OpenCode Go subscription required." } }, { status: 403 });
    if (key !== KEY) {
      if (path.startsWith("/eleven")) return Response.json({ detail: { status: "invalid_api_key" } }, { status: 401 });
      if (path.startsWith("/soniox")) return Response.json({ status_code: 401, error_type: "unauthenticated", message: "Incorrect API key provided." }, { status: 401 });
      if (path.startsWith("/gemini")) return Response.json({ error: { details: [{ reason: "API_KEY_INVALID" }] } }, { status: 400 });
      return Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
    }
    const pcm = new Uint8Array(tone(0.5, RATE).buffer);
    const speaks = /tts|text-to-speech|speech$/.test(path);
    // Soniox, as it answered on 2026-12-31.
    if (path === "/soniox/tts-models") return Response.json({ models: ["tts-rt-v2", "tts-rt-v1"].map((id, i) => ({ id, aliased_model_id: i ? "tts-rt-v2" : null, voices: [{ id: "Daniel", gender: "male" }, { id: "Adrian", gender: "male", description: "A Brazilian voice." }] })) });
    if (path === "/soniox/models") return Response.json({ models: [["stt-rt-v6", "real_time", null], ["stt-async-v6", "async", null], ["stt-async-v5", "async", null], ["stt-async-v4", "async", "stt-async-v5"]].map(([id, transcription_mode, aliased_model_id]) => ({ id, transcription_mode, aliased_model_id })) });
    if (path.startsWith("/soniox/") && req.method === "DELETE") return new Response(null, { status: 204 });
    if (path === "/soniox/files") return Response.json({ id: "f1" }, { status: 201 });
    if (path === "/soniox/transcriptions") return Response.json({ id: "t1", status: "queued" }, { status: 201 });
    if (path === "/soniox/transcriptions/t1") return Response.json({ id: "t1", status: fake.calls.filter((c) => c.path === path).length > 1 ? fake.job : "processing" });
    if (path === "/soniox/transcriptions/t1/transcript") return Response.json({ id: "t1", text: ` ${fake.heard}`, tokens: [] });
    if (path === "/sonioxSpeech/tts") {
      if (fake.refuse === "credit") return Response.json({ error_code: 402, error_type: "organization_balance_exhausted" }, { status: 402 });
      if (!["Daniel", "Adrian"].includes(body.voice)) return Response.json({ error_code: 400, error_type: "invalid_request", error_message: `Invalid voice '${body.voice}' for model 'tts-rt-v2'.` }, { status: 400 });
      return voiced(pcm, { error_code: 429, error_type: "max_concurrent_streams_reached" });
    }
    if (speaks && fake.refuse === "credit") return Response.json({ detail: { status: "quota_exceeded" } }, { status: 401 });
    if (speaks && fake.refuse === "busy") return Response.json({}, { status: 429 });
    if (path === "/gemini/models")
      return Response.json({ models: [
        { name: "models/gemini-3.5-flash-lite", displayName: "Gemini 3.5 Flash-Lite", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-3.8-flash-tts", displayName: "TTS", supportedGenerationMethods: ["generateContent"] },
        { name: "models/gemini-embedding-2", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] },
      ] });
    if (path === "/anthropic/v1/models")
      return Response.json({ data: [{ type: "model", id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", created_at: "2026-11-01T00:00:00Z", capabilities: {
        effort: { supported: true, low: { supported: true }, medium: { supported: true }, high: { supported: true }, xhigh: { supported: false }, max: null },
        thinking: { supported: true, types: { disabled: { supported: true } } },
      } }], has_more: false, first_id: null, last_id: null });
    if (path === "/anthropic/v1/messages" || path === "/commandcode/v1/messages") {
      if (fake.think === "credit") return Response.json({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } }, { status: 400 });
      return claude(body.model);
    }
    if (path === "/openrouter/key") return Response.json({ data: { label: "x" } });
    if (path === "/groq/models") return Response.json({ data: [...LIST, ...["whisper-large-v3-turbo", "whisper-large-v3", "canopylabs/orpheus-v1-english"].map((id) => ({ id }))] });
    if (/^\/\w+\/models$/.test(path)) return Response.json({ data: LIST });
    if (path === "/gemini/models/gemini-3.5-flash-lite:generateContent") return Response.json(gem([{ text: fake.heard || "[silence]" }]));
    if (path === "/gemini/models/gemini-3.5-flash-lite:streamGenerateContent") return sse(pieces(fake.answer).map((text) => gem([{ text }])));
    if (path === "/gemini/models/gemini-3.8-flash-lite-tts:streamGenerateContent") {
      const half = 10_001; // cut in the middle of a sample, as a network may
      return sse([pcm.slice(0, half), pcm.slice(half)].map((p) => gem([{ inlineData: { mimeType: `audio/L16;codec=pcm;rate=${RATE}`, data: Buffer.from(p).toString("base64") } }])));
    }
    if (path === "/openai/audio/transcriptions" || path === "/groq/audio/transcriptions" || path === "/eleven/v1/speech-to-text") return Response.json({ text: fake.heard });
    if (path.endsWith("/chat/completions") && !body.model) return Response.json({ error: { message: "`model` must be a non-empty string", code: null } }, { status: 400 });
    if (path === "/commandcode/v1/chat/completions" && !req.headers.get("commandcode-session-id")) return Response.json({ error: { code: "session_id_required" } }, { status: 400 });
    if (/\/(chat\/completions|responses)$/.test(path) && fake.think === "effort") return Response.json({ error: { message: "Unsupported value: 'reasoning_effort' does not support 'max' with this model.", param: "reasoning_effort" } }, { status: 400 });
    if (path.endsWith("/responses") && fake.think === "midway") return sse([{ type: "response.output_text.delta", delta: "Eu acho" }, { type: "response.failed", response: { error: { code: "rate_limit_exceeded", message: "slow down" } } }]);
    if (path.endsWith("/responses") && fake.think === "refusal") return sse([{ type: "response.refusal.delta", delta: "No" }, { type: "response.completed", response: {} }]);
    if (path.endsWith("/responses")) return sse([...pieces(fake.answer).map((delta) => ({ type: "response.output_text.delta", delta })), { type: "response.completed", response: {} }]);
    if (path.endsWith("/chat/completions") && fake.think === "midway") return sse([{ choices: [{ delta: { content: "Eu acho" } }] }, { error: { code: 429, message: "upstream" } }]);
    if (path.endsWith("/chat/completions")) return sse(pieces(fake.answer).map((content) => ({ choices: [{ delta: { content } }] })));
    if (path === "/openai/audio/speech" || path === "/eleven/v1/text-to-speech/ana/stream") return voiced(pcm, {});
    if (path === "/openai/audio/voices") return new Response("no", { status: 404 });
    if (path === "/eleven/v1/voices") return Response.json({ voices: [{ voice_id: "ana", name: "Ana" }] });
    return new Response("?", { status: 404 });
  },
});
