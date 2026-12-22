// Talking to an agent of agentes.chat from a gadget (docs/agentes-chat.md). What the person said is sent as theirs; the
// answer comes back in the talk when it is quick, else as a notice on the same gadget when it is ready. An approval the
// agent needs on the way shows on that gadget too, and only there: the conversation started on it.
import { eq } from "drizzle-orm";
import { db } from "../db";
import { agentesChatTask, device } from "../db/schema";
import { askResult, cancelAsk, forGadget, type Sender, SendError, sendAsk, sendNotice } from "../messages";
import { say, Told } from "../voice/words";
import { call, LinkError, linkOf } from "./link";

type Task = {
  task_id: string;
  status: "done" | "waiting_approval" | "waiting_input" | "failed" | "canceled" | "still_running" | "no_run";
  reply?: { untrusted_text: string };
  approval_id?: string;
  error?: string;
  retry_after_seconds?: number;
};
type Approval = { id: string; status: string; title: string; untrusted_text: string; params?: Record<string, unknown>; can_decide: boolean };
type Row = typeof agentesChatTask.$inferSelect;

export const TIMES = { talk: 60_000, wait: 25, beat: 10_000, often: 10 * 60_000, seldom: 60_000, giveUp: 24 * 60 * 60_000, ask: 60 * 60 };
const NOTICE_MAX = 280, SPOKEN_MAX = 900;

/** An agent's words without their formatting, to be read on a small screen and aloud. */
export function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^[ \t]*[|:-][ \t|:-]*-{2}[ \t|:-]*$/gm, "") // a table's rule, or a line across
    .replace(/^[ \t]*(#{1,6}|>|[-*+])\s+/gm, "")
    .replace(/(?<![\w*])[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}(?!\w)/g, "")
    .replace(/[ \t]*\|[ \t]*/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

// At most `max` characters, ending on a whole sentence, or a whole word.
function short(text: string, max: number, more: string): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - more.length - 1);
  const stop = Math.max(...[...room.matchAll(/[.!?…](?=\s)|\n/g)].map((m) => m.index + 1), 0);
  const at = stop > room.length / 3 ? stop : room.lastIndexOf(" ");
  return `${room.slice(0, at > 0 ? at : room.length).trim()} ${more}`;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((go) => {
    if (signal?.aborted) return go();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t), signal?.removeEventListener("abort", done), go();
    }
    signal?.addEventListener("abort", done);
  });

async function look(row: Row, seconds: number, signal?: AbortSignal): Promise<Task> {
  const t = await call<Task>(row.userId, "wait_for_reply", { task_id: row.id, timeout_seconds: seconds }, seconds + 15, signal);
  if (t.status === "still_running" && t.retry_after_seconds) await sleep(t.retry_after_seconds * 1000, signal);
  return t;
}

const forget = (id: string) => db.delete(agentesChatTask).where(eq(agentesChatTask.id, id));

// How it ended, in words, or null while it goes on. `max` characters at most.
function ending(lang: string, name: string, t: Task, max: number): { text: string; bad: boolean } | null {
  const reply = plain(t.reply?.untrusted_text ?? "");
  switch (t.status) {
    case "done":
      return { text: short(reply || say(lang, "agentDone", name), max, say(lang, "agentMore")), bad: false };
    case "waiting_input":
      return { text: short(reply || say(lang, "agentAsks", name), max, say(lang, "agentMore")), bad: false };
    case "failed":
      return { text: say(lang, "agentFailed", name), bad: true };
    case "canceled":
      return { text: say(lang, "agentCanceled", name), bad: true };
    case "no_run":
      return { text: say(lang, "agentSilent", name), bad: true };
    default:
      return null;
  }
}

/**
 * Sends what was said and gives the answer, in one piece. When it takes long, or needs an approval, gives a sentence
 * saying so and goes on alone: the answer comes later as a notice. `beat` runs now and then, so the gadget knows that
 * the talk is alive.
 */
export async function* throughAgent(
  to: { userId: string; deviceId: string; language: string; agent: { id: string; name: string } },
  text: string,
  signal: AbortSignal,
  beat: () => Promise<void>,
): AsyncGenerator<string> {
  const { agent, language: lang } = to;
  const alive = setInterval(() => beat().catch(() => {}), TIMES.beat);
  try {
    // Sent whole or not at all: from here on, leaving the screen does not take it back.
    const sent = await call<Task>(to.userId, "send_to_agent", {
      agent: agent.id,
      message: text,
      wait_seconds: 0,
      idempotency_key: crypto.randomUUID(),
    });
    const row = { id: sent.task_id, userId: to.userId, deviceId: to.deviceId, agentName: agent.name, createdAt: new Date() };
    await db.insert(agentesChatTask).values(row).onConflictDoNothing();
    let t = sent;
    const until = Date.now() + TIMES.talk;
    try {
      while (t.status === "still_running" && Date.now() < until && !signal.aborted)
        t = await look(row, Math.max(1, Math.min(TIMES.wait, Math.ceil((until - Date.now()) / 1000))), signal);
    } catch (e) {
      if (!signal.aborted) console.warn(`agentes.chat: ${(e as Error).message}`);
    }
    const end = signal.aborted ? null : ending(lang, agent.name, t, SPOKEN_MAX);
    if (!end) {
      follow(row);
      if (!signal.aborted) yield say(lang, t.status === "waiting_approval" ? "agentNeeds" : "agentWorks", agent.name);
      return;
    }
    await forget(row.id);
    if (end.bad) throw new Told(end.text);
    yield end.text;
  } finally {
    clearInterval(alive);
  }
}

// ---------------------------------------------------------------- what goes on after the talk

const following = new Set<string>();

/** Goes on with what was asked before the service restarted. */
export async function followAll() {
  for (const row of await db.select().from(agentesChatTask)) follow(row);
}

export function follow(row: Row) {
  if (following.has(row.id)) return;
  following.add(row.id);
  toTheEnd(row)
    .catch((e) => console.warn(`agentes.chat: ${(e as Error).message}`))
    .finally(() => following.delete(row.id));
}

async function languageOf(row: Row): Promise<string | null> {
  const [d] = await db.select({ language: device.language, ownerId: device.ownerId }).from(device).where(eq(device.id, row.deviceId));
  return d?.ownerId === row.userId ? d.language : null; // the gadget left the account
}

const senderOf = (row: Row): Sender => ({
  userId: row.userId,
  name: forGadget(row.agentName).slice(0, 24) || "agentes.chat",
  keyId: `agentes-chat:${row.userId}`,
  scopes: ["notify", "ask"],
  gadgets: [row.deviceId],
});

async function tell(row: Row, title: string, text: string) {
  await sendNotice(senderOf(row), { title: forGadget(title).slice(0, 60), text: forGadget(text).slice(0, NOTICE_MAX) });
}

async function toTheEnd(row: Row) {
  const began = row.createdAt.getTime();
  let decided = "", refusals = 0;
  for (;;) {
    const lang = await languageOf(row);
    if (!lang || !(await linkOf(row.userId))) return void (await forget(row.id));
    const often = Date.now() - began < TIMES.often;
    let t: Task;
    try {
      t = await look(row, often ? TIMES.wait : 1);
      if (t.status === "waiting_approval" && decided !== (t.approval_id ?? "none")) {
        decided = t.approval_id ?? "none";
        if (await approval(row, lang, t)) continue;
      }
      refusals = 0;
    } catch (e) {
      const reason = e instanceof LinkError ? e.reason : "silent";
      // Out of reach for a while is no reason to lose the answer.
      if (reason === "refused") refusals++;
      if (reason !== "ended" && refusals < 5 && Date.now() - began < TIMES.giveUp) {
        await sleep(TIMES.seldom);
        continue;
      }
      await forget(row.id);
      return tell(row, say(lang, "agentLost", row.agentName), say(lang, reason === "ended" ? "linkEnded" : "agentSee"));
    }
    const end = ending(lang, row.agentName, t, NOTICE_MAX);
    if (end) {
      await forget(row.id);
      return tell(row, say(lang, t.status === "waiting_input" ? "agentAsks" : end.bad ? "agentStopped" : "agentAnswered", row.agentName), end.text);
    }
    if (Date.now() - began > TIMES.giveUp) {
      await forget(row.id);
      return tell(row, say(lang, "agentLost", row.agentName), say(lang, "agentSee"));
    }
    if (!often || t.status === "waiting_approval") await sleep(often ? TIMES.beat : TIMES.seldom);
  }
}

/** All that an approval says, or null when the gadget cannot show it whole: nobody should allow what they could not read. */
export function whole(a: Pick<Approval, "untrusted_text" | "params">): string | null {
  const tidy = (s: string) => s.replace(/\s*\n\s*/g, "\n").replace(/[ \t]+/g, " ").trim();
  const text = tidy(a.untrusted_text); // as written: a "*" that goes away could change what is allowed
  const rest = Object.entries(a.params ?? {})
    .map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)] as const)
    .filter(([, v]) => v && !text.includes(tidy(v)))
    .map(([k, v]) => `${k}: ${tidy(v)}`);
  const all = [text, ...rest].filter(Boolean).join("\n"), shown = forGadget(all);
  return all && shown === all && shown.length <= NOTICE_MAX ? shown : null;
}

// Shows it on the gadget and gives the person's decision there. True when there is news to look at.
async function approval(row: Row, lang: string, t: Task): Promise<boolean> {
  const by = senderOf(row), link = await linkOf(row.userId);
  const elsewhere = async (why: "approvalElsewhere" | "approvalBig") => {
    await tell(row, say(lang, "agentNeeds", row.agentName), say(lang, why));
    return false;
  };
  if (!t.approval_id || !link?.decides) return elsewhere("approvalElsewhere");
  const a = await call<Approval>(row.userId, "read_approvals", { what: "one", approval_id: t.approval_id });
  if (a.status !== "pending") return true;
  if (!a.can_decide) return elsewhere("approvalElsewhere");
  const text = whole(a), title = forGadget(a.title);
  if (text === null || !title || title.length > 60 || title !== a.title.trim()) return elsewhere("approvalBig");
  let r: Awaited<ReturnType<typeof sendAsk>>;
  try {
    r = await sendAsk(by, { title, text, options: [say(lang, "deny"), say(lang, "approve")], timeoutSec: TIMES.ask }, 0);
  } catch (e) {
    if (e instanceof SendError) return elsewhere("approvalElsewhere");
    throw e;
  }
  // Until it is decided here, or in agentes.chat.
  while (r.status === "pending") {
    r = await askResult(row.userId, r.id, TIMES.wait);
    if (r.status !== "pending") break;
    const now = await call<Approval>(row.userId, "read_approvals", { what: "one", approval_id: a.id }).catch(() => null);
    if (now && now.status !== "pending") {
      await cancelAsk(row.userId, r.id);
      return true;
    }
  }
  if (r.status !== "answered") return false; // no tap: it still waits in agentes.chat
  try {
    await call(row.userId, "approvals", { action: r.index === 1 ? "approve" : "refuse", approval_ids: [a.id], idempotency_key: r.id });
  } catch (e) {
    console.warn(`agentes.chat: ${(e as Error).message}`);
    await tell(row, say(lang, "approvalFailed"), say(lang, "agentSee"));
    return false;
  }
  return true;
}
