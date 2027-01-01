import { tr, useI18n } from "@/lib/i18n";
// Agentes: the ones let in through the browser (docs/mcp.md), what each may do and which gadgets it reaches.
import { Bot, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { Choice } from "@/components/gadget-picker";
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
import * as q from "@/lib/queries";

export type Connection = { id: string; name: string; scopes: string[]; gadgets: Choice; createdAt: string; lastUsedAt: string | null };

export function AgentsPage() {
  useI18n();
  const { connections: agents, gadgets = [] } = useQuery(q.connections).data ?? {};
  const client = useQueryClient();
  const navigate = useNavigate();
  const [picking, setPicking] = useState<Picking | null>(null);
  const [cutting, setCutting] = useState<Connection | null>(null);

  const load = () => void client.invalidateQueries({ queryKey: q.connections.queryKey });

  const cut = async (a: Connection) => {
    try {
      await api(`/api/connections/${a.id}`, { method: "DELETE" });
      toast.success(tr("agents.disconnected", { value: a.name }));
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const connect = (
    <Button onClick={() => navigate("/desenvolvedor/mcp")}>
      <Plus /> {tr("agents.connect_an_agent")}
    </Button>
  );
  return (
    <Page
      title={tr("agents.agents")}
      text={tr("agents.agents_youve_allowed_to_contact")}
      action={agents?.length ? connect : undefined}
    >
      {agents?.length === 0 && (
        <Empty icon={Bot} title={tr("agents.no_agents_connected")} text={tr("agents.connect_claude_code_claude_codex")}>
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
                  {a.scopes.includes("ask") ? tr("keys.notices_and_approvals") : tr("keys.notices_only")} {tr("agents.connected_on")} {when(a.createdAt)} {tr("keys.last_used")} {when(a.lastUsedAt)}
                </div>
                <Reaches choice={a.gadgets} gadgets={gadgets} />
              </div>
              <Button variant="ghost" size="icon" aria-label={tr("agents.choose_gadgets_for", { value: a.name })} onClick={() => setPicking({ name: a.name, path: `/api/connections/${a.id}`, gadgets: a.gadgets })}>
                <SlidersHorizontal />
              </Button>
              <Button variant="ghost" size="icon" aria-label={tr("agents.disconnect", { value: a.name })} onClick={() => setCutting(a)}>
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
            <AlertDialogTitle>{tr("plugins.disconnect_confirm", { name: cutting?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("agents.it_will_stop_contacting_your")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => cutting && cut(cutting)}>{tr("plugins.disconnect")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
