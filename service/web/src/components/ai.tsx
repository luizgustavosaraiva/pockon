// IA: who does each part of Pockon's thinking (docs/voice.md, docs/brain.md). Four kinds of account, each with its own
// key: a model, which thinks; a voice, which hears and speaks; a decision model, which judges; and a search, which finds
// things on the web. A key goes to the service once and never comes back: the page shows only its last characters.
import { AudioLines, Check, ChevronsUpDown, CreditCard, Ear, Gauge, Globe, Hourglass, KeyRound, LifeBuoy, LogIn, MessageSquareText, Pencil, Plus, Scale, Trash2, TriangleAlert, Volume2, Zap } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { PlanSignIn, PLANS, Ways } from "@/components/plans";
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
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

type Kind = "model" | "voice" | "decide" | "search";
type Part = "hear" | "think" | "speak" | "small" | "work" | "spare" | "decide" | "search";
type Chosen = { provider: string; model: string; voice?: string; effort?: string };
/** `efforts`: the levels this model has. Empty: none to choose. Missing: nobody says. */
export type Choice = { id: string; name: string; efforts?: string[] };
type Account = {
  id: string;
  name: string;
  where?: string; // the page where the person makes the key
  does: Partial<Record<Part, { model: string; voice?: string }>>;
  set: boolean;
  lost: boolean;
  hint: string | null;
  baseUrl: string | null;
  account?: boolean; // it also asks for the account's id, kept in accountId
  accountId?: string | null;
  plan?: boolean; // the person signs in to it, with no key (docs/ai-plans.md)
  here?: boolean; // its program is on this server
  until?: string | null; // at its limit, until then
};
export type State = { accounts: Record<Kind, Account[]>; ready: boolean } & Record<Part, Chosen | null>;
type Test = { text?: string; audio?: string; heard?: string; failed?: string };
type Which = { kind: Kind; id: string }; // "ways": the kinds of model account, to pick one; "done": a plan just came in

// `nobody`: what happens when no account is chosen for it.
type Row = { id: Part; label: string; icon: typeof Ear; nobody?: string };
const KINDS: { id: Kind; title: string; text: string; add: string; none: string; dialog: string; of: string; optional?: boolean; parts: Row[] }[] = [
  {
    id: "model",
    title: "Modelo",
    text: "É o cérebro: lê o que você disse e pensa a resposta.",
    add: "Adicionar conta de modelo",
    none: "Nenhuma conta de modelo. Use o plano do Claude ou do ChatGPT que você já paga, ou uma chave da Anthropic, da OpenAI, do Gemini, do DeepSeek, do OpenCode e de outros.",
    dialog: "Conta de modelo",
    of: "de modelo",
    parts: [
      { id: "think", label: "Quem responde", icon: MessageSquareText },
      { id: "spare", label: "Se o plano chegar ao limite", icon: LifeBuoy, nobody: "Avisar e esperar" },
      { id: "small", label: "Quem faz as tarefas rápidas: aprender, resumir, conferir", icon: Zap, nobody: "O rápido de quem responde" },
      { id: "work", label: "Quem faz os trabalhos demorados", icon: Hourglass, nobody: "O mesmo que responde" },
    ],
  },
  {
    id: "voice",
    title: "Voz",
    text: "São os ouvidos e a fala: transforma o que você diz em texto, e a resposta em som.",
    add: "Adicionar conta de voz",
    none: "Nenhuma conta de voz. Use a sua chave da ElevenLabs, do Gemini, da OpenAI, da Groq (só ouve) ou de um servidor seu.",
    dialog: "Conta de voz",
    of: "de voz",
    parts: [
      { id: "hear", label: "Quem ouve você", icon: Ear },
      { id: "speak", label: "Quem fala a resposta", icon: Volume2, nobody: "Ninguém: só texto" },
    ],
  },
  {
    id: "decide",
    title: "Decisão",
    text: "É o juiz: em meio segundo escolhe o modelo certo, separa as memórias que ajudam e diz se uma memória nova corrige outra. Nunca dá permissão para nada.",
    add: "Adicionar conta de decisão",
    none: "Nenhuma conta de decisão. Funciona sem ela: o modelo rápido confere as respostas, e uma regra fixa cuida das memórias parecidas, com mais chance de confundir duas.",
    dialog: "Conta de decisão",
    of: "de decisão",
    optional: true,
    parts: [{ id: "decide", label: "Quem decide", icon: Scale, nobody: "Ninguém: o modelo rápido e a regra fixa" }],
  },
  {
    id: "search",
    title: "Busca",
    text: "São os olhos na internet: notícias, tempo, preços, horários. Só lê: para fora vai apenas o texto da busca.",
    add: "Adicionar conta de busca",
    none: "Nenhuma conta, e nem precisa: o Pockon já pesquisa em buscadores abertos (Parallel, Firecrawl e Exa), que têm um limite de uso. Uma conta sua é usada primeiro.",
    dialog: "Conta de busca",
    of: "de busca",
    optional: true,
    parts: [{ id: "search", label: "Quem busca", icon: Globe, nobody: "Os buscadores abertos, sem chave" }],
  },
];

// What a person would not guess from the provider's name.
const ABOUT: Record<Kind, Record<string, string>> = {
  model: {
    opencode: "Uma chave para muitos modelos. Usa o saldo do OpenCode Console. Se a sua chave é da assinatura, escolha OpenCode Go.",
    opencodego: "A assinatura Go do OpenCode, dentro dos limites do plano. Ela é feita para agentes de código, e eles vigiam o uso fora do comum.",
    commandcode: "Uma chave para muitos modelos. O plano Go do Command Code não dá acesso pela API.",
    openrouter: "Uma chave para muitos modelos, de quase todas as empresas.",
    custom: "Um servidor seu, no formato da OpenAI (Ollama, vLLM, LM Studio).",
  },
  voice: {
    elevenlabs: "Ouve e fala, com as vozes da sua conta.",
    custom: "Um servidor seu, no formato da OpenAI (Whisper, Kokoro).",
  },
  decide: {
    opencodego: "Usa a mesma chave da assinatura Go. As decisões são cobradas à parte, pelo preço de tabela.",
    typesafe: "A casa do Jev, o modelo de decisão mais testado até agora.",
    openrouter: "Vários modelos de decisão com uma chave só.",
    cloudflare: "O Clef, no Workers AI. O número da conta aparece no painel da Cloudflare, na página inicial da conta.",
    custom: "Um servidor seu, no formato System One da TypeSafe. Escreva o endereço completo.",
  },
  search: {
    brave: "Um buscador com índice próprio.",
    tavily: "Feita para agentes: já traz o trecho que importa de cada página.",
    exa: "Busca pelo sentido da pergunta, com os trechos em destaque.",
    firecrawl: "Busca e traz a descrição de cada página.",
    custom: "O seu SearXNG, sem chave. Ele precisa aceitar o formato json: em settings.yml, search.formats.",
  },
};
const SERVER: Record<Kind, string> = { model: "https://ia.exemplo.com/v1", voice: "https://ia.exemplo.com/v1", decide: "https://ia.exemplo.com/v1/systemone", search: "https://busca.exemplo.com" };

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
});

export function AiPage() {
  const { data: state } = useQuery(q.ai);
  const client = useQueryClient();
  const setState = (s: State) => {
    client.setQueryData(q.ai.queryKey, s);
    client.removeQueries({ queryKey: ["ai-list"] }); // another key may have other models and voices
  };
  const [adding, setAdding] = useState<Which | null>(null);
  const [removing, setRemoving] = useState<(Which & { name: string }) | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<Test | null>(null);

  const change = async (path: string, init: RequestInit, done?: string) => {
    try {
      setState(await api<State>(path, init));
      setTest(null);
      if (done) toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const run = async () => {
    setTesting(true);
    setTest(null);
    try {
      setTest(await api<Test>("/api/ai/test", { method: "POST" }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  };

  if (!state) return null;

  return (
    <Page
      title="IA"
      text="Quem pensa, ouve, fala, decide e busca pelo seu Pockon. Para falar no gadget bastam um modelo e uma voz. Use um plano que você já paga ou uma chave, guardada cifrada no seu servidor."
    >
      <div className="grid gap-4">
        {KINDS.map((kind) => {
          const known = state.accounts[kind.id].filter((a) => a.set || a.lost);
          return (
            <section key={kind.id} aria-labelledby={`ai-${kind.id}`} className="notch grid grid-cols-[minmax(0,1fr)] gap-5 bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <h2 id={`ai-${kind.id}`} className="text-lg font-semibold">
                      {kind.title}
                    </h2>
                    {kind.optional && <span className="text-sm text-silver">opcional</span>}
                  </div>
                  <p className="mt-1 text-sm text-silver">{kind.text}</p>
                </div>
                <Button
                  variant={known.length || kind.optional ? "secondary" : "default"}
                  onClick={() => setAdding({ kind: kind.id, id: kind.id === "model" ? "ways" : (state.accounts[kind.id].find((a) => !a.set) ?? state.accounts[kind.id][0]!).id })}
                >
                  <Plus /> {kind.add}
                </Button>
              </div>
              {known.length ? (
                <ul className="grid gap-2">
                  {known.map((a) => a.plan ? (
                    <PlanRow
                      key={a.id}
                      account={a}
                      spare={state.accounts.model.find((x) => x.id === state.spare?.provider)?.name}
                      onEdit={() => setAdding({ kind: kind.id, id: a.id })}
                      onRemove={() => setRemoving({ kind: kind.id, id: a.id, name: a.name })}
                    />
                  ) : (
                    <AccountRow
                      key={a.id}
                      account={a}
                      kind={kind.id}
                      onEdit={() => setAdding({ kind: kind.id, id: a.id })}
                      onRemove={() => setRemoving({ kind: kind.id, id: a.id, name: a.name })}
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-silver">{kind.none}</p>
              )}
              {known.length > 0 &&
                partsOf(kind.parts, state).map((part) => (
                  <PartRow
                    key={part.id}
                    part={part}
                    now={state[part.id]}
                    can={canDo(state, kind.id, part.id)}
                    onChoose={(c) => void change("/api/ai", send("PATCH", { [part.id]: c }))}
                  />
                ))}
            </section>
          );
        })}

        <section className="notch grid gap-4 bg-card p-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button disabled={testing || (!state.think && !state.speak)} onClick={run}>
              <AudioLines /> {testing ? "Testando…" : "Testar"}
            </Button>
            <p className="min-w-0 flex-1 text-sm text-silver">{missing(state)}</p>
          </div>
          {test && <Result test={test} />}
        </section>
      </div>

      <AccountDialog
        state={state}
        which={adding}
        onPick={setAdding}
        onClose={() => setAdding(null)}
        onChoose={(part, c) => void change("/api/ai", send("PATCH", { [part]: c }))}
        onSaved={(s, a) => {
          setState(s);
          setTest(null);
          if (a.plan) return setAdding({ kind: "model", id: `done:${a.id}` });
          setAdding(null);
          toast.success(`${a.name} está pronto para usar.`);
        }}
      />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {removing && removing.id in PLANS ? `Sair do ${removing.name}?` : `Apagar a conta ${KINDS.find((k) => k.id === removing?.kind)?.of} de ${removing?.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>O que ela fazia no gadget para na hora, até você escolher outra.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && change(`/api/ai/accounts/${removing.kind}/${removing.id}`, send("DELETE"), "Conta apagada.")}>
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}

function missing(s: State) {
  if (s.ready) return s.speak ? "Pronto para falar no gadget." : "Pronto. Sem quem fale, a resposta vem só por escrito.";
  if (!s.think && !s.hear) return "Para falar no gadget, falta uma conta de modelo e uma de voz.";
  return s.think ? "Para falar no gadget, falta quem ouve você." : "Para falar no gadget, falta quem responde.";
}

/** Who may answer when a plan is at its limit only matters while a plan answers. */
const partsOf = (parts: Row[], s: State) => parts.filter((p) => p.id !== "spare" || s.accounts.model.some((a) => a.plan && [s.think, s.small, s.work].some((c) => c?.provider === a.id)));
const canDo = (s: State, kind: Kind, part: Part) => s.accounts[kind].filter((a) => (a.set || (a.plan && a.lost)) && a.does[part] && (part !== "spare" || a.id !== s.think?.provider));

const at = (iso: string) => {
  const d = new Date(iso), today = d.toDateString() === new Date().toDateString();
  return `${today ? "" : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às `}${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
};

function PlanRow({ account: a, spare, onEdit, onRemove }: { account: Account; spare?: string; onEdit: () => void; onRemove: () => void }) {
  const why = a.here === false
    ? "O programa deste plano não está neste servidor. Atualize o Pockon."
    : a.lost
      ? "O acesso terminou. Entre de novo para ele voltar a pensar."
      : a.until
        ? `Limite do plano atingido. Volta ${/ às /.test(at(a.until)) ? "em" : "às"} ${at(a.until)}.${spare ? ` Até lá, quem responde é ${spare}.` : ""}`
        : "";
  const Icon = why ? TriangleAlert : CreditCard;
  return (
    <li className="notch-sm flex min-w-0 flex-wrap items-center gap-3 bg-raised px-4 py-2">
      <Icon className={`size-5 shrink-0 ${why ? "text-orange" : "text-dim"}`} aria-hidden />
      <div className={`min-w-0 flex-1 ${a.lost ? "basis-48" : ""}`}>
        <div className="font-semibold">{a.name}</div>
        <div className={`text-xs ${why ? "text-orange" : "text-silver"}`}>{why || [a.hint, "conectado neste servidor"].filter(Boolean).join(" · ")}</div>
      </div>
      <div className="flex items-center gap-1">
        {a.lost && (
          <Button size="sm" onClick={onEdit}>
            <LogIn /> Entrar de novo
          </Button>
        )}
        <Button variant="ghost" size="icon" aria-label={`Sair do ${a.name}`} onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
    </li>
  );
}

function AccountRow({ account: a, kind, onEdit, onRemove }: { account: Account; kind: Kind; onEdit: () => void; onRemove: () => void }) {
  const of = `${KINDS.find((k) => k.id === kind)!.of} de ${a.name}`;
  return (
    <li className="notch-sm flex min-w-0 items-center gap-3 bg-raised px-4 py-2">
      <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{a.name}</div>
        <div className="truncate text-xs text-silver">
          {a.lost ? (
            <span className="text-red">A chave não abre mais neste servidor. Coloque de novo.</span>
          ) : (
            [a.baseUrl, a.hint ? `chave terminada em ${a.hint}` : a.baseUrl ? "" : "chave guardada"].filter(Boolean).join(" · ")
          )}
        </div>
      </div>
      <Button variant="ghost" size="icon" aria-label={`Trocar a chave ${of}`} onClick={onEdit}>
        <Pencil />
      </Button>
      <Button variant="ghost" size="icon" aria-label={`Apagar a conta ${of}`} onClick={onRemove}>
        <Trash2 />
      </Button>
    </li>
  );
}

const NOBODY = "nobody";
// These have a list of models to pick from.
const PICKED: Partial<Record<Part, typeof q.models>> = { think: q.models, small: q.models, work: q.models, spare: q.models, decide: q.deciders, hear: q.hearers };

function PartRow({
  part,
  now,
  can,
  onChoose,
}: {
  part: Row;
  now: Chosen | null;
  can: Account[];
  onChoose: (c: Chosen | null) => void;
}) {
  const from = (a: Account): Chosen => {
    const d = a.does[part.id];
    return { provider: a.id, model: d?.model ?? "", ...(part.id === "speak" ? { voice: d?.voice ?? "" } : {}) };
  };
  const whole = (c: Chosen) => part.id === "search" || (!!c.model.trim() && (part.id !== "speak" || !!c.voice?.trim()));
  // What is being chosen but not whole yet: a provider without a usual model or voice waits for them. The only account
  // comes already picked when just that is missing; with nothing missing the service has already picked it, so nobody
  // means the person wanted nobody. The quick tasks and the long works have who does them without an account chosen.
  const start = () => now ?? (can.length === 1 && part.id !== "small" && part.id !== "work" && part.id !== "spare" && !whole(from(can[0]!)) ? from(can[0]!) : null);
  const [draft, setDraft] = useState<Chosen | null>(start);
  const base = `${JSON.stringify(now)} ${can.map((a) => a.id)}`;
  const [seen, setSeen] = useState(base);
  if (seen !== base) setSeen(base), setDraft(start()); // the service has something newer
  const Icon = part.icon;

  const keep = (c: Chosen) => {
    setDraft(c);
    if (whole(c) && (c.provider !== now?.provider || c.model !== now?.model || c.voice !== now?.voice || c.effort !== now?.effort)) onChoose(c);
  };

  return (
    <div className="grid gap-2">
      <Label htmlFor={`ai-${part.id}`} className="flex items-center gap-2">
        <Icon className="size-4 text-yellow" aria-hidden /> {part.label}
      </Label>
      <div className={`grid grid-cols-[minmax(0,1fr)] gap-2 ${!draft || part.id === "search" ? "" : part.id === "speak" ? "sm:grid-cols-3" : "sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"}`}>
        <Select
          value={draft?.provider ?? NOBODY}
          onValueChange={(v) => {
            const a = can.find((a) => a.id === v);
            if (a) return keep(from(a));
            setDraft(null);
            if (now) onChoose(null);
          }}
        >
          <SelectTrigger id={`ai-${part.id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={NOBODY}>{part.nobody ?? "Ninguém"}</SelectItem>
            {can.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {draft && PICKED[part.id] && <ModelPicker key={draft.provider} list={PICKED[part.id]!(draft.provider)} chosen={draft} onDone={(model, efforts) => keep({ ...draft, model, effort: draft.effort && efforts?.includes(draft.effort) ? draft.effort : undefined })} />}
        {draft && part.id === "speak" && <Text key={`${draft.provider} ${draft.model}`} label="Modelo" value={draft.model} onDone={(model) => keep({ ...draft, model })} />}
        {draft && part.id === "speak" && <VoicePicker key={`${draft.provider}-voice`} chosen={draft} onDone={(voice) => keep({ ...draft, voice })} />}
      </div>
      {draft?.model && EFFORT.has(part.id) && <EffortPicker part={part} chosen={draft} onDone={(effort) => keep({ ...draft, effort })} />}
    </div>
  );
}

// Kept when the person leaves the field or presses Enter, not at each letter.
export function Text({ label, hint = label, value, onDone }: { label: string; hint?: string; value: string; onDone: (v: string) => void }) {
  const [text, setText] = useState(value);
  const done = () => text.trim() !== value && onDone(text.trim());
  return (
    <Input
      aria-label={label}
      placeholder={hint}
      value={text}
      maxLength={100}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => e.key === "Enter" && done()}
    />
  );
}

// Some accounts have hundreds of models: the list is searched. One that is not in it can be typed.
function ModelPicker({ list: from, chosen, onDone }: { list: ReturnType<typeof q.models>; chosen: Chosen; onDone: (v: string, efforts?: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: list = [], isPending, error } = useQuery(from);
  const typed = search.trim();
  const pick = (id: string) => {
    setOpen(false);
    setSearch("");
    onDone(id, list.find((m) => m.id === id)?.efforts);
  };
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" variant="secondary" role="combobox" aria-expanded={open} aria-label="Modelo" className="h-11 w-full min-w-0 justify-between bg-background px-3.5 text-base font-normal">
          <span className={`truncate ${chosen.model ? "" : "text-silver"}`}>{list.find((m) => m.id === chosen.model)?.name ?? (chosen.model || "Escolha o modelo")}</span>
          <ChevronsUpDown className="text-silver" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder="Procurar ou escrever o modelo" value={search} onValueChange={setSearch} maxLength={100} />
          <CommandList>
            <CommandEmpty>{isPending ? "Buscando os modelos…" : (error?.message ?? "Escreva o nome do modelo.")}</CommandEmpty>
            <CommandGroup>
              {list.map((m) => (
                <CommandItem key={m.id} value={m.id} keywords={[m.name]} aria-checked={m.id === chosen.model} onSelect={() => pick(m.id)} className="gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{m.name}</span>
                    {m.name !== m.id && <span className="block truncate text-xs text-silver">{m.id}</span>}
                  </span>
                  {m.id === chosen.model && <Check className="text-yellow" />}
                </CommandItem>
              ))}
              {typed && !list.some((m) => m.id === typed) && (
                <CommandItem value={typed} onSelect={() => pick(typed)} className="py-2">
                  Usar “{typed}”
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// How hard the model thinks. The levels are each model's own, as its provider tells them.
const LEVELS: [string, string][] = [["none", "Desligado"], ["minimal", "Mínimo"], ["low", "Baixo"], ["medium", "Médio"], ["high", "Alto"], ["xhigh", "Extra alto"], ["max", "Máximo"]];
const COMMON = ["low", "medium", "high", "xhigh", "max"]; // offered when nobody says which the model has
const EFFORT = new Set<Part>(["think", "small", "work", "spare"]);
const AUTO = "auto";
const SLOW = new Set(["high", "xhigh", "max"]);

function EffortPicker({ part, chosen, onDone }: { part: Row; chosen: Chosen; onDone: (v?: string) => void }) {
  const { data, isPending } = useQuery(q.models(chosen.provider));
  const told = data?.find((m) => m.id === chosen.model)?.efforts;
  const has = told ?? COMMON;
  // One kept from before that the model no longer has still shows, so that it can be changed.
  const list = LEVELS.filter(([id]) => has.includes(id) || id === chosen.effort);
  const none = !isPending && !list.length;
  const note = isPending
    ? "Buscando os níveis deste modelo…"
    : none
      ? "Este modelo não tem níveis de esforço para escolher."
      : chosen.effort && told && !told.includes(chosen.effort)
        ? "Este modelo não tem esse nível. Escolha outro."
        : !told
          ? "O provedor não informa os níveis deste modelo. Se ele recusar o escolhido, volte para Automático."
          : part.id === "think" && chosen.effort && SLOW.has(chosen.effort)
            ? "Pensa mais antes de falar: a resposta no gadget demora mais a começar."
            : part.id === "think" && !chosen.effort
              ? "Automático: o Pockon pede pouco esforço aos modelos da Anthropic e, nos outros, vale o padrão do provedor."
              : "";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Select value={chosen.effort ?? AUTO} disabled={isPending || none} onValueChange={(v) => onDone(v === AUTO ? undefined : v)}>
        <SelectTrigger aria-label={`Esforço: ${part.label}`}>
          <span className="flex min-w-0 items-center gap-2">
            <Gauge className="size-4 shrink-0 text-silver" aria-hidden />
            <span className="text-silver">Esforço</span>
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectItem value={AUTO}>Automático</SelectItem>
          {list.map(([id, name]) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {note && <p className="text-sm text-silver">{note}</p>}
    </div>
  );
}

function VoicePicker({ chosen, onDone }: { chosen: Chosen; onDone: (v: string) => void }) {
  const { data, isPending } = useQuery(q.voices(chosen.provider));
  const list = data ?? [];
  if (isPending) return <Input aria-label="Voz" value="Carregando as vozes…" disabled readOnly />;
  if (!list.length) return <Text key={chosen.voice} label="Voz" value={chosen.voice ?? ""} onDone={onDone} />;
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

function AccountDialog({
  state,
  which,
  onPick,
  onClose,
  onChoose,
  onSaved,
}: {
  state: State;
  which: Which | null;
  onPick: (w: Which) => void;
  onClose: () => void;
  onChoose: (part: Part, c: Chosen | null) => void;
  onSaved: (s: State, a: Account) => void;
}) {
  const account = which && state.accounts[which.kind].find((a) => a.id === which.id);
  const model = (id: string) => onPick({ kind: "model", id });
  const came = which?.id.startsWith("done:") ? state.accounts.model.find((a) => `done:${a.id}` === which.id) : undefined;
  const kind = KINDS.find((k) => k.id === which?.kind);
  return (
    <Dialog open={!!account || !!came || which?.id === "ways"} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
        {which?.id === "ways" && (
          <Ways
            here={(id) => state.accounts.model.find((a) => a.id === id)?.here !== false}
            onPlan={model}
            onKey={() => model((state.accounts.model.find((a) => !a.set && !a.plan) ?? state.accounts.model.find((a) => !a.plan)!).id)}
          />
        )}
        {account?.plan && <PlanSignIn key={account.id} id={account.id} onBack={() => model("ways")} onDone={async () => onSaved(await api<State>("/api/ai"), account)} />}
        {came && (
          <>
            <DialogHeader>
              <DialogTitle>{came.name} conectado</DialogTitle>
              <DialogDescription>O seu Pockon já pode pensar com ele.</DialogDescription>
            </DialogHeader>
            {came.hint && (
              <p className="flex items-center gap-2 font-semibold">
                <Check className="size-5 text-yellow" aria-hidden /> Plano {came.hint}
              </p>
            )}
            {partsOf(kind!.parts.slice(0, 2), state).map((part) => (
              <PartRow key={part.id} part={part} now={state[part.id]} can={canDo(state, "model", part.id)} onChoose={(c) => onChoose(part.id, c)} />
            ))}
            <p className="text-sm text-silver">A voz continua com uma conta à parte: os planos não ouvem nem falam.</p>
            <DialogFooter>
              <Button onClick={onClose}>Pronto</Button>
            </DialogFooter>
          </>
        )}
        {which && account && !account.plan && kind && (
          <>
            <DialogHeader>
              <DialogTitle>{kind.dialog}</DialogTitle>
              <DialogDescription>{kind.text}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1">
              <Label htmlFor="ai-provider">Provedor</Label>
              <Select value={account.id} onValueChange={(id) => onPick({ kind: kind.id, id })}>
                <SelectTrigger id="ai-provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-72">
                  {state.accounts[kind.id].filter((a) => !a.plan).map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* Another provider, another form: a key typed for one never goes to the other. */}
            <KeyForm key={`${kind.id} ${account.id}`} kind={kind.id} account={account} onSaved={onSaved} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function KeyForm({ kind, account: a, onSaved }: { kind: Kind; account: Account; onSaved: (s: State, a: Account) => void }) {
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(a.baseUrl ?? "");
  const [accountId, setAccountId] = useState(a.accountId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = a.id === "custom";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<State>(`/api/ai/accounts/${kind}/${a.id}`, send("PUT", { key, ...(own ? { baseUrl } : {}), ...(a.account ? { account: accountId } : {}) })), a);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const about = ABOUT[kind][a.id];
  return (
    <form onSubmit={submit} className="grid gap-4">
      {about && <p className="text-sm text-silver">{about}</p>}
      {own && (
        <div className="grid gap-1">
          <Label htmlFor="ai-url">Endereço</Label>
          <Input id="ai-url" type="url" placeholder={SERVER[kind]} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </div>
      )}
      {a.account && (
        <div className="grid gap-1">
          <Label htmlFor="ai-account">Número da conta (Account ID)</Label>
          <Input id="ai-account" autoComplete="off" spellCheck={false} maxLength={64} value={accountId} onChange={(e) => setAccountId(e.target.value)} />
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor="ai-key">{own ? "Chave (se ele pedir)" : `Chave da API de ${a.name}`}</Label>
        <Input id="ai-key" type="password" autoComplete="off" value={key} maxLength={400} onChange={(e) => setKey(e.target.value)} />
        {a.where && (
          <a href={a.where} target="_blank" rel="noreferrer" className="mt-1 justify-self-start text-sm text-yellow underline-offset-4 hover:underline">
            Pegar a chave em {a.name}
          </a>
        )}
        {error && (
          <p role="alert" className="mt-1 text-sm text-red">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="submit" disabled={busy || (own ? !baseUrl.trim() : !key.trim()) || (a.account && !accountId.trim())}>
          {busy ? "Conferindo…" : "Salvar"}
        </Button>
      </DialogFooter>
    </form>
  );
}
