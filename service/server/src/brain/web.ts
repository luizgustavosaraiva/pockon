// The web, only to read (docs/brain.md): the open searches and the search accounts, and opening a public page. What comes from here is
// someone else's words: it is marked as such for the model, and nothing learned from it is taken as the owner's.
import { lookup as dns } from "node:dns/promises";
import { type IncomingMessage, request as http } from "node:http";
import { request as https } from "node:https";
import { BlockList, isIP } from "node:net";
import { type Access, ask, json, trim, VoiceError } from "../voice/ask";

export type Found = { title: string; url: string; text: string };

export const SEARCH = {
  brave: { name: "Brave Search", where: "https://api-dashboard.search.brave.com/app/keys" },
  tavily: { name: "Tavily", where: "https://app.tavily.com" },
  exa: { name: "Exa", where: "https://dashboard.exa.ai/api-keys" },
  firecrawl: { name: "Firecrawl", where: "https://www.firecrawl.dev/app/api-keys" },
  custom: { name: "SearXNG" }, // one's own: it asks for no key
} satisfies Record<string, { name: string; where?: string }>;
export type SearchProvider = keyof typeof SEARCH;
export const SEARCH_PROVIDERS = Object.keys(SEARCH) as [SearchProvider, ...SearchProvider[]];

// Where each is. Only the tests change them.
export const BASES = {
  brave: "https://api.search.brave.com/res/v1",
  tavily: "https://api.tavily.com",
  exa: "https://api.exa.ai",
  firecrawl: "https://api.firecrawl.dev/v2",
};

// The open searches: each one's own MCP server, which its maker offers to anyone without a key, with a limit it does not
// publish. In the order they are tried: the first is the fastest and brings the most of each page.
type Open = { id: string; url: string; tool: string; input: (q: string) => object; read: (text: string) => any[] };
export const OPEN: Open[] = [
  {
    id: "parallel", url: "https://search.parallel.ai/mcp", tool: "web_search",
    input: (q) => ({ objective: q, search_queries: [q] }),
    read: (t) => JSON.parse(t).results.map((r: any) => ({ ...r, highlights: r.excerpts })),
  },
  {
    id: "firecrawl", url: "https://mcp.firecrawl.dev/v2/mcp", tool: "firecrawl_search",
    input: (q) => ({ query: q, objective: q, limit: 6 }),
    read: (t) => JSON.parse(t).data.web,
  },
  {
    id: "exa", url: "https://mcp.exa.ai/mcp", tool: "web_search_exa",
    input: (q) => ({ query: q, objective: q, numResults: 6 }),
    // Not JSON: blocks between lines of dashes, each with its Title:, its URL: and then its words.
    read: (t) => t.split(/\n-{3,}\n/).map((b) => ({ url: /^URL: *(\S+)/m.exec(b)?.[1], title: /^Title: *(.+)/m.exec(b)?.[1], content: b.split(/^(?:Highlights|Text|Summary):/m)[1] })),
  },
];
const REST_MS = 10 * 60_000; // one that refused is left alone for a while: insisting only makes its limit last
const resting = new Map<string, number>();
export const wakeOpen = () => resting.clear(); // for the tests

const HOW_MANY = 6;
const short = (s: unknown, max: number) => {
  const t = String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const tidy = (list: any, max: number): Found[] =>
  (Array.isArray(list) ? list : [])
    .filter((r) => /^https?:\/\//.test(r?.url ?? ""))
    .slice(0, HOW_MANY)
    .map((r) => ({ title: short(r.title, 140), url: String(r.url), text: short([r.description ?? r.content, ...(r.extra_snippets ?? r.highlights ?? [])].filter(Boolean).join(" … "), max) }));

/** One call to an open search. What it answers is JSON, or the same JSON as an event. */
async function askOpen(o: Open, q: string, signal: AbortSignal): Promise<Found[]> {
  const init = json({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: o.tool, arguments: o.input(q) } });
  const res = await ask({ provider: o.id, key: null, baseUrl: null }, "search", o.url, { ...init, headers: { ...(init.headers as object), accept: "application/json, text/event-stream" } }, signal, 12);
  const body = await res.text();
  let result: any, list: any;
  try {
    result = JSON.parse(/^data: *(\{.*)$/m.exec(body)?.[1] ?? body).result;
    if (!result.isError) list = o.read(result.content.map((c: any) => c.text ?? "").join(""));
  } catch {
    throw new VoiceError("search", o.id, "odd", "shape");
  }
  // A limit comes as an answer like any other, with an error inside.
  if (result.isError) throw new VoiceError("search", o.id, "busy", short(result.content?.[0]?.text, 80));
  return tidy(list, 1000);
}

/** Without an account: the open searches, one after the other, until one finds something. */
export async function searchOpen(query: string, signal: AbortSignal): Promise<Found[]> {
  const q = query.slice(0, 380);
  const awake = OPEN.filter((o) => (resting.get(o.id) ?? 0) <= Date.now());
  let last: unknown, answered = false;
  for (const o of awake.length ? awake : OPEN) {
    try {
      const list = await askOpen(o, q, signal);
      resting.delete(o.id);
      if (list.length) return list;
      answered = true;
    } catch (e) {
      if (signal.aborted || !(e instanceof VoiceError)) throw e;
      console.warn(`brain: ${e.message}`);
      resting.set(o.id, Date.now() + REST_MS);
      last = e;
    }
  }
  if (!answered) throw last;
  return [];
}

/** The owner's account first, when there is one. If it fails, the open ones answer, and `refused` says why. Not so with
 * their own SearXNG: who keeps one does not want the words of their searches anywhere else. */
export async function find(a: Access | null, query: string, signal: AbortSignal): Promise<{ list: Found[]; refused?: string }> {
  if (!a) return { list: await searchOpen(query, signal) };
  try {
    return { list: await search(a, query, signal) };
  } catch (e) {
    if (signal.aborted || !(e instanceof VoiceError) || a.provider === "custom") throw e;
    console.warn(`brain: ${e.message}`);
    return { list: await searchOpen(query, signal), refused: e.reason };
  }
}

export async function search(a: Access, query: string, signal: AbortSignal): Promise<Found[]> {
  const q = query.slice(0, 380);
  const get = async (url: string, init: RequestInit = {}) => (await (await ask(a, "search", url, init, signal, 15)).json()) as any;
  let list: any[];
  if (a.provider === "brave") list = (await get(`${BASES.brave}/web/search?${new URLSearchParams({ q, count: String(HOW_MANY), extra_snippets: "true" })}`)).web?.results;
  else if (a.provider === "tavily") list = (await get(`${BASES.tavily}/search`, json({ query: q, max_results: HOW_MANY }))).results;
  else if (a.provider === "exa") list = (await get(`${BASES.exa}/search`, json({ query: q, numResults: HOW_MANY, contents: { highlights: true } }))).results;
  else if (a.provider === "firecrawl") list = (await get(`${BASES.firecrawl}/search`, json({ query: q, limit: HOW_MANY }))).data?.web;
  else list = (await get(`${trim(a.baseUrl ?? "")}/search?${new URLSearchParams({ q, format: "json" })}`)).results;
  return tidy(list, 700);
}

/** Refuses a key that does not work, before it is kept. Tavily tells it for free; the others need a search. */
export async function proveSearch(a: Access, signal: AbortSignal) {
  if (a.provider === "tavily") return void (await ask(a, "search", `${BASES.tavily}/usage`, {}, signal, 15));
  await search(a, "weather", signal);
}

// ---------------------------------------------------------------- opening a page

// A page the model was told to open may point inside the house or at the server's own neighbours: only public addresses.
const inside = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const)
  inside.addSubnet(net, bits, "ipv4");
const global6 = new BlockList(); // of IPv6 only 2000::/3 is public, less what carries an IPv4 address or is for examples
global6.addSubnet("2000::", 3, "ipv6");
const not6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) not6.addSubnet(net, bits, "ipv6");

export function isPublic(ip: string): boolean {
  if (isIP(ip) === 4) return !inside.check(ip, "ipv4");
  if (isIP(ip) === 6) return global6.check(ip, "ipv6") && !not6.check(ip, "ipv6");
  return false;
}

// Only the tests change them: their pages are on this computer.
export const page = { allowed: isPublic, resolve: async (host: string) => (await dns(host, { all: true })).map((a) => a.address) };

export class PageError extends Error {}
const BYTES_MAX = 2_000_000;
const HOPS_MAX = 4;

type Asked = { method?: string; headers?: Record<string, string>; body?: string };
const AS_BROWSER = { "user-agent": "Mozilla/5.0 (compatible; Pockon/1.0)", accept: "text/html,text/plain,application/json;q=0.8" };

async function open(url: URL, signal: AbortSignal, { method = "GET", headers = AS_BROWSER, body }: Asked = {}): Promise<IncomingMessage> {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new PageError("Only http and https addresses.");
  if (url.username || url.password) throw new PageError("An address with a login in it is not opened.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const ips = isIP(host) ? [host] : await page.resolve(host).catch(() => []);
  if (!ips.length) throw new PageError("That site was not found.");
  if (!ips.every(page.allowed)) throw new PageError("That address is not on the public internet.");
  // It connects to the address just checked: the name is not looked up again.
  const ip = ips[0]!, family = isIP(ip);
  const lookup = (_: string, o: any, done: any) => (o?.all ? done(null, [{ address: ip, family }]) : done(null, ip, family));
  return new Promise((ok, no) => {
    const r = (url.protocol === "https:" ? https : http)(url, { method, lookup, signal, headers: { ...headers, "accept-encoding": "identity" } } as any, ok);
    r.on("error", () => no(new PageError("That site did not answer.")));
    r.end(body);
  });
}

/** `fetch` for an address that someone else named: only public ones, and no redirect is followed. */
export async function publicFetch(url: URL, init: RequestInit = {}): Promise<Response> {
  const signal = AbortSignal.any([AbortSignal.timeout(15_000), ...(init.signal ? [init.signal] : [])]);
  const res = await open(url, signal, { method: init.method, headers: Object.fromEntries(new Headers(init.headers)), body: init.body == null ? undefined : String(init.body) });
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const part of res) if ((parts.push(part as Buffer), (bytes += (part as Buffer).length) > BYTES_MAX)) throw new PageError("The answer is too big.");
  const headers = Object.entries(res.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)] as [string, string]]));
  return new Response(bytes ? Buffer.concat(parts) : null, { status: res.statusCode, headers });
}

const SKIP = "script,style,noscript,svg,template,iframe,nav,footer,form,button,select";
const BLOCK = "p,div,section,article,br,li,tr,h1,h2,h3,h4,h5,h6,blockquote,pre,dt,dd,main,header,aside";

/** The bytes of a public file. */
export async function download(address: string, signal: AbortSignal, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const limited = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  if (!URL.canParse(address)) throw new PageError("That is not an address.");
  let url = new URL(address);
  for (let hop = 0; hop < HOPS_MAX; hop++) {
    const res = await open(url, limited, { headers: { ...AS_BROWSER, accept: "*/*" } }), status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (status < 200 || status >= 300) throw (res.destroy(), new PageError(`The site answered ${status}.`));
    const parts: Buffer[] = [];
    let bytes = 0;
    try {
      for await (const part of res) if ((parts.push(part as Buffer), (bytes += (part as Buffer).length) > max)) throw (res.destroy(), new PageError(`It is over ${Math.round(max / 1024 ** 2)} MB.`));
    } catch (e) {
      throw e instanceof PageError ? e : new PageError("The file did not come whole.");
    }
    return new Uint8Array(Buffer.concat(parts));
  }
  throw new PageError("The site kept sending to another address.");
}

/** The words of a page, without what is not for reading. */
export async function wordsOf(html: string): Promise<{ title: string; text: string }> {
  let title = "", text = "", skipping = 0;
  await new HTMLRewriter()
    .on(SKIP, { element: (e) => void (skipping++, e.onEndTag(() => void skipping--)) })
    .on("title", { element: (e) => void (skipping++, e.onEndTag(() => void skipping--)), text: (t) => void (title += t.text) })
    .on(BLOCK, { element: () => void (text += "\n") })
    .on("td,th", { element: () => void (text += " | ") })
    .onDocument({ text: (t) => void (skipping || (text += t.text)) })
    .transform(new Response(html))
    .text();
  const clean = (s: string) =>
    s
      .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
      .replace(/&#(\d{1,7});/g, (m, n) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : m))
      .replace(/&amp;/g, "&")
      .replace(/[ \t\r]+/g, " ").replace(/ ?\n[ \n|]*/g, "\n").trim();
  return { title: clean(title).slice(0, 200), text: clean(text) };
}

export async function readPage(address: string, signal: AbortSignal, max = 12_000): Promise<Found> {
  const limited = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new PageError("That is not an address.");
  }
  for (let hop = 0; hop < HOPS_MAX; hop++) {
    const res = await open(url, limited);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      url = new URL(res.headers.location, url); // checked again, as the first
      continue;
    }
    if (status < 200 || status >= 300) throw (res.destroy(), new PageError(`The site answered ${status}.`));
    const type = String(res.headers["content-type"] ?? "text/html");
    if (!/^(text\/|application\/(json|xhtml|xml|rss|atom))/i.test(type)) throw (res.destroy(), new PageError(`It is not a page of text (${type.split(";")[0]}).`));
    const parts: Buffer[] = [];
    let bytes = 0;
    try {
      for await (const part of res) {
        parts.push(part as Buffer);
        if ((bytes += (part as Buffer).length) > BYTES_MAX) break;
      }
    } catch {
      throw new PageError("The page did not come whole.");
    }
    let raw: string;
    try {
      raw = new TextDecoder((/charset=["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8") as Bun.Encoding).decode(Buffer.concat(parts));
    } catch {
      raw = Buffer.concat(parts).toString("utf8"); // a charset nobody knows
    }
    const { title, text } = /html|xml/i.test(type) ? await wordsOf(raw) : { title: "", text: raw };
    return { title, url: url.href, text: text.length > max ? `${text.slice(0, max)}\n[the page goes on]` : text };
  }
  throw new PageError("The site kept sending to another address.");
}

