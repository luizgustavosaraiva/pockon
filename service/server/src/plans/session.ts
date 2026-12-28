// The AI plans a person already pays (docs/ai-plans.md): the maker's own program, unmodified, thinks in this container
// with the person's own sign-in. What the two have in common is here: one answer as it comes, waiting for our tools.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { env } from "../env";
import { type Reason, VoiceError } from "../voice/ask";
import type { Call, Tool, Turn, Wants } from "../voice/models";

export type PlanId = "claudecode" | "codex";
/** The programs. Only the tests change them. */
export const PROGRAMS: Record<PlanId, string[]> = { claudecode: ["claude"], codex: ["codex"] };
export const installed = (id: PlanId) => PROGRAMS[id].length > 1 || !!Bun.which(PROGRAMS[id][0]!);

/** An account is a folder, where its program keeps the sign-in. Pockon never opens what is inside. */
export const folder = (account: string) => {
  if (!/^[\da-f-]{36}$/.test(account)) throw new Error("not an account's folder");
  return join(env.plansDir, account);
};

/** What the programs get of this server: nothing of its secrets. */
export function envOf(account: string, more: Record<string, string> = {}): Record<string, string> {
  const dir = folder(account);
  return { PATH: process.env.PATH ?? "", HOME: dir, LANG: "C.UTF-8", CLAUDE_CONFIG_DIR: dir, CODEX_HOME: dir, DISABLE_AUTOUPDATER: "1", ...more };
}
/** Where they run: an empty folder. */
export function empty(): string {
  const dir = join(env.plansDir, "empty");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// What the last question told of an account: the plan's limit was reached, or its sign-in ended.
const marks = new Map<string, { until?: number; out?: boolean }>();
export const mark = (account: string, m: { until?: number; out?: boolean } | null) => void (m ? marks.set(account, m) : marks.delete(account));
export function stateOf(account: string): { until?: number; out?: boolean } {
  if (!existsSync(folder(account))) return { out: true };
  const m = marks.get(account);
  return m?.until && m.until <= Date.now() ? {} : (m ?? {});
}

export function lines(stream: ReadableStream<Uint8Array>, on: (line: any) => void): Promise<void> {
  return (async () => {
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of stream) {
      text += decoder.decode(chunk, { stream: true });
      for (let end; (end = text.indexOf("\n")) >= 0; text = text.slice(end + 1)) {
        const line = text.slice(0, end).trim();
        if (!line.startsWith("{")) continue;
        let j;
        try {
          j = JSON.parse(line);
        } catch {
          continue;
        }
        on(j);
      }
    }
  })();
}

type Result = { text: string; failed?: boolean };
type Event = { text: string } | { call: Call } | { end: VoiceError | null };
const HELD_MS = 5 * 60_000; // a card may wait that long for the person's yes
const TOGETHER_MS = 30; // calls asked for at once come one by one
export const ENOUGH: Result = { text: "Not done. No more tools now: answer with what you have.", failed: true };

/** One answer being written. It stops when it calls a tool of ours, and goes on when the tool's result comes. */
export class Answer {
  private events: Event[] = [];
  private wake: (() => void) | null = null;
  private waiting = new Map<string, (r: Result) => void>();
  private held: Timer | undefined;
  over = false;
  /** No more tools: whatever it asks for is told so. */
  closed = false;
  /** Gives its place to the next one. */
  freed: () => void = () => {};

  constructor(
    readonly provider: PlanId,
    readonly account: string,
    /** Which tools it was started with: others need another start. */
    readonly tools: string,
    private readonly stop: () => void,
  ) {}

  private push(e: Event) {
    if (this.over && !("end" in e)) return;
    this.events.push(e);
    this.wake?.();
  }
  say(text: string) {
    if (text) this.push({ text });
  }
  /** A tool of ours, called by the program. */
  call(name: string, input: unknown): Promise<Result> {
    if (this.over || this.closed) return Promise.resolve(ENOUGH);
    const id = crypto.randomUUID();
    return new Promise((done) => {
      this.waiting.set(id, done);
      this.push({ call: { id, name, input } });
    });
  }
  end(why?: { reason: Reason; detail?: string }) {
    if (this.over) return;
    this.over = true;
    if (why?.reason === "limit") mark(this.account, { until: Date.parse(why.detail ?? "") || Date.now() + 15 * 60_000 });
    else if (why?.reason === "signin") mark(this.account, { out: true });
    else if (!why) mark(this.account, null);
    this.push({ end: why ? new VoiceError("think", this.provider, why.reason, why.detail) : null });
    this.close();
  }
  /** Lets go of the program, answered or not. */
  close() {
    this.over = true;
    clearTimeout(this.held);
    for (const done of this.waiting.values()) done(ENOUGH);
    this.waiting.clear();
    this.stop();
    this.freed();
    this.wake?.();
  }
  answer(results: { id: string; text: string; failed?: boolean }[]) {
    clearTimeout(this.held);
    for (const r of results) this.waiting.get(r.id)?.(r), this.waiting.delete(r.id);
  }

  async *read(signal: AbortSignal, seconds: number): AsyncGenerator<string, Wants> {
    const stopped = () => this.close();
    signal.addEventListener("abort", stopped, { once: true });
    let calls: Call[] | null = null;
    try {
      for (;;) {
        signal.throwIfAborted();
        const e = this.events.shift();
        if (!e) {
          if (this.over) return;
          const quiet = await new Promise<boolean>((done) => {
            const t = setTimeout(() => done(true), calls ? TOGETHER_MS : seconds * 1000);
            this.wake = () => (clearTimeout(t), done(false));
          });
          this.wake = null;
          if (!quiet) continue;
          if (!calls) throw new VoiceError("think", this.provider, "silent");
          const wants = { calls, raw: this };
          this.held = setTimeout(() => this.close(), HELD_MS);
          return wants;
        }
        if ("text" in e) yield e.text;
        else if ("call" in e) (calls ??= []).push(e.call);
        else {
          if (e.end) throw e.end;
          return;
        }
      }
    } finally {
      signal.removeEventListener("abort", stopped);
      // Cut off, failed or finished: only one that waits for our tools stays.
      if (!calls || signal.aborted) this.close();
    }
  }
}

/** The conversation in words, for a program that starts with only this. */
export function transcript(turns: Turn[]): string {
  const said = turns.flatMap((t): string[] => {
    if (t.from === "person" || t.from === "assistant") return [`${t.from === "person" ? "Person" : "You"}: ${t.text}`];
    if (t.from === "results") return t.results.map((r) => `${r.name} ${r.failed ? "failed" : "answered"}: ${r.text}`);
    if (!("calls" in t)) return [];
    return [...(t.text ? [`You: ${t.text}`] : []), ...t.calls.map((c) => `You used ${c.name} ${JSON.stringify(c.input ?? {})}`)];
  });
  const last = turns.at(-1);
  if (last?.from === "person") {
    const before = said.slice(0, -1);
    return before.length ? `<conversation_so_far>\n${before.join("\n")}\n</conversation_so_far>\n\nThe person says now:\n${last.text}` : last.text;
  }
  return `<conversation_so_far>\n${said.join("\n")}\n</conversation_so_far>\n\nGo on from here with your answer to the person.`;
}
/** The same conversation for another provider, which does not know this one's calls. */
export const plain = (turns: Turn[]): Turn[] => (turns.some((t) => t.from === "calls") ? [{ from: "person", text: transcript(turns) }] : turns);

export type Start = (account: string, model: string, system: string, prompt: string, tools: Tool[], effort: string | undefined) => Promise<Answer> | Answer;

const MOST = 4; // programs thinking at the same time: each takes memory
let busy = 0;
const queue: (() => void)[] = [];
async function turn(signal: AbortSignal) {
  if (busy < MOST) return void busy++;
  await new Promise<void>((ok, no) => {
    const go = () => (signal.removeEventListener("abort", gone), ok());
    const gone = () => (queue.splice(queue.indexOf(go), 1), no(signal.reason));
    queue.push(go);
    signal.addEventListener("abort", gone, { once: true });
  });
}
const done = () => {
  const next = queue.shift();
  if (next) next();
  else busy--;
};

export async function* planThink(id: PlanId, start: Start, account: string, model: string, system: string, turns: Turn[], signal: AbortSignal, x: { tools?: Tool[]; effort?: string; usual?: string; seconds?: number }): AsyncGenerator<string, Wants> {
  signal.throwIfAborted();
  const last = turns.at(-1), before = turns.at(-2), names = (x.tools ?? []).map((t) => t.name).join(" ");
  let a: Answer | undefined;
  const got = last?.from === "results" ? last.results : null;
  if (got && before?.from === "calls" && before.raw instanceof Answer) {
    const held = before.raw;
    // The same program goes on, unless it stopped, or new tools came up.
    if (!held.over && (!x.tools?.length || held.tools === names)) {
      a = held;
      held.closed = !x.tools?.length;
      held.answer(got);
    } else held.close();
  }
  if (a) return yield* a.read(signal, x.seconds ?? 60);
  if (!installed(id)) throw new VoiceError("think", id, "program");
  const state = stateOf(account);
  if (state.out) throw new VoiceError("think", id, "signin");
  await turn(signal);
  let free = false;
  const once = () => void (free || ((free = true), done()));
  try {
    a = await start(account, model, system, transcript(turns), x.tools ?? [], x.effort ?? x.usual ?? "low");
  } catch (e) {
    once();
    if (e instanceof VoiceError) throw e;
    console.warn(`${id}: ${(e as Error).message}`);
    throw new VoiceError("think", id, "silent");
  }
  a.freed = once;
  if (a.over) once();
  return yield* a.read(signal, x.seconds ?? 60);
}
