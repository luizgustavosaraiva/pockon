// Ajustes: how the person wants it to be, and how far it goes by itself. Each change is kept at once.
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type Brain, type How, send, useChange } from "@/lib/brain";
import * as q from "@/lib/queries";

const HOURS = Array.from({ length: 24 }, (_, h) => ({ id: String(h), name: `${h}h` }));
const SOUNDS = [0, 1, 2, 3, 5, 10, 20, 50].map((n) => ({ id: String(n), name: n === 0 ? "Nenhum" : `Até ${n}` }));
const NEVER = "never";
const HOW: { id: How; name: string }[] = [
  { id: "ask", name: "Perguntar sempre" },
  { id: "task", name: "Perguntar uma vez por tarefa" },
  { id: "free", name: "Fazer sem perguntar" },
  { id: "never", name: "Nunca fazer" },
];
const CAN: { id: keyof Brain["can"]; name: string; text: string }[] = [
  { id: "read", name: "Abrir e ler arquivos", text: "Só os que estão em Arquivos." },
  { id: "write", name: "Criar e mudar arquivos", text: "A versão de antes fica guardada." },
  { id: "run", name: "Rodar comandos e programas", text: "O gadget mostra o comando antes." },
  { id: "install", name: "Instalar programas", text: "Só no computador dele." },
  { id: "net", name: "Abrir sites", text: "O gadget mostra o endereço." },
];
const ENDS = { asked: "Você aprovou", free: "Rodou sozinho", refused: "Você negou", blocked: "Bloqueado" };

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

      {b.computer && (
      <Group title="O que ele pode fazer">
        <p className="-mt-3 text-sm text-silver">Ele trabalha num computador separado, que só tem os seus arquivos.</p>
        {CAN.map(({ id, name, text }) => (
          <Pick key={id} id={`can-${id}`} name={name} text={text} value={b.can[id]} list={HOW} onPick={(v) => set({ can: { ...b.can, [id]: v as How } })} wide />
        ))}
        <Always name="Apagar, trocar tudo de um arquivo ou enviar para alguém" says="Sempre pergunta" />
        <Always name="Sair da pasta dele, virar administrador, desligar proteções" says="Bloqueado" />
      </Group>
      )}

      {!!b.ran.length && (
        <Group title="O que ele rodou">
          <ul className="-my-2 divide-y divide-raised">
            {b.ran.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <span className="grid min-w-0 gap-1">
                  <code className="text-sm break-words">{r.command}</code>
                  <span className="text-sm text-silver">
                    {r.from ? `${r.from} · ` : ""}{new Date(r.at).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
                <span className={`text-sm ${r.end === "blocked" ? "text-orange" : r.end === "refused" ? "text-dim" : "text-silver"}`}>{ENDS[r.end]}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}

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

const Always = ({ name, says }: { name: string; says: string }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
    <span className="text-sm font-medium">{name}</span>
    <span className="flex items-center gap-2 text-sm text-silver sm:w-72 sm:pl-3">
      <Lock className="size-4 shrink-0" aria-hidden /> {says}
    </span>
  </div>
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
