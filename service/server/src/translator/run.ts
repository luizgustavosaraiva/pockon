// A plugin's translator at work (docs/translators.md): its box (worker.ts) and what it may ask of the outside. It speaks
// only with the server the person connected; the login is added here and never goes in. When it breaks it starts again,
// later each time.
import type { FromWorker, ToWorker } from "./worker";

const HTTP_AT_ONCE = 16, STREAMS = 4, WAITS = 64, PATH_MAX = 2000;
const BODY_MAX = 8 << 20, SEND_MAX = 256 << 10, KEEP_MAX = 16 << 10, TELL_MAX = 16 << 10;
const PATIENCE_MS = 15_000, QUIET_MS = 90_000; // a stream with nothing in it for so long is over
const AGAIN_MS = 2_000, AGAIN_MAX_MS = 5 * 60_000, WELL_MS = 60_000;

export type Send = { data: unknown; gadget?: string; key?: string; ttl?: number };
export type Work = {
  name: string; // for the service's log
  server: string;
  /** The login, as headers; `over`: the platform refused the last one. Null when the person has to connect again. */
  login(over: boolean): Promise<Record<string, string> | null>;
  code: string;
  kept: unknown;
  send(e: Send): Promise<void>;
  gadgets(): Promise<{ id: string; name: string | null; language: string }[]>;
  keep(state: unknown): Promise<void>;
  /** The person's other connections of the same plugin, on the same server. */
  siblings(): Promise<string[]>;
};

export class Away extends Error {}

const running = new Map<string, Running>();
let worker: Worker | null = null;

function post(m: ToWorker) {
  if (!worker) {
    const w = (worker = new Worker(new URL(import.meta.path.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url)));
    w.onmessage = (e: MessageEvent<FromWorker>) => running.get(e.data.box)?.hear(e.data);
    w.onerror = (e) => {
      console.error(`translator: the worker stopped: ${e.message}`);
      if (worker !== w) return;
      worker = null;
      w.terminate();
      for (const r of running.values()) r.broke("the worker stopped");
    };
    (w as unknown as { unref?: () => void }).unref?.();
  }
  worker.postMessage(m);
}

function offset(timeZone: string, at: number) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute) - Math.floor(at / 60_000) * 60_000) / 60_000);
}

async function textUpTo(r: Response, max: number) {
  const parts: Uint8Array[] = [];
  let n = 0;
  if (r.body) for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += p.length) > max) throw new Error("the answer is too big");
    parts.push(p);
  }
  return Buffer.concat(parts).toString("utf8");
}

class Running {
  private calls = new Map<number, { yes: (v: any) => void; no: (e: Error) => void; timer: Timer }>();
  private streams = new Map<number, AbortController>();
  private waits = new Set<Timer>();
  private last = 0;
  private busy = 0;
  private fails = 0;
  private since = 0;
  private again: Timer | null = null;
  private life = new AbortController();
  private open = false;
  private written: Promise<void> = Promise.resolve();

  constructor(readonly id: string, public work: Work) {
    this.start();
  }

  private start() {
    this.again = null;
    this.life = new AbortController();
    this.open = true;
    this.since = Date.now();
    post({ box: this.id, open: this.work.code });
    this.call("start", [this.work.kept ?? null]).catch((e: Error) => !(e instanceof Away) && this.broke(e.message));
  }

  private clear() {
    this.open = false;
    this.life.abort();
    for (const s of this.streams.values()) s.abort();
    for (const t of this.waits) clearTimeout(t);
    this.streams.clear(), this.waits.clear();
    for (const c of this.calls.values()) clearTimeout(c.timer), c.no(new Away());
    this.calls.clear();
  }

  broke(why: string) {
    if (!this.open) return;
    console.error(`translator: ${this.work.name}: ${why}`);
    this.clear();
    post({ box: this.id, close: true });
    if (Date.now() - this.since > WELL_MS) this.fails = 0;
    this.again = setTimeout(() => this.start(), Math.min(AGAIN_MS * 2 ** this.fails++, AGAIN_MAX_MS));
    this.again.unref();
  }

  stop() {
    this.clear();
    if (this.again) clearTimeout(this.again);
    if (running.get(this.id) === this) running.delete(this.id);
    if (worker) post({ box: this.id, close: true });
  }

  call(name: "start" | "ask" | "speakers" | "told", args: unknown[]): Promise<any> {
    if (!this.open) return Promise.reject(new Away());
    const id = ++this.last;
    return new Promise((yes, no) => {
      const timer = setTimeout(() => (this.calls.delete(id), no(new Away())), PATIENCE_MS);
      this.calls.set(id, { yes, no, timer });
      this.tell({ what: "call", id, name, args });
    });
  }

  /** What it sends and keeps is written one at a time, in the order it said it. */
  private inTurn(write: () => Promise<void>) {
    this.written = this.written.then(write).catch((e: Error) => console.error(`translator: ${this.work.name}: ${e.message}`));
  }

  private tell(m: unknown) {
    if (this.open) post({ box: this.id, in: JSON.stringify(m) });
  }

  hear(m: FromWorker) {
    if (!this.open) return;
    if (m.died !== undefined) return this.broke(m.died);
    const said = JSON.parse(m.out!);
    const life = this.life; // an answer that comes after it started again is of the one before
    const back = (r: { value?: unknown; error?: string }) => life === this.life && !life.signal.aborted && this.tell({ what: "back", id: said.id, ...r });
    switch (said.what) {
      case "answer": {
        const c = this.calls.get(said.id);
        if (!c) return;
        this.calls.delete(said.id), clearTimeout(c.timer);
        return said.error === undefined ? c.yes(said.value) : c.no(new Error(said.error));
      }
      case "http":
        if (this.busy >= HTTP_AT_ONCE) return void back({ error: "too many requests at once" });
        this.busy++;
        return void this.http(said, life.signal)
          .then((value) => back({ value }), (e: Error) => back({ error: e.message }))
          .finally(() => this.busy--);
      case "gadgets":
        return void this.work.gadgets().then((value) => back({ value }), (e: Error) => back({ error: e.message }));
      case "offset":
        try {
          return void back({ value: offset(String(said.zone), Number(said.at)) });
        } catch {
          return void back({ error: "unknown time zone" });
        }
      case "stream":
        return void this.stream(said, life);
      case "unstream":
        this.streams.get(said.id)?.abort();
        return void this.streams.delete(said.id);
      case "wait": {
        if (this.waits.size >= WAITS) return void back({ error: "too many waits" });
        const t = setTimeout(() => (this.waits.delete(t), back({})), Math.min(Math.max(Number(said.ms) || 0, 50), 24 * 3600_000));
        return void this.waits.add(t);
      }
      case "send":
        return this.inTurn(() => this.work.send(said));
      case "keep":
        if (JSON.stringify(said.state ?? null).length > KEEP_MAX) return console.error(`translator: ${this.work.name}: keep() goes up to ${KEEP_MAX} letters`);
        this.work.kept = said.state;
        return this.inTurn(() => this.work.keep(said.state ?? null));
      case "tell": {
        const text = JSON.stringify(said.data ?? null);
        if (text.length > TELL_MAX) return console.error(`translator: ${this.work.name}: tell() goes up to ${TELL_MAX} letters`);
        return this.inTurn(async () => {
          for (const id of await this.work.siblings()) running.get(id)?.call("told", [JSON.parse(text)]).catch((e: Error) => !(e instanceof Away) && console.error(`translator: ${this.work.name}: told: ${e.message}`));
        });
      }
      case "log":
        return console.log(`translator: ${this.work.name}: ${String(said.text).slice(0, 500)}`);
    }
  }

  /** Always on the server the person connected: a path that would leave it is refused. */
  private at(path: unknown) {
    const u = typeof path === "string" && path.length <= PATH_MAX && /^\/(?![/\\])/.test(path) ? new URL(path, this.work.server) : null;
    if (u?.origin !== this.work.server) throw new Error("a path starts with /");
    return u;
  }

  private async fetch(path: unknown, init: RequestInit) {
    const to = this.at(path);
    for (const over of [false, true]) {
      const login = await this.work.login(over);
      if (!login) break;
      const headers = { ...(init.headers as Record<string, string>), ...login, origin: this.work.server };
      const r = await fetch(to, { ...init, headers, redirect: "error" });
      if (r.status !== 401) return r;
      await r.body?.cancel();
    }
    this.stop(); // the person connects again, and it starts again
    throw new Error("the login is over");
  }

  private async http(m: { path: unknown; method: unknown; json?: unknown }, life: AbortSignal) {
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(m.method as string)) throw new Error("unknown method");
    const body = m.json === undefined ? undefined : JSON.stringify(m.json);
    if (body && body.length > SEND_MAX) throw new Error("the request is too big");
    const r = await this.fetch(m.path, {
      method: m.method as string,
      body,
      headers: body ? { "content-type": "application/json" } : {},
      signal: AbortSignal.any([life, AbortSignal.timeout(PATIENCE_MS)]),
    });
    return { status: r.status, body: await textUpTo(r, BODY_MAX) };
  }

  // Server-sent events, as https://html.spec.whatwg.org/multipage/server-sent-events.html writes them.
  private async stream(m: { id: number; path: unknown }, life: AbortController) {
    const mine = new AbortController(), event = (name: string, data?: string) => this.tell({ what: "event", id: m.id, name, data });
    let quiet: Timer | undefined, why = "";
    const heard = () => (clearTimeout(quiet), (quiet = setTimeout(() => mine.abort(), QUIET_MS)));
    try {
      if (this.streams.size >= STREAMS) throw new Error("too many streams");
      this.streams.set(m.id, mine);
      heard();
      const r = await this.fetch(m.path, { headers: { accept: "text/event-stream" }, signal: AbortSignal.any([life.signal, mine.signal]) });
      if (!r.ok || !r.body) throw new Error(`it answered ${r.status}`);
      const text = new TextDecoder();
      let left = "", name = "", data: string[] = [], size = 0;
      for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) {
        heard();
        const lines = (left + text.decode(part, { stream: true })).split(/\r\n|\n|\r(?!$)/);
        left = lines.pop()!;
        if (left.length > BODY_MAX) throw new Error("an event is too big");
        for (const line of lines) {
          if (!line) {
            if (data.length) event(name || "message", data.join("\n"));
            (name = ""), (data = []), (size = 0);
            continue;
          }
          const colon = line.indexOf(":"), field = colon < 0 ? line : line.slice(0, colon);
          const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
          if (field === "event") name = value;
          else if (field === "data") {
            if ((size += value.length) > BODY_MAX) throw new Error("an event is too big");
            data.push(value);
          }
        }
      }
    } catch (e) {
      why = (e as Error).message;
    }
    clearTimeout(quiet);
    const left = this.streams.get(m.id) === mine; // not one that the translator itself closed
    if (left) this.streams.delete(m.id);
    if (left && !life.signal.aborted) event("closed", why);
  }
}

/** Starts the translator of a connection, or gives it new work. */
export function run(id: string, work: Work) {
  running.get(id)?.stop();
  running.set(id, new Running(id, work));
}
export const isRunning = (id: string) => running.has(id);
export const stop = (id: string) => running.get(id)?.stop();
/** Asks it something. Throws `Away` when it is not there or takes too long, and its own words when it refuses. */
export const callIt = (id: string, name: "ask" | "speakers", ...args: unknown[]): Promise<any> => running.get(id)?.call(name, args) ?? Promise.reject(new Away());
