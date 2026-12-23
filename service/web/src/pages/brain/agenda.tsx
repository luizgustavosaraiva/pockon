// Agenda: what it will say or do at an hour, and the long works, going on or done.
import { useQuery } from "@tanstack/react-query";
import { BellRing, CalendarClock, Plus, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { type Brain, REPEAT, type Repeat, send, toolWords, useChange, when, type Work } from "@/lib/brain";
import * as q from "@/lib/queries";
import { Asking, Tag } from "./parts";

export function AgendaTab() {
  const { data: b } = useQuery(q.brain);
  const { data: reminders } = useQuery(q.reminders);
  const { data: works } = useQuery(q.works);
  const change = useChange();
  const [adding, setAdding] = useState(false);
  if (!b || !reminders || !works) return null;
  return (
    <div className="grid gap-8">
      <section className="grid gap-3" aria-labelledby="agenda-reminders">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="agenda-reminders" className="text-lg font-semibold">
            Lembretes
          </h2>
          <Button onClick={() => setAdding(true)}>
            <Plus /> Novo lembrete
          </Button>
        </div>
        {!reminders.length ? (
          <Empty icon={BellRing} title="Nada marcado" text="Peça no gadget: “me lembra de tomar o remédio às oito, todo dia”. Ou “toda manhã, me diga o tempo”." />
        ) : (
          <ul className="grid gap-2">
            {reminders.map((r) => (
              <li key={r.id} className="notch-sm flex items-start gap-3 bg-card px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{r.text}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-silver">
                    {new Date(r.nextAt).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: b.timeZone })}
                    {r.repeat !== "never" && ` · ${REPEAT[r.repeat].toLowerCase()}`}
                    {r.gadget && ` · ${r.gadget}`}
                    {r.act && <Tag>ele faz e manda o resultado</Tag>}
                    {r.own && <Tag>ideia dele</Tag>}
                  </p>
                </div>
                <Button variant="ghost" size="icon" aria-label={`Cancelar o lembrete: ${r.text}`} onClick={() => void change(`/reminders/${r.id}`, send("DELETE"), "Lembrete cancelado.")}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="agenda-works">
        <h2 id="agenda-works" className="text-lg font-semibold">
          Trabalhos
        </h2>
        {!works.length ? (
          <Empty icon={CalendarClock} title="Nenhum trabalho" text="O que demora é feito por trás, e o resultado chega em um cartão. Peça: “compare três celulares até dois mil reais”." />
        ) : (
          <ul className="grid gap-2">
            {works.map((w) => (
              <WorkRow key={w.id} w={w} onStop={() => void change(`/works/${w.id}/cancel`, send("POST"), "Trabalho parado.")} onErase={() => void change(`/works/${w.id}`, send("DELETE"), "Trabalho apagado.")} />
            ))}
          </ul>
        )}
      </section>
      <Add key={String(adding)} open={adding} onClose={() => setAdding(false)} b={b} />
    </div>
  );
}

const STATE = { waiting: "na fila", working: "em andamento", done: "pronto", failed: "não deu certo", cancelled: "parado" };

function WorkRow({ w, onStop, onErase }: { w: Work; onStop: () => void; onErase: () => void }) {
  const on = w.state === "waiting" || w.state === "working";
  return (
    <li className="notch-sm grid gap-2 bg-card px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{w.title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-silver">
            <Tag strong={on}>{STATE[w.state]}</Tag>
            {when(w.createdAt)}
            {w.gadget && ` · ${w.gadget}`}
            {w.own && <Tag>ideia dele</Tag>}
          </p>
        </div>
        {on ? (
          <Button variant="secondary" size="sm" className="h-10" onClick={onStop}>
            <Square /> Parar
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label={`Apagar o trabalho ${w.title}`} onClick={onErase}>
            <Trash2 />
          </Button>
        )}
      </div>
      {on && <Asking w={w} />}
      {on && w.doing && !w.ask && <p className="animate-pulse text-sm break-words text-silver">{w.doing}</p>}
      {w.why && <p className="text-sm text-orange">{w.why}</p>}
      {w.result && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-silver">Ver o resultado</summary>
          <p className="mt-1 break-words whitespace-pre-line">{w.result}</p>
        </details>
      )}
      {w.tools.length > 0 && (
        <details className="text-xs text-silver">
          <summary className="cursor-pointer py-1">Passos ({w.tools.length})</summary>
          <ul className="mt-1 grid gap-1">
            {w.tools.map((t, i) => (
              <li key={i} className="break-words">
                {toolWords(t)}
                {!t.ok && <span className="text-orange"> (não funcionou)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function Add({ open, onClose, b }: { open: boolean; onClose: () => void; b: Brain }) {
  const change = useChange();
  const [text, setText] = useState("");
  const [at, setAt] = useState("");
  const [repeat, setRepeat] = useState<Repeat>("never");
  const [act, setAct] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change("/reminders", send("POST", { text, at, repeat, act }), "Lembrete marcado.");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Novo lembrete</DialogTitle>
          <DialogDescription>Chega com som em todos os gadgets ligados, na hora de {b.timeZone.split("/").pop()!.replace(/_/g, " ")}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="reminder-text">{act ? "O que fazer" : "O que lembrar"}</Label>
            <Textarea id="reminder-text" className="min-h-16" placeholder={act ? "Diga o tempo de hoje em Recife" : "Tomar o remédio"} maxLength={280} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label htmlFor="reminder-at">Quando</Label>
              <Input id="reminder-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="reminder-repeat">Repetir</Label>
              <Select value={repeat} onValueChange={(v) => setRepeat(v as Repeat)}>
                <SelectTrigger id="reminder-repeat">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(REPEAT).map(([id, name]) => (
                    <SelectItem key={id} value={id}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="reminder-act" className="font-normal">
              Ele faz isso na hora e manda o resultado
            </Label>
            <Switch id="reminder-act" checked={act} onCheckedChange={setAct} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || text.trim().length < 2 || !at}>
              Marcar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
