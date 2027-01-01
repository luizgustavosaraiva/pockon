import { tr, number, dateTime, useI18n } from "@/lib/i18n";
// Arquivos: what the agent made, downloaded or was given, in folders, with the older versions of each.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Download, File, FileSpreadsheet, FileText, Folder, FolderPlus, Image, type LucideIcon, Pencil, Presentation, Search, Trash2, Undo2, Upload } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Empty, Page } from "@/components/page";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { send } from "@/lib/brain";
import * as q from "@/lib/queries";

const KINDS = {
  sheet: { get name() { return tr("files.spreadsheet"); }, icon: FileSpreadsheet },
  text: { get name() { return tr("files.text"); }, icon: FileText },
  slides: { get name() { return tr("files.presentation"); }, icon: Presentation },
  picture: { get name() { return tr("files.image"); }, icon: Image },
  other: { get name() { return tr("files.file"); }, icon: File },
} satisfies Record<string, { name: string; icon: LucideIcon }>;

export type Item = { id: string; name: string; folder: string; kind: keyof typeof KINDS; size: number; at: string; by: "agent" | "person"; from: string | null };
export type Files = { folders: string[]; files: Item[]; used: number; limit: number; trash: number };
export type FileFull = Item & { text: string | null; rows: string[][] | null; versions: { id: number; at: string; by: "agent" | "person"; from: string | null; size: number }[] };

const when = (iso: string) => dateTime(new Date(iso), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const size = (n: number) => (n < 1024 ** 2 ? tr("text.kb", { value: Math.max(1, Math.round(n / 1024)) }) : n < 1024 ** 3 ? tr("text.mb", { value: Math.round(n / 1024 ** 2) }) : tr("text.gb", { value: number(n / 1024 ** 3, { maximumFractionDigits: 1 }) }));
const who = (f: { by: "agent" | "person"; from?: string | null }) => (f.by === "person" ? tr("files.you") : (f.from ?? "Pockon"));

const FILE_MAX = 100 * 1024 ** 2;

/** Does one thing with the files, says what went wrong, and brings the screens up to date. */
function useFiles() {
  const client = useQueryClient();
  return async <T,>(path: string, init: RequestInit, done?: string): Promise<T | null> => {
    try {
      const got = await api<T>(`/api/files${path}`, init);
      if (done) toast.success(done);
      return got;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    } finally {
      void client.invalidateQueries({ queryKey: ["files"] });
    }
  };
}

export function FilesPage() {
  useI18n();
  const { data, error } = useQuery(q.files);
  const act = useFiles();
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState("");
  const [params] = useSearchParams();
  const [find, setFind] = useState("");
  const folder = params.get("pasta") ?? "";
  const words = find.trim().toLowerCase();
  const files = data?.files.filter((f) => (words ? f.name.toLowerCase().includes(words) : f.folder === folder)) ?? [];
  const folders = words ? [] : (data?.folders ?? []).filter((f) => f.slice(0, Math.max(0, f.lastIndexOf("/"))) === folder);
  const upload = async (list: globalThis.File[]) => {
    for (const f of list) {
      const path = folder ? `${folder}/${f.name}` : f.name;
      if (f.size > FILE_MAX) toast.error(tr("files.exceeds_100_mb", { value: f.name }));
      else {
        const old = data?.files.some((x) => x.folder === folder && x.name === f.name);
        setSending(f.name);
        await act(`?path=${encodeURIComponent(path)}`, { method: "PUT", body: f }, old ? tr("files.uploaded_the_previous_version_was", { value: f.name }) : tr("files.uploaded", { value: f.name }));
      }
    }
    setSending("");
  };
  return (
    <Page
      title={tr("files.files")}
      text={tr("files.files_your_agent_created_downloaded")}
      action={
        data && (
          <span className="flex flex-wrap gap-2">
            <Ask
              title={tr("files.new_folder")}
              label={tr("files.folder_name")}
              max={80}
              go={tr("files.create")}
              onGo={async (name) => !!(await act("/folder", send("POST", { path: folder ? `${folder}/${name}` : name })))}
              trigger={
                <Button variant="secondary">
                  <FolderPlus /> {tr("files.new_folder")}
                </Button>
              }
            />
            <Button disabled={!!sending} onClick={() => picker.current?.click()}>
              <Upload /> {sending ? tr("files.uploading") : tr("files.upload_file")}
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              aria-label={tr("files.choose_files_to_upload")}
              onChange={(e) => {
                const list = [...(e.target.files ?? [])];
                e.target.value = "";
                void upload(list);
              }}
            />
          </span>
        )
      }
    >
      {error && <Empty icon={Folder} title={tr("files.couldnt_open_files")} text={error.message} />}
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="relative min-w-0 flex-1 basis-64">
              <Search className="pointer-events-none absolute z-10 top-1/2 left-3 size-4 -translate-y-1/2 text-silver" aria-hidden />
              <Input aria-label={tr("files.search_files")} placeholder={tr("files.search")} className="bg-card pl-9" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
            <div className="grid w-full gap-1.5 text-sm text-silver sm:w-56">
              <span>
                {tr("files.usage", { used: size(data.used), limit: size(data.limit) })}
              </span>
              <span className="block h-1.5 bg-raised" aria-hidden>
                <span className="block h-full bg-yellow" style={{ width: `${Math.max(1, (100 * data.used) / data.limit)}%` }} />
              </span>
            </div>
          </div>
          {folder && !words && (
            <p className="mt-5 flex items-center gap-2 text-sm">
              <Link to="/arquivos" className="text-silver hover:text-paper">
                {tr("shell.files")}
              </Link>
              <ChevronRight className="size-4 text-dim" aria-hidden />
              <span className="font-semibold">{folder}</span>
            </p>
          )}
          {!!folders.length && (
            <ul className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {folders.map((name) => (
                <li key={name}>
                  <Link to={`/arquivos?pasta=${encodeURIComponent(name)}`} className="notch-sm flex items-center gap-3 bg-card px-4 py-3 hover:bg-accent">
                    <Folder className="size-5 shrink-0 text-yellow" aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-semibold">{name.split("/").at(-1)}</span>
                    <span className="text-sm text-silver">{data.files.filter((f) => f.folder === name || f.folder.startsWith(`${name}/`)).length}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {files.length ? (
            <ul className="mt-4 grid gap-2">
              {files.map((f) => {
                const { icon: Icon } = KINDS[f.kind];
                return (
                  <li key={f.id}>
                    <Link to={`/arquivos/${f.id}`} className="notch-sm flex items-center gap-4 bg-card px-4 py-3 hover:bg-accent">
                      <Icon className="size-5 shrink-0 text-silver" aria-hidden />
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="truncate font-semibold">{f.name}</span>
                        <span className="truncate text-sm text-silver">
                          {who(f)} · {when(f.at)}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm text-silver">{size(f.size)}</span>
                      <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            !folders.length && <Empty icon={Folder} title={words ? tr("files.no_files_with_that_name") : tr("files.nothing_here_yet")} text={tr("files.press_and_hold_the_gadget")} />
          )}
          {!!data.trash && !folder && (
            <Trash count={data.trash} />
          )}
        </>
      )}
    </Page>
  );
}

/** /a/<code>, as a gadget shows it: the file's own page, for its owner. */
export function FileLinkPage() {
  useI18n();
  const { data, error } = useQuery(q.fileLink(useParams().code!));
  if (data) return <Navigate to={`/arquivos/${data.id}`} replace />;
  return (
    <Page title={tr("shell.files")}>
      {error && (
        <div className="grid justify-items-start gap-4">
          <p className="text-orange">{error.message}</p>
          <Button asChild variant="secondary">
            <Link to="/arquivos">{tr("files.view_my_files")}</Link>
          </Button>
        </div>
      )}
    </Page>
  );
}

export function FilePage() {
  useI18n();
  const id = useParams().id!;
  const { data: f, error } = useQuery(q.file(id));
  const act = useFiles();
  const go = useNavigate();
  const up = f?.folder ? `/arquivos?pasta=${encodeURIComponent(f.folder)}` : "/arquivos";
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to={up}>
          <ArrowLeft /> {f?.folder || tr("shell.files")}
        </Link>
      </Button>
      {error && <p className="mt-4 text-orange">{error.message}</p>}
      {f && (
        <>
          <h1 className="mt-3 text-2xl font-semibold break-words">{f.name}</h1>
          <p className="mt-1 text-sm text-silver">
            {KINDS[f.kind].name} · {size(f.size)} · {who(f)}, {when(f.at)}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild>
              <a href={`/api/files/${id}/content`} download={f.name}>
                <Download /> {tr("files.download")}
              </a>
            </Button>
            <Ask
              title={tr("files.request_a_change")}
              text={tr("files.your_agent_works_in_the")}
              label={tr("files.what_to_change")}
              long
              max={1000}
              go={tr("files.request")}
              onGo={async (text) => !!(await act(`/${id}/ask`, send("POST", { text }), tr("files.request_sent_follow_progress_in")))}
              trigger={
                <Button variant="secondary">
                  <Pencil /> {tr("files.request_a_change")}
                </Button>
              }
            />
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="text-silver">
                  <Trash2 /> {tr("ai.delete")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("files.delete_confirm", { name: f.name })}</AlertDialogTitle>
                  <AlertDialogDescription>{tr("files.this_stays_in_the_trash")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={async () => (await act(`/${id}`, send("DELETE"), tr("files.moved_to_trash"))) && go(up)}>{tr("ai.delete")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          <div className="mt-6 grid items-start gap-4 lg:grid-cols-[1fr_17rem]">
            <section className="notch min-w-0 bg-card p-5" aria-label={tr("files.preview")}>
              {f.rows && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {f.rows[0]!.map((c, i) => (
                        <TableHead key={i}>{c}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {f.rows.slice(1).map((r, n) => (
                      <TableRow key={n}>
                        {r.map((c, i) => (
                          <TableCell key={i}>{c}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {!!f.text && <p className="whitespace-pre-wrap break-words">{f.text}</p>}
              {f.kind === "picture" && <img src={`/api/files/${id}/content`} alt={f.name} className="max-h-[70vh] max-w-full" />}
              {!f.rows && !f.text && f.kind !== "picture" && <p className="text-sm text-silver">{f.text === "" ? tr("files.the_file_is_empty") : tr("files.no_preview_for_this_file")}</p>}
            </section>
            <section className="notch bg-card p-5" aria-label={tr("files.versions")}>
              <h2 className="font-semibold">{tr("files.versions")}</h2>
              <ol className="mt-3 grid gap-3">
                {f.versions.map((v, i) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="grid gap-0.5">
                      <span>{i ? when(v.at) : tr("files.current")}</span>
                      <span className="text-silver">{who(v)}</span>
                    </span>
                    {!!i && (
                      <Button size="sm" variant="secondary" onClick={() => void act(`/restore/${v.id}`, send("POST"), tr("files.previous_version_restored"))}>
                        {tr("files.restore_this_version")}
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </>
      )}
    </main>
  );
}

/** One thing to write, in a dialog that closes when it worked. */
function Ask({ title, text, label, long, max, go, onGo, trigger }: { title: string; text?: string; label: string; long?: boolean; max: number; go: string; onGo: (words: string) => Promise<boolean>; trigger: ReactNode }) {
  useI18n();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const Field = long ? Textarea : Input;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent aria-describedby={text ? undefined : ""}>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            if (await onGo(words.trim())) setOpen(false), setWords("");
            setBusy(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {text && <DialogDescription>{text}</DialogDescription>}
          </DialogHeader>
          <Field aria-label={label} placeholder={label} maxLength={max} value={words} onChange={(e: { target: { value: string } }) => setWords(e.target.value)} autoFocus />
          <DialogFooter>
            <Button disabled={busy || !words.trim()}>{go}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Trash({ count }: { count: number }) {
  useI18n();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ ...q.trash, enabled: open });
  const act = useFiles();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="mt-4 -ml-3 text-silver">
          <Trash2 /> {tr("files.trash")}{count})
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("files.trash_2")}</DialogTitle>
          <DialogDescription>{tr("files.files_stay_here_for_30")}</DialogDescription>
        </DialogHeader>
        <ul className="grid max-h-[60vh] gap-3 overflow-y-auto">
          {data?.files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3">
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate font-semibold">{f.name}</span>
                <span className="text-sm text-silver">
                  {size(f.size)} {tr("files.deleted")} {when(f.at)}
                </span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => void act(`/restore/${f.id}`, send("POST"), tr("files.restored_to_files"))}>
                <Undo2 /> {tr("files.restore")}
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
