import { date, number, tr, useI18n } from "@/lib/i18n";
// What the server already brings (docs/voice.md, Included for everyone): no key to type, and the voice is the only choice. Nothing
// here knows who speaks: the voices are the ones the service tells, so another provider needs no other screen.
import { Check, ChevronsUpDown, Ear, Globe, Loader2, type LucideIcon, Play, Scale, Square, TriangleAlert, Volume2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { type Choice, type Kind, send, type State, Text } from "@/components/ai-parts";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

const ROWS: { id: Kind; icon: LucideIcon; name: string; text: string }[] = [
  { id: "hear", icon: Ear, get name() { return tr("ai.transcription"); }, get text() { return tr("ai.turns_what_you_say_into"); } },
  { id: "speak", icon: Volume2, get name() { return tr("ai.voice"); }, get text() { return tr("ai.says_the_answers_aloud"); } },
  { id: "decide", icon: Scale, get name() { return tr("ai.decision"); }, get text() { return tr("ai.judges_what_is_safe"); } },
  { id: "search", icon: Globe, get name() { return tr("ai.search"); }, get text() { return tr("ai.finds_news_weather_prices"); } },
];

export function IncludedSection({ state, onVoice }: { state: State; onVoice: (voice: string) => Promise<void> }) {
  useI18n();
  const { parts, voiceGone } = state.included, now = state.speak, speaks = parts.includes("speak") && now;
  const [open, setOpen] = useState(false);
  const { data: voices, isPending } = useQuery({ ...q.voices(now?.provider ?? ""), enabled: !!speaks });
  const pick = (voice: string) => (setOpen(false), void onVoice(voice));
  let voice: ReactNode = null;
  if (speaks)
    voice = (
      <Button variant="secondary" aria-expanded={open} aria-label={tr("ai.change_the_voice", { value: nameOf(now.voice, voices) })} onClick={() => setOpen(!open)} className="max-w-[45%] min-w-0">
        <span className="truncate">{nameOf(now.voice, voices)}</span> <ChevronsUpDown className="text-silver" />
      </Button>
    );
  return (
    <section aria-labelledby="ai-included" className="notch grid grid-cols-[minmax(0,1fr)] gap-5 bg-card p-5">
      <div>
        <h2 id="ai-included" className="text-lg font-semibold">{tr("ai.already_included")}</h2>
        <p className="mt-1 text-sm text-silver">{tr(speaks ? "ai.comes_ready_pick_the_voice" : "ai.comes_ready_with_no_key")}</p>
      </div>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
        {ROWS.filter((r) => parts.includes(r.id)).map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <div className="notch-sm flex min-w-0 items-center gap-3 bg-raised px-4 py-3">
              <r.icon className="size-5 shrink-0 text-dim" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{r.name}</div>
                <div className="text-xs text-silver">{r.text}</div>
              </div>
              {r.id === "speak" ? voice : <Check className="mr-2 size-5 shrink-0 text-yellow" aria-hidden />}
            </div>
            {r.id === "speak" && open && now && (voices?.length ? <Voices voices={voices} now={now.voice ?? ""} onPick={pick} /> : isPending ? <p className="px-4 text-sm text-silver">{tr("ai.loading_voices")}</p> : <Text label={tr("ai.voice")} value={now.voice ?? ""} onDone={(v) => v && pick(v)} />)}
          </li>
        ))}
      </ul>
      {speaks && voiceGone !== null && <Month gone={voiceGone} />}
    </section>
  );
}

const nameOf = (id = "", voices: Choice[] = []) => voices.find((v) => v.id === id)?.name ?? id;

function Voices({ voices, now, onPick }: { voices: Choice[]; now: string; onPick: (v: string) => void }) {
  useI18n();
  const [trying, setTrying] = useState<{ id: string; plays: boolean } | null>(null);
  const sound = useRef<HTMLAudioElement | null>(null), turn = useRef(0);
  const stop = () => (turn.current++, sound.current?.pause(), (sound.current = null), setTrying(null));
  useEffect(() => () => void (turn.current++, sound.current?.pause()), []);

  const listen = async (id: string) => {
    const again = trying?.id === id;
    stop();
    if (again) return;
    const mine = turn.current;
    setTrying({ id, plays: false });
    try {
      const { audio } = await api<{ audio: string }>("/api/ai/voices/try", send("POST", { voice: id }));
      if (mine !== turn.current) return; // another one was asked for meanwhile
      const a = (sound.current = new Audio(`data:audio/wav;base64,${audio}`));
      a.onended = stop;
      setTrying({ id, plays: true });
      await a.play().catch(() => mine === turn.current && (stop(), toast.error(tr("speakers.your_browser_blocked_playback_press"))));
    } catch (e) {
      if (mine === turn.current) stop(), toast.error((e as Error).message);
    }
  };

  const row = (v: Choice) => {
    const gender = v.gender && tr(v.gender === "female" ? "ai.female" : "ai.male"), on = trying?.id === v.id;
    return (
      <CommandItem key={v.id} value={v.id} keywords={[v.name, gender ?? ""]} aria-checked={v.id === now} onSelect={() => onPick(v.id)} className="gap-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={on ? tr("ai.stop_the_voice") : tr("ai.listen_to", { value: v.name })}
          onKeyDown={(e) => e.stopPropagation()} // Enter here listens, and does not pick
          onClick={(e) => (e.stopPropagation(), void listen(v.id))}
        >
          {on ? trying.plays ? <Square className="text-yellow" /> : <Loader2 className="animate-spin text-yellow" /> : <Play />}
        </Button>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{v.name}</span>
          {gender && <span className="block text-xs text-silver">{gender}</span>}
        </span>
        {v.id === now && <Check className="size-5 text-yellow" />}
      </CommandItem>
    );
  };
  const near = voices.filter((v) => v.near), rest = voices.filter((v) => !v.near);
  return (
    <Command className="notch-sm h-auto rounded-none bg-raised">
      <CommandInput placeholder={tr("ai.search_the_voices", { value: number(voices.length) })} maxLength={100} />
      <CommandList className="max-h-96">
        <CommandEmpty>{tr("ai.no_voice_with_that_name")}</CommandEmpty>
        {near.length > 0 && <CommandGroup heading={tr("ai.voices_near_you")}>{near.map(row)}</CommandGroup>}
        <CommandGroup heading={near.length ? tr("ai.all_the_voices") : undefined}>{rest.map(row)}</CommandGroup>
      </CommandList>
    </Command>
  );
}

function Month({ gone }: { gone: number }) {
  useI18n();
  const over = gone >= 100, near = gone >= 80, d = new Date();
  // The service counts in UTC. Noon keeps it in that month wherever the person is.
  const back = date(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12)), { month: "long" });
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span id="ai-month" className="font-semibold">{tr("ai.voice_used_this_month")}</span>
        <span className={near ? "font-semibold text-orange" : "text-silver"}>{gone}%</span>
      </div>
      <div className="h-2 bg-background" role="meter" aria-labelledby="ai-month" aria-valuenow={gone} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${near ? "bg-orange" : "bg-yellow"}`} style={{ width: `${gone}%` }} />
      </div>
      <p className={`flex items-start gap-2 text-sm ${over ? "" : "text-silver"}`}>
        {over && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-orange" aria-hidden />}
        {tr(over ? "ai.voice_is_over" : near ? "ai.voice_is_near_the_end" : "ai.only_what_the_gadget_says", { month: back })}
      </p>
    </div>
  );
}
