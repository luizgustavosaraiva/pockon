import { tr, useI18n } from "@/lib/i18n";
// Agenda: what it will say or do at an hour, and the long works, going on or done.
import { useQuery } from "@tanstack/react-query";
import { BellRing, CalendarClock, Plus, Square, Trash2 } from "lucide-react";
import { useState } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { type Reminder, send, toolWords, useChange, when, type Work } from "@/lib/brain";
import * as q from "@/lib/queries";
import { Asking, Tag } from "./parts";
import { ReminderForm, ReminderRow } from "./reminder";

export function AgendaTab() {
  useI18n();
  const { data: b } = useQuery(q.brain);
  const { data: reminders } = useQuery(q.reminders);
  const { data: works } = useQuery(q.works);
  const change = useChange();
  const [editing, setEditing] = useState<Reminder | "new" | null>(null);
  if (!b || !reminders || !works) return null;
  return (
    <div className="grid gap-8">
      <section className="grid gap-3" aria-labelledby="agenda-reminders">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="agenda-reminders" className="text-lg font-semibold">
            {tr("brain.agenda.routines_and_reminders")}
          </h2>
          <Button onClick={() => setEditing("new")}>
            <Plus /> {tr("brain.agenda.new")}
          </Button>
        </div>
        {!reminders.length ? (
          <Empty icon={BellRing} title={tr("brain.agenda.nothing_scheduled")} text={tr("brain.agenda.ask_your_gadget_remind_me")} />
        ) : (
          <ul className="grid gap-2">
            {reminders.map((r) => (
              <ReminderRow key={r.id} r={r} onEdit={() => setEditing(r)} />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="agenda-works">
        <h2 id="agenda-works" className="text-lg font-semibold">
          {tr("brain.agenda.tasks")}
        </h2>
        {!works.length ? (
          <Empty icon={CalendarClock} title={tr("brain.agenda.no_tasks")} text={tr("brain.agenda.longer_tasks_run_in_the")} />
        ) : (
          <ul className="grid gap-2">
            {works.map((w) => (
              <WorkRow key={w.id} w={w} onStop={() => void change(`/works/${w.id}/cancel`, send("POST"), tr("brain.agenda.task_stopped"))} onErase={() => void change(`/works/${w.id}`, send("DELETE"), tr("brain.agenda.task_deleted"))} />
            ))}
          </ul>
        )}
      </section>
      {editing && <ReminderForm r={editing === "new" ? null : editing} zone={b.timeZone} onClose={() => setEditing(null)} />}
    </div>
  );
}

const STATE = { get waiting() { return tr("brain.agenda.queued"); }, get working() { return tr("brain.agenda.in_progress"); }, get done() { return tr("brain.agenda.ready"); }, get failed() { return tr("brain.agenda.failed"); }, get cancelled() { return tr("brain.agenda.stopped"); } };

function WorkRow({ w, onStop, onErase }: { w: Work; onStop: () => void; onErase: () => void }) {
  useI18n();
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
            {w.own && <Tag>{tr("brain.agenda.suggested_by_pockon")}</Tag>}
          </p>
        </div>
        {on ? (
          <Button variant="secondary" size="sm" className="h-10" onClick={onStop}>
            <Square /> {tr("brain.agenda.stop")}
          </Button>
        ) : (
          <Button variant="ghost" size="icon" aria-label={tr("brain.agenda.delete_task", { value: w.title })} onClick={onErase}>
            <Trash2 />
          </Button>
        )}
      </div>
      {on && <Asking w={w} />}
      {on && w.doing && !w.ask && <p className="animate-pulse text-sm break-words text-silver">{w.doing}</p>}
      {w.why && <p className="text-sm text-orange">{w.why}</p>}
      {w.result && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-silver">{tr("brain.agenda.view_result")}</summary>
          <p className="mt-1 break-words whitespace-pre-line">{w.result}</p>
          {w.source && <p className="mt-1 text-xs break-words text-silver">{tr("brain.agenda.source")} {w.source}</p>}
        </details>
      )}
      {w.tools.length > 0 && (
        <details className="text-xs text-silver">
          <summary className="cursor-pointer py-1">{tr("brain.agenda.steps")}{w.tools.length})</summary>
          <ul className="mt-1 grid gap-1">
            {w.tools.map((t, i) => (
              <li key={i} className="break-words">
                {toolWords(t)}
                {!t.ok && <span className="text-orange"> {tr("brain.agenda.failed_2")}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
