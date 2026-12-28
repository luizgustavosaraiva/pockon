// The hand that touches an account's folder (docs/computer.md). It always runs as that account's own user, never as
// root: a link that a program left pointing outside leads only to what that user may read. One request on the standard
// input, as JSON; the answer on the standard output.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export type Seen = { path: string; size: number; sig: string; at: number };
const home = realpathSync(process.env.HOME!);
const FILES_MAX = 5000;
// What programs keep for themselves is neither shown nor kept in versions.
const own = (name: string) => name.startsWith(".") || name === "node_modules" || name === "__pycache__";

/** A path inside the folder, and never through a link that leaves it. */
function inside(path: string) {
  const full = resolve(home, path);
  if (full !== home && !full.startsWith(home + sep)) throw new Error("OUTSIDE");
  let at = full;
  for (;;) {
    try {
      const real = realpathSync(at);
      if (real !== home && !real.startsWith(home + sep)) throw new Error("OUTSIDE");
      return full;
    } catch (e) {
      if ((e as Error).message === "OUTSIDE" || at === home) throw new Error("OUTSIDE");
      at = dirname(at); // not there yet: its folder counts
    }
  }
}

function walk(dir: string, files: Seen[], folders: string[], all = false) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!all && own(e.name)) continue;
    const full = join(dir, e.name), path = relative(home, full);
    if (e.isDirectory()) folders.push(path), walk(full, files, folders, all);
    else if (e.isFile()) {
      const s = lstatSync(full, { bigint: true });
      files.push({ path, size: Number(s.size), sig: `${s.ino}.${s.size}.${s.mtimeNs}.${s.ctimeNs}`, at: Number(s.mtimeMs) });
    }
    if (files.length > FILES_MAX) throw new Error("MANY");
  }
}
const out = (o: unknown) => process.stdout.write(JSON.stringify(o));

const [head, rest] = await (async () => {
  // The first line is the request; what follows it, when writing, is the file.
  const reader = Bun.stdin.stream().getReader();
  let got = new Uint8Array();
  for (;;) {
    const at = got.indexOf(10);
    if (at >= 0) return [JSON.parse(new TextDecoder().decode(got.subarray(0, at))), { first: got.subarray(at + 1), reader }] as const;
    const { done, value } = await reader.read();
    if (done) throw new Error("no request");
    got = Buffer.concat([got, value]);
  }
})();

try {
  if (head.do === "list") {
    const files: Seen[] = [], folders: string[] = [];
    walk(home, files, folders);
    out({ files, folders });
  } else if (head.do === "count") {
    // How many files each of these would take with it: the number a card shows before anything is deleted.
    const found = new Map<string, number>();
    const asked = (head.paths as string[]).flatMap((p) => (/[*?[{]/.test(p) ? [...new Bun.Glob(p.replace(/^~\//, "")).scanSync({ cwd: home, onlyFiles: false })] : [p.replace(/^~(\/|$)/, "./")]));
    for (const p of asked) {
      try {
        const full = inside(p), s = lstatSync(full), files: Seen[] = [];
        if (s.isDirectory()) walk(full, files, [], true);
        else files.push({ path: relative(home, full), size: s.size, sig: "", at: 0 });
        for (const f of files) found.set(f.path, f.size);
      } catch (e) {
        if ((e as Error).message === "OUTSIDE" || (e as Error).message === "MANY") throw e;
      }
    }
    out({ files: found.size, bytes: [...found.values()].reduce((a, b) => a + b, 0) });
  } else if (head.do === "read") {
    // Each file: a line with its size, or -1 when it cannot be read, and its bytes.
    for (const p of head.paths as string[]) {
      let fd = -1;
      try {
        fd = openSync(inside(p), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const s = fstatSync(fd);
        if (!s.isFile()) throw new Error("not a file");
        const size = Math.min(s.size, head.max ?? Infinity);
        await Bun.write(Bun.stdout, `${size} ${s.size}\n`);
        const buf = Buffer.alloc(1 << 20);
        for (let left = size; left > 0; ) {
          const n = readSync(fd, buf, 0, Math.min(buf.length, left), null);
          if (!n) buf.fill(0); // it shrank while it was read: the length promised is kept
          const k = n || Math.min(buf.length, left);
          await Bun.write(Bun.stdout, buf.subarray(0, k));
          left -= k;
        }
      } catch {
        if (fd < 0) await Bun.write(Bun.stdout, "-1 0\n");
      } finally {
        if (fd >= 0) closeSync(fd);
      }
    }
  } else if (head.do === "write") {
    const full = inside(head.path);
    if (full === home) throw new Error("OUTSIDE");
    mkdirSync(dirname(full), { recursive: true });
    const tmp = join(dirname(full), `.pockon-${process.pid}`), fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    let size = 0;
    try {
      const put = (b: Uint8Array) => {
        if ((size += b.length) > head.max) throw new Error("BIG");
        for (let at = 0; at < b.length; ) at += writeSync(fd, b, at);
      };
      put(rest.first);
      for (;;) {
        const { done, value } = await rest.reader.read();
        if (done) break;
        put(value);
      }
      closeSync(fd);
      renameSync(tmp, full); // whole, or not at all
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
    out({ size });
  } else if (head.do === "folder") {
    mkdirSync(inside(head.path), { recursive: true });
    out({});
  } else if (head.do === "move") {
    const from = inside(head.path), to = inside(head.to);
    if (from === home || to === home || lstatSync(to, { throwIfNoEntry: false })) throw new Error("TAKEN");
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
    out({});
  } else if (head.do === "delete") {
    for (const p of head.paths as string[]) {
      const full = inside(p);
      if (full === home) throw new Error("OUTSIDE");
      rmSync(full, { recursive: true, force: true });
    }
    out({});
  } else throw new Error("what?");
} catch (e) {
  const m = (e as Error).message, code = (e as NodeJS.ErrnoException).code;
  process.stderr.write(["OUTSIDE", "MANY", "BIG", "TAKEN"].includes(m) ? m : (code ?? "ODD"));
  process.exit(3);
}
