import { tr, dateTime, decimal, useI18n } from "@/lib/i18n";
// Registros: what came in by the API, the MCP server and Claude Code's permissions, and how each call went.
import { ScrollText } from "lucide-react";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Empty, Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as q from "@/lib/queries";

type Call = { id: number; via: "api" | "mcp" | "hook" | "webhook"; by: string; what: string; status: number; why: string | null; ms: number; at: string };
export type Answer = { calls: Call[]; more: boolean; today: { calls: number; failed: number } };

const VIA = { api: "API", mcp: "MCP", get hook() { return tr("calls.permissions"); }, get webhook() { return tr("calls.webhook"); } };
const SHOWN = { get all() { return tr("calls.all_calls"); }, get failed() { return tr("calls.failed_only"); }, get api() { return tr("calls.api_only"); }, get mcp() { return tr("calls.mcp_only"); }, get hook() { return tr("calls.permissions_only"); }, get webhook() { return tr("calls.webhooks_only"); } };
export type Shown = keyof typeof SHOWN;

const time = (iso: string) => dateTime(new Date(iso), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const took = (ms: number) => (ms < 1000 ? `${ms} ms` : `${decimal(ms / 1000)} s`);

export function CallsPage() {
  useI18n();
  const [shown, setShown] = useState<Shown>("all");
  // Another filter keeps the list in place until its own arrives.
  const { data, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isPlaceholderData } = useInfiniteQuery({
    ...q.calls(shown),
    placeholderData: keepPreviousData,
  });
  const today = data?.pages[0]?.today;
  const calls = data?.pages.flatMap((p) => p.calls) ?? [];

  return (
    <Page
      title={tr("calls.logs")}
      text={tr("calls.every_call_made_with_one")}
      action={
        <Button variant="secondary" onClick={() => refetch()}>
          {tr("plugins.update")}
        </Button>
      }
    >
      {today && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-silver">
              {tr("calls.last_24_hours")} <b className="text-paper">{today.calls}</b> {today.calls === 1 ? tr("calls.call") : tr("calls.calls")},{" "}
              <b className={today.failed ? "text-orange" : "text-paper"}>{today.failed}</b> {tr("calls.failed")}
            </p>
            <Select value={shown} onValueChange={(v) => setShown(v as Shown)}>
              <SelectTrigger className="w-56 bg-card" aria-label={tr("calls.which_calls_to_show")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(SHOWN).map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!calls.length ? (
            <Empty icon={ScrollText} title={tr("calls.nothing_here_yet")} text={tr("calls.calls_appear_here_when_an")} />
          ) : (
            <>
            <ul className="mt-4 grid gap-2 md:hidden">
              {calls.map((c) => (
                <li key={c.id} className="notch-sm grid gap-1 bg-card px-4 py-3 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{c.by}</span>
                    <span className="text-xs text-silver">{time(c.at)}</span>
                  </div>
                  <div className="text-xs text-silver">
                    {VIA[c.via]} · <span className="font-mono">{c.what}</span> · {took(c.ms)}
                  </div>
                  <Result c={c} />
                </li>
              ))}
            </ul>
            <div className="notch mt-4 hidden bg-card px-2 py-1 md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tr("calls.when")}</TableHead>
                    <TableHead>{tr("calls.who")}</TableHead>
                    <TableHead>{tr("calls.call_2")}</TableHead>
                    <TableHead>{tr("calls.result")}</TableHead>
                    <TableHead className="text-right">{tr("calls.time")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {calls.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="text-silver">{time(c.at)}</TableCell>
                      <TableCell>
                        {c.by} <span className="text-xs text-silver">{VIA[c.via]}</span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{c.what}</TableCell>
                      <TableCell className="min-w-56 whitespace-normal">
                        <Result c={c} />
                      </TableCell>
                      <TableCell className="text-right text-silver">{took(c.ms)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </>
          )}
          {hasNextPage && (
            <Button variant="secondary" className="mt-4" disabled={isFetchingNextPage || isPlaceholderData} onClick={() => fetchNextPage()}>
              {tr("brain.talk.show_older_messages")}
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

// A webhook that came and did not tell: why.
const KEPT: Record<string, string> = { get kept() { return tr("calls.saved_finish_setting_up_the"); }, get skipped() { return tr("calls.no_notice_condition_not_met"); }, get notice() { return tr("calls.notice_sent"); } };
function Result({ c }: { c: Call }) {
  useI18n();
  if (c.status < 400) return <span>{(c.via === "webhook" && KEPT[c.what]) || tr("calls.ok")}</span>;
  return (
    <span>
      <span className="font-mono text-orange">{c.status}</span> {c.why}
    </span>
  );
}
