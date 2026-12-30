// A plugin's translator at work (docs/translators.md): its box (worker.ts) and what it may ask of the outside. It speaks
// only with the server the person connected; the login is added here and never goes in. When it breaks it starts again,
// later each time.
import { serverOf } from "../address";
import type { FromWorker, ToWorker } from "./worker";

const HTTP_AT_ONCE = 16, STREAMS = 4, WAITS = 64, PATH_MAX = 2000;
const SOCKETS = 4, SECRET_MAX = 8 << 10, PAIR_MS = 45_000;
const BODY_MAX = 8 << 20, SEND_MAX = 256 << 10, KEEP_MAX = 16 << 10, TELL_MAX = 16 << 10;
const PATIENCE_MS = 15_000, QUIET_MS = 90_000; // a stream with nothing in it for so long is over
const REFUSED_MS = 60_000, REFUSALS = 3; // a login with nothing to renew is only over when it is refused for so long, and so many times
const AGAIN_MS = 2_000, AGAIN_MAX_MS = 5 * 60_000, WELL_MS = 60_000;

export type Send = { data: unknown; gadget?: string; key?: string; ttl?: number };
export type Work = {
  name: string; // for the service's log
  server: string;
  /** The login, as headers; `over`: the platform refused the last one. Null when the person has to connect again. */
  login(over: boolean): Promise<Record<string, string> | null>;
  /** A login that stays the same, such as a key: there is nothing to renew. In ms, how long it has to be refused to be over; REFUSED_MS when true. */
  fixed?: boolean | number;
  code: string;
  /** Other addresses of the platform that the package names: "https://a.example", or "https://*.example" for any under it. */
  hosts?: string[];
  /** While pairing, the code may name a server of the person's own. */
  own?: boolean;
  /** What pair() gave, for a platform that encrypts end to end: the one login that goes in. */
  secret?: unknown;
  /** The platform refused it: the person has to connect again. */
  over?(): Promise<unknown>;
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

/** The headers that a translator may write: the login that pairing gave it, and the platform's own. */
const own = (given: unknown) =>
  Object.fromEntries(Object.entries((given ?? {}) as object).filter(([k, v]) => /^(authorization|dpop|x-[a-z0-9-]{1,60})$/i.test(k) && /^[\x20-\x7e]{1,4000}$/.test(String(v))).map(([k, v]) => [k.toLowerCase(), String(v)]));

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
  private sockets = new Map<number, WebSocket>();
  private waits = new Set<Timer>();
  private last = 0;
  private busy = 0;
  private fails = 0;
  private since = 0;
  private again: Timer | null = null;
  private refused: { since: number; times: number } | null = null; // since the last answer that was not a refusal
  private life = new AbortController();
  private open = false;
  private written: Promise<void> = Promise.resolve();

  constructor(readonly id: string, public work: Work, private pairing = false) {
    this.start();
  }

  private start() {
    this.again = null;
    this.life = new AbortController();
    this.open = true;
    this.since = Date.now();
    post({ box: this.id, open: this.work.code });
    if (this.pairing) return;
    this.call("start", [this.work.kept ?? null, ...(this.work.secret === undefined ? [] : [this.work.secret])]).catch((e: Error) => !(e instanceof Away) && this.broke(e.message));
  }

  private clear() {
    this.open = false;
    this.life.abort();
    for (const s of this.streams.values()) s.abort();
    for (const s of this.sockets.values()) s.close();
    this.sockets.clear();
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
    if (this.pairing) return;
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

  call(name: "start" | "ask" | "speakers" | "told" | "pair", args: unknown[], patience = PATIENCE_MS): Promise<any> {
    if (!this.open) return Promise.reject(new Away());
    const id = ++this.last;
    return new Promise((yes, no) => {
      const timer = setTimeout(() => (this.calls.delete(id), no(new Away())), patience);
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
        return said.error === undefined ? c.yes(said.value) : c.no(Object.assign(new Error(said.error), { say: said.say, needs: said.needs }));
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
      case "socket":
        return this.socket(said, life);
      case "say": {
        const s = this.sockets.get(said.id);
        if (s?.readyState !== WebSocket.OPEN) return;
        if (s.bufferedAmount > BODY_MAX) return s.close();
        return void s.send(said.base64 === undefined ? String(said.text) : Buffer.from(String(said.base64), "base64"));
      }
      case "unsocket":
        this.sockets.get(said.id)?.close();
        return void this.sockets.delete(said.id);
      case "server": {
        const server = this.pairing && this.work.own ? serverOf(String(said.address)) : null;
        if (server) this.work.server = server;
        return void back(server ? { value: server } : { error: "not an address for a server" });
      }
      case "over":
        if (this.pairing) return;
        this.stop();
        return void this.work.over?.().catch((e: Error) => console.error(`translator: ${this.work.name}: ${e.message}`));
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

  /** Always on the server the person connected, or on one that the package names: anything else is refused. */
  private at(path: unknown) {
    if (typeof path === "string" && path.length <= PATH_MAX && this.work.hosts?.length && /^https:\/\//.test(path) && URL.canParse(path)) {
      const u = new URL(path);
      if (!u.username && !u.password && this.work.hosts.some((h) => (h.startsWith("https://*.") ? u.origin.startsWith("https://") && u.origin.endsWith(h.slice(9)) : u.origin === h))) return u;
      throw new Error("the package does not name this address");
    }
    const u = typeof path === "string" && path.length <= PATH_MAX && /^\/(?![/\\])/.test(path) ? new URL(path, this.work.server) : null;
    if (u?.origin !== this.work.server) throw new Error("a path starts with /");
    return u;
  }

  private async fetch(path: unknown, init: RequestInit) {
    const to = this.at(path);
    if (to.origin !== this.work.server) return fetch(to, { ...init, redirect: "error" }); // the login is not for this one
    // Its own login, from what pairing gave: what a refusal means is for it to say.
    if ((init.headers as Record<string, string>)?.authorization || (init.headers as Record<string, string>)?.dpop) return fetch(to, { ...init, redirect: "error" });
    for (const over of [false, true]) {
      const login = await this.work.login(over);
      if (!login) break;
      const headers = { ...(init.headers as Record<string, string>), ...login, origin: this.work.server };
      const r = await fetch(to, { ...init, headers, redirect: "error" });
      if (r.status !== 401) return (this.refused = null), r;
      await r.body?.cancel();
      // A platform that is starting again may refuse a good key for a moment, and the person would have to connect it again.
      if (!over && this.work.fixed) {
        this.refused ??= { since: Date.now(), times: 0 };
        const long = Date.now() - this.refused.since, over = ++this.refused.times >= REFUSALS && long >= (this.work.fixed === true ? REFUSED_MS : this.work.fixed);
        console.error(`translator: ${this.work.name}: ${to.pathname} refused the login, ${this.refused.times} in ${Math.round(long / 1000)} s${over ? ": the person has to connect again" : ""}`);
        if (!over) throw new Error("the platform refused the login: trying again");
      }
    }
    this.stop(); // the person connects again, and it starts again
    throw new Error("the login is over");
  }

  private async http(m: { path: unknown; method: unknown; json?: unknown; form?: unknown; headers?: unknown }, life: AbortSignal) {
    if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(m.method as string)) throw new Error("unknown method");
    const form = m.form && typeof m.form === "object" ? new URLSearchParams(Object.fromEntries(Object.entries(m.form).map(([k, v]) => [k, String(v)]))).toString() : undefined;
    const body = form ?? (m.json === undefined ? undefined : JSON.stringify(m.json));
    if (body && body.length > SEND_MAX) throw new Error("the request is too big");
    const r = await this.fetch(m.path, {
      method: m.method as string,
      body,
      headers: { ...own(m.headers), ...(body ? { "content-type": form === undefined ? "application/json" : "application/x-www-form-urlencoded" } : {}) },
      signal: AbortSignal.any([life, AbortSignal.timeout(PATIENCE_MS)]),
    });
    return { status: r.status, body: await textUpTo(r, BODY_MAX) };
  }

  private socket(m: { id: number; at: unknown; headers?: unknown }, life: AbortController) {
    const heard = (name: string, more: object = {}) => life === this.life && this.tell({ what: "heard", id: m.id, name, ...more });
    void (async () => {
      const to = this.at(m.at);
      if (this.sockets.size >= SOCKETS) throw new Error("too many sockets");
      const login = to.origin === this.work.server ? await this.work.login(false) : {};
      if (!login) throw new Error("the login is over");
      if (life.signal.aborted) return;
      const headers: Record<string, string> = { ...login, ...own(m.headers) };
      to.protocol = to.protocol === "https:" ? "wss:" : "ws:";
      const s = new WebSocket(to, { headers } as never);
      s.binaryType = "arraybuffer";
      this.sockets.set(m.id, s);
      const late = setTimeout(() => s.close(), PATIENCE_MS);
      s.onopen = () => (clearTimeout(late), heard("open"));
      s.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
        if ((typeof e.data === "string" ? e.data.length : e.data.byteLength) > BODY_MAX) return s.close();
        if (this.sockets.get(m.id) === s) heard("message", typeof e.data === "string" ? { text: e.data } : { base64: Buffer.from(e.data).toString("base64") });
      };
      s.onclose = (e) => {
        clearTimeout(late);
        if (this.sockets.get(m.id) !== s) return; // the translator itself closed it
        this.sockets.delete(m.id);
        heard("closed", { text: e.reason, code: e.code });
      };
    })().catch((e: Error) => heard("closed", { text: e.message, code: 0 }));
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
/** Pairs with the code the person typed: gives what to keep for start(), and the server when the code names one. */
export async function pair(work: Omit<Work, "kept" | "login" | "send" | "gadgets" | "keep" | "siblings">, code: string, name: string): Promise<{ secret: unknown; server: string }> {
  const id = `pair:${crypto.randomUUID()}`, nothing = async () => {};
  const mine: Work = { ...work, kept: null, login: async () => ({}), send: nothing, keep: nothing, gadgets: async () => [], siblings: async () => [] };
  const r = new Running(id, mine, true);
  running.set(id, r);
  try {
    const secret = await r.call("pair", [code, name, work.server], PAIR_MS);
    if (secret === null || secret === undefined || JSON.stringify(secret).length > SECRET_MAX) throw new Error("pair() gave nothing to keep, or too much");
    return { secret, server: mine.server };
  } finally {
    r.stop();
  }
}
export const isRunning = (id: string) => running.has(id);
export const stop = (id: string) => running.get(id)?.stop();
/** Asks it something. Throws `Away` when it is not there or takes too long, and its own words when it refuses. */
export const callIt = (id: string, name: "ask" | "speakers", ...args: unknown[]): Promise<any> => running.get(id)?.call(name, args) ?? Promise.reject(new Away());
