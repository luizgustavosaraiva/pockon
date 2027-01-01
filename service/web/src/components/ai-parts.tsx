import { tr, useI18n } from "@/lib/i18n";
// What the AI page's sections share (ai.tsx, talkers.tsx): the state as the service tells it, the form for a key, and the
// pickers of a model and of a voice.
import { Check, ChevronsUpDown } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export type Kind = "model" | "hear" | "speak" | "decide" | "search";
export type Part = "hear" | "think" | "speak" | "small" | "work" | "spare" | "decide" | "search";
export type Chosen = { provider: string; model: string; voice?: string; effort?: string };
/** `efforts`: the levels this model has. Empty: none to choose. Missing: nobody says. */
/** `near`: a voice from where the person's language is. */
export type Choice = { id: string; name: string; efforts?: string[]; gender?: "female" | "male"; near?: boolean };
export type Account = {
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
/** Who hears on this server, with no account. `got`: bytes brought so far, while it comes. */
type Local = { tinyasr: boolean; parakeet: { here: boolean; ready: boolean; got: number | null; total: number; error: string | null } };
/** What the server brings, with no key of the person. `voiceGone`: how much of the month's voice, from 0 to 100; null without a limit. */
type Included = { parts: Kind[]; voiceGone: number | null };
export type State = { accounts: Record<Kind, Account[]>; included: Included; local: Local; ready: boolean } & Record<Part, Chosen | null>;

// What a person would not guess from the provider's name.
const ABOUT: Record<Kind, Record<string, string>> = {
  model: {
    get opencode() { return tr("ai.one_key_for_many_models"); },
    get opencodego() { return tr("ai.the_opencode_go_subscription_subject"); },
    get commandcode() { return tr("ai.one_key_for_many_models_2"); },
    get openrouter() { return tr("ai.one_key_for_many_models_3"); },
    get custom() { return tr("ai.your_own_openai_compatible_server"); },
  },
  hear: {
    get custom() { return tr("ai.any_server_in_openais_format"); },
  },
  speak: {
    get elevenlabs() { return tr("ai.speaks_with_the_voices_of"); },
    get soniox() { return tr("ai.speaks_with_feeling"); },
    get custom() { return tr("ai.any_server_in_openais_format"); },
  },
  decide: {
    get opencodego() { return tr("ai.uses_your_go_subscription_key"); },
    get typesafe() { return tr("ai.home_of_jev_the_most"); },
    get openrouter() { return tr("ai.multiple_decision_models_with_one"); },
    get cloudflare() { return tr("ai.clef_on_workers_ai_find"); },
    get custom() { return tr("ai.your_own_server_using_typesafes"); },
  },
  search: {
    get brave() { return tr("ai.a_search_engine_with_its"); },
    get tavily() { return tr("ai.built_for_agents_includes_the"); },
    get exa() { return tr("ai.searches_by_meaning_and_highlights"); },
    get firecrawl() { return tr("ai.finds_pages_and_returns_their"); },
    get custom() { return tr("ai.your_own_searxng_instance_without"); },
  },
};
const SERVER = { model: "ai.example", hear: "ai.example", speak: "ai.example", decide: "ai.example_decide", search: "ai.example_search" } as const;

export const send = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
});

// Kept when the person leaves the field or presses Enter, not at each letter.
export function Text({ label, hint = label, value, onDone }: { label: string; hint?: string; value: string; onDone: (v: string) => void }) {
  useI18n();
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
export function ModelPicker({ list: from, chosen, onDone }: { list: ReturnType<typeof q.models>; chosen: Chosen; onDone: (v: string, efforts?: string[]) => void }) {
  useI18n();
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
        <Button type="button" variant="secondary" role="combobox" aria-expanded={open} aria-label={tr("ai.model")} className="h-11 w-full min-w-0 justify-between bg-background px-3.5 text-base font-normal">
          <span className={`truncate ${chosen.model ? "" : "text-silver"}`}>{list.find((m) => m.id === chosen.model)?.name ?? (chosen.model || tr("ai.choose_a_model"))}</span>
          <ChevronsUpDown className="text-silver" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder={tr("ai.search_or_enter_a_model")} value={search} onValueChange={setSearch} maxLength={100} />
          <CommandList>
            <CommandEmpty>{isPending ? tr("ai.loading_models") : (error?.message ?? tr("ai.enter_the_model_name"))}</CommandEmpty>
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
                  {tr("ai.use", { value: typed })}
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function VoicePicker({ chosen, onDone }: { chosen: Chosen; onDone: (v: string) => void }) {
  useI18n();
  const { data, isPending } = useQuery(q.voices(chosen.provider));
  const list = data ?? [];
  if (isPending) return <Input aria-label={tr("ai.voice")} value={tr("ai.loading_voices")} disabled readOnly />;
  if (!list.length) return <Text key={chosen.voice} label={tr("ai.voice")} value={chosen.voice ?? ""} onDone={onDone} />;
  const all = chosen.voice && !list.some((v) => v.id === chosen.voice) ? [{ id: chosen.voice, name: chosen.voice }, ...list] : list;
  return (
    <Select value={chosen.voice ?? ""} onValueChange={onDone}>
      <SelectTrigger aria-label={tr("ai.voice")}>
        <SelectValue placeholder={tr("ai.choose_a_voice")} />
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

export function KeyForm({ kind, account: a, onSaved }: { kind: Kind; account: Account; onSaved: (s: State, a: Account) => void }) {
  useI18n();
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(a.baseUrl ?? "");
  const [accountId, setAccountId] = useState(a.accountId ?? "");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = a.id === "custom", names = own && kind === "hear"; // which model writes down the speech

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await api<State>(`/api/ai/accounts/${kind}/${a.id}`, send("PUT", { key, ...(own ? { baseUrl } : {}), ...(names && model.trim() ? { model: model.trim() } : {}), ...(a.account ? { account: accountId } : {}) })), a);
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
          <Label htmlFor="ai-url">{tr("ai.address")}</Label>
          <Input id="ai-url" type="url" placeholder={tr(SERVER[kind])} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </div>
      )}
      {a.account && (
        <div className="grid gap-1">
          <Label htmlFor="ai-account">{tr("ai.account_id")}</Label>
          <Input id="ai-account" autoComplete="off" spellCheck={false} maxLength={64} value={accountId} onChange={(e) => setAccountId(e.target.value)} />
        </div>
      )}
      <div className="grid gap-1">
        <Label htmlFor="ai-key">{own ? tr("ai.key_if_required") : tr("ai.api_key", { value: a.name })}</Label>
        <Input id="ai-key" type="password" autoComplete="off" value={key} maxLength={400} onChange={(e) => setKey(e.target.value)} />
        {a.where && (
          <a href={a.where} target="_blank" rel="noreferrer" className="mt-1 justify-self-start text-sm text-yellow underline-offset-4 hover:underline">
            {tr("ai.get_a_key_from")} {a.name}
          </a>
        )}
      </div>
      {names && (
        <div className="grid gap-1">
          <Label htmlFor="ai-model">{tr("ai.transcription_model")}</Label>
          <Input id="ai-model" autoComplete="off" spellCheck={false} maxLength={100} placeholder={a.does.hear?.model} value={model} onChange={(e) => setModel(e.target.value)} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={busy || (own ? !baseUrl.trim() : !key.trim()) || (a.account && !accountId.trim())}>
          {busy ? tr("ai.checking") : kind === "hear" || kind === "speak" ? tr("ai.test_and_save") : tr("ai.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
