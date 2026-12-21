// Integrações: the API keys that let scripts, ERPs and agents send notices and approvals to the gadgets
// (docs/api.md). A key is shown whole only once, when made; the list shows its start and when it was last used.
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

type Key = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca";

export function Integrations() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Key | null>(null);

  const load = useCallback(async () => {
    try {
      setKeys((await api<{ keys: Key[] }>("/api/keys")).keys);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (k: Key) => {
    try {
      await api(`/api/keys/${k.id}`, { method: "DELETE" });
      toast.success(`A chave "${k.name}" parou de funcionar.`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between gap-4">
        <PixelText text="INTEGRAÇÕES" dot={3} className="text-silver" />
        <Button variant="secondary" onClick={() => setMaking(true)}>
          <Plus /> Nova chave da API
        </Button>
      </div>
      <p className="mt-3 max-w-2xl text-sm text-silver">
        Com uma chave, agentes e sistemas (um ERP, um script) mandam avisos e pedem aprovações aos seus gadgets. O nome
        da chave aparece no gadget acima de cada aviso.
      </p>

      {keys && keys.length > 0 && (
        <ul className="mt-4 grid gap-2">
          {keys.map((k) => (
            <li key={k.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
              <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{k.name}</div>
                <div className="text-xs text-silver">
                  <code>{k.prefix}…</code> · criada em {when(k.createdAt)} · último uso: {when(k.lastUsedAt)}
                </div>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Apagar a chave ${k.name}`} onClick={() => setRemoving(k)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <MakeDialog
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
    </section>
  );
}

function MakeDialog({
  open,
  onOpenChange,
  onMade,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onMade: (m: { key: string; name: string }) => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setName(""), setError(null);
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ key: string; name: string }>("/api/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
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
          <DialogFooter className="mt-6">
            <Button type="submit" disabled={busy || !name.trim()}>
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
  const example = made
    ? `curl -X POST ${base}/api/v1/notify \\\n  -H "Authorization: Bearer ${made.key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title": "Olá do ${made.name}", "text": "A integração funciona."}'`
    : "";

  const copy = async () => {
    if (!made) return;
    await navigator.clipboard.writeText(made.key);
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
          <Button variant="secondary" onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? "Copiada" : "Copiar"}
          </Button>
        </div>
        <p className="mt-4 text-sm text-silver">Teste mandando um aviso para os seus gadgets:</p>
        <pre className="notch-sm mt-2 overflow-x-auto bg-raised p-3 text-xs">{example}</pre>
        <DialogFooter className="mt-4">
          <Button onClick={onClose}>Pronto</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
