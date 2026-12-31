import { tr } from "./i18n";
// Claude Code's HTTP hooks (docs/mcp.md): it posts its events here with an API key, with nothing to install. A
// permission it is about to ask for shows on the gadget; the tap decides. No tap, or anything the gadget cannot show
// whole, decides nothing: Claude Code goes on and asks on the computer, as it would without Pockon.
//
// A question it asks (AskUserQuestion) is open on the computer and on the gadget at the same time, and the first answer
// counts. Claude Code drops the request when the person says no on the computer, but not when they say yes or answer
// there: the PostToolUse that follows is what takes the card off the gadget.
import { Hono } from "hono";
import { z } from "zod";
import { type ApiVars, ANSWERS_MAX, cancelAsk, drawnIn, forGadget, ROOM, SendError, sendAsk, sendNotice, sendQuestion } from "./messages";

const WAIT_S = 120;
const TEXT_MAX = 280; // what a message holds (messages.ts)

const Event = z.object({
  hook_event_name: z.string(),
  tool_name: z.string().optional(),
  tool_input: z.record(z.string(), z.unknown()).optional(),
  message: z.string().optional(),
  notification_type: z.string().optional(),
  cwd: z.string().optional(),
  session_id: z.string().max(200).optional(),
});
type HookEvent = z.infer<typeof Event>;

const Questions = z.object({
  questions: z
    .array(z.object({ question: z.string().min(1), multiSelect: z.boolean().optional(), options: z.array(z.object({ label: z.string().min(1), description: z.string().optional() })) }))
    .min(1)
    .max(8),
});
const QUESTIONS_WAIT_S = 570; // all of them: under the 10 minutes of the hook (docs/mcp.md)

// What waits on a gadget for one call of a session. A question comes back with its answers inside: only what was asked is compared.
const waiting = new Map<string, Set<AbortController>>();
const keyOf = (keyId: string, e: HookEvent) => {
  const asked = Questions.safeParse(e.tool_input);
  const input = e.tool_name === "AskUserQuestion" && asked.success ? asked.data.questions.map((q) => q.question) : e.tool_input;
  return new Bun.CryptoHasher("sha256").update(JSON.stringify([keyId, e.session_id, e.tool_name, input])).digest("hex");
};

/** Runs `ask` with a signal that ends when the call is decided on the computer. */
async function whileOpen<T>(key: string, outer: AbortSignal, ask: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const here = new AbortController(), set = waiting.get(key) ?? new Set();
  waiting.set(key, set.add(here));
  try {
    return await ask(AbortSignal.any([outer, here.signal]));
  } finally {
    set.delete(here);
    if (!set.size) waiting.delete(key);
  }
}

// The questions one by one, or null when one was not answered: then the computer has them all, as they were.
async function answersTo(by: Parameters<typeof sendQuestion>[0], questions: z.infer<typeof Questions>["questions"], signal: AbortSignal) {
  const until = Date.now() + QUESTIONS_WAIT_S * 1000, answers: Record<string, string> = {};
  for (const [i, q] of questions.entries()) {
    const question = forGadget(q.question);
    const options = q.options.map((o) => ({ label: forGadget(o.label).slice(0, 60), ...(o.description ? { note: cut(forGadget(o.description), 90) } : {}) }));
    const left = Math.floor((until - Date.now()) / 1000);
    // A question that does not fit, or an option that the fonts cannot draw, is for the computer.
    if (!question || question.length > TEXT_MAX || options.length > ANSWERS_MAX || options.some((o) => !o.label) || left < 10) return null;
    const timeoutSec = Math.min(240, left);
    const r = await sendQuestion(by, { question, options, many: !!q.multiSelect, say: true, ...(questions.length > 1 ? { part: tr("error.hooks.of", { value: i + 1, other: questions.length }) } : {}), timeoutSec }, timeoutSec, signal);
    if (signal.aborted) await cancelAsk(by.userId, r.id);
    if (r.status !== "answered") return null;
    answers[q.question] = r.said ?? r.picks.map((n) => q.options[n]!.label).join(", ");
  }
  return answers;
}
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

// What is being asked, whole, or null when it does not fit or has something the gadget cannot draw: nobody should
// allow what they could not read.
export function describe(tool: string, input: Record<string, unknown>): { title: string; text: string | null } {
  const path = input.file_path ?? input.notebook_path;
  const [title, raw] =
    tool === "Bash" && typeof input.command === "string"
      ? [tr("hooks.run"), input.command]
      : (tool === "Edit" || tool === "Write" || tool === "NotebookEdit") && typeof path === "string"
        ? [tool === "Write" ? tr("hooks.write") : tr("hooks.edit"), path]
        : tool === "WebFetch" && typeof input.url === "string"
          ? [tr("error.hooks.open_this_page"), input.url]
          : [tr("hooks.use", { tool }), JSON.stringify(input)];
  const text = raw.replace(/\s*\n\s*/g, "\n").replace(/[ \t]+/g, " ").trim();
  const shown = drawnIn("en", forGadget(text)); // as the gadget with the fewest letters shows it
  return { title: forGadget(title).slice(0, 60), text: shown === text && shown.length <= TEXT_MAX && Buffer.byteLength(shown) <= ROOM.text ? shown : null };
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
        title: tr("error.hooks.claude_code_is_waiting"),
        labels: () => ({ title: tr("error.hooks.claude_code_is_waiting") }),
        text: forGadget([project, e.message].filter(Boolean).join(": ")).slice(0, TEXT_MAX),
      });
      return c.json({});
    }
    if (e.hook_event_name === "PostToolUse") {
      for (const w of waiting.get(keyOf(by.keyId, e)) ?? []) w.abort(); // decided on the computer
      return c.json({});
    }
    // A plan needs more than yes or no.
    if (e.hook_event_name !== "PermissionRequest" || e.tool_name === "ExitPlanMode") return c.json({});
    if (e.tool_name === "AskUserQuestion") {
      const asked = Questions.safeParse(e.tool_input);
      if (!asked.success) return c.json({});
      // Several questions take longer than the server lets a silent request last (index.ts).
      (c.env as { timeout?: (r: Request, s: number) => void } | undefined)?.timeout?.(c.req.raw, 0);
      const answers = await whileOpen(keyOf(by.keyId, e), c.req.raw.signal, (signal) => answersTo(by, asked.data.questions, signal));
      if (!answers) return c.json({});
      return c.json({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { ...e.tool_input, answers } } } });
    }
    const what = describe(e.tool_name ?? "", e.tool_input ?? {});
    if (what.text === null) {
      await sendNotice(by, { title: what.title, labels: () => ({ title: describe(e.tool_name ?? "", e.tool_input ?? {}).title, text: tr("error.hooks.too_long_for_this_screen") }) });
      return c.json({});
    }
    const text = what.text;
    const r = await whileOpen(keyOf(by.keyId, e), c.req.raw.signal, async (signal) => {
      const got = await sendAsk(by, { title: what.title, text, labels: () => ({ title: describe(e.tool_name ?? "", e.tool_input ?? {}).title, options: [tr("messages.deny"), tr("messages.allow")] }), timeoutSec: WAIT_S }, WAIT_S, signal);
      if (signal.aborted) await cancelAsk(by.userId, got.id); // decided on the computer: it leaves the gadget
      return got;
    });
    if (r.status !== "answered") return c.json({});
    return c.json({
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: r.index === 1 ? { behavior: "allow" } : { behavior: "deny", message: tr("error.hooks.the_user_denied_the_request") },
      },
    });
  } catch (err) {
    if (err instanceof SendError) return c.json({}); // no gadget, too many: the computer asks
    throw err;
  }
});
