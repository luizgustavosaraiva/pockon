// The MCP server (docs/mcp.md): Claude Code, Gemini CLI, Codex or any MCP client sends notices and asks for approvals
// with the same rules and messages as the API (messages.ts), let in by the browser login (oauth.ts) or by an API key.
// Each request stands alone: no session is kept.
import { type CallToolResult, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { logged } from "./calls";
import { env } from "./env";
import { oauthOn } from "./auth";
import { challenge, oauthSender } from "./oauth";
import { ASK_MAX_S, askResult, type AskResult, cancelAsk, forGadget, gadgetsFor, keyOwner, SendError, sendAsk, sendNotice, type Sender } from "./messages";

// Many clients give up on a call after 60 seconds: past this the answer is "pending" and the agent asks again.
const CALL_WAIT_S = 45;

const INSTRUCTIONS = `Pockon is a small gadget on the user's desk with a screen and a sound. Use it to reach the user when they may be away from the computer.
- pockon_notify: tell them something that matters (a long task finished, you are stuck). Not for every step: each notice makes a sound.
- pockon_ask: let them decide with a tap before something that needs their approval. Only the option they tapped counts. "timeout", "cancelled" and "pending" are NOT an approval: do not go ahead.
Write in the gadget's language (pockon_gadgets tells it), short: the screen is small.`;

const Gadget = z.string().max(64).optional().describe("Gadget's name or id. Without it, every gadget the user let you use.");
const Title = z.string().min(1).max(60).describe("Up to 60 characters: what happened, or the question.");
const Text = z.string().max(280).optional().describe("Up to 280 characters of detail. For an approval: exactly what will be done.");

const say = (data: object): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data as Record<string, unknown>,
});

// What went wrong as a result the agent reads and can act on, not a protocol error.
async function attempt(by: Sender, what: string, run: () => Promise<object>): Promise<CallToolResult> {
  const t0 = Date.now();
  const log = (status: number, why?: string) => logged(by, { via: "mcp", what, status, why, t0 });
  try {
    const r = say(await run());
    log(200);
    return r;
  } catch (e) {
    log(e instanceof SendError ? e.status : 500, e instanceof SendError ? e.message : "Erro no servidor.");
    if (e instanceof SendError) return { isError: true, content: [{ type: "text", text: e.message }] };
    throw e;
  }
}

// The result with what it means, so that no answer is never read as a yes.
function explain(r: AskResult) {
  if (r.status === "answered") return r;
  const next = {
    pending: `No answer yet, so not approved. Call pockon_ask_result with id "${r.id}" to go on waiting.`,
    timeout: "Nobody answered in time. Not approved.",
    cancelled: "The approval was cancelled. Not approved.",
  }[r.status];
  return { ...r, next };
}

function serverFor(by: Sender): McpServer {
  const server = new McpServer({ name: "pockon", title: "Pockon", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  server.registerTool(
    "pockon_gadgets",
    {
      title: "List gadgets",
      description: "The gadgets the user let you use: name, whether each is online, and the language to write in.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => attempt(by, "pockon_gadgets", async () => ({ gadgets: await gadgetsFor(by) })),
  );

  if (by.scopes.includes("notify"))
    server.registerTool(
      "pockon_notify",
      {
        title: "Send a notice",
        description: "Shows a notice on the user's gadget, with a sound. Use it when something that matters to them happened.",
        inputSchema: z.object({
          title: Title,
          text: Text,
          urgent: z.boolean().optional().describe("Rings three times. Only when they must see it now."),
          gadget: Gadget,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      (input) => attempt(by, "pockon_notify", () => sendNotice(by, clean(input))),
    );

  if (by.scopes.includes("ask")) {
    server.registerTool(
      "pockon_ask",
      {
        title: "Ask for approval",
        description:
          "Asks the user to decide on the gadget and waits for the tap. Only status \"answered\" with the option you need is an approval.",
        inputSchema: z.object({
          title: Title,
          text: Text,
          options: z
            .array(z.string().min(1).max(12))
            .min(1)
            .max(2)
            .optional()
            .describe('One or two buttons, up to 12 characters each. The refusal first: ["Negar", "Aprovar"] by default.'),
          timeoutSec: z.number().int().min(10).max(ASK_MAX_S).optional().describe("How long it stays on the gadget. 120 by default."),
          gadget: Gadget,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      (input, ctx) => attempt(by, "pockon_ask", async () => explain(await sendAsk(by, clean(input), CALL_WAIT_S, ctx.mcpReq.signal))),
    );
    server.registerTool(
      "pockon_ask_result",
      {
        title: "Wait for an approval",
        description: "Goes on waiting for an approval that came back as pending.",
        inputSchema: z.object({ id: z.string().max(64).describe("The id pockon_ask returned.") }),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      ({ id }, ctx) => attempt(by, "pockon_ask_result", async () => explain(await askResult(by.userId, id, CALL_WAIT_S, ctx.mcpReq.signal))),
    );
    server.registerTool(
      "pockon_cancel",
      {
        title: "Cancel an approval",
        description: "Takes an approval that is no longer needed off the gadget.",
        inputSchema: z.object({ id: z.string().max(64).describe("The id pockon_ask returned.") }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      ({ id }) => attempt(by, "pockon_cancel", async () => ({ id, cancelled: (await cancelAsk(by.userId, id)) > 0 })),
    );
  }
  return server;
}

// Text as the gadget draws it (messages.ts does it for the API through its schemas).
function clean<T extends { title: string; text?: string; options?: string[] }>(input: T): T {
  const title = forGadget(input.title);
  if (!title) throw new SendError("O título ficou vazio: o gadget não desenha esses caracteres.", "BAD_REQUEST", 400);
  const options = input.options?.map((o) => forGadget(o));
  if (options?.some((o) => !o)) throw new SendError("Uma opção ficou vazia: o gadget não desenha esses caracteres.", "BAD_REQUEST", 400);
  return { ...input, title, ...(input.text ? { text: forGadget(input.text) } : {}), ...(options ? { options } : {}) };
}

const handler = createMcpHandler(({ authInfo }) => serverFor(authInfo!.extra!.sender as Sender));

export async function mcp(request: Request): Promise<Response> {
  // A page in a browser has no business here: an agent sends no Origin, or the service's own.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(env.publicUrl).origin) return Response.json({ error: "Origem não permitida." }, { status: 403 });
  const key = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const sender = !key || key.startsWith("pk_") || !oauthOn ? await keyOwner(key) : await oauthSender(request);
  if (!sender) return challenge();
  if (sender instanceof Response) return sender;
  return handler.fetch(request, {
    authInfo: { token: "", clientId: sender.keyId, scopes: sender.scopes, extra: { sender } },
  });
}
