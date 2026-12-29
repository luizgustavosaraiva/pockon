// The API's keys (docs/api.md): for scripts, ERPs and what has no browser. A key is shown whole only once, when made; the
// list shows its start and when it was last used.
import { Check, Copy, KeyRound, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type Choice, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Empty } from "@/components/page";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export type Key = { id: string; name: string; prefix: string; scopes: string[]; gadgets: Choice; createdAt: string; lastUsedAt: string | null };

export function Keys() {
  const keys = useQuery(q.keys).data;
  const gadgets = useQuery(q.connections).data?.gadgets ?? [];
  const client = useQueryClient();
  const [picking, setPicking] = useState<Picking | null>(null);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Key | null>(null);

  const load = () => void client.invalidateQueries({ queryKey: q.keys.queryKey });

  const remove = async (k: Key) => {
    try {
      await api(`/api/keys/${k.id}`, { method: "DELETE" });
      toast.success(`A chave "${k.name}" parou de funcionar.`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const add = (
    <Button onClick={() => setMaking(true)}>
      <Plus /> Nova chave
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm text-silver">Faça uma chave para cada sistema: o nome dela aparece no gadget acima de cada aviso.</p>
        {!!keys?.length && add}
      </div>
      {keys?.length === 0 && (
        <Empty icon={KeyRound} title="Nenhuma chave ainda" text="A chave deixa um sistema seu, como um ERP ou um script, avisar e pedir aprovações nos seus gadgets.">
          {add}
        </Empty>
      )}
      {!!keys?.length && (
        <ul className="mt-4 grid gap-2">
          {keys.map((k) => (
            <li key={k.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
              <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{k.name}</div>
                <div className="text-xs text-silver">
                  <code>{k.prefix}…</code> · {k.scopes.includes("ask") ? "avisos e aprovações" : "só avisos"} · criada em {when(k.createdAt)} · último uso: {when(k.lastUsedAt)}
                </div>
                <Reaches choice={k.gadgets} gadgets={gadgets} />
              </div>
              <Button variant="ghost" size="icon" aria-label={`Escolher os gadgets da chave ${k.name}`} onClick={() => setPicking({ name: k.name, path: `/api/keys/${k.id}`, gadgets: k.gadgets })}>
                <SlidersHorizontal />
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Apagar a chave ${k.name}`} onClick={() => setRemoving(k)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PickDialog picking={picking} gadgets={gadgets} onClose={() => setPicking(null)} onSaved={load} />
      <MakeDialog
        gadgets={gadgets}
        open={making}
        onOpenChange={setMaking}
        onMade={(m) => {
          setMaking(false);
          setMade(m);
          load();
        }}
      />
      <MadeDialog made={made} onClose={() => setMade(null)} />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a chave "{removing?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              O que usa essa chave para de mandar avisos na hora. Para voltar, crie outra e troque no sistema.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && remove(removing)}>Apagar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function MakeDialog({
  gadgets,
  open,
  onOpenChange,
  onMade,
}: {
  gadgets: Gadget[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onMade: (m: { key: string; name: string }) => void;
}) {
  const [name, setName] = useState("");
  const [asks, setAsks] = useState(true);
  const [choice, setChoice] = useState<Choice>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setName(""), setAsks(true), setChoice(null), setError(null);
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ key: string; name: string }>("/api/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, scopes: asks ? ["notify", "ask"] : ["notify"], gadgets: choice }),
      });
      onMade(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Nova chave da API</DialogTitle>
            <DialogDescription>O nome aparece no gadget acima de cada aviso, como "Claude Code" ou "ERP".</DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid gap-1">
            <Label htmlFor="key-name">Nome</Label>
            <Input id="key-name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoFocus />
            {error && <p className="text-sm text-red">{error}</p>}
          </div>
          <div className="mt-4 grid gap-2">
            <Label htmlFor="key-gadgets">Com quais gadgets?</Label>
            <GadgetPicker id="key-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
          </div>
          <label className="mt-4 flex items-start gap-3 text-sm">
            <Checkbox className="mt-0.5 size-5" checked={asks} onCheckedChange={(v) => setAsks(v === true)} />
            <span>
              Pode pedir aprovações
              <span className="block text-silver">Desmarque para um sistema que só informa.</span>
            </span>
          </label>
          <DialogFooter className="mt-6">
            <Button type="submit" disabled={busy || !name.trim() || choice?.length === 0}>
              Criar chave
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MadeDialog({ made, onClose }: { made: { key: string; name: string } | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const base = window.location.origin;
  const [use, setUse] = useState(0);
  const key = made?.key ?? "";
  const USES = [
    {
      name: "Claude Code",
      how: "Rode no terminal. Depois, peça ao Claude: \"me avise no Pockon quando terminar\".",
      code: `claude mcp add --scope user --transport http pockon ${base}/mcp \\\n  --header "Authorization: Bearer ${key}"`,
    },
    {
      name: "Permissões do Claude Code",
      how: "Junte ao ~/.claude/settings.json: o que ele pediria no terminal aparece no gadget: as permissões, com Negar e Permitir, e as perguntas, com as respostas em lista ou a sua fala. No computador continua aberto, e vale a primeira resposta.",
      code: JSON.stringify(
        {
          hooks: {
            PermissionRequest: [
              {
                hooks: [
                  { type: "http", url: `${base}/api/v1/hooks/claude-code`, timeout: 600, headers: { Authorization: `Bearer ${key}` } },
                ],
              },
            ],
            PostToolUse: [
              {
                hooks: [
                  { type: "http", url: `${base}/api/v1/hooks/claude-code`, timeout: 5, headers: { Authorization: `Bearer ${key}` } },
                ],
              },
            ],
          },
        },
        null,
        2,
      ),
    },
    {
      name: "Gemini CLI",
      how: "Rode no terminal.",
      code: `gemini mcp add --scope user --transport http pockon ${base}/mcp \\\n  --header "Authorization: Bearer ${key}"`,
    },
    {
      name: "Outro agente",
      how: "Em qualquer cliente MCP com servidores HTTP, no formato dele:",
      code: JSON.stringify(
        { mcpServers: { pockon: { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } } } },
        null,
        2,
      ),
    },
    {
      name: "Script",
      how: "Manda um aviso de teste para os seus gadgets:",
      code: `curl -X POST ${base}/api/v1/notify \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title": "Olá", "text": "A integração funciona."}'`,
    },
  ];
  const shown = USES[use]!;

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    if (text !== key) return void toast.success("Copiado.");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={!!made} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Chave "{made?.name}" criada</DialogTitle>
          <DialogDescription>
            Copie agora: ela não aparece de novo. Guarde onde o sistema lê seus segredos, nunca no código.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 flex items-center gap-2">
          <code className="notch-sm min-w-0 flex-1 truncate bg-raised px-3 py-2 text-sm">{made?.key}</code>
          <Button variant="secondary" onClick={() => copy(key)}>
            {copied ? <Check /> : <Copy />} {copied ? "Copiada" : "Copiar"}
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Onde usar a chave">
          {USES.map((u, i) => (
            <Button
              key={u.name}
              type="button"
              role="tab"
              aria-selected={i === use}
              variant={i === use ? "default" : "secondary"}
              size="sm"
              onClick={() => setUse(i)}
            >
              {u.name}
            </Button>
          ))}
        </div>
        <p className="mt-3 text-sm text-silver">{shown.how}</p>
        <pre className="notch-sm mt-2 overflow-x-auto bg-raised p-3 text-xs">{shown.code}</pre>
        <Button variant="secondary" size="sm" className="mt-2 justify-self-start" onClick={() => copy(shown.code)}>
          <Copy /> Copiar
        </Button>
        <DialogFooter className="mt-4">
          <Button onClick={onClose}>Pronto</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
