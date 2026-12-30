import { tr, useI18n } from "@/lib/i18n";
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

const END = { get told() { return tr("brain.reminder.notified"); }, get nothing() { return tr("brain.reminder.no_updates"); }, get failed() { return tr("brain.agenda.failed"); } };

export function ReminderRow({ r, onEdit }: { r: Reminder; onEdit: () => void }) {
  useI18n();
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
          {r.paused && <Tag>{r.fails >= 5 ? tr("brain.reminder.paused_after_5_failures") : r.act ? tr("brain.reminder.paused") : tr("brain.reminder.paused_2")}</Tag>}
          {r.newsOnly && <Tag>{tr("brain.reminder.only_if_theres_news")}</Tag>}
          {r.own && <Tag>{tr("brain.agenda.suggested_by_pockon")}</Tag>}
          {r.last?.end && tr("brain.reminder.last_run", { value: when(r.last.at), other: END[r.last.end] })}
        </p>
        {r.act && r.title && r.title !== r.text && (
          <details className="text-sm">
            <summary className="cursor-pointer py-1 text-silver">{tr("brain.reminder.what_it_does")}</summary>
            <p className="mt-1 break-words whitespace-pre-line">{r.text}</p>
          </details>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={tr("brain.reminder.options_for", { value: name })}>
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {r.act && (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/run`, send("POST"), tr("brain.reminder.running_the_result_will_appear"))}>
              <Play /> {tr("brain.reminder.run_now")}
            </DropdownMenuItem>
          )}
          {r.paused ? (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/resume`, send("POST"))}>
              <RotateCw /> {tr("plugins.continue")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}/pause`, send("POST"))}>
              <Pause /> {tr("brain.reminder.pause")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil /> {tr("brain.reminder.edit")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void change(`/reminders/${r.id}`, send("DELETE"), r.act ? tr("brain.reminder.routine_deleted") : tr("brain.reminder.reminder_deleted"))}>
            <Trash2 /> {tr("ai.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

const weekDays = () => [[tr("brain.reminder.mon"), 1, tr("brain.reminder.monday")], [tr("brain.reminder.tue"), 2, tr("brain.reminder.tuesday")], [tr("brain.reminder.wed"), 3, tr("brain.reminder.wednesday")], [tr("brain.reminder.thu"), 4, tr("brain.reminder.thursday")], [tr("brain.reminder.fri"), 5, tr("brain.reminder.friday")], [tr("brain.reminder.sat"), 6, tr("brain.reminder.saturday")], [tr("brain.reminder.sun"), 0, tr("brain.reminder.sunday")]] as const;
const GAPS = [15, 30, 60, 120, 180, 240, 360, 480, 720];
const gapWords = (m: number) => (m < 60 ? tr("brain.reminder.minutes", { value: m }) : m === 60 ? tr("brain.reminder.1_hour") : tr("brain.reminder.hours", { value: m / 60 }));
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Three hours or more, all as far from one another, are "every so often" again. */
function gapOf(times: string[]): number | null {
  const gap = times.length > 2 ? minutes(times[1]!) - minutes(times[0]!) : 0;
  return GAPS.includes(gap) && times.every((t, i) => !i || minutes(t) - minutes(times[i - 1]!) === gap) ? gap : null;
}

export function ReminderForm({ r, zone, onClose }: { r: Reminder | null; zone: string; onClose: () => void }) {
  useI18n();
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
    const ok = await change(r ? `/reminders/${r.id}` : "/reminders", send(r ? "PATCH" : "POST", body), r ? tr("brain.reminder.changes_saved") : act ? tr("brain.reminder.routine_scheduled") : tr("brain.reminder.reminder_set"));
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{r ? tr("brain.reminder.edit") : tr("brain.reminder.new_agenda_item")}</DialogTitle>
          <DialogDescription>{tr("brain.reminder.sent_to_all_linked_gadgets")} {zone.split("/").pop()!.replace(/_/g, " ")}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={tr("brain.memory.type")}>
            <Button type="button" variant={act ? "secondary" : "default"} aria-pressed={!act} onClick={() => setAct(false)}>
              <BellRing /> {tr("brain.reminder.remind_me")}
            </Button>
            <Button type="button" variant={act ? "default" : "secondary"} aria-pressed={act} onClick={() => setAct(true)}>
              <CalendarClock /> {tr("brain.reminder.run_a_task")}
            </Button>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="reminder-text">{act ? tr("brain.reminder.what_to_do_at_that") : tr("brain.memory.what_to_remember")}</Label>
            <Textarea id="reminder-text" className="min-h-16" placeholder={act ? tr("brain.reminder.find_todays_top_stories_and") : tr("brain.reminder.take_medicine")} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {act && (
            <div className="grid gap-1">
              <Label htmlFor="reminder-title">{tr("brain.reminder.short_name_for_the_gadget")}</Label>
              <Input id="reminder-title" placeholder={tr("brain.reminder.daily_news")} maxLength={40} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          )}
          <div className={`grid gap-4 ${dated ? "sm:grid-cols-2" : ""}`}>
            <div className="grid gap-1">
              <Label htmlFor="reminder-repeat">{tr("brain.reminder.repeat")}</Label>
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
                <Label htmlFor="reminder-date">{again ? tr("brain.reminder.starting_on") : tr("brain.reminder.day")}</Label>
                <Input id="reminder-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            )}
          </div>
          {repeat === "days" && (
            <div className="grid grid-cols-7 gap-1" role="group" aria-label={tr("brain.reminder.days_of_the_week")}>
              {weekDays().map(([short, d, long]) => (
                <Button key={d} type="button" variant={days.includes(d) ? "default" : "secondary"} className="px-0 text-xs sm:text-sm" aria-label={long} aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>
                  {short}
                </Button>
              ))}
            </div>
          )}
          {again && (
            <div className="grid gap-1">
              <Label htmlFor="reminder-gap">{tr("brain.reminder.on_day")}</Label>
              <Select value={String(gap)} onValueChange={(v) => (setGap(Number(v)), Number(v) && setTimes([times[0]!]))}>
                <SelectTrigger id="reminder-gap" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">{tr("brain.reminder.at_specific_times")}</SelectItem>
                  {GAPS.map((m) => (
                    <SelectItem key={m} value={String(m)}>
                      {tr("brain.reminder.every")} {gapWords(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {again && gap ? (
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-1">
                <Label htmlFor="reminder-from">{tr("brain.reminder.from")}</Label>
                <Input id="reminder-from" type="time" value={times[0]} onChange={(e) => setTimes([e.target.value])} />
              </div>
              <div className="grid gap-1">
                <Label htmlFor="reminder-until">{tr("brain.reminder.until")}</Label>
                <Input id="reminder-until" type="time" value={until} onChange={(e) => setUntil(e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="grid gap-1" role="group" aria-label={tr("brain.reminder.times")}>
              <Label htmlFor="reminder-time-0">{times.length > 1 ? tr("brain.reminder.times") : tr("brain.reminder.time")}</Label>
              <div className="flex flex-wrap items-center gap-2">
                {(again ? times : times.slice(0, 1)).map((t, i) => (
                  <span key={i} className="flex items-center">
                    <Input id={`reminder-time-${i}`} aria-label={i ? tr("brain.reminder.time_2", { value: i + 1 }) : undefined} type="time" className="w-28" value={t} onChange={(e) => setTimes(times.map((x, k) => (k === i ? e.target.value : x)))} />
                    {again && times.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" aria-label={tr("brain.notes.remove", { value: t })} onClick={() => setTimes(times.filter((_, k) => k !== i))}>
                        <X />
                      </Button>
                    )}
                  </span>
                ))}
                {again && times.length < 24 && (
                  <Button type="button" variant="secondary" onClick={() => setTimes([...times, ""])}>
                    <Plus /> {tr("brain.reminder.time_3")}
                  </Button>
                )}
              </div>
            </div>
          )}
          {act && again && (
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="reminder-news" className="grid gap-0.5 font-normal">
                {tr("brain.reminder.notify_me_only_if_theres")}
                <span className="text-xs text-silver">{tr("brain.reminder.pockon_compares_the_result_with")}</span>
              </Label>
              <Switch id="reminder-news" checked={newsOnly} onCheckedChange={setNewsOnly} />
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy || !ready}>
              {r ? tr("ai.save") : tr("brain.reminder.schedule")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
