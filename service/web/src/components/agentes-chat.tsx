// agentes.chat (docs/agentes-chat.md): connects the account there through the browser, and picks which agent answers when
// the person holds to talk on the gadget.
import { Bot, Link2, Unplug } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PixelText } from "@/components/pixel";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";

type Agent = { id: string; name: string; role: string };
type State =
  | { connected: false }
  | { connected: true; address: string; decides: boolean; ended: boolean; problem?: string; agent: { id: string; name: string } | null; agents: Agent[] };

// How the person came back from agentes.chat (server/src/clients/routes.ts).
const BACK: Record<string, string> = {
  denied: "Você não autorizou o Pockon no agentes.chat.",
  expired: "A autorização demorou demais. Conecte de novo.",
  login: "Entre no painel e conecte de novo.",
  failed: "O agentes.chat não completou a ligação. Tente de novo.",
};
const POCKON = "pockon";
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

export function AgentesChat({ onChange }: { onChange: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const load = useCallback(() => api<State>("/api/agentes-chat").then(setState, (e: Error) => toast.error(e.message)), []);

  useEffect(() => {
    load();
    const how = new URLSearchParams(window.location.search).get("agentes-chat");
    if (!how) return;
    window.history.replaceState(null, "", window.location.pathname);
    // After the page is up: the place where these show is mounted with it.
    setTimeout(() => (how === "ok" ? toast.success("agentes.chat conectado. Escolha quem responde.") : toast.error(BACK[how] ?? BACK.failed)));
  }, [load]);

  const change = async (init: RequestInit, done: string) => {
    try {
      setState(await api<State>("/api/agentes-chat", init));
      toast.success(done);
      onChange();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (!state) return null;
  const c = state.connected ? state : null;
  // The one picked stays in the list even while agentes.chat does not answer.
  const agents = c ? (c.agent && !c.agents.some((a) => a.id === c.agent!.id) ? [{ ...c.agent, role: "" }, ...c.agents] : c.agents) : [];
  const role = c?.agents.find((a) => a.id === c.agent?.id)?.role;

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between gap-4">
        <PixelText text="AGENTES.CHAT" dot={3} className="text-silver" />
        {(!c || c.ended) && (
          <Button onClick={() => setAsking(true)}>
            <Link2 /> {c ? "Conectar de novo" : "Conectar"}
          </Button>
        )}
      </div>
      <p className="mt-3 max-w-2xl text-sm text-silver">
        Fale com os seus agentes segurando a tela do gadget. A resposta volta falada, e as aprovações que eles pedirem
        nessa conversa aparecem no gadget.
      </p>

      {c && (
        <div className="notch mt-4 grid gap-5 bg-card p-5">
          <div className="flex items-center gap-3">
            <Bot className="size-5 shrink-0 text-yellow" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{c.address.replace(/^https?:\/\//, "")}</div>
              <div className="text-xs text-silver">
                {c.ended ? (
                  <span className="text-red">A autorização acabou. Conecte de novo.</span>
                ) : (
                  (c.problem ?? (c.decides ? "conversas e aprovações" : "só conversas: as aprovações ficam no agentes.chat"))
                )}
              </div>
            </div>
            <Button variant="ghost" size="icon" aria-label="Desconectar o agentes.chat" onClick={() => setLeaving(true)}>
              <Unplug />
            </Button>
          </div>
          {!c.ended && (
            <div className="grid gap-2">
              <Label htmlFor="agentes-chat-agent">Quem responde ao segurar para falar</Label>
              <Select
                value={c.agent?.id ?? POCKON}
                onValueChange={(v) => {
                  const name = agents.find((a) => a.id === v)?.name;
                  void change(send("PATCH", { agent: v === POCKON ? null : v }), name ? `${name} responde no gadget.` : "O assistente do Pockon responde no gadget.");
                }}
              >
                <SelectTrigger id="agentes-chat-agent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-72">
                  <SelectItem value={POCKON}>Assistente do Pockon</SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {role && <p className="text-xs text-silver">{role}</p>}
            </div>
          )}
        </div>
      )}

      <ConnectDialog open={asking} onOpenChange={setAsking} address={c?.address ?? "https://agentes.chat"} />
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar o agentes.chat?</AlertDialogTitle>
            <AlertDialogDescription>O gadget para de falar com os seus agentes na hora. As conversas continuam lá.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => change(send("DELETE"), "agentes.chat desconectado.")}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function ConnectDialog({ open, onOpenChange, address }: { open: boolean; onOpenChange: (o: boolean) => void; address: string }) {
  const [text, setText] = useState(address);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setText(address), setError(null);
  }, [open, address]);

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true), setError(null);
    try {
      window.location.assign((await api<{ url: string }>("/api/agentes-chat/connect", send("POST", { address: text }))).url);
    } catch (e) {
      setError((e as Error).message), setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={go} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Conectar o agentes.chat</DialogTitle>
            <DialogDescription>
              Você autoriza no navegador, sem copiar chave. Para aprovar pelo gadget, escolha lá “Tudo o que você pode fazer”.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="agentes-chat-address">Endereço</Label>
            <Input id="agentes-chat-address" value={text} onChange={(e) => setText(e.target.value)} maxLength={200} spellCheck={false} autoCapitalize="none" inputMode="url" required />
            {error && (
              <p role="alert" className="text-sm text-red">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy || !text.trim()}>
              {busy ? "Abrindo…" : "Continuar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
