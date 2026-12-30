import { tr, requestLanguage } from "./i18n";
// The dashboard's Arquivos (docs/computer.md): what is in the person's folder on the agent's computer.
import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "./auth";
import { pathOfLink } from "./brain/deliver";
import { PATH } from "./brain/files";
import { wakeWork } from "./brain/tools";
import { cut } from "./brain/state";
import * as pc from "./computer";
import { db } from "./db";
import { work } from "./db/schema";

export const filesApi = new Hono<{ Variables: { user: Session["user"] | null } }>();
const FILE_MAX = 100 * 1024 ** 2;
const SAY: Record<string, [string, 400 | 404 | 409 | 413 | 503]> = {
  get gone(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.this_file_no_longer_exists"), 404]; },
  get outside(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.invalid_file_name"), 400]; },
  get room(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.out_of_space_delete_something"), 409]; },
  get big(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.the_file_exceeds_100_mb"), 413]; },
  get many(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.too_many_files_delete_some"), 409]; },
  get taken(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.that_name_is_already_taken"), 409]; },
  get silent(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.the_agents_computer_didnt_respond"), 503]; },
  get odd(): [string, 400 | 404 | 409 | 413 | 503] { return [tr("error.files.something_went_wrong_on_the"), 503]; },
};
const words = (error: string) => ({ error });

const TEXT = /\.(txt|md|markdown|json|ya?ml|toml|xml|html?|css|m?[jt]sx?|py|sh|sql|log|ini|srt|vtt)$/i, SHEET = /\.(xlsx|xlsm|csv|tsv)$/i;
const kindOf = (name: string) =>
  /\.(xlsx?|xlsm|ods|csv|tsv)$/i.test(name) ? "sheet" : /\.(pptx?|odp|key)$/i.test(name) ? "slides" : /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name) ? "picture" : TEXT.test(name) || /\.(docx?|odt|pdf|rtf)$/i.test(name) ? "text" : "other";
const idOf = (path: string) => Buffer.from(path).toString("base64url");
const pathOf = (id: string) => {
  const p = PATH.safeParse(Buffer.from(id, "base64url").toString());
  if (!p.success) throw new pc.ComputerError("gone");
  return p.data;
};
const item = (f: pc.Kept) => {
  const at = f.path.lastIndexOf("/");
  return { id: idOf(f.path), name: f.path.slice(at + 1), folder: f.path.slice(0, Math.max(0, at)), kind: kindOf(f.path), size: f.size, at: new Date(f.at).toISOString(), by: f.by, from: f.from };
};

filesApi.use(async (c, next) => {
  if (!c.get("user")) return c.json(words(tr("error.app.sign_in_to_continue")), 401);
  if (!pc.hasComputer()) return c.json({ error: tr("error.files.this_server_doesnt_have_an"), code: "NO_COMPUTER" }, 404);
  await next();
});
filesApi.onError((e, c) => {
  if (!(e instanceof pc.ComputerError)) throw e;
  const [error, status] = SAY[e.why] ?? SAY.odd!;
  return c.json(words(error), status);
});

filesApi.get("/", async (c) => {
  const { files, folders, used, limit, trash } = await pc.list(c.get("user")!.id);
  return c.json({ files: files.map(item).sort((a, b) => (a.at < b.at ? 1 : -1)), folders: folders.sort((a, b) => a.localeCompare(b, requestLanguage())), used, limit, trash });
});
filesApi.put("/", async (c) => {
  const path = PATH.safeParse(c.req.query("path"));
  if (!path.success) return c.json(words(SAY.outside![0]), 400);
  if (Number(c.req.header("content-length") ?? 0) > FILE_MAX) return c.json(words(SAY.big![0]), 413);
  await pc.write(c.get("user")!.id, path.data, await c.req.arrayBuffer(), { by: "person" });
  return c.json({ id: idOf(path.data) });
});
filesApi.post("/folder", async (c) => {
  const b = z.object({ path: PATH }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json(words(tr("error.files.invalid_folder_name")), 400);
  await pc.folder(c.get("user")!.id, b.data.path);
  return c.json({ ok: true });
});
filesApi.get("/trash", async (c) => c.json({ files: (await pc.trash(c.get("user")!.id)).map((f) => ({ id: f.id, name: f.path, size: f.size, at: new Date(f.gone).toISOString() })) }));
filesApi.post("/restore/:version", async (c) => c.json({ id: idOf(await pc.restore(c.get("user")!.id, Number(c.req.param("version")) || 0, { by: "person" })) }));

// A sheet is opened on the agent's computer and not here: what someone made to break a reader breaks nothing of ours.
const ROWS = `import sys,json,csv,datetime
p=sys.argv[1]
def w(v):
    if v is None: return ""
    if isinstance(v,float): return str(int(v)) if v==int(v) else f"{v:.2f}"
    if isinstance(v,(datetime.datetime,datetime.date)): return v.strftime("%d/%m/%Y")
    return str(v)[:80]
if p.lower().endswith((".csv",".tsv")):
    t=open(p,encoding="utf-8-sig",errors="replace",newline="").read(200000)
    try: d=csv.Sniffer().sniff(t[:4000],",;\\t|").delimiter
    except Exception: d=","
    r=[[w(v) for v in x[:12]] for _,x in zip(range(31),csv.reader(t.splitlines(),delimiter=d))]
else:
    import openpyxl
    s=openpyxl.load_workbook(p,read_only=True,data_only=True).worksheets[0]
    r=[[w(v) for v in x] for x in s.iter_rows(max_row=31,max_col=12,values_only=True)]
r=[x for x in r if any(x)]
n=max((len(x) for x in r),default=0)
while n and not any(len(x)>=n and x[n-1] for x in r): n-=1
print(json.dumps([(x+[""]*n)[:n] for x in r]))`;
const quoted = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
async function rowsOf(user: string, path: string): Promise<string[][] | null> {
  try {
    const r = await pc.run(user, { command: `python3 -c ${quoted(ROWS)} ${quoted(`./${path}`)}`, seconds: 10, by: "agent" }, AbortSignal.timeout(12_000));
    const rows = z.array(z.array(z.string())).safeParse(JSON.parse(r.out.trim().split("\n").at(-1) ?? ""));
    return rows.success && rows.data.length && rows.data[0]!.length ? rows.data : null;
  } catch {
    return null; // it has no preview, and can be downloaded
  }
}

// The short link of the gadget's card. Of another account, or made up, it is the same answer.
filesApi.get("/link/:code", async (c) => {
  const path = await pathOfLink(c.get("user")!.id, c.req.param("code"));
  if (!path) return c.json(words(tr("error.files.this_link_doesnt_exist_or")), 404);
  return c.json({ id: idOf(path) });
});
filesApi.get("/:id", async (c) => {
  const user = c.get("user")!.id, path = pathOf(c.req.param("id"));
  const f = (await pc.list(user)).files.find((x) => x.path === path);
  if (!f) throw new pc.ComputerError("gone");
  const versions = (await pc.versions(user, path)).filter((v) => v.kept).map((v) => ({ id: v.id, at: new Date(v.at).toISOString(), by: v.by, from: v.from, size: v.size }));
  const rows = SHEET.test(path) && f.size < 20 * 1024 ** 2 ? await rowsOf(user, path) : null;
  const text = TEXT.test(path) ? (await (await pc.read(user, path, { max: 64 * 1024 })).text()).replace(/\0/g, "") : null;
  return c.json({ ...item(f), text, rows, versions });
});
// Always a download, whatever is in it: a page the agent saved must not run as the dashboard.
filesApi.get("/:id/content", async (c) => {
  const path = pathOf(c.req.param("id")), res = await pc.read(c.get("user")!.id, path, { version: Number(c.req.query("version")) || undefined });
  const type = kindOf(path) === "picture" ? (/\.svg$/i.test(path) ? "image/svg+xml" : Bun.file(path).type) : "application/octet-stream";
  return new Response(res.body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.split("/").at(-1)!).replace(/['()*]/g, (x) => `%${x.charCodeAt(0).toString(16)}`)}`,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
filesApi.delete("/:id", async (c) => {
  if (!(await pc.erase(c.get("user")!.id, [pathOf(c.req.param("id"))], { by: "person" })).length) throw new pc.ComputerError("gone");
  return c.json({ ok: true });
});
/** Something to do with a file, asked in words: a work like any other. */
filesApi.post("/:id/ask", async (c) => {
  const path = pathOf(c.req.param("id")), b = z.object({ text: z.string().trim().min(1).max(1000) }).safeParse(await c.req.json().catch(() => null));
  if (!b.success) return c.json(words(tr("error.files.describe_the_change_in_up")), 400);
  await db.insert(work).values({ userId: c.get("user")!.id, title: cut(b.data.text, 50), request: tr("error.files.in_file", { value: path, other: b.data.text }) });
  wakeWork();
  return c.json({ ok: true });
});
