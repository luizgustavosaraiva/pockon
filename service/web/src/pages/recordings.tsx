import { tr, date, dateTime, useI18n } from "@/lib/i18n";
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

const KEEP = { get ask() { return tr("recordings.ask_after_each_recording"); }, get never() { return tr("recordings.keep_text_only"); }, get always() { return tr("recordings.always_keep"); } };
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
const when = (iso: string) => dateTime(new Date(iso), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const long = (s: number) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function State({ r }: { r: Head }) {
  useI18n();
  if (r.state === "live") return <span className="text-red">{tr("recordings.recording")}</span>;
  if (r.state === "writing") return <span className="text-silver">{tr("recordings.preparing_minutes")}</span>;
  if (r.state === "failed") return <span className="text-orange">{tr("recordings.couldnt_prepare_minutes")}</span>;
  if (r.audio === "asked") return <span className="text-yellow">{tr("recordings.keep_audio")}</span>;
  return <span className="text-silver">{r.audio === "kept" ? tr("recordings.text_and_audio") : tr("recordings.text_only")}</span>;
}

export function RecordingsPage() {
  useI18n();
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
    <Page title={tr("recordings.recordings")} text={tr("recordings.conversations_recorded_on_a_gadget")}>
      {data && (
        <>
          <div className="notch flex flex-wrap items-center justify-between gap-3 bg-card p-5">
            <div className="min-w-0">
              <h2 id="keep" className="font-semibold">
                {tr("recordings.audio_after_minutes_are_ready")}
              </h2>
              <p className="mt-1 text-sm text-silver">{tr("recordings.if_you_dont_answer_within")}</p>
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
            <Empty icon={Mic} title={tr("recordings.no_recordings_yet")} text={tr("recordings.open_recorder_on_the_gadget")} />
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
    r.decisions.length && tr("recordings.decisions", { value: r.decisions.map((d) => `- ${d}`).join("\n") }),
    r.tasks.length && tr("recordings.tasks", { value: r.tasks.map((t) => `- ${t.who ? `${t.who}${tr("text.colon")}` : ""}${t.what}`).join("\n") }),
  ]
    .filter(Boolean)
    .join("\n\n");

export function RecordingPage() {
  useI18n();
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
          <ArrowLeft /> {tr("shell.recordings")}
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
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(asText(r)).then(() => toast.success(tr("recordings.minutes_copied")), failed)}>
                <Copy /> {tr("recordings.copy_minutes")}
              </Button>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost">
                  <Trash2 /> {tr("ai.delete")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("recordings.delete_this_recording")}</AlertDialogTitle>
                  <AlertDialogDescription>{tr("recordings.this_permanently_removes_the_minutes")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("plans.back")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => erase.mutate()}>{tr("ai.delete")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          {r.state === "failed" && (
            <section className="notch mt-5 flex flex-wrap items-center justify-between gap-3 bg-card p-5">
              <p className="text-sm text-orange">{r.why}</p>
              <Button disabled={again.isPending} onClick={() => again.mutate()}>
                {tr("failed.try_again")}
              </Button>
            </section>
          )}
          {r.state === "writing" && <p className="notch mt-5 bg-card p-5 text-silver">{tr("recordings.preparing_minutes")}</p>}
          {r.state === "ready" && (
            <>
              {r.audio === "asked" && (
                <section className="notch mt-5 flex flex-wrap items-center justify-between gap-3 bg-card p-5">
                  <div>
                    <h2 className="font-semibold">{tr("recordings.keep_audio")}</h2>
                    <p className="mt-1 text-sm text-silver">{tr("recordings.the_text_is_already_saved")} {r.audioEnds && tr("recordings.without_a_response_the_audio", { value: date(new Date(r.audioEnds), { day: "numeric", month: "long" }) })}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" disabled={audio.isPending} onClick={() => audio.mutate(false)}>
                      {tr("recordings.text_only")}
                    </Button>
                    <Button disabled={audio.isPending} onClick={() => audio.mutate(true)}>
                      {tr("recordings.keep")}
                    </Button>
                  </div>
                </section>
              )}
              <Part title={tr("recordings.summary")}>
                <p>{r.summary}</p>
              </Part>
              {r.decisions.length > 0 && (
                <Part title={tr("recordings.decisions_2")}>
                  <ul className="grid list-disc gap-1.5 pl-5 marker:text-yellow">
                    {r.decisions.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                </Part>
              )}
              {r.tasks.length > 0 && (
                <Part title={tr("recordings.tasks_2")}>
                  <ul className="grid list-disc gap-1.5 pl-5 marker:text-yellow">
                    {r.tasks.map((t) => (
                      <li key={`${t.who} ${t.what}`}>
                        {t.who && <b className="font-semibold">{t.who}{tr("text.colon")}</b>}
                        {t.what}
                      </li>
                    ))}
                  </ul>
                </Part>
              )}
              <Part title={tr("recordings.transcript")}>
                {r.audio !== "gone" && (
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <audio controls preload="none" src={`/api/recordings/${id}/audio`} className="h-10 min-w-0 flex-1" />
                    {r.audio === "kept" && (
                      <Button variant="ghost" disabled={audio.isPending} onClick={() => audio.mutate(false)}>
                        {tr("recordings.delete_audio")}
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
  useI18n();
  return (
    <section className="notch mt-3 bg-card p-5">
      <h2 className="mb-2 font-semibold text-yellow">{title}</h2>
      {children}
    </section>
  );
}
