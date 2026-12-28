// The way to the agent's computer (docs/computer.md): another container, reached through its door. Without
// COMPUTER_URL there is none, and nothing of it is offered.
import { env } from "./env";

type Body = NonNullable<RequestInit["body"]>;
export type By = { by: "agent" | "person"; from?: string | null };
export type Kept = { path: string; size: number; at: number; by: "agent" | "person"; from: string | null };
export type Ran = { code: number | null; why: "" | "time" | "room" | "stopped"; out: string; changed: string[]; gone: string[]; files: number };
export type Version = { id: number; size: number; at: number; by: "agent" | "person"; from: string | null; gone: number | null; kept: number };

/** `why`: gone, outside, room (its space is full), big, many, taken, silent (it does not answer), odd. */
export class ComputerError extends Error {
  constructor(readonly why: string) {
    super(`computer: ${why}`);
  }
}
export const hasComputer = () => !!env.computerUrl;

let seen: { at: number; is: Promise<"ok" | "key" | "silent"> } | null = null;
/** For /api/health, looked at once in 30 seconds: `key` is a door that answers but has another key. Null: there is none. */
export function computerStatus() {
  if (!env.computerUrl) return null;
  if (!seen || Date.now() - seen.at > 30_000)
    seen = {
      at: Date.now(),
      is: (async () => {
        const at = (path: string) => fetch(`${env.computerUrl}${path}`, { headers: { authorization: `Bearer ${env.computerKey}` }, signal: AbortSignal.timeout(1500) });
        const [up, key] = await Promise.all([at("/health"), at("/")]); // the second has no account: past the key, it is refused
        return key.status === 401 ? "key" : up.ok ? "ok" : "silent";
      })().catch(() => "silent" as const),
    };
  return seen.is;
}

async function call(userId: string, method: string, path: string, { query, json, body, signal, seconds = 60 }: { query?: Record<string, string | undefined>; json?: unknown; body?: Body; signal?: AbortSignal; seconds?: number } = {}): Promise<Response> {
  if (!env.computerUrl) throw new ComputerError("silent");
  const q = new URLSearchParams(Object.entries(query ?? {}).filter((x): x is [string, string] => x[1] !== undefined));
  let res: Response;
  try {
    res = await fetch(`${env.computerUrl}${path}${q.size ? `?${q}` : ""}`, {
      method,
      headers: { authorization: `Bearer ${env.computerKey}`, "x-account": userId },
      body: json === undefined ? body : JSON.stringify(json),
      signal: AbortSignal.any([AbortSignal.timeout(seconds * 1000), ...(signal ? [signal] : [])]),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ComputerError("silent");
  }
  if (res.ok) return res;
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  throw new ComputerError((error ?? "odd").toLowerCase());
}
const json = async <T>(r: Promise<Response>) => (await (await r).json()) as T;

export const list = (user: string, signal?: AbortSignal) => json<{ files: Kept[]; folders: string[]; used: number; limit: number; trash: number }>(call(user, "GET", "/files", { signal }));
export const read = (user: string, path: string, o: { max?: number; version?: number; signal?: AbortSignal } = {}) => call(user, "GET", "/file", { query: { path, max: o.max?.toString(), version: o.version?.toString() }, signal: o.signal });
export const write = (user: string, path: string, body: Body, who: By, signal?: AbortSignal) => call(user, "PUT", "/file", { query: { path, by: who.by, from: who.from ?? undefined }, body, signal, seconds: 120 });
export const versions = async (user: string, path: string) => (await json<{ versions: Version[] }>(call(user, "GET", "/versions", { query: { path } }))).versions;
export const trash = async (user: string) => (await json<{ files: { id: number; path: string; size: number; gone: number }[] }>(call(user, "GET", "/trash"))).files;
export const countOf = (user: string, paths: string[], signal?: AbortSignal) => json<{ files: number; bytes: number }>(call(user, "POST", "/count", { json: { paths }, signal }));
export const erase = async (user: string, paths: string[], who: By, signal?: AbortSignal) => (await json<{ gone: string[] }>(call(user, "POST", "/delete", { json: { paths, ...who }, signal }))).gone;
export const folder = (user: string, path: string) => call(user, "POST", "/folder", { json: { path } });
export const restore = async (user: string, version: number, who: By) => (await json<{ path: string }>(call(user, "POST", "/restore", { json: { version, ...who } }))).path;
export const run = (user: string, o: { command: string; seconds: number; sites?: string[] } & By, signal?: AbortSignal) => json<Ran>(call(user, "POST", "/run", { json: o, signal, seconds: o.seconds + 60 }));
