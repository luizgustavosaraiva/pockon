// Codex: its app-server, one for each account while it is in use, and a thread of its own for each answer, kept nowhere.
// It has our tools and no way to this server's files or commands. https://developers.openai.com/codex/app-server
import type { Choice, Reason } from "../voice/ask";
import { levels } from "../voice/efforts";
import type { Tool } from "../voice/models";
import { Answer, empty, envOf, lines, PROGRAMS } from "./session";

const OFF = ["shell_tool", "unified_exec", "apps", "plugins", "multi_agent", "image_generation", "browser_use", "computer_use", "memories", "goals", "sleep_tool", "view_image", "hooks", "tool_suggest", "skill_mcp_dependency_install"];
const IDLE_MS = 10 * 60_000;
const ONLY = "Use only the tools whose names you were given for this person. Never start other agents, and never edit files.";

type Told = (method: string, params: any) => void;

export class Codex {
  private child;
  private asked = new Map<number, { ok: (r: any) => void; no: (e: Error) => void }>();
  private next = 0;
  private idle: Timer | undefined;
  private using = 0;
  /** Who listens to each thread, and to the account. */
  readonly threads = new Map<string, { answer: Answer; told: Told }>();
  onAccount: Told | null = null;
  dead = false;
  readonly ready: Promise<void>;

  constructor(readonly account: string) {
    this.child = Bun.spawn([...PROGRAMS.codex, "app-server", ...OFF.flatMap((f) => ["-c", `features.${f}=false`]), "-c", 'web_search="disabled"', "-c", 'cli_auth_credentials_store="file"'], { cwd: empty(), env: envOf(account), stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    void lines(this.child.stdout, (m) => this.heard(m)).catch(() => {}).then(() => this.end());
    this.ready = this.ask("initialize", { clientInfo: { name: "pockon", title: "Pockon", version: "1.0.0" }, capabilities: { experimentalApi: true } }).then(() => this.send({ method: "initialized" }));
    this.ready.catch(() => {});
  }
  private send(m: object) {
    if (this.dead) return;
    this.child.stdin.write(`${JSON.stringify(m)}\n`);
    this.child.stdin.flush();
  }
  ask(method: string, params: object, seconds = 20): Promise<any> {
    if (this.dead) return Promise.reject(new Error("stopped"));
    const id = ++this.next;
    return new Promise((ok, no) => {
      const t = setTimeout(() => (this.asked.delete(id), no(new Error(`${method}: no answer`))), seconds * 1000);
      this.asked.set(id, { ok: (r) => (clearTimeout(t), ok(r)), no: (e) => (clearTimeout(t), no(e)) });
      this.send({ method, id, params });
    });
  }
  private heard(m: any) {
    if (m.id !== undefined && !m.method) {
      const w = this.asked.get(m.id);
      this.asked.delete(m.id);
      return void (m.error ? w?.no(new Error(String(m.error.message))) : w?.ok(m.result));
    }
    const thread = this.threads.get(m.params?.threadId);
    if (m.id !== undefined) {
      if (m.method !== "item/tool/call" || !thread) return this.send({ id: m.id, error: { code: -32601, message: "Not here" } }); // no permission is ever given
      return void thread.answer.call(String(m.params.tool), m.params.arguments ?? {}).then((r) => this.send({ id: m.id, result: { contentItems: [{ type: "inputText", text: r.text }], success: !r.failed } }));
    }
    if (thread) thread.told(m.method, m.params);
    else if (m.method?.startsWith("account/")) this.onAccount?.(m.method, m.params);
  }
  use() {
    this.using++;
    clearTimeout(this.idle);
  }
  rest() {
    if (--this.using > 0) return;
    this.idle = setTimeout(() => this.end(), IDLE_MS);
    this.idle.unref?.();
  }
  end() {
    if (this.dead) return;
    this.dead = true;
    clearTimeout(this.idle);
    this.child.kill();
    for (const w of this.asked.values()) w.no(new Error("stopped"));
    for (const t of this.threads.values()) t.answer.end({ reason: "silent" });
    if (open.get(this.account) === this) open.delete(this.account);
  }
}

const open = new Map<string, Codex>();
export function codexOf(account: string): Codex {
  let c = open.get(account);
  if (!c || c.dead) open.set(account, (c = new Codex(account)));
  return c;
}
export const endCodex = (account: string) => open.get(account)?.end();

const WHY: Record<string, Reason> = { usageLimitExceeded: "limit", unauthorized: "signin", rateLimitExceeded: "busy", serverOverloaded: "busy", modelNotFound: "model", cyberPolicy: "refused", bioPolicy: "refused", misalignmentPolicyViolation: "refused" };

export async function codex(account: string, model: string, system: string, prompt: string, tools: Tool[], effort: string | undefined): Promise<Answer> {
  const c = codexOf(account);
  c.use();
  let id = "", turn = "", resets = 0;
  const answer = new Answer("codex", account, tools.map((t) => t.name).join(" "), () => {
    if (id) {
      c.threads.delete(id);
      if (turn && !ended) void c.ask("turn/interrupt", { threadId: id, turnId: turn }).catch(() => {});
      void c.ask("thread/unsubscribe", { threadId: id }).catch(() => {});
    }
    c.rest();
  });
  let ended = false, wrote = "";
  try {
    await c.ready;
    const started = await c.ask("thread/start", {
      ephemeral: true, environments: [], cwd: empty(), sandbox: "read-only", approvalPolicy: "never", model, baseInstructions: system, developerInstructions: ONLY,
      ...(tools.length ? { dynamicTools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, inputSchema: { type: "object", ...t.input } })) } : {}),
    });
    id = started.thread.id;
    c.threads.set(id, {
      answer,
      told(method, p) {
        if (method === "item/agentMessage/delta") {
          if (wrote && wrote !== p.itemId) answer.say(" ");
          wrote = p.itemId;
          answer.say(p.delta);
        } else if (method === "turn/completed") {
          ended = true;
          const e = p.turn?.error, info = e?.codexErrorInfo;
          if (p.turn?.status === "completed") answer.end();
          else {
            const reason = WHY[typeof info === "string" ? info : ""] ?? "odd";
            answer.end({ reason, detail: reason === "limit" && resets ? new Date(resets * 1000).toISOString() : typeof info === "string" ? info : (p.turn?.status ?? "") });
          }
        }
      },
    });
    c.onAccount = (method, p) => {
      if (method !== "account/rateLimits/updated") return;
      const full = [p.rateLimits?.primary, p.rateLimits?.secondary].filter((w) => w?.usedPercent >= 100).map((w) => Number(w.resetsAt) || 0);
      resets = Math.max(0, ...full);
    };
    turn = (await c.ask("turn/start", { threadId: id, input: [{ type: "text", text: prompt }], ...(effort ? { effort } : {}) })).turn.id;
  } catch (e) {
    answer.close();
    throw e;
  }
  return answer;
}

export async function codexModels(account: string): Promise<Choice[]> {
  const c = codexOf(account);
  c.use();
  try {
    await c.ready;
    const { data } = await c.ask("model/list", {});
    return data.filter((m: any) => !m.hidden).map((m: any) => ({ id: String(m.id), name: String(m.displayName ?? m.id), efforts: levels(m.supportedReasoningEfforts?.map((e: any) => e.reasoningEffort)) }));
  } finally {
    c.rest();
  }
}
