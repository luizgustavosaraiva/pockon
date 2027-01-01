import { number, tr, useI18n } from "@/lib/i18n";
// Who writes down what the person says, and who reads the answers aloud (docs/voice.md): two things apart, one of each, each with
// its own key. Hearing is needed, and comes ready: a small model on this server. The voice is optional. Who does each is picked in
// a list, since there may be dozens.
import { AudioLines, Check, Download, KeyRound, Plus, Server, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type Account, type Chosen, KeyForm, ModelPicker, send, type State, Text, VoicePicker } from "@/components/ai-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export type Talker = "hear" | "speak";
const WORDS: Record<Talker, { title: string; text: string; dialog: string; about: string }> = {
  hear: {
    get title() { return tr("ai.transcription"); },
    get text() { return tr("ai.turns_what_you_say_into"); },
    get dialog() { return tr("ai.who_transcribes_your_speech"); },
    get about() { return tr("ai.you_can_change_it_whenever"); },
  },
  speak: {
    get title() { return tr("ai.voice"); },
    get text() { return tr("ai.reads_the_answers_aloud"); },
    get dialog() { return tr("ai.who_reads_the_answers"); },
    get about() { return tr("ai.only_to_hear_the_answers"); },
  },
};
const ENGINES = {
  tinyasr: { get name() { return tr("ai.light_tinyasr"); }, get text() { return tr("ai.comes_installed_fast_may_miss"); } },
  parakeet: { get name() { return tr("ai.precise_parakeet"); }, get text() { return tr("ai.errs_less_and_takes_longer"); } },
};
type Engine = keyof typeof ENGINES;
const isEngine = (id: string): id is Engine => id in ENGINES;
const NOBODY = "nobody";
const mega = (bytes: number) => number(Math.round(bytes / 1e6));

/** `hear`: in some languages the word changes with what is needed. */
export function Need({ optional, hear }: { optional?: boolean; hear?: boolean }) {
  useI18n();
  return <span className={`text-sm ${optional ? "text-silver" : "font-semibold text-yellow"}`}>{optional ? tr("ai.optional") : hear ? tr("ai.needed_transcription") : tr("ai.needed")}</span>;
}

function Coming({ got, total }: { got: number; total: number }) {
  useI18n();
  return (
    <div className="grid gap-2" role="status">
      <p className="text-sm">{tr("ai.downloading_mb", { value: mega(got), other: mega(total) })}</p>
      <div className="h-2 bg-background" aria-hidden>
        <div className="h-full bg-yellow" style={{ width: `${(100 * got) / total}%` }} />
      </div>
    </div>
  );
}

const kept = (a: Account) => (a.lost ? tr("ai.this_server_can_no_longer") : [a.baseUrl, a.hint ? tr("ai.key_ending_in", { value: a.hint }) : a.baseUrl ? "" : tr("ai.key_saved")].filter(Boolean).join(" · "));

export function TalkerSection({ kind, state, onOpen, onChoose, onRemove }: { kind: Talker; state: State; onOpen: () => void; onChoose: (c: Chosen) => void; onRemove: (a: Account) => void }) {
  useI18n();
  const w = WORDS[kind], now = state[kind], coming = kind === "hear" ? state.local.parakeet : null;
  const account = state.accounts[kind].find((a) => a.id === now?.provider), here = now?.provider === "local" && isEngine(now.model) ? ENGINES[now.model] : null;
  const Icon = here ? Server : account?.lost ? TriangleAlert : KeyRound;
  return (
    <section aria-labelledby={`ai-${kind}`} className="notch grid grid-cols-[minmax(0,1fr)] gap-5 bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex items-baseline gap-2">
            <h2 id={`ai-${kind}`} className="text-lg font-semibold">
              {w.title}
            </h2>
            <Need optional={kind === "speak"} hear />
          </div>
          <p className="mt-1 text-sm text-silver">{w.text}</p>
        </div>
        <Button variant={now || kind === "speak" ? "secondary" : "default"} onClick={onOpen}>
          {now ? tr("ai.change") : <><Plus /> {kind === "hear" ? tr("ai.choose") : tr("ai.add_a_voice")}</>}
        </Button>
      </div>
      {now && (here || account) && (
        <div className="notch-sm flex min-w-0 items-center gap-3 bg-raised px-4 py-2">
          <Icon className={`size-5 shrink-0 ${account?.lost ? "text-orange" : "text-dim"}`} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{here?.name ?? account!.name}</div>
            <div className={`text-xs ${account?.lost ? "text-orange" : here ? "text-silver" : "truncate text-silver"}`}>{here ? tr("ai.free_no_key_the_audio") : kept(account!)}</div>
          </div>
          {here ? (
            <Check className="mr-2 size-5 shrink-0 text-yellow" aria-hidden />
          ) : (
            <Button variant="ghost" size="icon" aria-label={tr("ai.delete_account", { value: account!.name })} onClick={() => onRemove(account!)}>
              <Trash2 />
            </Button>
          )}
        </div>
      )}
      {coming?.got != null && <Coming got={coming.got} total={coming.total} />}
      {coming?.error && <p role="alert" className="text-sm text-red">{ENGINES.parakeet.name}{tr("text.colon")}{coming.error}</p>}
      {now && account && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
          {kind === "hear" && <ModelPicker key={account.id} list={q.hearers(account.id)} chosen={now} onDone={(model) => onChoose({ provider: now.provider, model })} />}
          {kind === "speak" && <Text key={`${account.id} ${now.model}`} label={tr("ai.model")} value={now.model} onDone={(model) => model && onChoose({ ...now, model })} />}
          {kind === "speak" && <VoicePicker key={`${account.id}-voice`} chosen={now} onDone={(voice) => voice && onChoose({ ...now, voice })} />}
        </div>
      )}
    </section>
  );
}

export function TalkerDialog({ kind, state, onClose, onState, onRemove }: { kind: Talker | null; state: State; onClose: () => void; onState: (s: State) => void; onRemove: (kind: Talker, a: Account) => void }) {
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
        {kind && <Picking key={kind} kind={kind} state={state} onClose={onClose} onState={onState} onRemove={(a) => (onClose(), onRemove(kind, a))} />}
      </DialogContent>
    </Dialog>
  );
}

function Picking({ kind, state, onClose, onState, onRemove }: { kind: Talker; state: State; onClose: () => void; onState: (s: State) => void; onRemove: (a: Account) => void }) {
  useI18n();
  const w = WORDS[kind], now = state[kind], accounts = state.accounts[kind], { tinyasr, parakeet } = state.local;
  const current = now ? (now.provider === "local" ? now.model : now.provider) : kind === "speak" ? NOBODY : "";
  const [pick, setPick] = useState(current === NOBODY ? accounts[0]!.id : current || (tinyasr ? "tinyasr" : accounts[0]!.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = accounts.find((a) => a.id === pick), other: Talker = kind === "hear" ? "speak" : "hear";
  const twin = state.accounts[other].find((a) => a.id === pick && a.set);

  const go = async (path: string, init: RequestInit, stay = false) => {
    setBusy(true);
    setError(null);
    try {
      const s = await api<State>(path, init);
      onState(s);
      if (stay) return;
      onClose();
      toast.success(pick === NOBODY ? tr("ai.answers_now_come_in_writing") : tr("ai.is_ready_to_use", { value: isEngine(pick) ? ENGINES[pick].name : account!.name }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const use = (c: Chosen | null) => go("/api/ai", send("PATCH", { [kind]: c }));
  const takeKey = (from: Talker) => go(`/api/ai/accounts/${kind}/${pick}`, send("PUT", { from }));

  return (
    <>
      <DialogHeader>
        <DialogTitle>{w.dialog}</DialogTitle>
        <DialogDescription>{w.about}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1">
        <Label htmlFor="ai-talker">{kind === "hear" ? tr("ai.transcribed_by") : tr("ai.read_by")}</Label>
        <Select value={pick} onValueChange={(v) => (setPick(v), setError(null))}>
          <SelectTrigger id="ai-talker">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-72">
            {kind === "speak" && <SelectItem value={NOBODY}>{tr("ai.no_one_text_only")}</SelectItem>}
            {kind === "hear" && (tinyasr || parakeet.here) && (
              <SelectGroup>
                <SelectLabel>{tr("ai.on_this_server_free")}</SelectLabel>
                {tinyasr && <SelectItem value="tinyasr">{ENGINES.tinyasr.name}</SelectItem>}
                {parakeet.here && <SelectItem value="parakeet">{ENGINES.parakeet.name}</SelectItem>}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectLabel>{tr("ai.with_a_key_of_yours")}</SelectLabel>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      {pick === NOBODY && <p className="text-sm text-silver">{tr("ai.the_answer_shows_on_the")}</p>}
      {isEngine(pick) && <p className="text-sm text-silver">{ENGINES[pick].text}</p>}
      {pick === "parakeet" && parakeet.got !== null && <Coming got={parakeet.got} total={parakeet.total} />}
      {pick === "parakeet" && parakeet.error && <p role="alert" className="text-sm text-red">{parakeet.error}</p>}
      {account && (account.set || twin) && (
        <div className="notch-sm flex flex-wrap items-center gap-3 bg-raised px-4 py-3">
          <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
          <div className="min-w-0 flex-1 basis-40">
            <div className="font-semibold">{account.set ? tr("ai.saved_account") : other === "hear" ? tr("ai.same_key_as_transcription") : tr("ai.same_key_as_voice")}</div>
            <div className="truncate text-xs text-silver">{kept(account.set ? account : twin!)}</div>
          </div>
          {account.set && (
            <Button variant="ghost" size="icon" aria-label={tr("ai.delete_account", { value: account.name })} onClick={() => onRemove(account)}>
              <Trash2 />
            </Button>
          )}
          {pick === current ? (
            <span className="flex items-center gap-2 text-sm"><Check className="size-4 text-yellow" aria-hidden /> {tr("ai.in_use")}</span>
          ) : (
            <Button size="sm" disabled={busy} onClick={() => takeKey(account.set ? kind : other)}>{busy ? tr("ai.checking") : tr("ai.use_it")}</Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red">{error}</p>}
      {account ? (
        <>
          {(account.set || twin) && <h3 className="text-sm font-semibold">{tr("ai.or_another_key")}</h3>}
          {/* Another provider, another form: a key typed for one never goes to the other. */}
          <KeyForm key={`${kind} ${account.id}`} kind={kind} account={account} onSaved={(s, a) => (onState(s), onClose(), toast.success(tr("ai.is_ready_to_use", { value: a.name })))} />
        </>
      ) : (
        <DialogFooter>
          {pick === "parakeet" && parakeet.ready && pick !== current && (
            <Button variant="secondary" disabled={busy} onClick={() => go("/api/ai/local/parakeet", send("DELETE"), true)}><Trash2 /> {tr("ai.delete_from_the_server")}</Button>
          )}
          {pick === "parakeet" && parakeet.got !== null ? (
            <Button variant="secondary" disabled={busy} onClick={() => go("/api/ai/local/parakeet", send("DELETE"), true)}>{tr("ai.cancel")}</Button>
          ) : pick === current ? (
            <Button variant="secondary" onClick={onClose}><Check /> {tr("ai.in_use")}</Button>
          ) : pick === "parakeet" && !parakeet.ready ? (
            <Button disabled={busy} onClick={() => go("/api/ai/local/parakeet", send("POST"), true)}><Download /> {tr("ai.download_and_use", { value: mega(parakeet.total) })}</Button>
          ) : (
            <Button disabled={busy} onClick={() => use(pick === NOBODY ? null : { provider: "local", model: pick })}><AudioLines /> {pick === NOBODY ? tr("ai.leave_without_voice") : tr("ai.use_it")}</Button>
          )}
        </DialogFooter>
      )}
    </>
  );
}
