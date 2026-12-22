// Agentes: the ones let in through the browser (docs/mcp.md), what each may do and which gadgets it reaches.
import { Bot, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { Choice, Gadget } from "@/components/gadget-picker";
import { Empty, Page } from "@/components/page";
import { PickDialog, type Picking, Reaches, when } from "@/components/reach";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { go } from "@/lib/route";

type Connection = { id: string; name: string; scopes: string[]; gadgets: Choice; createdAt: string; lastUsedAt: string | null };

export function AgentsPage() {
  const [agents, setAgents] = useState<Connection[] | null>(null);
  const [gadgets, setGadgets] = useState<Gadget[]>([]);
  const [picking, setPicking] = useState<Picking | null>(null);
  const [cutting, setCutting] = useState<Connection | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await api<{ connections: Connection[]; gadgets: Gadget[] }>("/api/connections");
      setAgents(a.connections);
      setGadgets(a.gadgets);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  // The agent connects in another tab or in the terminal: the list is up to date when the person comes back.
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [load]);

  const cut = async (a: Connection) => {
    try {
      await api(`/api/connections/${a.id}`, { method: "DELETE" });
      toast.success(`${a.name} foi desconectado.`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const connect = (
    <Button onClick={() => go("/desenvolvedor/mcp")}>
      <Plus /> Conectar um agente
    </Button>
  );
  return (
    <Page
      title="AGENTES"
      text="Quem você já deixou falar com os seus gadgets, como o Claude Code e o Codex. Eles mandam avisos e pedem aprovações."
      action={agents?.length ? connect : undefined}
    >
      {agents?.length === 0 && (
        <Empty icon={Bot} title="Nenhum agente conectado" text="Conecte o Claude Code, o Claude, o Codex ou outro agente: você permite pelo navegador, sem copiar chave.">
          {connect}
        </Empty>
      )}
      {!!agents?.length && (
        <ul className="mt-4 grid gap-2">
          {agents.map((a) => (
            <li key={a.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
              <Bot className="size-5 shrink-0 text-yellow" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{a.name}</div>
                <div className="text-xs text-silver">
                  {a.scopes.includes("ask") ? "avisos e aprovações" : "só avisos"} · conectado em {when(a.createdAt)} · último uso: {when(a.lastUsedAt)}
                </div>
                <Reaches choice={a.gadgets} gadgets={gadgets} />
              </div>
              <Button variant="ghost" size="icon" aria-label={`Escolher os gadgets de ${a.name}`} onClick={() => setPicking({ name: a.name, path: `/api/connections/${a.id}`, gadgets: a.gadgets })}>
                <SlidersHorizontal />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Desconectar ${a.name}`} onClick={() => setCutting(a)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PickDialog picking={picking} gadgets={gadgets} onClose={() => setPicking(null)} onSaved={load} />
      <AlertDialog open={!!cutting} onOpenChange={(o) => !o && setCutting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar {cutting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Ele para de falar com os seus gadgets na hora. Para voltar, conecte de novo pelo agente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => cutting && cut(cutting)}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
