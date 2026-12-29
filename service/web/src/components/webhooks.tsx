// The webhooks (docs/webhooks.md): an address for each system, which sends what it already sends today.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, SlidersHorizontal, Trash2, Webhook as Icon } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { type Choice, choiceText, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Empty } from "@/components/page";
import { when } from "@/components/reach";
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
import { api } from "@/lib/api";
import { send } from "@/lib/brain";
import type { Field } from "@/lib/fields";
import * as q from "@/lib/queries";

export type Webhook = { id: string; name: string; gadgets: Choice; ready: boolean; lastAt: string | null; noticeAt: string | null };
export type WebhookFull = Webhook & { url: string | null; title: string | null; body: string; only: { path: string; value: string } | null; fields: Field[] };

export const webhookPath = (id: string) => `/desenvolvedor/api/webhooks/${id}`;

const how = (h: Webhook) => (!h.lastAt ? "esperando o primeiro envio" : !h.ready ? "falta montar o aviso" : h.noticeAt ? `último aviso: ${when(h.noticeAt)}` : "pronto, ainda sem avisos");

export function Webhooks() {
  const client = useQueryClient();
  const hooks = useQuery(q.webhooks).data;
  const gadgets = useQuery(q.connections).data?.gadgets ?? [];
  const [making, setMaking] = useState(false);
  const [removing, setRemoving] = useState<Webhook | null>(null);
  const remove = useMutation({
    mutationFn: (h: Webhook) => api(`/api/webhooks/${h.id}`, send("DELETE")),
    onSuccess: (_, h) => void toast.success(`O endereço de "${h.name}" parou de funcionar.`),
    onError: (e) => void toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["webhooks"] }),
  });
  const add = (
    <Button onClick={() => setMaking(true)}>
      <Plus /> Novo webhook
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm text-silver">Um endereço para cada sistema. Ele manda o que já manda hoje, e vira um aviso no seu gadget. Não precisa programar.</p>
        {!!hooks?.length && add}
      </div>
      {hooks?.length === 0 && (
        <Empty icon={Icon} title="Nenhum webhook ainda" text="Crie um e cole o endereço no sistema que vai avisar, onde ele pede uma URL de webhook.">
          {add}
        </Empty>
      )}
      {!!hooks?.length && (
        <ul className="mt-4 grid gap-2">
          {hooks.map((h) => (
            <li key={h.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
              <Icon className={`size-5 shrink-0 ${h.ready ? "text-yellow" : "text-dim"}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <Link to={webhookPath(h.id)} className="font-semibold underline-offset-4 hover:underline">
                  {h.name}
                </Link>
                <div className="text-xs text-silver">
                  {choiceText(h.gadgets, gadgets)} · {how(h)}
                </div>
              </div>
              <Button asChild variant="ghost" size="icon">
                <Link to={webhookPath(h.id)} aria-label={`Ajustar o webhook ${h.name}`}>
                  <SlidersHorizontal />
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Apagar o webhook ${h.name}`} onClick={() => setRemoving(h)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={making} onOpenChange={setMaking}>
        <DialogContent>
          <Make gadgets={gadgets} />
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar o webhook "{removing?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>O sistema que usa esse endereço para de avisar na hora. Para voltar, crie outro e troque o endereço nele.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && remove.mutate(removing)}>Apagar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// Its own component inside the dialog: opened again, it starts empty.
function Make({ gadgets }: { gadgets: Gadget[] }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [choice, setChoice] = useState<Choice>(null);
  const make = useMutation({
    mutationFn: () => api<WebhookFull>("/api/webhooks", send("POST", { name, gadgets: choice })),
    onSuccess: (h) => {
      client.setQueryData(q.webhook(h.id).queryKey, h);
      void client.invalidateQueries({ queryKey: ["webhooks"] });
      void navigate(webhookPath(h.id));
    },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        make.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>Novo webhook</DialogTitle>
        <DialogDescription>O nome aparece no gadget acima de cada aviso, como "Loja" ou "Backup".</DialogDescription>
      </DialogHeader>
      <div className="mt-4 grid gap-1">
        <Label htmlFor="webhook-name">Nome</Label>
        <Input id="webhook-name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoFocus />
        {make.error && <p className="text-sm text-red">{make.error.message}</p>}
      </div>
      <div className="mt-4 grid gap-2">
        <Label htmlFor="webhook-gadgets">Com quais gadgets?</Label>
        <GadgetPicker id="webhook-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
      </div>
      <DialogFooter className="mt-6">
        <Button type="submit" disabled={make.isPending || !name.trim() || choice?.length === 0}>
          Criar webhook
        </Button>
      </DialogFooter>
    </form>
  );
}
