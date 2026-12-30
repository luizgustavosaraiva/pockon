import { tr, language, time, dateTime, useI18n } from "@/lib/i18n";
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

const hours = () => Array.from({ length: 24 }, (_, h) => ({ id: String(h), name: language() === "en" ? time(new Date(2000, 0, 1, h), { hour: "numeric" }) : `${h}h` }));
const soundOptions = () => [0, 1, 2, 3, 5, 10, 20, 50].map((n) => ({ id: String(n), name: n === 0 ? tr("brain.settings.none") : tr("brain.settings.up_to", { value: n }) }));
const NEVER = "never";
const HOW: { id: How; name: string }[] = [
  { id: "ask", get name() { return tr("brain.settings.always_ask"); } },
  { id: "task", get name() { return tr("brain.settings.ask_once_per_task"); } },
  { id: "free", get name() { return tr("brain.settings.proceed_without_asking"); } },
  { id: "never", get name() { return tr("brain.settings.never_allow"); } },
];
const CAN: { id: keyof Brain["can"]; name: string; text: string }[] = [
  { id: "read", get name() { return tr("brain.settings.open_and_read_files"); }, get text() { return tr("brain.settings.only_files_in_files"); } },
  { id: "write", get name() { return tr("brain.settings.create_and_edit_files"); }, get text() { return tr("brain.settings.the_previous_version_is_saved"); } },
  { id: "run", get name() { return tr("brain.settings.run_commands_and_programs"); }, get text() { return tr("brain.settings.calculations_spreadsheets_reports_and_more"); } },
  { id: "install", get name() { return tr("brain.settings.install_programs"); }, get text() { return tr("brain.settings.only_on_pockons_computer"); } },
  { id: "net", get name() { return tr("brain.settings.open_websites"); }, get text() { return tr("brain.settings.to_download_what_the_task"); } },
  { id: "danger", get name() { return tr("brain.settings.risky_or_suspicious_actions"); }, get text() { return tr("brain.settings.deleting_existing_items_sending_files"); } },
];
const ENDS = { get asked() { return tr("brain.settings.you_approved"); }, get free() { return tr("brain.settings.ran_automatically"); }, get refused() { return tr("brain.settings.you_denied"); }, get blocked() { return tr("brain.settings.blocked"); } };

export function SettingsTab() {
  useI18n();
  const { data: b } = useQuery(q.brain);
  const change = useChange();
  if (!b) return null;
  const set = (s: Partial<Brain>) => void change("", send("PATCH", s));
  const quiet = b.quietFrom !== b.quietTo;
  const zones = [...new Set([b.timeZone, b.serverZone, Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf("timeZone")])];
  const choices = soundOptions();
  const sounds = choices.some((s) => s.id === String(b.soundsPerDay)) ? choices : [...choices, { id: String(b.soundsPerDay), name: tr("brain.settings.up_to", { value: b.soundsPerDay }) }];
  return (
    <div className="grid gap-4">
      <Instructions key={b.instructions} now={b.instructions} onSave={(instructions) => change("", send("PATCH", { instructions }), tr("brain.settings.instructions_saved"))} />

      <Group title={tr("brain.index.memory")}>
        <Toggle id="remembers" name={tr("brain.settings.remember_across_conversations")} text={tr("brain.settings.when_off_pockon_wont_use")} on={b.remembers} onSet={(remembers) => set({ remembers })} />
        <Toggle id="learns" name={tr("brain.settings.learn_automatically")} text={tr("brain.settings.two_minutes_after_a_conversation")} on={b.learns} disabled={!b.remembers} onSet={(learns) => set({ learns })} />
      </Group>

      <Group title={tr("brain.settings.initiative")}>
        <Toggle id="proactive" name={tr("brain.settings.suggest_ideas")} text={tr("brain.settings.sets_reminders_based_on_what")} on={b.proactive} onSet={(proactive) => set({ proactive })} />
        <Pick id="sounds" name={tr("brain.settings.daily_notices_with_sound")} text={tr("brain.settings.extra_notices_arrive_silently_anything")} value={String(b.soundsPerDay)} list={sounds} onPick={(v) => set({ soundsPerDay: Number(v) })} />
        <Pick
          id="quiet-from"
          name={tr("brain.settings.quiet_hours_start")}
          text={tr("brain.settings.only_applies_to_pockons_own")}
          value={quiet ? String(b.quietFrom) : NEVER}
          list={[{ id: NEVER, name: tr("brain.settings.no_schedule") }, ...hours()]}
          onPick={(v) => set(v === NEVER ? { quietFrom: 0, quietTo: 0 } : { quietFrom: Number(v), quietTo: quiet && Number(v) !== b.quietTo ? b.quietTo : (Number(v) + 10) % 24 })}
        />
        {quiet && <Pick id="quiet-to" name={tr("brain.settings.until")} value={String(b.quietTo)} list={hours().filter((h) => h.id !== String(b.quietFrom))} onPick={(v) => set({ quietTo: Number(v) })} />}
        <Toggle id="day" name={tr("brain.settings.daily_summary")} text={tr("brain.settings.a_card_with_todays_reminders")} on={b.day} onSet={(day) => set({ day })} />
        {b.day && <Pick id="day-hour" name={tr("brain.settings.summary_time")} value={String(b.dayHour)} list={hours()} onPick={(v) => set({ dayHour: Number(v) })} />}
      </Group>

      {b.computer && (
      <Group title={tr("brain.settings.what_pockon_can_do")}>
        <p className="-mt-3 text-sm text-silver">{tr("brain.settings.pockon_completes_tasks_on_a")}</p>
        {CAN.map(({ id, name, text }) => (
          <Pick key={id} id={`can-${id}`} name={name} text={text} value={b.can[id]} list={HOW} onPick={(v) => set({ can: { ...b.can, [id]: v as How } })} wide />
        ))}
        <Always name={tr("brain.settings.leave_its_folder_gain_administrator")} says={tr("brain.settings.blocked")} />
      </Group>
      )}

      {!!b.ran.length && (
        <Group title={tr("brain.settings.what_pockon_ran")}>
          <ul className="-my-2 divide-y divide-raised">
            {b.ran.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <span className="grid min-w-0 gap-1">
                  <code className="text-sm break-words">{r.command}</code>
                  <span className="text-sm text-silver">
                    {r.from ? `${r.from} · ` : ""}{dateTime(new Date(r.at), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
                <span className={`text-sm ${r.end === "blocked" ? "text-orange" : r.end === "refused" ? "text-dim" : "text-silver"}`}>{ENDS[r.end]}</span>
              </li>
            ))}
          </ul>
        </Group>
      )}

      <Group title={tr("brain.settings.how_it_works")}>
        <Toggle id="picks" name={tr("brain.settings.choose_a_model_based_on")} text={tr("brain.settings.simple_questions_go_to_the")} on={b.picksModel} onSet={(picksModel) => set({ picksModel })} />
        <Pick id="zone" name={tr("brain.settings.time_zone")} text={tr("brain.settings.time_zone_for_reminders_and")} value={b.timeZone} list={zones.map((z) => ({ id: z, name: z.replace(/_/g, " ") }))} onPick={(timeZone) => set({ timeZone })} wide />
      </Group>

      {b.summary && (
        <Group title={tr("brain.settings.conversation_summary")}>
          <p className="text-sm whitespace-pre-line text-silver">{b.summary}</p>
        </Group>
      )}
    </div>
  );
}

function Instructions({ now, onSave }: { now: string; onSave: (s: string) => Promise<boolean> }) {
  useI18n();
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
        {tr("brain.settings.how_pockon_should_respond")}
      </Label>
      <p className="text-sm text-silver">{tr("brain.settings.applies_to_every_answer_on")}</p>
      <Textarea id="brain-instructions" placeholder={tr("brain.settings.call_me_bia_be_direct")} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" className="justify-self-end" disabled={busy || text.trim() === now}>
        {tr("ai.save")}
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
  useI18n();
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
  useI18n();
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
