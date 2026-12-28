// Claude Code: one run of the program for each answer, with none of its own tools, only ours, which it reaches over MCP
// on this container's own address. https://code.claude.com/docs/en/headless
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Choice, Reason } from "../voice/ask";
import { levels } from "../voice/efforts";
import type { Tool } from "../voice/models";
import { Answer, empty, envOf, lines, PROGRAMS } from "./session";

// The door to our tools: each run has its own word, which stops working when the run ends.
const runs = new Map<string, { answer: Answer; tools: Tool[] }>();
let door: ReturnType<typeof Bun.serve> | null = null;
const open = () =>
  (door ??= Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      const run = runs.get(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
      if (!run) return new Response(null, { status: 401 });
      if (req.method !== "POST") return new Response(null, { status: 405 });
      const m = (await req.json().catch(() => null)) as any;
      if (!m || m.id === undefined) return new Response(null, { status: m ? 202 : 400 });
      const reply = (body: object) => Response.json({ jsonrpc: "2.0", id: m.id, ...body });
      if (m.method === "initialize") return reply({ result: { protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "pockon", version: "1.0.0" } } });
      if (m.method === "ping") return reply({ result: {} });
      if (m.method === "tools/list") return reply({ result: { tools: run.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: { type: "object", ...t.input } })) } });
      if (m.method === "tools/call") {
        const r = await run.answer.call(String(m.params?.name), m.params?.arguments ?? {});
        return reply({ result: { content: [{ type: "text", text: r.text }], ...(r.failed ? { isError: true } : {}) } });
      }
      return reply({ error: { code: -32601, message: "Method not found" } });
    },
  }));

const BASE = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands", "--no-session-persistence", "--permission-mode", "dontAsk"];

const WHY: Record<string, Reason> = { authentication_failed: "signin", oauth_org_not_allowed: "signin", billing_error: "credit", rate_limit: "busy", overloaded: "busy", model_not_found: "model" };
function whyOf(status: unknown, said: string | undefined): Reason {
  if (status === 401 || status === 403) return "signin";
  if (status === 404) return "model";
  if (status === 402) return "credit";
  if (status === 429 || status === 529) return "busy";
  return WHY[said ?? ""] ?? "odd";
}

export async function claude(account: string, model: string, system: string, prompt: string, tools: Tool[], effort: string | undefined): Promise<Answer> {
  const word = crypto.randomUUID(), dir = await mkdtemp(join(tmpdir(), "pockon-"));
  await Bun.write(join(dir, "system"), system, { mode: 0o600 });
  const child = Bun.spawn(
    [
      ...PROGRAMS.claudecode, ...BASE, "--system-prompt-file", join(dir, "system"), "--model", model, ...(effort ? ["--effort", effort] : []),
      ...(tools.length ? ["--mcp-config", JSON.stringify({ mcpServers: { pockon: { type: "http", url: `http://127.0.0.1:${open().port}/mcp`, headers: { Authorization: "Bearer ${POCKON_WORD}" } } } }), "--allowedTools", "mcp__pockon"] : []),
    ],
    { cwd: empty(), env: envOf(account, { POCKON_WORD: word, MCP_TOOL_TIMEOUT: "600000" }), stdin: "pipe", stdout: "pipe", stderr: "ignore" },
  );
  const answer = new Answer("claudecode", account, tools.map((t) => t.name).join(" "), () => {
    runs.delete(word);
    child.kill();
    void rm(dir, { recursive: true, force: true });
  });
  runs.set(word, { answer, tools });
  let limit: string | null = null, said: string | undefined, wrote = false;
  void lines(child.stdout, (e) => {
    // Its own helpers' words would come with a parent.
    if (e.type === "stream_event" && !e.parent_tool_use_id) {
      const v = e.event;
      if (v?.type === "content_block_start" && v.content_block?.type === "text" && wrote) answer.say(" ");
      if (v?.type === "content_block_delta" && v.delta?.type === "text_delta") (wrote = true), answer.say(v.delta.text);
      if (v?.type === "message_delta" && v.delta?.stop_reason === "refusal") answer.end({ reason: "refused" });
    } else if (e.type === "rate_limit_event" && e.rate_limit_info?.status === "rejected") limit = new Date((Number(e.rate_limit_info.resetsAt) || 0) * 1000 || Date.now() + 15 * 60_000).toISOString();
    else if (e.type === "assistant" && e.error) said = e.error;
    else if (e.type === "result") {
      if (!e.is_error) answer.end();
      else if (limit) answer.end({ reason: "limit", detail: limit });
      else answer.end({ reason: whyOf(e.api_error_status, said), detail: String(e.api_error_status ?? said ?? e.subtype ?? "") });
    }
  })
    .catch(() => {})
    .then(() => answer.end(limit ? { reason: "limit", detail: limit } : { reason: "silent" }));
  child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: prompt } })}\n`);
  child.stdin.flush();
  return answer;
}

/** The models as the program itself lists them, for this account. It asks no model anything. */
export async function claudeModels(account: string): Promise<Choice[]> {
  const child = Bun.spawn([...PROGRAMS.claudecode, ...BASE], { cwd: empty(), env: envOf(account), stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => child.kill(), 15_000);
  let list: any[] = [];
  child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`);
  child.stdin.flush();
  await lines(child.stdout, (e) => {
    if (e.type !== "control_response") return;
    list = e.response?.response?.models ?? [];
    child.kill();
  }).catch(() => {});
  clearTimeout(timer);
  return list.filter((m) => m.value !== "default").map((m) => ({ id: String(m.value), name: String(m.displayName ?? m.value), efforts: levels(m.supportedEffortLevels) }));
}
