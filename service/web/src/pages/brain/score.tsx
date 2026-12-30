import { rich, tr, date, decimal, useI18n } from "@/lib/i18n";
// Placar: whether it is getting better, from what is already recorded. No model is asked for any of it.
import { useQuery } from "@tanstack/react-query";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as q from "@/lib/queries";

const LEAST = 10; // with fewer answers a percentage says nothing
const part = (n: number, all: number) => (all ? `${Math.round((n / all) * 100)}%` : "–");
const count = (n: number) => tr("brain.score.answers", { n });

export function ScoreTab() {
  useI18n();
  const { data: s } = useQuery(q.score);
  if (!s) return null;
  const facts = [
    { name: tr("brain.score.needed_correction"), value: part(s.all.wrong, s.all.answers), text: tr("ai.of", { value: s.all.wrong, other: count(s.all.answers) }) },
    { name: tr("brain.score.you_rated_as_good"), value: String(s.all.good), text: tr("brain.score.with_a_thumbs_up_in") },
    { name: tr("brain.score.response_time"), value: s.usualMs ? `${decimal(s.usualMs / 1000)} s` : "–", text: tr("brain.score.time_to_finish_answering_half") },
    { name: tr("brain.score.memories_used"), value: part(s.memories.used, s.memories.all), text: tr("ai.of", { value: s.memories.used, other: s.memories.all }) },
    { name: tr("brain.score.skills_used"), value: part(s.skills.used, s.skills.all), text: tr("ai.of", { value: s.skills.used, other: s.skills.all }) },
    { name: tr("brain.score.failed_actions"), value: part(s.tools.failed, s.tools.all), text: tr("ai.of", { value: s.tools.failed, other: s.tools.all }) },
    { name: tr("brain.score.completed_tasks"), value: String(s.works.done), text: s.works.failed ? tr("brain.score.failed", { value: s.works.failed }) : tr("brain.score.none_failed") },
  ];
  const weeks = s.weeks.filter((w) => w.answers);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-silver">{tr("brain.score.last_8_weeks_a_correction")}</p>
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {facts.map((f) => (
          <div key={f.name} className="notch-sm grid content-start gap-1 bg-card p-4">
            <dt className="text-sm text-silver">{f.name}</dt>
            <dd className="text-2xl font-semibold">{f.value}</dd>
            <dd className="text-xs text-silver">{f.text}</dd>
          </div>
        ))}
      </dl>
      <section className="notch grid gap-2 bg-card p-5">
        <h2 className="font-semibold">{tr("brain.score.is_memory_helping")}</h2>
        <p className="text-sm">
          {s.withMemory.answers < LEAST || s.without.answers < LEAST ? (
            tr("brain.score.too_early_to_tell_at", { value: LEAST, other: s.withMemory.answers, detail: s.without.answers })
          ) : (
            rich("brain.score.comparison", {
              with: <b>{part(s.withMemory.wrong, s.withMemory.answers)}</b>,
              without: <b>{part(s.without.wrong, s.without.answers)}</b>,
            })
          )}
        </p>
      </section>
      {weeks.length > 0 && (
        <section className="notch bg-card px-3 py-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tr("brain.score.week_of")}</TableHead>
                <TableHead className="text-right">{tr("brain.score.answers_2")}</TableHead>
                <TableHead className="text-right">{tr("brain.score.corrected")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {weeks.map((w) => (
                <TableRow key={w.from}>
                  <TableCell>{date(new Date(w.from + "T12:00:00"), { day: "2-digit", month: "2-digit" })}</TableCell>
                  <TableCell className="text-right">{w.answers}</TableCell>
                  <TableCell className="text-right">
                    {w.wrong} <span className="text-silver">({part(w.wrong, w.answers)})</span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </div>
  );
}
