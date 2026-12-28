// Stands in for Claude Code and Codex: it speaks as they do, and does what the question's words say.
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [kind, ...args] = process.argv.slice(2), dir = process.env.CLAUDE_CONFIG_DIR!, inn = join(dir, "signed-in");
appendFileSync(join(dir, "..", "log.jsonl"), `${JSON.stringify({ kind, args, env: Object.keys(process.env).sort(), dir })}\n`);
const out = (m: object) => process.stdout.write(`${JSON.stringify(m)}\n`);
async function* read() {
  let text = "";
  for await (const c of Bun.stdin.stream()) {
    text += new TextDecoder().decode(c);
    for (let i; (i = text.indexOf("\n")) >= 0; text = text.slice(i + 1)) yield text.slice(0, i);
  }
}
const LIMIT = Math.floor(Date.now() / 1000) + 3600;

if (kind === "claude" && args[0] === "auth") {
  if (args[1] === "status") console.log(JSON.stringify({ loggedIn: existsSync(inn), subscriptionType: "max", email: "nobody@example.com" }));
  if (args[1] === "login") {
    process.stdout.write("If the browser didn't open, visit:\n\x1b]8;;https://claude.ai/oauth/authorize?x=1\x07https://claude.ai/oauth/authorize?x=1\x1b]8;;\x07\nPaste code here if prompted > ");
    for await (const line of read()) {
      if (line === "good-code") writeFileSync(inn, "");
      process.exit(line === "good-code" ? 0 : 1);
    }
  }
} else if (kind === "claude") {
  const at = args.indexOf("--mcp-config"), mcp = at < 0 ? null : JSON.parse(args[at + 1]!).mcpServers.pockon;
  const tool = async (name: string, input: object) =>
    ((await (await fetch(mcp.url, { method: "POST", headers: { authorization: mcp.headers.Authorization.replace("${POCKON_WORD}", process.env.POCKON_WORD!) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }) })).json()) as any).result;
  const say = (text: string) => out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  for await (const line of read()) {
    const m = JSON.parse(line);
    if (m.type === "control_request") {
      out({ type: "control_response", response: { response: { models: [{ value: "default", displayName: "Default" }, { value: "sonnet", displayName: "Sonnet 5.6", supportedEffortLevels: ["low", "high"] }] } } });
      continue;
    }
    const q: string = m.message.content;
    if (q.includes("LIMIT")) {
      out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: LIMIT } });
      out({ type: "result", subtype: "success", is_error: true, api_error_status: 429 });
    } else if (q.includes("SIGNEDOUT")) out({ type: "assistant", error: "authentication_failed" }), out({ type: "result", is_error: true, api_error_status: 401 });
    else if (q.includes("DIE")) process.exit(3);
    else {
      if (q.includes("TWICE")) {
        const a = await tool("one", { n: 1 }), b = await tool("two", {});
        say(`${a.content[0].text}+${b.content[0].text}${b.isError ? "!" : ""}`);
      } else say("Olá, "), say("Bia.");
      out({ type: "result", is_error: false });
    }
    process.exit(0);
  }
} else if (args[0] === "app-server") {
  let n = 100;
  const wait = new Map<number, (r: any) => void>();
  for await (const line of read()) {
    const m = JSON.parse(line), ok = (result: object) => out({ id: m.id, result });
    if (!m.method) wait.get(m.id)?.(m.result ?? m.error);
    else if (m.method === "account/login/start") {
      ok({ type: "chatgptDeviceCode", loginId: "l", verificationUrl: "https://auth.openai.com/codex/device", userCode: "ABCD-12345" });
      setTimeout(() => out({ method: "account/login/completed", params: { loginId: "l", success: true, error: null } }), 300);
    } else if (m.method === "account/read") ok({ account: { type: "chatgpt", planType: "plus" } });
    else if (m.method === "model/list") ok({ data: [{ id: "gpt-6-luna", displayName: "GPT-6 Luna", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "persistent" }] }, { id: "old", hidden: true }] });
    else if (m.method === "thread/start") ok({ thread: { id: `t${++n}` } }), appendFileSync(join(dir, "..", "threads.jsonl"), `${JSON.stringify(m.params)}\n`);
    else if (m.method === "turn/start") {
      const threadId = m.params.threadId, q: string = m.params.input[0].text;
      ok({ turn: { id: "u1" } });
      const say = (delta: string) => out({ method: "item/agentMessage/delta", params: { threadId, itemId: "i", delta } });
      const end = (error: object | null) => out({ method: "turn/completed", params: { threadId, turn: { id: "u1", status: error ? "failed" : "completed", error } } });
      const ask = (method: string, params: object) => new Promise<any>((r) => (wait.set(++n, r), out({ id: n, method, params: { threadId, ...params } })));
      void (async () => {
        if (q.includes("LIMIT")) {
          out({ method: "account/rateLimits/updated", params: { rateLimits: { primary: { usedPercent: 100, resetsAt: LIMIT }, secondary: { usedPercent: 5, resetsAt: LIMIT + 9 } } } });
          return end({ message: "", codexErrorInfo: "usageLimitExceeded" });
        }
        if (q.includes("TWICE")) {
          const [a, b] = await Promise.all([ask("item/tool/call", { callId: "a", tool: "one", arguments: { n: 1 } }), ask("item/tool/call", { callId: "b", tool: "two", arguments: {} })]);
          say(`${a.contentItems[0].text}+${b.contentItems[0].text}${b.success ? "" : "!"}`);
        } else if (q.includes("COMMAND")) say((await ask("item/commandExecution/requestApproval", { command: "cat /etc/passwd" })).code === -32601 ? "refused" : "ALLOWED");
        else say("Olá, "), say("Bia.");
        end(null);
      })();
    } else ok({});
  }
}
