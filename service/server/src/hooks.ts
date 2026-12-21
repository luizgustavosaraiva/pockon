// Claude Code's HTTP hooks (docs/mcp.md): it posts its events here with an API key, with nothing to install. A
// permission it is about to ask for shows on the gadget; the tap decides. No tap, or anything the gadget cannot show
// whole, decides nothing: Claude Code goes on and asks on the computer, as it would without Pockon.
import { Hono } from "hono";
import { z } from "zod";
import { type ApiVars, cancelAsk, forGadget, SendError, sendAsk, sendNotice } from "./messages";

const WAIT_S = 120;
const DENY = "Negar", ALLOW = "Permitir";
const TEXT_MAX = 280; // what a message holds (messages.ts)

const Event = z.object({
  hook_event_name: z.string(),
  tool_name: z.string().optional(),
  tool_input: z.record(z.string(), z.unknown()).optional(),
  message: z.string().optional(),
  notification_type: z.string().optional(),
  cwd: z.string().optional(),
});

// What is being asked, whole, or null when it does not fit or has something the gadget cannot draw: nobody should
// allow what they could not read.
export function describe(tool: string, input: Record<string, unknown>): { title: string; text: string | null } {
  const path = input.file_path ?? input.notebook_path;
  const [title, raw] =
    tool === "Bash" && typeof input.command === "string"
      ? ["Rodar este comando?", input.command]
      : (tool === "Edit" || tool === "Write" || tool === "NotebookEdit") && typeof path === "string"
        ? [tool === "Write" ? "Gravar este arquivo?" : "Editar este arquivo?", path]
        : tool === "WebFetch" && typeof input.url === "string"
          ? ["Abrir esta página?", input.url]
          : [`Usar ${tool}?`, JSON.stringify(input)];
  const text = raw.replace(/\s*\n\s*/g, "\n").replace(/[ \t]+/g, " ").trim();
  const shown = forGadget(text);
  return { title: forGadget(title).slice(0, 60), text: shown === text && shown.length <= TEXT_MAX ? shown : null };
}

export const hooks = new Hono<ApiVars>();

hooks.post("/claude-code", async (c) => {
  const event = Event.safeParse(await c.req.json().catch(() => null));
  if (!event.success) return c.json({}); // an event this service does not know: nothing to say
  const e = event.data;
  const by = c.get("sender");
  const project = e.cwd?.split("/").filter(Boolean).pop() ?? "";
  try {
    if (e.hook_event_name === "Notification" && e.notification_type !== "permission_prompt") {
      await sendNotice(by, {
        title: "Claude Code espera você",
        text: forGadget([project, e.message].filter(Boolean).join(": ")).slice(0, TEXT_MAX),
      });
      return c.json({});
    }
    // These two need more than yes or no.
    if (e.hook_event_name !== "PermissionRequest" || e.tool_name === "AskUserQuestion" || e.tool_name === "ExitPlanMode")
      return c.json({});
    const what = describe(e.tool_name ?? "", e.tool_input ?? {});
    if (what.text === null) {
      await sendNotice(by, { title: what.title, text: "Não cabe inteiro nesta tela. Decida no computador." });
      return c.json({});
    }
    const r = await sendAsk(by, { title: what.title, text: what.text, options: [DENY, ALLOW], timeoutSec: WAIT_S }, WAIT_S, c.req.raw.signal);
    if (c.req.raw.signal.aborted) await cancelAsk(by.userId, r.id); // decided on the computer: it leaves the gadget
    if (r.status !== "answered") return c.json({});
    return c.json({
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: r.choice === ALLOW ? { behavior: "allow" } : { behavior: "deny", message: "O usuário negou no Pockon." },
      },
    });
  } catch (err) {
    if (err instanceof SendError) return c.json({}); // no gadget, too many: the computer asks
    throw err;
  }
});
