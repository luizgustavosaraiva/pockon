// Registros: what came in by the API, the MCP server and Claude Code's permissions, and how each call went.
import { ScrollText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Empty, Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";

type Call = { id: number; via: "api" | "mcp" | "hook"; by: string; what: string; status: number; why: string | null; ms: number; at: string };
type Answer = { calls: Call[]; more: boolean; today: { calls: number; failed: number } };

const VIA = { api: "API", mcp: "MCP", hook: "Permissões" };
const SHOWN = { all: "Todas as chamadas", failed: "Só as que falharam", api: "Só API", mcp: "Só MCP", hook: "Só permissões" };
type Shown = keyof typeof SHOWN;
const query = (s: Shown) => (s === "all" ? "" : s === "failed" ? "failed=1" : `via=${s}`);

const time = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const took = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);

export function CallsPage() {
  const [shown, setShown] = useState<Shown>("all");
  const [data, setData] = useState<Answer | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Answer>(`/api/calls?${query(shown)}`));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [shown]);
  useEffect(() => {
    load();
  }, [load]);

  const older = async () => {
    const last = data?.calls.at(-1);
    if (!data || !last) return;
    try {
      const r = await api<Answer>(`/api/calls?${query(shown)}&before=${last.id}`);
      setData({ ...r, calls: [...data.calls, ...r.calls] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Page
      title="REGISTROS"
      text="Cada chamada que chegou com uma chave sua ou de um agente conectado. Guardados por 30 dias, sem o texto das mensagens."
      action={
        <Button variant="secondary" onClick={load}>
          Atualizar
        </Button>
      }
    >
      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-silver">
              Últimas 24 horas: <b className="text-paper">{data.today.calls}</b> {data.today.calls === 1 ? "chamada" : "chamadas"},{" "}
              <b className={data.today.failed ? "text-orange" : "text-paper"}>{data.today.failed}</b> com erro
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
          {!data.calls.length ? (
            <Empty icon={ScrollText} title="Nada por aqui" text="Quando um agente ou um sistema seu falar com o Pockon, a chamada aparece nesta lista." />
          ) : (
            <>
            <ul className="mt-4 grid gap-2 md:hidden">
              {data.calls.map((c) => (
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
                  {data.calls.map((c) => (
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
          {data.more && (
            <Button variant="secondary" className="mt-4" onClick={older}>
              Mostrar mais antigas
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

function Result({ c }: { c: Call }) {
  if (c.status < 400) return <span>Certo</span>;
  return (
    <span>
      <span className="font-mono text-orange">{c.status}</span> {c.why}
    </span>
  );
}
