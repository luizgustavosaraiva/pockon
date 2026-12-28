// Ajustes: how the person wants it to be, and how far it goes by itself. Each change is kept at once.
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type Brain, send, useChange } from "@/lib/brain";
import * as q from "@/lib/queries";

const HOURS = Array.from({ length: 24 }, (_, h) => ({ id: String(h), name: `${h}h` }));
const SOUNDS = [0, 1, 2, 3, 5, 10, 20, 50].map((n) => ({ id: String(n), name: n === 0 ? "Nenhum" : `Até ${n}` }));
const NEVER = "never";
const RUNS = [{ id: "ask", name: "Perguntar sempre" }, { id: "once", name: "Perguntar uma vez por tarefa" }, { id: "free", name: "Rodar sem perguntar" }, { id: "never", name: "Nunca rodar" }];

export function SettingsTab() {
  const { data: b } = useQuery(q.brain);
  const change = useChange();
  if (!b) return null;
  const set = (s: Partial<Brain>) => void change("", send("PATCH", s));
  const quiet = b.quietFrom !== b.quietTo;
  const zones = [...new Set([b.timeZone, b.serverZone, Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf("timeZone")])];
  const sounds = SOUNDS.some((s) => s.id === String(b.soundsPerDay)) ? SOUNDS : [...SOUNDS, { id: String(b.soundsPerDay), name: `Até ${b.soundsPerDay}` }];
  return (
    <div className="grid gap-4">
      <Instructions key={b.instructions} now={b.instructions} onSave={(instructions) => change("", send("PATCH", { instructions }), "Instruções salvas.")} />

      <Group title="Memória">
        <Toggle id="remembers" name="Lembrar entre conversas" text="Desligado, ele não usa nem guarda nada. O que já existe fica parado aqui." on={b.remembers} onSet={(remembers) => set({ remembers })} />
        <Toggle id="learns" name="Aprender sozinho" text="Dois minutos depois da conversa, separa o que vale lembrar. Nunca troca algo que você disse: pergunta qual vale." on={b.learns} disabled={!b.remembers} onSet={(learns) => set({ learns })} />
      </Group>

      <Group title="Iniciativa">
        <Toggle id="proactive" name="Ter ideias próprias" text="Marca lembretes do que ouviu, como uma consulta que você comentou. Tudo aparece na Agenda." on={b.proactive} onSet={(proactive) => set({ proactive })} />
        <Pick id="sounds" name="Avisos dele com som, por dia" text="Passando disso, chegam em silêncio. O que você pediu sempre toca." value={String(b.soundsPerDay)} list={sounds} onPick={(v) => set({ soundsPerDay: Number(v) })} />
        <Pick
          id="quiet-from"
          name="Silêncio a partir de"
          text="Só para os avisos dele. Um lembrete seu toca na hora marcada."
          value={quiet ? String(b.quietFrom) : NEVER}
          list={[{ id: NEVER, name: "Sem horário" }, ...HOURS]}
          onPick={(v) => set(v === NEVER ? { quietFrom: 0, quietTo: 0 } : { quietFrom: Number(v), quietTo: quiet && Number(v) !== b.quietTo ? b.quietTo : (Number(v) + 10) % 24 })}
        />
        {quiet && <Pick id="quiet-to" name="Até" value={String(b.quietTo)} list={HOURS.filter((h) => h.id !== String(b.quietFrom))} onPick={(v) => set({ quietTo: Number(v) })} />}
        <Toggle id="day" name="Resumo do dia" text="Um cartão com os lembretes de hoje e o que ficou em aberto." on={b.day} onSet={(day) => set({ day })} />
        {b.day && <Pick id="day-hour" name="Hora do resumo" value={String(b.dayHour)} list={HOURS} onPick={(v) => set({ dayHour: Number(v) })} />}
      </Group>

      <Group title="Programas e arquivos">
        <Pick
          id="runs"
          name="Rodar programas"
          text="Para ler planilhas e montar relatórios, num computador só dos seus arquivos."
          value={b.runs}
          list={RUNS}
          onPick={(v) => set({ runs: v as Brain["runs"] })}
          wide
        />
        {b.runs !== "never" && (
          <Toggle id="runs-net" name="Internet sem perguntar" text="Desligado, você aprova no gadget cada site que um programa quiser abrir." on={b.runsNet} onSet={(runsNet) => set({ runsNet })} />
        )}
      </Group>

      <Group title="Como funciona">
        <Toggle id="picks" name="Escolher o modelo pela pergunta" text="Pergunta simples vai para o modelo rápido, e a difícil ganha mais tempo para pensar. Precisa de uma conta de decisão, em IA." on={b.picksModel} onSet={(picksModel) => set({ picksModel })} />
        <Pick id="zone" name="Fuso horário" text="A hora dos lembretes e do silêncio." value={b.timeZone} list={zones.map((z) => ({ id: z, name: z.replace(/_/g, " ") }))} onPick={(timeZone) => set({ timeZone })} wide />
      </Group>

      {b.summary && (
        <Group title="Resumo da conversa">
          <p className="text-sm whitespace-pre-line text-silver">{b.summary}</p>
        </Group>
      )}
    </div>
  );
}

function Instructions({ now, onSave }: { now: string; onSave: (s: string) => Promise<boolean> }) {
  const [text, setText] = useState(now);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="notch grid gap-3 bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSave(text.trim());
        setBusy(false);
      }}
    >
      <Label htmlFor="brain-instructions" className="text-lg font-semibold">
        Como ele deve ser
      </Label>
      <p className="text-sm text-silver">Vale em toda resposta, em todos os gadgets.</p>
      <Textarea id="brain-instructions" placeholder="Me chame de Bia. Seja direto. Quando falar de dinheiro, use reais." maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" className="justify-self-end" disabled={busy || text.trim() === now}>
        Salvar
      </Button>
    </form>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="notch grid gap-5 bg-card p-5" aria-label={title}>
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>
);

function Toggle({ id, name, text, on, disabled, onSet }: { id: string; name: string; text: string; on: boolean; disabled?: boolean; onSet: (on: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1">
        <Label htmlFor={`brain-${id}`}>{name}</Label>
        <p id={`brain-${id}-text`} className="text-sm text-silver">
          {text}
        </p>
      </div>
      <Switch id={`brain-${id}`} aria-describedby={`brain-${id}-text`} checked={on} disabled={disabled} onCheckedChange={onSet} />
    </div>
  );
}

function Pick({ id, name, text, value, list, onPick, wide }: { id: string; name: string; text?: string; value: string; list: { id: string; name: string }[]; onPick: (v: string) => void; wide?: boolean }) {
  return (
    <div className={`flex flex-wrap justify-between gap-x-4 gap-y-2 ${text ? "items-start" : "items-center"}`}>
      <div className="grid gap-1">
        <Label htmlFor={`brain-${id}`}>{name}</Label>
        {text && <p className="text-sm text-silver">{text}</p>}
      </div>
      <Select value={value} onValueChange={onPick}>
        <SelectTrigger id={`brain-${id}`} className={wide ? "w-full sm:w-72" : "w-40"}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          {list.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
