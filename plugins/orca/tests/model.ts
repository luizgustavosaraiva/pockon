// A stand-in for the model, so that the real Claude CLI inside the real Orca works, asks and finishes without an account.
let n = 0;
Bun.serve({ port: 7070, idleTimeout: 120, async fetch(req) {
  const url = new URL(req.url);
  if (req.method !== "POST" || !url.pathname.endsWith("/messages")) return url.pathname.endsWith("count_tokens") ? Response.json({ input_tokens: 10 }) : Response.json({ data: [] });
  const b: any = await req.json(), last = b.messages.findLast((m: any) => m.role === "user"), parts = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
  const result = parts.find((p: any) => p.type === "tool_result"), text = parts.filter((p: any) => p.type === "text").map((p: any) => p.text).join("\n"), has = (t: string) => b.tools?.some((x: any) => x.name === t);
  let out: any = { type: "text", text: result ? `Pronto. ${typeof result.content === "string" ? result.content.slice(0, 200) : JSON.stringify(result.content).slice(0, 200)}` : `Olá! Você disse: ${text.slice(-80)}` };
  const run = /RUN (.+)/.exec(text)?.[1], ask = /ASK (.+)/.exec(text)?.[1], slow = /SLOW (\d+)/.exec(text)?.[1];
  if (!result && run && has("Bash")) out = { type: "tool_use", id: `toolu_${Date.now()}${n++}`, name: "Bash", input: { command: run, description: "Runs what was asked" } };
  else if (!result && ask && has("AskUserQuestion")) out = { type: "tool_use", id: `toolu_${Date.now()}${n++}`, name: "AskUserQuestion", input: { questions: [{ question: ask, header: "Escolha", multiSelect: false, options: [{ label: "PostgreSQL", description: "O de sempre" }, { label: "SQLite", description: "Um arquivo só" }, { label: "Redis", description: "Na memória" }] }] } };
  const plan = /PLAN (.+)/.exec(text)?.[1], write = /WRITE (\S+) (.+)/.exec(text);
  if (/FAIL/.test(text)) return Response.json({ type: "error", error: { type: "invalid_request_error", message: "The model did not take this request" } }, { status: 400 });
  // A plan as Claude makes it: into the file that the CLI names, and then shown.
  const uses = b.messages.flatMap((m: any) => (m.role === "assistant" && Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "tool_use") : [])).at(-1), use = (name: string, input: object) => (out = { type: "tool_use", id: `toolu_${Date.now()}${n++}`, name, input });
  const file = JSON.stringify([b.system, b.messages]).match(/\/[\w./-]*\.claude\/plans\/[\w-]+\.md/g)?.at(-1);
  if (!result && plan && file) use("Write", { file_path: file, content: `# ${plan}\n\n1. Ler o que há\n2. Mudar\n3. Testar` });
  else if (result && uses?.name === "Write" && uses.input.file_path.includes("/.claude/plans/")) use("ExitPlanMode", {});
  else if (!result && write && has("Write")) out = { type: "tool_use", id: `toolu_${Date.now()}${n++}`, name: "Write", input: { file_path: write[1], content: write[2] } };
  console.log(b.model, b.stream, out.type, out.name ?? "", (b.tools ?? []).length);
  if (slow) await Bun.sleep(+slow * 1000);
  const id = `msg_${Date.now()}${n++}`, stop = out.type === "text" ? "end_turn" : "tool_use", usage = { input_tokens: 10, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  if (!b.stream) return Response.json({ id, type: "message", role: "assistant", model: b.model, content: [out], stop_reason: stop, stop_sequence: null, usage });
  const ev = (d: any) => `event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`;
  const start = out.type === "text" ? { type: "text", text: "" } : { ...out, input: {} }, delta = out.type === "text" ? { type: "text_delta", text: out.text } : { type: "input_json_delta", partial_json: JSON.stringify(out.input) };
  return new Response([{ type: "message_start", message: { id, type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage } }, { type: "content_block_start", index: 0, content_block: start }, { type: "content_block_delta", index: 0, delta }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 10 } }, { type: "message_stop" }].map(ev).join(""), { headers: { "content-type": "text/event-stream" } });
} });
