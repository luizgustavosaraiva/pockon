// Voz: talking to the gadget (docs/voice.md). The person adds their own key for a provider, and picks who hears, who
// answers and who speaks. A key goes to the service once and never comes back: the page shows only its last characters.
import { AudioLines, Ear, KeyRound, MessageSquareText, Pencil, Plus, Trash2, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PixelText } from "@/components/pixel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";

type Part = "hear" | "think" | "speak";
type Chosen = { provider: string; model: string; voice?: string };
type Provider = {
  id: string;
  name: string;
  does: Partial<Record<Part, { model: string; voice?: string }>>;
  set: boolean;
  lost: boolean;
  hint: string | null;
  baseUrl: string | null;
};
type State = { providers: Provider[]; ready: boolean; agent: string | null } & Record<Part, Chosen | null>;
type Test = { text?: string; audio?: string; heard?: string; failed?: string };

const PARTS: { id: Part; label: string; icon: typeof Ear }[] = [
  { id: "hear", label: "Quem ouve você", icon: Ear },
  { id: "think", label: "Quem responde", icon: MessageSquareText },
  { id: "speak", label: "Quem fala a resposta", icon: Volume2 },
];

const ABOUT: Record<string, { what: string; where?: string }> = {
  gemini: { what: "Ouve, responde e fala com uma chave só.", where: "https://aistudio.google.com/apikey" },
  openai: { what: "Ouve, responde e fala com uma chave só.", where: "https://platform.openai.com/api-keys" },
  elevenlabs: { what: "Ouve e fala. Quem responde é outro.", where: "https://elevenlabs.io/app/settings/api-keys" },
  custom: { what: "Um servidor seu, no formato da OpenAI (Whisper, Kokoro, Ollama)." },
};

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
});

export function Voice() {
  const [state, setState] = useState<State | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Provider | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<Test | null>(null);

  useEffect(() => {
    api<State>("/api/voice").then(setState, (e: Error) => toast.error(e.message));
  }, []);

  const change = useCallback(async (path: string, init: RequestInit, done?: string) => {
    try {
      setState(await api<State>(path, init));
      setTest(null);
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }, []);

  const run = async () => {
    setTesting(true);
    setTest(null);
    try {
      setTest(await api<Test>("/api/voice/test", { method: "POST" }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  if (!state) return null;
  const known = state.providers.filter((p) => p.set || p.lost);

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between gap-4">
        <PixelText text="VOZ" dot={3} className="text-silver" />
        <Button variant={known.length ? "secondary" : "default"} onClick={() => setAdding("gemini")}>
          <Plus /> Adicionar chave
        </Button>
      </div>
      <p className="mt-3 max-w-2xl text-sm text-silver">
        Abra o Assistente no gadget, segure a tela e fale: ele ouve, responde e fala a resposta. Usa a sua própria chave,
        guardada cifrada no seu servidor.
      </p>

      {known.length > 0 && (
        <ul className="mt-4 grid gap-2">
          {known.map((p) => (
            <li key={p.id} className="notch-sm flex min-w-0 items-center gap-3 bg-card px-4 py-3">
              <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.name}</div>
                <div className="truncate text-xs text-silver">
                  {p.lost ? (
                    <span className="text-red">A chave não abre mais neste servidor. Coloque de novo.</span>
                  ) : (
                    [p.baseUrl, p.hint ? `chave terminada em ${p.hint}` : p.baseUrl ? "" : "chave guardada"].filter(Boolean).join(" · ")
                  )}
                </div>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Trocar a chave de ${p.name}`} onClick={() => setAdding(p.id)}>
                <Pencil />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Apagar a chave de ${p.name}`} onClick={() => setRemoving(p)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {known.length > 0 && (
        <div className="notch mt-4 grid gap-5 bg-card p-5">
          {PARTS.map((part) => (
            <PartRow key={part.id} part={part} state={state} onChoose={(c) => change("/api/voice", send("PATCH", { [part.id]: c }))} />
          ))}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button disabled={testing || (!state.think && !state.speak)} onClick={run}>
              <AudioLines /> {testing ? "Testando…" : "Testar"}
            </Button>
            <p className="min-w-0 flex-1 text-sm text-silver">
              {state.ready ? "Pronto para falar no gadget." : "Para falar no gadget, escolha quem ouve e quem responde."}
            </p>
          </div>
          {test && <Result test={test} />}
        </div>
      )}

      <KeyDialog
        state={state}
        provider={adding}
        onPick={setAdding}
        onClose={() => setAdding(null)}
        onSaved={(s, name) => {
          setState(s);
          setTest(null);
          setAdding(null);
          toast.success(`${name} está pronto para usar.`);
        }}
      />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a chave de {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>O que ele fazia no gadget para na hora, até você escolher outro.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && change(`/api/voice/keys/${removing.id}`, send("DELETE"), "Chave apagada.")}>
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

const NOBODY = "nobody";

function PartRow({ part, state, onChoose }: { part: (typeof PARTS)[number]; state: State; onChoose: (c: Chosen | null) => Promise<boolean> }) {
  const now = state[part.id];
  // What is being chosen but not whole yet: a provider without a usual model or voice waits for them.
  const [draft, setDraft] = useState<Chosen | null>(now);
  useEffect(() => setDraft(now), [now]);
  const can = state.providers.filter((p) => p.set && p.does[part.id]);
  const Icon = part.icon;

  const keep = (c: Chosen) => {
    setDraft(c);
    const whole = c.model.trim() && (part.id !== "speak" || c.voice?.trim());
    if (whole && (c.provider !== now?.provider || c.model !== now?.model || c.voice !== now?.voice)) void onChoose(c);
  };

  return (
    <div className="grid gap-2">
      <Label htmlFor={`voice-${part.id}`} className="flex items-center gap-2">
        <Icon className="size-4 text-yellow" aria-hidden /> {part.label}
      </Label>
      <div className="grid gap-2 sm:grid-cols-3">
        <Select
          value={draft?.provider ?? NOBODY}
          onValueChange={(v) => {
            if (v === NOBODY) return setDraft(null), void onChoose(null);
            const d = state.providers.find((p) => p.id === v)?.does[part.id];
            keep({ provider: v, model: d?.model ?? "", ...(part.id === "speak" ? { voice: d?.voice ?? "" } : {}) });
          }}
        >
          <SelectTrigger id={`voice-${part.id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={NOBODY}>{part.id === "speak" ? "Ninguém: só texto" : "Ninguém"}</SelectItem>
            {can.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {draft && <Text key={`${draft.provider}-model`} label="Modelo" value={draft.model} onDone={(model) => keep({ ...draft, model })} />}
        {draft && part.id === "speak" && <VoicePicker key={draft.provider} chosen={draft} onDone={(voice) => keep({ ...draft, voice })} />}
      </div>
      {part.id === "think" && state.agent && <p className="text-xs text-silver">No gadget, quem responde agora é {state.agent}, do agentes.chat.</p>}
    </div>
  );
}

// Kept when the person leaves the field or presses Enter, not at each letter.
function Text({ label, value, onDone }: { label: string; value: string; onDone: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => text.trim() !== value && onDone(text.trim());
  return (
    <Input
      aria-label={label}
      placeholder={label}
      value={text}
      maxLength={100}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => e.key === "Enter" && done()}
    />
  );
}

function VoicePicker({ chosen, onDone }: { chosen: Chosen; onDone: (v: string) => void }) {
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    api<{ voices: { id: string; name: string }[] }>(`/api/voice/voices/${chosen.provider}`).then(
      (r) => setList(r.voices),
      () => setList([]),
    );
  }, [chosen.provider]);
  if (!list) return <Input aria-label="Voz" value="Carregando as vozes…" disabled readOnly />;
  if (!list.length) return <Text label="Voz" value={chosen.voice ?? ""} onDone={onDone} />;
  const all = chosen.voice && !list.some((v) => v.id === chosen.voice) ? [{ id: chosen.voice, name: chosen.voice }, ...list] : list;
  return (
    <Select value={chosen.voice ?? ""} onValueChange={onDone}>
      <SelectTrigger aria-label="Voz">
        <SelectValue placeholder="Escolha a voz" />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {all.map((v) => (
          <SelectItem key={v.id} value={v.id}>
            {v.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Result({ test }: { test: Test }) {
  const sound = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    void sound.current?.play().catch(() => {}); // the browser may want a tap first: the player is right there
  }, [test]);
  return (
    <div className="notch-sm grid gap-2 bg-raised px-4 py-3 text-sm" role="status">
      {test.text && (
        <p>
          <span className="text-silver">Respondeu: </span>
          {test.text}
        </p>
      )}
      {test.audio && <audio ref={sound} controls src={`data:audio/wav;base64,${test.audio}`} className="h-10 w-full" />}
      {test.heard !== undefined && (
        <p>
          <span className="text-silver">Ouviu a própria voz e entendeu: </span>
          {test.heard || "nada"}
        </p>
      )}
      {test.failed && (
        <p>
          <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
          {test.failed}
        </p>
      )}
    </div>
  );
}

function KeyDialog({
  state,
  provider,
  onPick,
  onClose,
  onSaved,
}: {
  state: State;
  provider: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
  onSaved: (s: State, name: string) => void;
}) {
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = state.providers.find((x) => x.id === provider);

  useEffect(() => {
    setKey(""), setError(null), setBaseUrl(p?.baseUrl ?? "");
  }, [provider, p?.baseUrl]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<State>(`/api/voice/keys/${p.id}`, send("PUT", p.id === "custom" ? { key, baseUrl } : { key })), p.name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const about = p ? ABOUT[p.id] : undefined;
  return (
    <Dialog open={!!p} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Chave de voz</DialogTitle>
            <DialogDescription>{about?.what}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Qual provedor">
            {state.providers.map((x) => (
              <Button key={x.id} type="button" role="tab" size="sm" aria-selected={x.id === p?.id} variant={x.id === p?.id ? "default" : "secondary"} onClick={() => onPick(x.id)}>
                {x.name}
              </Button>
            ))}
          </div>
          {p?.id === "custom" && (
            <div className="mt-4 grid gap-1">
              <Label htmlFor="voice-url">Endereço</Label>
              <Input id="voice-url" type="url" placeholder="https://voz.exemplo.com/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </div>
          )}
          <div className="mt-4 grid gap-1">
            <Label htmlFor="voice-key">{p?.id === "custom" ? "Chave (se ele pedir)" : "Chave da API"}</Label>
            <Input id="voice-key" type="password" autoComplete="off" value={key} maxLength={400} onChange={(e) => setKey(e.target.value)} />
            {about?.where && (
              <a href={about.where} target="_blank" rel="noreferrer" className="mt-1 justify-self-start text-sm text-yellow underline-offset-4 hover:underline">
                Pegar a chave em {p?.name}
              </a>
            )}
            {error && (
              <p role="alert" className="mt-1 text-sm text-red">
                {error}
              </p>
            )}
          </div>
          <DialogFooter className="mt-6">
            <Button type="submit" disabled={busy || (p?.id === "custom" ? !baseUrl.trim() : !key.trim())}>
              {busy ? "Conferindo…" : "Salvar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
