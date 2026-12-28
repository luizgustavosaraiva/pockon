// Arquivos: what the agent made, downloaded or was given, in folders, with the older versions of each.
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Download, File, FileSpreadsheet, FileText, Folder, FolderPlus, Image, type LucideIcon, Pencil, Presentation, Search, Smartphone, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Empty, Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as q from "@/lib/queries";

const KINDS = {
  sheet: { name: "Planilha", icon: FileSpreadsheet },
  text: { name: "Texto", icon: FileText },
  slides: { name: "Apresentação", icon: Presentation },
  picture: { name: "Imagem", icon: Image },
  other: { name: "Arquivo", icon: File },
} satisfies Record<string, { name: string; icon: LucideIcon }>;

export type Item = { id: string; name: string; folder: string; kind: keyof typeof KINDS; size: number; at: string; by: "agent" | "person"; from: string | null };
export type Files = { folders: string[]; files: Item[]; used: number; limit: number; trash: number };
export type FileFull = Item & { text: string | null; rows: string[][] | null; versions: { id: number; at: string; by: "agent" | "person"; size: number }[] };

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const size = (n: number) => (n < 1024 ** 2 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${Math.round(n / 1024 ** 2)} MB` : `${(n / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`);
const who = (f: { by: "agent" | "person"; from?: string | null }) => (f.by === "person" ? "Você" : (f.from ?? "Pockon"));

export function FilesPage() {
  const { data } = useQuery(q.files);
  const [params] = useSearchParams();
  const [find, setFind] = useState("");
  const folder = params.get("pasta") ?? "";
  const words = find.trim().toLowerCase();
  const files = data?.files.filter((f) => (words ? f.name.toLowerCase().includes(words) : f.folder === folder)) ?? [];
  const folders = folder || words ? [] : (data?.folders ?? []);
  return (
    <Page
      title="ARQUIVOS"
      text="O que o seu agente criou, baixou ou recebeu de você. Peça por voz ou aqui: ele lê, muda e envia."
      action={
        <span className="flex flex-wrap gap-2">
          <Button variant="secondary">
            <FolderPlus /> Nova pasta
          </Button>
          <Button>
            <Upload /> Enviar arquivo
          </Button>
        </span>
      }
    >
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="relative min-w-0 flex-1 basis-64">
              <Search className="pointer-events-none absolute z-10 top-1/2 left-3 size-4 -translate-y-1/2 text-silver" aria-hidden />
              <Input aria-label="Buscar nos arquivos" placeholder="Buscar" className="bg-card pl-9" value={find} onChange={(e) => setFind(e.target.value)} />
            </div>
            <div className="grid w-full gap-1.5 text-sm text-silver sm:w-56">
              <span>
                {size(data.used)} de {size(data.limit)}
              </span>
              <span className="block h-1.5 bg-raised" aria-hidden>
                <span className="block h-full bg-yellow" style={{ width: `${Math.max(1, (100 * data.used) / data.limit)}%` }} />
              </span>
            </div>
          </div>
          {folder && !words && (
            <p className="mt-5 flex items-center gap-2 text-sm">
              <Link to="/arquivos" className="text-silver hover:text-paper">
                Arquivos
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
                    <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
                    <span className="text-sm text-silver">{data.files.filter((f) => f.folder === name).length}</span>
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
            !folders.length && <Empty icon={Folder} title={words ? "Nada com esse nome" : "Nada aqui ainda"} text="Segure a tela do gadget e peça, por exemplo: faça uma planilha com os meus gastos do mês." />
          )}
          {!!data.trash && !folder && (
            <Button variant="ghost" className="mt-4 -ml-3 text-silver">
              <Trash2 /> Lixeira ({data.trash})
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

export function FilePage() {
  const { data: f, error } = useQuery(q.file(useParams().id!));
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to={f?.folder ? `/arquivos?pasta=${encodeURIComponent(f.folder)}` : "/arquivos"}>
          <ArrowLeft /> {f?.folder || "Arquivos"}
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
            <Button>
              <Download /> Baixar
            </Button>
            <Button variant="secondary">
              <Pencil /> Pedir uma mudança
            </Button>
            <Button variant="secondary">
              <Smartphone /> Mostrar no gadget
            </Button>
            <Button variant="ghost" className="text-silver">
              <Trash2 /> Apagar
            </Button>
          </div>
          <div className="mt-6 grid items-start gap-4 lg:grid-cols-[1fr_17rem]">
            <section className="notch min-w-0 bg-card p-5" aria-label="Prévia">
              {f.rows && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {f.rows[0]!.map((c) => (
                        <TableHead key={c}>{c}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {f.rows.slice(1).map((r) => (
                      <TableRow key={r.join()}>
                        {r.map((c, i) => (
                          <TableCell key={f.rows![0]![i]}>{c}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {f.text && <p className="whitespace-pre-line">{f.text}</p>}
              {!f.rows && !f.text && <p className="text-sm text-silver">Este tipo de arquivo não tem prévia. Baixe para abrir.</p>}
            </section>
            <section className="notch bg-card p-5" aria-label="Versões">
              <h2 className="font-semibold">Versões</h2>
              <ol className="mt-3 grid gap-3">
                {f.versions.map((v, i) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="grid gap-0.5">
                      <span>{i ? when(v.at) : "Atual"}</span>
                      <span className="text-silver">{who(v)}</span>
                    </span>
                    {!!i && (
                      <Button size="sm" variant="secondary">
                        Voltar a esta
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
