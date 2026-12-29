// The door of the agent's computer (docs/computer.md). The computer has no internet: this small program is on its
// network and on the service's. It passes the service's requests in, and lets a command out only to the sites the
// person approved for it, by a pass that ends with the command.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { BlockList, connect, createServer, isIPv4, type Socket } from "node:net";

const KEY = process.env.COMPUTER_KEY ?? (process.env.COMPUTER_KEY_FILE ? readFileSync(process.env.COMPUTER_KEY_FILE, "utf8").trim() : "");
if (KEY.length < 24) throw new Error("COMPUTER_KEY is not set, or is shorter than 24 characters.");
const INSIDE = process.env.COMPUTER_URL ?? "http://computer:4000";
const PROXY_PORT = Number(process.env.PROXY_PORT ?? 3128);
const PROXY_NAME = process.env.PROXY_NAME ?? "door"; // how the computer calls this one

// Whatever is not on the open internet: this machine, its networks, and the addresses clouds answer their secrets on.
const closed = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) closed.addSubnet(net, bits, "ipv4");
export const isOpen = (ip: string) => isIPv4(ip) && !closed.check(ip, "ipv4"); // only IPv4 goes out: one list to get right

const passes = new Map<string, { sites: string[]; sockets: Set<Socket> }>();
export const allowed = (host: string, sites: string[]) => sites.some((s) => host === s || host.endsWith(`.${s}`));

const refuse = (s: Socket, code: string, why: string) => s.end(`HTTP/1.1 ${code}\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${why}\n`);
createServer((from) => {
  let got = Buffer.alloc(0);
  from.on("error", () => from.destroy());
  from.setTimeout(120_000, () => from.destroy());
  const read = async (b: Buffer) => {
    got = Buffer.concat([got, b]);
    const end = got.indexOf("\r\n\r\n");
    if (end < 0) return void (got.length > 16_384 && from.destroy());
    from.off("data", read), from.pause();
    const [first, ...lines] = got.subarray(0, end).toString("latin1").split("\r\n"), rest = got.subarray(end + 4);
    const [how, where = ""] = first!.split(" "), basic = lines.find((l) => /^proxy-authorization: basic /i.test(l))?.split(" ")[2] ?? "";
    const pass = passes.get(Buffer.from(basic, "base64").toString().split(":")[1] ?? "");
    if (!pass) return refuse(from, "407 Proxy Authentication Required", "This command has no internet.");
    const m = /^([a-z0-9.-]+):443$/i.exec(where);
    if (how !== "CONNECT" || !m) return refuse(from, "403 Forbidden", "Only https addresses are open.");
    const host = m[1]!.toLowerCase();
    if (!allowed(host, pass.sites)) return refuse(from, "403 Forbidden", `The person did not approve ${host} for this command.`);
    const ip = await lookup(host, { family: 4 }).then((a) => a.address, () => "");
    if (!isOpen(ip)) return refuse(from, "502 Bad Gateway", `${host} was not found on the internet.`);
    const to = connect(443, ip, () => {
      from.write("HTTP/1.1 200 OK\r\n\r\n");
      if (rest.length) to.write(rest);
      from.pipe(to), to.pipe(from), from.resume();
    });
    for (const s of [from, to]) pass.sockets.add(s), s.on("close", () => pass.sockets.delete(s));
    to.on("error", () => from.destroy()), to.on("close", () => from.destroy()), from.on("close", () => to.destroy());
  };
  from.on("data", read);
}).listen(PROXY_PORT);

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const SITE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

Bun.serve({
  port: Number(process.env.PORT ?? 4000),
  maxRequestBodySize: 101 * 1024 ** 2,
  async fetch(req, server) {
    const url = new URL(req.url), to = `${INSIDE}${url.pathname}${url.search}`;
    if (url.pathname === "/health") return fetch(to, { signal: AbortSignal.timeout(3000) }).catch(() => Response.json({ ok: false }, { status: 503 }));
    if (!same(req.headers.get("authorization") ?? "", `Bearer ${KEY}`)) return Response.json({ error: "KEY" }, { status: 401 });
    server.timeout(req, 0);
    const headers = { authorization: `Bearer ${KEY}`, "x-account": req.headers.get("x-account") ?? "" };
    const on = (init: RequestInit) => fetch(to, { ...init, method: req.method, headers, signal: req.signal, timeout: false } as RequestInit);
    try {
      if (url.pathname !== "/run") return await on({ body: req.body });
      const { sites = [], proxy: _, ...o } = (await req.json()) as { sites?: string[]; proxy?: string };
      if (!sites.length) return await on({ body: JSON.stringify(o) });
      if (!sites.every((s) => SITE.test(s))) return Response.json({ error: "SITES" }, { status: 400 });
      const token = randomBytes(24).toString("hex"), pass = { sites, sockets: new Set<Socket>() };
      passes.set(token, pass);
      try {
        const res = await on({ body: JSON.stringify({ ...o, proxy: `http://pockon:${token}@${PROXY_NAME}:${PROXY_PORT}` }) });
        return new Response(await res.arrayBuffer(), res);
      } finally {
        passes.delete(token);
        for (const s of pass.sockets) s.destroy();
      }
    } catch (e) {
      if (!req.signal.aborted) console.warn(`door: ${(e as Error).message}`);
      return Response.json({ error: "SILENT" }, { status: 503 });
    }
  },
});
console.log("door: ready");
