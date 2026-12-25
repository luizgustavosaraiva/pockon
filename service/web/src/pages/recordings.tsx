// Gravações: the minutes of what was recorded on a gadget, and whether its sound is kept.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Copy, Mic, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Empty, Page } from "@/components/page";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

const KEEP = { ask: "Perguntar a cada gravação", never: "Ficar só com o texto", always: "Guardar sempre" };
type Keep = keyof typeof KEEP;
type Head = {
  id: string;
  title: string;
  at: string;
  seconds: number;
  gadget: string;
  state: "live" | "writing" | "ready" | "failed";
  why: string | null;
  audio: "asked" | "kept" | "gone";
};
export type Recordings = { keep: Keep; recordings: Head[] };
export type Recording = Head & {
  audioEnds: string | null;
  summary: string;
  decisions: string[];
  tasks: { who: string | null; what: string }[];
  words: { at: number; text: string }[];
};

const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const long = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function State({ r }: { r: Head }) {
  if (r.state === "live") return <span className="text-red">Gravando</span>;
  if (r.state === "writing") return <span className="text-silver">Fazendo a ata…</span>;
  if (r.state === "failed") return <span className="text-orange">A ata não saiu</span>;
  if (r.audio === "asked") return <span className="text-yellow">Guardar o áudio?</span>;
  return <span className="text-silver">{r.audio === "kept" ? "Texto e áudio" : "Só o texto"}</span>;
}

export function RecordingsPage() {
  const client = useQueryClient();
  const { data } = useQuery(q.recordings);
  const { queryKey } = q.recordings;
  const keep = useMutation({
    mutationFn: (v: Keep) => api("/api/recordings/keep", send("PUT", { keep: v })),
    onMutate: (v) => client.setQueryData(queryKey, (s) => s && { ...s, keep: v }),
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return (
    <Page title="GRAVAÇÕES" text="As conversas que você gravou em um gadget, com o resumo, as decisões e as tarefas de cada uma.">
      {data && (
        <>
          <div className="notch flex flex-wrap items-center justify-between gap-3 bg-card p-5">
            <div className="min-w-0">
              <h2 id="keep" className="font-semibold">
                O áudio, depois da ata
              </h2>
              <p className="mt-1 text-sm text-silver">Sem resposta em 7 dias, ele é apagado. O texto sempre fica.</p>
            </div>
            <Select value={data.keep} onValueChange={(v) => keep.mutate(v as Keep)}>
              <SelectTrigger aria-labelledby="keep" className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(KEEP).map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!data.recordings.length ? (
            <Empty icon={Mic} title="Nenhuma gravação ainda" text="No gadget, abra o app Gravar e toque em Começar. A ata aparece aqui quando a gravação termina." />
          ) : (
            <ul className="mt-4 grid gap-2">
              {data.recordings.map((r) => (
                <li key={r.id}>
                  <Link to={`/gravacoes/${r.id}`} className="notch-sm flex items-center gap-3 bg-card px-4 py-3 hover:bg-accent">
                    <span className="grid min-w-0 flex-1 gap-1">
                      <span className="truncate font-semibold">{r.title}</span>
                      <span className="text-sm text-silver">
                        {when(r.at)} · {long(r.seconds)} · {r.gadget}
                      </span>
                      <span className="text-sm sm:hidden">
                        <State r={r} />
                      </span>
                    </span>
                    <span className="hidden text-sm sm:block">
                      <State r={r} />
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}

const asText = (r: Recording) =>
  [
    r.title,
    `${when(r.at)}, ${long(r.seconds)}`,
    r.summary,
    r.decisions.length && `Decisões\n${r.decisions.map((d) => `- ${d}`).join("\n")}`,
    r.tasks.length && `Tarefas\n${r.tasks.map((t) => `- ${t.who ? `${t.who}: ` : ""}${t.what}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");

export function RecordingPage() {
  const id = useParams().id!;
  const client = useQueryClient();
  const navigate = useNavigate();
  const { data: r, error } = useQuery(q.recording(id));
  const refresh = () => client.invalidateQueries({ queryKey: ["recordings"] });
  const failed = (e: Error) => void toast.error(e.message);
  const audio = useMutation({ mutationFn: (keep: boolean) => api(`/api/recordings/${id}/audio`, send("PUT", { keep })), onError: failed, onSettled: refresh });
  const again = useMutation({ mutationFn: () => api(`/api/recordings/${id}/minutes`, send("POST")), onError: failed, onSettled: refresh });
  const erase = useMutation({
    mutationFn: () => api(`/api/recordings/${id}`, send("DELETE")),
    onSuccess: () => navigate("/gravacoes"),
    onError: failed,
    onSettled: refresh,
  });
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to="/gravacoes">
          <ArrowLeft /> Gravações
        </Link>
      </Button>
      {error && <p className="mt-4 text-orange">{error.message}</p>}
      {r && (
        <>
          <h1 className="mt-3 text-2xl font-semibold">{r.title}</h1>
          <p className="mt-1 text-sm text-silver">
            {when(r.at)} · {long(r.seconds)} · {r.gadget}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {r.state === "ready" && (
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(asText(r)).then(() => toast.success("Ata copiada."), failed)}>
                <Copy /> Copiar a ata
              </Button>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost">
                  <Trash2 /> Apagar
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Apagar esta gravação?</AlertDialogTitle>
                  <AlertDialogDescription>A ata, a transcrição e o áudio saem daqui de vez.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction onClick={() => erase.mutate()}>Apagar</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          {r.state === "failed" && (
            <section className="notch mt-5 flex flex-wrap items-center justify-between gap-3 bg-card p-5">
              <p className="text-sm text-orange">{r.why}</p>
              <Button disabled={again.isPending} onClick={() => again.mutate()}>
                Tentar de novo
              </Button>
            </section>
          )}
          {r.state === "writing" && <p className="notch mt-5 bg-card p-5 text-silver">Fazendo a ata…</p>}
          {r.state === "ready" && (
            <>
              {r.audio === "asked" && (
                <section className="notch mt-5 flex flex-wrap items-center justify-between gap-3 bg-card p-5">
                  <div>
                    <h2 className="font-semibold">Guardar o áudio?</h2>
                    <p className="mt-1 text-sm text-silver">O texto já está guardado. {r.audioEnds && `Sem resposta, o áudio é apagado em ${new Date(r.audioEnds).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}.`}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" disabled={audio.isPending} onClick={() => audio.mutate(false)}>
                      Só o texto
                    </Button>
                    <Button disabled={audio.isPending} onClick={() => audio.mutate(true)}>
                      Guardar
                    </Button>
                  </div>
                </section>
              )}
              <Part title="Resumo">
                <p>{r.summary}</p>
              </Part>
              {r.decisions.length > 0 && (
                <Part title="Decisões">
                  <ul className="grid list-disc gap-1.5 pl-5 marker:text-yellow">
                    {r.decisions.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </Part>
              )}
              {r.tasks.length > 0 && (
                <Part title="Tarefas">
                  <ul className="grid list-disc gap-1.5 pl-5 marker:text-yellow">
                    {r.tasks.map((t) => (
                      <li key={`${t.who} ${t.what}`}>
                        {t.who && <b className="font-semibold">{t.who}: </b>}
                        {t.what}
                      </li>
                    ))}
                  </ul>
                </Part>
              )}
              <Part title="Transcrição">
                {r.audio !== "gone" && (
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <audio controls preload="none" src={`/api/recordings/${id}/audio`} className="h-10 min-w-0 flex-1" />
                    {r.audio === "kept" && (
                      <Button variant="ghost" disabled={audio.isPending} onClick={() => audio.mutate(false)}>
                        Apagar o áudio
                      </Button>
                    )}
                  </div>
                )}
                <ol className="grid gap-2 text-sm">
                  {r.words.map((w) => (
                    <li key={w.at} className="grid grid-cols-[3rem_1fr] gap-2">
                      <span className="text-dim">{clock(w.at)}</span>
                      <span>{w.text}</span>
                    </li>
                  ))}
                </ol>
              </Part>
            </>
          )}
        </>
      )}
    </main>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="notch mt-3 bg-card p-5">
      <h2 className="mb-2 font-semibold text-yellow">{title}</h2>
      {children}
    </section>
  );
}
