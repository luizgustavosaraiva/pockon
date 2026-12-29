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

const VIA = { api: "API", mcp: "MCP", hook: "Permissões", webhook: "Webhook" };
const SHOWN = { all: "Todas as chamadas", failed: "Só as que falharam", api: "Só API", mcp: "Só MCP", hook: "Só permissões", webhook: "Só webhooks" };
export type Shown = keyof typeof SHOWN;

const time = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const took = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);

export function CallsPage() {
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
      title="REGISTROS"
      text="Cada chamada que chegou com uma chave sua, de um agente conectado ou por um webhook. Guardados por 30 dias, sem o texto das mensagens."
      action={
        <Button variant="secondary" onClick={() => refetch()}>
          Atualizar
        </Button>
      }
    >
      {today && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-silver">
              Últimas 24 horas: <b className="text-paper">{today.calls}</b> {today.calls === 1 ? "chamada" : "chamadas"},{" "}
              <b className={today.failed ? "text-orange" : "text-paper"}>{today.failed}</b> com erro
            </p>
            <Select value={shown} onValueChange={(v) => setShown(v as Shown)}>
              <SelectTrigger className="w-56 bg-card" aria-label="Quais chamadas mostrar">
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
            <Empty icon={ScrollText} title="Nada por aqui" text="Quando um agente ou um sistema seu falar com o Pockon, a chamada aparece nesta lista." />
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
                    <TableHead>Quando</TableHead>
                    <TableHead>Quem</TableHead>
                    <TableHead>Chamada</TableHead>
                    <TableHead>Resultado</TableHead>
                    <TableHead className="text-right">Tempo</TableHead>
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
              Mostrar mais antigas
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

// A webhook that came and did not tell: why.
const KEPT: Record<string, string> = { kept: "Guardado: falta montar o aviso", skipped: "Não avisou: fora da condição", notice: "Avisou" };
function Result({ c }: { c: Call }) {
  if (c.status < 400) return <span>{(c.via === "webhook" && KEPT[c.what]) || "Certo"}</span>;
  return (
    <span>
      <span className="font-mono text-orange">{c.status}</span> {c.why}
    </span>
  );
}
