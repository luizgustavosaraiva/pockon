// The agent's computer (docs/computer.md): runs commands and keeps files, for the service only. It holds no secret but
// the key it is called with, it is on a network without internet, and each account is a user of its own in it, who
// cannot read the others. Nothing here decides what may run: the service did, before calling.
import { Database } from "bun:sqlite";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import type { Seen } from "./hand";

const DATA = process.env.DATA_DIR ?? "/data";
const KEY = process.env.COMPUTER_KEY ?? (process.env.COMPUTER_KEY_FILE ? readFileSync(process.env.COMPUTER_KEY_FILE, "utf8").trim() : "");
if (KEY.length < 24) throw new Error("COMPUTER_KEY is not set, or is shorter than 24 characters.");
const LIMIT = Number(process.env.ACCOUNT_MB ?? 1024) * 1024 ** 2; // what one account may keep
const FILE_MAX = 100 * 1024 ** 2;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // how long an older version, or a deleted file, can come back
const RUN_MAX = Number(process.env.RUN_MB ?? 700) * 1024 ** 2; // the memory of one program
const RESERVED = 512 * 1024 ** 2; // Node keeps this much of addresses for its code and does not use it, but the limit counts it
const OUT_MAX = 48_000; // letters of what a command said
const FIRST_UID = 20_001;

mkdirSync(`${DATA}/home`, { recursive: true });
mkdirSync(`${DATA}/keep`, { recursive: true });
chmodSync(DATA, 0o711), chmodSync(`${DATA}/home`, 0o711), chmodSync(`${DATA}/keep`, 0o700);

const people = new Database(`${DATA}/keep/accounts.sqlite`);
people.run("pragma journal_mode = wal");
people.run("create table if not exists account (uid integer primary key, id text not null unique)");

type Row = { path: string; sig: string; sha: string | null; size: number; at: number; by: string; from: string | null };
type By = { by: "agent" | "person"; from: string | null };
class Refused extends Error {}

/** One account's user, folder and history. One thing at a time in each. */
class Account {
  home: string;
  keep: string;
  db: Database;
  busy = 0;
  private last: Promise<unknown> = Promise.resolve();
  constructor(readonly uid: number) {
    this.home = `${DATA}/home/${uid}`;
    this.keep = `${DATA}/keep/${uid}`;
    mkdirSync(`${this.keep}/blobs`, { recursive: true });
    if (!existsSync(this.home)) mkdirSync(this.home), chownSync(this.home, uid, uid), chmodSync(this.home, 0o700);
    this.db = new Database(`${this.keep}/history.sqlite`);
    this.db.run("pragma journal_mode = wal");
    this.db.run('create table if not exists now (path text primary key, sig text not null, sha text, size integer not null, at integer not null, "by" text not null, "from" text)');
    this.db.run('create table if not exists version (id integer primary key autoincrement, path text not null, sha text, size integer not null, at integer not null, "by" text not null, "from" text, gone integer)');
    this.db.run("create index if not exists version_path on version (path, id)");
  }
  turn<T>(run: () => Promise<T>): Promise<T> {
    this.busy++;
    const mine = this.last.then(run, run).finally(() => void this.busy--);
    this.last = mine.catch(() => {});
    return mine;
  }

  /** What starts a program as this user: no way back to root, and limits of its own. */
  as(limits: string[] = []) {
    const id = String(this.uid);
    return ["setpriv", "--reuid", id, "--regid", id, "--clear-groups", "--no-new-privs", "--bounding-set=-all", "--inh-caps=-all", ...(limits.length ? ["prlimit", ...limits] : []), "--"];
  }
  env(more: Record<string, string> = {}) {
    return { HOME: this.home, PATH: `${this.home}/.local/bin:/usr/local/bin:/usr/bin:/bin`, LANG: "C.UTF-8", USER: "pockon", TERM: "dumb", TMPDIR: "/tmp", MPLBACKEND: "Agg", PYTHONDONTWRITEBYTECODE: "1", PIP_USER: "1", PIP_BREAK_SYSTEM_PACKAGES: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1", npm_config_prefix: `${this.home}/.local`, npm_config_update_notifier: "false", ...more };
  }

  hand(request: object, body?: ReadableStream<Uint8Array> | Uint8Array | null) {
    const p = Bun.spawn([...this.as(), "bun", `${import.meta.dir}/hand.ts`], { cwd: "/", env: this.env(), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    void (async () => {
      p.stdin.write(`${JSON.stringify(request)}\n`);
      if (body instanceof Uint8Array) p.stdin.write(body);
      else if (body) for await (const piece of body) p.stdin.write(piece), await p.stdin.flush();
      await p.stdin.end();
    })().catch(() => p.kill());
    return p;
  }
  async ask<T>(request: object, body?: ReadableStream<Uint8Array> | Uint8Array | null): Promise<T> {
    const p = this.hand(request, body);
    const [said, why, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    if (code) throw new Refused(why.trim() || "ODD");
    return JSON.parse(said) as T;
  }

  /** The bytes of these files, one after the other, as `hand.ts` sends them. */
  async read(paths: string[], each: (path: string, size: number, whole: number, bytes: AsyncGenerator<Uint8Array>) => Promise<void>, max?: number) {
    const p = this.hand({ do: "read", paths, max }), reader = p.stdout.getReader();
    let got = new Uint8Array();
    const more = async () => {
      const { done, value } = await reader.read();
      if (done) throw new Refused("ODD");
      got = got.length ? Buffer.concat([got, value]) : value;
    };
    for (const path of paths) {
      while (got.indexOf(10) < 0) await more();
      const at = got.indexOf(10), [size, whole] = new TextDecoder().decode(got.subarray(0, at)).split(" ").map(Number) as [number, number];
      got = got.subarray(at + 1);
      let left = Math.max(0, size);
      await each(path, size, whole, (async function* () {
        while (left > 0) {
          if (!got.length) await more();
          const piece = got.subarray(0, left);
          (got = got.subarray(piece.length)), (left -= piece.length);
          yield piece;
        }
      })());
    }
    await p.exited;
  }

  /** Looks at the folder and keeps what changed since the last time. */
  async look(who: By): Promise<{ files: Row[]; folders: string[]; changed: string[]; gone: string[] }> {
    const { files, folders } = await this.ask<{ files: Seen[]; folders: string[] }>({ do: "list" });
    const before = new Map((this.db.query("select * from now").all() as Row[]).map((r) => [r.path, r]));
    const now = Date.now(), changed: string[] = [], fresh = files.filter((f) => before.get(f.path)?.sig !== f.sig);
    const put = (f: Seen, sha: string | null) => {
      const old = before.get(f.path);
      if (old && sha && old.sha === sha) return void this.db.query("update now set sig = ? where path = ?").run(f.sig, f.path);
      changed.push(f.path);
      this.db.query('insert or replace into now (path, sig, sha, size, at, "by", "from") values (?, ?, ?, ?, ?, ?, ?)').run(f.path, f.sig, sha, f.size, now, who.by, who.from);
      this.db.query('insert into version (path, sha, size, at, "by", "from") values (?, ?, ?, ?, ?, ?)').run(f.path, sha, f.size, now, who.by, who.from);
    };
    const small = new Map(fresh.filter((f) => f.size <= FILE_MAX).map((f) => [f.path, f]));
    if (small.size)
      await this.read([...small.keys()], async (path, size, _whole, bytes) => {
        const hash = createHash("sha256"), tmp = `${this.keep}/${randomUUID()}`, file = Bun.file(tmp).writer();
        for await (const b of bytes) hash.update(b), file.write(b), await file.flush();
        await file.end();
        const sha = hash.digest("hex");
        if (size < 0 || existsSync(`${this.keep}/blobs/${sha}`)) rmSync(tmp);
        else renameSync(tmp, `${this.keep}/blobs/${sha}`);
        put(small.get(path)!, size < 0 ? null : sha);
      }, FILE_MAX);
    for (const f of fresh) if (!small.has(f.path)) put(f, null); // too big to keep older ones of
    const there = new Set(files.map((f) => f.path)), gone = [...before.keys()].filter((p) => !there.has(p));
    for (const p of gone) {
      this.db.query("delete from now where path = ?").run(p);
      this.db.query("update version set gone = ? where id = (select max(id) from version where path = ?)").run(now, p);
    }
    this.sweep(now);
    return { files: this.db.query("select * from now order by path").all() as Row[], folders, changed, gone };
  }
  private sweep(now: number) {
    this.db.query("delete from version where (gone is not null and gone < ?1) or (gone is null and at < ?1 and id not in (select max(id) from version group by path))").run(now - KEEP_MS);
    // What is kept to come back has a size too: past it, the oldest goes first.
    const old = this.db.query("select id, sha, size from version where sha is not null order by (gone is null and id in (select max(id) from version group by path)) desc, id desc").all() as { id: number; sha: string; size: number }[];
    const counted = new Set<string>();
    let room = 2 * LIMIT;
    for (const v of old) {
      if (counted.has(v.sha)) continue;
      if ((room -= v.size) >= 0) counted.add(v.sha);
      else this.db.query("delete from version where sha = ?").run(v.sha);
    }
    const used = new Set((this.db.query("select distinct sha from version where sha is not null").all() as { sha: string }[]).map((r) => r.sha));
    for (const b of readdirSync(`${this.keep}/blobs`)) if (!used.has(b)) rmSync(`${this.keep}/blobs/${b}`);
  }

  // With `choom`, when memory ends it is the command that goes, and not this program.
  async run(o: { command: string; seconds: number; proxy?: string } & By, signal: AbortSignal) {
    const before = await this.look(o); // what is there now can come back, whatever the command does
    const proxy = o.proxy ? { https_proxy: o.proxy, HTTPS_PROXY: o.proxy, http_proxy: o.proxy, HTTP_PROXY: o.proxy } : {};
    const limits = ["--nproc=200", "--nofile=1024", `--fsize=${2 * FILE_MAX}`, "--core=0", `--data=${RUN_MAX + RESERVED}`];
    const p = Bun.spawn([...this.as(limits), "choom", "-n", "1000", "--", "bash", "--noprofile", "--norc", "-c", `exec 2>&1\n${o.command}`], { cwd: this.home, env: this.env(proxy), stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    let why: "" | "time" | "room" | "stopped" = "";
    const stop = (w: typeof why) => ((why ||= w), this.killAll());
    const clock = setTimeout(() => stop("time"), o.seconds * 1000), left = () => void stop("stopped");
    signal.addEventListener("abort", left);
    if (signal.aborted) left();
    const room = setInterval(async () => {
      const du = Bun.spawn([...this.as(), "du", "-sb", this.home], { stdout: "pipe", stderr: "ignore" });
      if (Number((await new Response(du.stdout).text()).split("\t")[0]) > LIMIT) stop("room");
    }, 2000);
    // The first part and the last of what it says: what matters is at one of the ends.
    let head = "", tail = "", cut = false;
    const said = (async () => {
      const words = new TextDecoder();
      for await (const b of p.stdout) {
        const t = words.decode(b, { stream: true }), fits = OUT_MAX / 2 - head.length;
        head += t.slice(0, Math.max(0, fits));
        tail += t.slice(Math.max(0, fits));
        if (tail.length > OUT_MAX) (cut = true), (tail = tail.slice(-OUT_MAX / 2));
      }
    })();
    const code = await p.exited;
    clearTimeout(clock), clearInterval(room), signal.removeEventListener("abort", left);
    await this.killAll(); // nothing stays running behind
    await Promise.race([said, Bun.sleep(2000)]);
    if (tail.length > OUT_MAX / 2) (cut = true), (tail = tail.slice(-OUT_MAX / 2));
    const after = await this.look(o);
    return { code, why, out: cut ? `${head}\n[…]\n${tail}` : head + tail, changed: after.changed, gone: after.gone, files: before.files.length };
  }
  private async killAll() {
    // Everything of this user, however it hid; and what it left in the folders that all share.
    await Bun.spawn([...this.as(), "bash", "-c", "kill -9 -1"], { stdout: "ignore", stderr: "ignore" }).exited;
    await Bun.spawn([...this.as(), "find", "/tmp", "/var/tmp", "/dev/shm", "-mindepth", "1", "-user", String(this.uid), "-delete"], { stdout: "ignore", stderr: "ignore" }).exited;
  }
}

const open = new Map<string, Account>();
function accountOf(id: string) {
  let a = open.get(id);
  if (!a) {
    const n = (people.query("select max(uid) as uid from account").get() as { uid: number | null }).uid;
    people.query("insert or ignore into account (uid, id) values (?, ?)").run(n ? n + 1 : FIRST_UID, id);
    open.set(id, (a = new Account((people.query("select uid from account where id = ?").get(id) as { uid: number }).uid)));
  }
  return a;
}

const whoOf = (o: { by?: string | null; from?: string | null }): By => ({ by: o.by === "person" ? "person" : "agent", from: o.from?.slice(0, 100) || null });
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function answer(req: Request, url: URL, a: Account): Promise<Response> {
  const what = `${req.method} ${url.pathname}`, path = url.searchParams.get("path") ?? "";
  if (what === "GET /files") {
    // While a command runs, what was there before it: whoever looks does not wait for it to end.
    const busy = a.busy > 0;
    const { files, folders } = busy
      ? { files: a.db.query("select * from now order by path").all() as Row[], folders: (await a.ask<{ folders: string[] }>({ do: "list" })).folders }
      : await a.turn(() => a.look({ by: "agent", from: null }));
    const trash = (a.db.query("select count(*) as n from version where gone is not null").get() as { n: number }).n;
    return Response.json({ files: files.map(({ sig: _, sha: __, ...f }) => f), folders, used: files.reduce((n, f) => n + f.size, 0), limit: LIMIT, trash });
  }
  if (what === "GET /file") {
    const version = Number(url.searchParams.get("version"));
    if (version) {
      const v = a.db.query("select sha from version where id = ? and path = ?").get(version, path) as { sha: string | null } | null;
      return v?.sha ? new Response(Bun.file(`${a.keep}/blobs/${v.sha}`)) : Response.json({ error: "GONE" }, { status: 404 });
    }
    const max = Number(url.searchParams.get("max")) || undefined;
    // Through what was kept, so that a program writing on it now does not break what is being read.
    let res: Response | undefined;
    await a.read([path], async (_p, size, whole, bytes) => {
      const parts: Uint8Array[] = [];
      for await (const b of bytes) parts.push(Uint8Array.from(b));
      if (size >= 0) res = new Response(Buffer.concat(parts), { headers: { "x-size": String(whole) } });
    }, Math.min(max ?? FILE_MAX, FILE_MAX));
    return res ?? Response.json({ error: "GONE" }, { status: 404 });
  }
  if (what === "PUT /file") {
    const used = (a.db.query("select coalesce(sum(size), 0) as n from now").get() as { n: number }).n;
    if (used >= LIMIT) throw new Refused("ROOM");
    await a.look({ by: "agent", from: null }); // the version of before
    await a.ask({ do: "write", path, max: Math.min(FILE_MAX, LIMIT - used) }, req.body as ReadableStream<Uint8Array> | null);
    const after = await a.look(whoOf({ by: url.searchParams.get("by"), from: url.searchParams.get("from") }));
    return Response.json({ changed: after.changed });
  }
  if (what === "GET /versions") return Response.json({ versions: a.db.query('select id, size, at, "by", "from", gone, sha is not null as kept from version where path = ? order by id desc limit 50').all(path) });
  if (what === "GET /trash") return Response.json({ files: a.db.query('select id, path, size, gone from version where gone is not null and sha is not null order by gone desc limit 200').all() });

  const o = (await req.json().catch(() => ({}))) as any, who = whoOf(o);
  if (what === "POST /count") return Response.json(await a.ask({ do: "count", paths: o.paths }));
  if (what === "POST /run") return Response.json(await a.run({ command: String(o.command), seconds: Math.min(600, Math.max(1, Number(o.seconds) || 60)), proxy: o.proxy, ...who }, req.signal));
  if (what === "POST /folder") return await a.ask({ do: "folder", path: o.path }), Response.json({});
  if (what === "POST /delete") {
    await a.look(who);
    await a.ask({ do: "delete", paths: o.paths });
    return Response.json({ gone: (await a.look(who)).gone });
  }
  if (what === "POST /move") {
    await a.look(who);
    await a.ask({ do: "move", path: o.path, to: o.to });
    // Its history goes with it.
    for (const t of ["now", "version"]) a.db.query(`update ${t} set path = ?2 || substr(path, length(?1) + 1) where path = ?1 or substr(path, 1, length(?1) + 1) = ?1 || '/'`).run(o.path, o.to);
    return await a.look(who), Response.json({});
  }
  if (what === "POST /restore") {
    const v = a.db.query("select * from version where id = ?").get(Number(o.version)) as { path: string; sha: string | null } | null;
    if (!v?.sha) return Response.json({ error: "GONE" }, { status: 404 });
    await a.look(who);
    await a.ask({ do: "write", path: v.path, max: FILE_MAX }, Bun.file(`${a.keep}/blobs/${v.sha}`).stream());
    a.db.query("update version set gone = null where path = ?").run(v.path);
    await a.look(who);
    return Response.json({ path: v.path });
  }
  if (what === "DELETE /account") {
    // The person's account is gone: so is all of it.
    a.db.close();
    rmSync(a.home, { recursive: true, force: true });
    rmSync(a.keep, { recursive: true, force: true });
    for (const [id, x] of open) if (x === a) open.delete(id), people.query("delete from account where id = ?").run(id);
    return Response.json({});
  }
  return Response.json({ error: "WHAT" }, { status: 404 });
}

Bun.serve({
  port: Number(process.env.PORT ?? 4000),
  maxRequestBodySize: FILE_MAX + 1024,
  async fetch(req, server) {
    const url = new URL(req.url), id = req.headers.get("x-account") ?? "";
    if (url.pathname === "/health") return Response.json({ ok: true });
    if (!same(req.headers.get("authorization") ?? "", `Bearer ${KEY}`)) return Response.json({ error: "KEY" }, { status: 401 });
    if (!/^[\w-]{1,64}$/.test(id)) return Response.json({ error: "ACCOUNT" }, { status: 400 });
    server.timeout(req, 0); // a command takes the time it takes
    const a = accountOf(id);
    try {
      if (req.method !== "GET") return await a.turn(() => answer(req, url, a));
      // The end of a command takes with it everything of its user, and this may be caught in it.
      return await answer(req, url, a).catch(() => answer(req, url, a));
    } catch (e) {
      if (e instanceof Refused) return Response.json({ error: e.message }, { status: 409 });
      console.warn(`computer: ${(e as Error).message}`);
      return Response.json({ error: "ODD" }, { status: 500 });
    }
  },
});
console.log("computer: ready");
