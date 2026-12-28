// A model, a decision model, a search and a few pages, on this computer. The model follows a script: each request takes
// the next step, which is what it says, or the tools it uses. One that is asked for JSON (the brain's own questions,
// src/voice/models.ts answerJson) takes from `brain.json`, by a word of its instructions.
export const KEY = "good-key-1234567890-wxyz";
type Said = string | { say?: string; use: { name: string; input: unknown }[] };
export type Step = Said | ((body: any) => Said | Promise<Said>);

export const brain = {
  steps: [] as Step[],
  json: [] as { has: string; answer: unknown }[],
  decide: null as null | ((questions: Record<string, any>, state: any) => Record<string, any>),
  asked: [] as { path: string; body: any }[],
  down: false,
  open: {} as Record<string, string | number>, // what each open search says: its words, or the status it refuses with. Not here: its limit was hit
  refuse: null as null | ((body: any) => boolean), // a request it does not take
  pages: {} as Record<string, { status?: number; type?: string; to?: string; body?: string }>,
  reset() {
    Object.assign(brain, { steps: [], json: [], decide: null, asked: [], pages: {}, down: false, refuse: null, open: {} });
  },
};

const sse = (list: unknown[], named = false) =>
  new Response(list.map((x: any) => `${named ? `event: ${x.type}\n` : ""}data: ${JSON.stringify(x)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const halves = (s: string) => [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))].filter(Boolean);

async function next(body: any, system: string): Promise<Said> {
  if (system.includes("Answer with one JSON object and nothing else.")) {
    const j = brain.json.find((x) => system.includes(x.has));
    return j ? JSON.stringify(typeof j.answer === "function" ? j.answer(body) : j.answer) : "I would rather not.";
  }
  const step = brain.steps.shift() ?? "Certo.";
  return typeof step === "function" ? step(body) : step;
}

async function openai(body: any) {
  const s = await next(body, body.messages[0].content), said = typeof s === "string" ? s : (s.say ?? ""), use = typeof s === "string" ? [] : s.use;
  return sse([
    ...(use.length ? [{ choices: [{ delta: { reasoning_content: "hm" } }] }] : []),
    ...halves(said).map((content) => ({ choices: [{ delta: { content } }] })),
    ...use.flatMap((u, index) => [
      { choices: [{ delta: { tool_calls: [{ index, id: `call_${index}`, function: { name: u.name, arguments: "" } }] } }] },
      ...halves(typeof u.input === "string" ? u.input : JSON.stringify(u.input)).map((part) => ({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: part } }] } }] })),
    ]),
    { choices: [{ delta: {}, finish_reason: use.length ? "tool_calls" : "stop" }] },
  ]);
}

async function responses(body: any) {
  const s = await next(body, body.instructions), said = typeof s === "string" ? s : (s.say ?? ""), use = typeof s === "string" ? [] : s.use;
  const items = [
    { type: "reasoning", id: "rs_0", summary: [], encrypted_content: "sealed" },
    { type: "message", id: "msg_0", role: "assistant", status: "completed", content: [{ type: "output_text", text: said, annotations: [] }] },
    ...use.map((u, i) => ({ type: "function_call", id: `fc_${i}`, call_id: `call_${i}`, name: u.name, arguments: JSON.stringify(u.input), status: "completed" })),
  ];
  return sse([...halves(said).map((delta) => ({ type: "response.output_text.delta", delta })), ...items.map((item) => ({ type: "response.output_item.done", item })), { type: "response.completed", response: {} }], true);
}

async function gemini(body: any) {
  const s = await next(body, body.systemInstruction.parts[0].text), said = typeof s === "string" ? s : (s.say ?? ""), use = typeof s === "string" ? [] : s.use;
  const parts = [...halves(said).map((text) => ({ text })), ...use.map((u, i) => ({ functionCall: { id: `g${i}`, name: u.name, args: u.input }, thoughtSignature: `sig-${i}` }))];
  return sse(parts.map((p) => ({ candidates: [{ content: { role: "model", parts: [p] } }] })));
}

async function claude(body: any) {
  const s = await next(body, body.system), said = typeof s === "string" ? s : (s.say ?? ""), use = typeof s === "string" ? [] : s.use;
  const blocks = [
    { block: { type: "thinking", thinking: "", signature: "" }, deltas: [{ type: "signature_delta", signature: "signed" }] },
    ...(said ? [{ block: { type: "text", text: "" }, deltas: halves(said).map((text) => ({ type: "text_delta", text })) }] : []),
    ...use.map((u, i) => ({ block: { type: "tool_use", id: `toolu_${i}`, name: u.name, input: {} }, deltas: halves(JSON.stringify(u.input)).map((partial_json) => ({ type: "input_json_delta", partial_json })) })),
  ];
  return sse([
    { type: "message_start", message: { id: "msg", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    ...blocks.flatMap((b, index) => [{ type: "content_block_start", index, content_block: b.block }, ...b.deltas.map((delta) => ({ type: "content_block_delta", index, delta })), { type: "content_block_stop", index }]),
    { type: "message_delta", delta: { stop_reason: use.length ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ], true);
}

export const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const url = new URL(req.url), path = url.pathname;
    const page = brain.pages[path];
    if (page) return new Response(page.body ?? "", { status: page.to ? 302 : (page.status ?? 200), headers: { "content-type": page.type ?? "text/html; charset=utf-8", ...(page.to ? { location: page.to } : {}) } });
    const body = req.method === "POST" ? await req.json() : Object.fromEntries(url.searchParams);
    brain.asked.push({ path, body });
    if (path.startsWith("/open/")) {
      const say = brain.open[path.slice(6)] ?? "limit";
      if (typeof say === "number") return new Response("no", { status: say });
      const result = say === "limit" ? { isError: true, content: [{ type: "text", text: "You've hit the free rate limit" }] } : { content: [{ type: "text", text: say }] };
      const text = JSON.stringify({ jsonrpc: "2.0", id: 1, result });
      return path.endsWith("/parallel") ? new Response(text, { headers: { "content-type": "application/json" } }) : new Response(`event: message\ndata: ${text}\n\n`, { headers: { "content-type": "text/event-stream" } });
    }
    const key = req.headers.get("x-goog-api-key") ?? req.headers.get("x-api-key") ?? req.headers.get("x-subscription-token") ?? req.headers.get("authorization")?.replace("Bearer ", "");
    if (key !== KEY && !path.startsWith("/searx")) return Response.json({ error: { code: "invalid_api_key" } }, { status: 401 });
    if (path.endsWith("/models")) return Response.json({ data: [{ id: "m", name: "M", type: "decision" }], models: [] });
    if (brain.down) return Response.json({}, { status: 500 });
    if (brain.refuse?.(body)) return Response.json({ error: { message: "Invalid schema for function" } }, { status: 400 });
    if (path === "/own/chat/completions") return openai(body);
    if (path === "/openai/responses") return responses(body);
    if (path.startsWith("/gemini/models/")) return gemini(body);
    if (path === "/anthropic/v1/messages") return claude(body);
    if (path.endsWith("/decisions") && Array.isArray(body.questions)) {
      // OpenAI's: lists, and other names.
      return Response.json({ answers: body.questions.map((q: any) => (q.type === "predicate" ? { type: "predicate", name: q.name, probability: 0.9 } : { type: "choice", name: q.name, choice: q.choices[0].value, probabilities: q.choices.map((c: any, i: number) => ({ value: c.value, probability: i ? 0.1 : 0.9 })) })) });
    }
    if (/systemone$|\/decisions$|\/ai\/run\//.test(path)) {
      if (!brain.decide && Object.keys(body.questions).join() !== "greeting") return Response.json({}, { status: 529 });
      const answers = brain.decide?.(body.questions, body.state ?? JSON.parse(body.input)) ?? { greeting: { type: "noul", noul: 1 } };
      return Response.json(path.includes("/ai/run/") ? { success: true, result: { answers } } : { answers });
    }
    if (path === "/searx/search" || path === "/exa/search" || path === "/tavily/search" || path === "/brave/web/search" || path === "/firecrawl/search") {
      if (path.startsWith("/searx") && body.format !== "json") return new Response("no", { status: 403 });
      const results = [{ title: "Previsão do <b>tempo</b>", url: `http://tempo.example/recife`, content: "Amanhã: chuva fraca, 24 a 30 graus.", description: "Amanhã: chuva fraca, 24 a 30 graus.", highlights: ["Amanhã: chuva fraca, 24 a 30 graus."] }];
      if (!path.startsWith("/exa")) delete (results[0] as any).highlights;
      return Response.json(path.startsWith("/brave") ? { web: { results } } : path.startsWith("/firecrawl") ? { data: { web: results } } : { results });
    }
    if (path === "/tavily/usage") return Response.json({ key: { usage: 1 } });
    return new Response("?", { status: 404 });
  },
});
export const at = `http://127.0.0.1:${server.port}`;
