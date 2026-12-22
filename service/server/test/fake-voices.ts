// Gemini, OpenAI and ElevenLabs as far as the voice uses them (src/voice/providers.ts), in their own formats. They hear
// `fake.heard`, answer `fake.answer` and speak a tone; a wrong key is refused the way each one refuses.
export const KEY = "good-key-1234567890-wxyz";
export const RATE = 24_000;

export const fake = {
  heard: "Que horas são?",
  answer: "São nove e meia. Quer que eu avise às dez, para você não perder a reunião com a equipe do projeto?",
  refuse: "" as "" | "credit" | "busy", // what the speaking part answers
  calls: [] as { path: string; key: string | null; body: any; bytes?: number }[],
};

// Half a second a sentence, 16-bit mono PCM.
export const tone = (seconds: number, rate: number) =>
  Int16Array.from({ length: seconds * rate }, (_, i) => 9000 * Math.sin((2 * Math.PI * 440 * i) / rate));

const sse = (list: unknown[]) =>
  new Response(list.map((x) => `data: ${JSON.stringify(x)}\r\n\r\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
const gem = (parts: unknown[]) => ({ candidates: [{ content: { parts } }] });
const pieces = (s: string) => s.match(/[\s\S]{1,7}/g) ?? [];

export const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const { pathname: path } = new URL(req.url);
    const key = req.headers.get("x-goog-api-key") ?? req.headers.get("xi-api-key") ?? req.headers.get("authorization")?.replace("Bearer ", "") ?? null;
    const type = req.headers.get("content-type") ?? "";
    const form = type.startsWith("multipart/") ? await req.formData() : null;
    const body = form ? Object.fromEntries(form) : type.includes("json") ? await req.json() : null;
    fake.calls.push({ path, key, body, bytes: form ? (form.get("file") as File).size : undefined });
    if (key !== KEY) {
      if (path.startsWith("/eleven")) return Response.json({ detail: { status: "invalid_api_key" } }, { status: 401 });
      if (path.startsWith("/gemini")) return Response.json({ error: { details: [{ reason: "API_KEY_INVALID" }] } }, { status: 400 });
      return Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
    }
    const pcm = new Uint8Array(tone(0.5, RATE).buffer);
    const speaks = /tts|text-to-speech|speech$/.test(path);
    if (speaks && fake.refuse === "credit") return Response.json({ detail: { status: "quota_exceeded" } }, { status: 401 });
    if (speaks && fake.refuse === "busy") return Response.json({}, { status: 429 });
    if (path === "/gemini/models" || path === "/openai/models") return Response.json({ models: [] });
    if (path === "/gemini/models/gemini-3.5-flash-lite:generateContent") return Response.json(gem([{ text: fake.heard || "[silence]" }]));
    if (path === "/gemini/models/gemini-3.5-flash-lite:streamGenerateContent") return sse(pieces(fake.answer).map((text) => gem([{ text }])));
    if (path === "/gemini/models/gemini-3.8-flash-lite-tts:streamGenerateContent") {
      const half = 10_001; // cut in the middle of a sample, as a network may
      return sse([pcm.slice(0, half), pcm.slice(half)].map((p) => gem([{ inlineData: { mimeType: `audio/L16;codec=pcm;rate=${RATE}`, data: Buffer.from(p).toString("base64") } }])));
    }
    if (path === "/openai/audio/transcriptions" || path === "/eleven/v1/speech-to-text") return Response.json({ text: fake.heard });
    if (path === "/openai/chat/completions") return sse(pieces(fake.answer).map((content) => ({ choices: [{ delta: { content } }] })));
    if (path === "/openai/audio/speech" || path === "/eleven/v1/text-to-speech/ana/stream") return new Response(pcm);
    if (path === "/openai/audio/voices") return new Response("no", { status: 404 });
    if (path === "/eleven/v1/voices") return Response.json({ voices: [{ voice_id: "ana", name: "Ana" }] });
    return new Response("?", { status: 404 });
  },
});
