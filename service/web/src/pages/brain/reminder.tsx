// A reminder, which says, or a routine, which does: its row in the agenda, and the form that makes or changes one.
import { BellRing, CalendarClock, MoreVertical, Pause, Pencil, Play, Plus, RotateCw, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { REPEAT, type Reminder, type Repeat, send, useChange, when } from "@/lib/brain";
import { Tag } from "./parts";

const END = { told: "avisou", nothing: "sem novidade", failed: "não deu certo" };

export function ReminderRow({ r, onEdit }: { r: Reminder; onEdit: () => void }) {
  const change = useChange();
  const name = r.title ?? r.text, Icon = r.paused ? Pause : r.act ? CalendarClock : BellRing;
  return (
    <li className="notch-sm flex items-start gap-3 bg-card px-4 py-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${r.paused ? "text-dim" : "text-orange"}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold break-words">{name}</h3>
        <p className="mt-0.5 text-sm text-silver">
          {r.words}
          {r.gadget && ` · ${r.gadget}`}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-silver empty:hidden">
          {r.paused && <Tag>{r.fails >= 5 ? "pausada: falhou 5 vezes" : r.act ? "pausada" : "pausado"}</Tag>}
          {r.newsOnly && <Tag>só se houver novidade</Tag>}
          {r.own && <Tag>ideia dele</Tag>}
          {r.last?.end && `Última: ${when(r.last.at)}, ${END[r.last.end]}`}
        </p>
        {r.act && r.title && r.title !== r.text && (
          <details className="text-sm">
            <summary className="cursor-pointer py-1 text-silver">O que ele faz</summary>
            <p className="mt-1 break-words whitespace-pre-line">{r.text}</p>
          </details>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Opções de ${name}`}>
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {r.act && (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/run`, send("POST"), "Rodando. O resultado chega no gadget.")}>
              <Play /> Rodar já
            </DropdownMenuItem>
          )}
          {r.paused ? (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/resume`, send("POST"))}>
              <RotateCw /> Continuar
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/pause`, send("POST"))}>
              <Pause /> Pausar
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil /> Editar
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}`, send("DELETE"), r.act ? "Rotina apagada." : "Lembrete apagado.")}>
            <Trash2 /> Apagar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

const WEEK = [["Seg", 1, "segunda"], ["Ter", 2, "terça"], ["Qua", 3, "quarta"], ["Qui", 4, "quinta"], ["Sex", 5, "sexta"], ["Sáb", 6, "sábado"], ["Dom", 0, "domingo"]] as const;
const GAPS = [15, 30, 60, 120, 180, 240, 360, 480, 720];
const gapWords = (m: number) => (m < 60 ? `${m} minutos` : m === 60 ? "1 hora" : `${m / 60} horas`);
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Three hours or more, all as far from one another, are "every so often" again. */
function gapOf(times: string[]): number | null {
  const gap = times.length > 2 ? minutes(times[1]!) - minutes(times[0]!) : 0;
  return GAPS.includes(gap) && times.every((t, i) => !i || minutes(t) - minutes(times[i - 1]!) === gap) ? gap : null;
}

export function ReminderForm({ r, zone, onClose }: { r: Reminder | null; zone: string; onClose: () => void }) {
  const change = useChange();
  // The next whole hour, in the person's time zone.
  const [soon] = useState(() => new Date(Date.now() + 3_600_000).toLocaleString("sv-SE", { timeZone: zone }).slice(0, 13).replace(" ", "T") + ":00");
  const start = r?.startsAt ?? soon, had = r?.times ?? [start.slice(11, 16)], hadGap = gapOf(had);
  const [act, setAct] = useState(r?.act ?? false);
  const [title, setTitle] = useState(r?.title ?? "");
  const [text, setText] = useState(r?.text ?? "");
  const [repeat, setRepeat] = useState<Repeat>(r?.repeat ?? "never");
  const [days, setDays] = useState<number[]>(r?.days ?? []);
  const [date, setDate] = useState(start.slice(0, 10));
  const [times, setTimes] = useState(hadGap ? [had[0]!] : had);
  const [gap, setGap] = useState(hadGap ?? 0); // 0: at the hours chosen
  const [until, setUntil] = useState(hadGap ? had.at(-1)! : "18:00");
  const [newsOnly, setNewsOnly] = useState(r?.newsOnly ?? false);
  const [busy, setBusy] = useState(false);
  const again = repeat !== "never", dated = repeat === "never" || repeat === "weekly" || repeat === "monthly";
  const ready = text.trim().length > 1 && times.every(Boolean) && (!dated || date) && (repeat !== "days" || days.length) && (!gap || !again || minutes(until || "00:00") > minutes(times[0] || "00:00"));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const sorted = [...times].sort();
    const body = {
      title: title.trim() || null, text: text.trim(), act, newsOnly: act && again && newsOnly, repeat, at: `${dated ? date : soon.slice(0, 10)}T${sorted[0]}`,
      ...(repeat === "days" ? { days } : {}),
      ...(again && gap ? { every_minutes: gap, until_time: until } : again && sorted.length > 1 ? { times: sorted } : {}),
    };
    const ok = await change(r ? `/reminders/${r.id}` : "/reminders", send(r ? "PATCH" : "POST", body), r ? "Mudança salva." : act ? "Rotina marcada." : "Lembrete marcado.");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{r ? "Editar" : "Novo na agenda"}</DialogTitle>
          <DialogDescription>Chega em todos os gadgets ligados, na hora de {zone.split("/").pop()!.replace(/_/g, " ")}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Tipo">
            <Button type="button" variant={act ? "secondary" : "default"} aria-pressed={!act} onClick={() => setAct(false)}>
              <BellRing /> Só lembrar
            </Button>
            <Button type="button" variant={act ? "default" : "secondary"} aria-pressed={act} onClick={() => setAct(true)}>
              <CalendarClock /> Fazer
            </Button>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="reminder-text">{act ? "O que ele faz na hora" : "O que lembrar"}</Label>
            <Textarea id="reminder-text" className="min-h-16" placeholder={act ? "Procure as principais notícias do dia e resuma em três frases" : "Tomar o remédio"} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {act && (
            <div className="grid gap-1">
              <Label htmlFor="reminder-title">Nome curto, para o gadget</Label>
              <Input id="reminder-title" placeholder="Notícias do dia" maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          )}
          <div className={`grid gap-4 ${dated ? "sm:grid-cols-2" : ""}`}>
            <div className="grid gap-1">
              <Label htmlFor="reminder-repeat">Repetir</Label>
              <Select value={repeat} onValueChange={(v) => setRepeat(v as Repeat)}>
                <SelectTrigger id="reminder-repeat" className="w-full">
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
            {dated && (
              <div className="grid gap-1">
                <Label htmlFor="reminder-date">{again ? "A partir de" : "Dia"}</Label>
                <Input id="reminder-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            )}
          </div>
          {repeat === "days" && (
            <div className="grid grid-cols-7 gap-1" role="group" aria-label="Dias da semana">
              {WEEK.map(([short, d, long]) => (
                <Button key={d} type="button" variant={days.includes(d) ? "default" : "secondary"} className="px-0 text-xs sm:text-sm" aria-label={long} aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>
                  {short}
                </Button>
              ))}
            </div>
          )}
          {again && (
            <div className="grid gap-1">
              <Label htmlFor="reminder-gap">No dia</Label>
              <Select value={String(gap)} onValueChange={(v) => (setGap(Number(v)), Number(v) && setTimes([times[0]!]))}>
                <SelectTrigger id="reminder-gap" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Em horários certos</SelectItem>
                  {GAPS.map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      A cada {gapWords(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {again && gap ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-1">
                <Label htmlFor="reminder-from">Das</Label>
                <Input id="reminder-from" type="time" value={times[0]} onChange={(e) => setTimes([e.target.value])} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="reminder-until">Até as</Label>
                <Input id="reminder-until" type="time" value={until} onChange={(e) => setUntil(e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="grid gap-1" role="group" aria-label="Horários">
              <Label htmlFor="reminder-time-0">{times.length > 1 ? "Horários" : "Hora"}</Label>
              <div className="flex flex-wrap items-center gap-2">
                {(again ? times : times.slice(0, 1)).map((t, i) => (
                  <span key={i} className="flex items-center">
                    <Input id={`reminder-time-${i}`} aria-label={i ? `Horário ${i + 1}` : undefined} type="time" className="w-28" value={t} onChange={(e) => setTimes(times.map((x, k) => (k === i ? e.target.value : x)))} />
                    {again && times.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" aria-label={`Tirar ${t}`} onClick={() => setTimes(times.filter((_, k) => k !== i))}>
                        <X />
                      </Button>
                    )}
                  </span>
                ))}
                {again && times.length < 24 && (
                  <Button type="button" variant="secondary" onClick={() => setTimes([...times, ""])}>
                    <Plus /> Horário
                  </Button>
                )}
              </div>
            </div>
          )}
          {act && again && (
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="reminder-news" className="grid gap-0.5 font-normal">
                Só avisar se houver novidade
                <span className="text-xs text-silver">Ele compara com o que disse da última vez.</span>
              </Label>
              <Switch id="reminder-news" checked={newsOnly} onCheckedChange={setNewsOnly} />
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy || !ready}>
              {r ? "Salvar" : "Marcar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
