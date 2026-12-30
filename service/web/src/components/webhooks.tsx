import { tr, useI18n } from "@/lib/i18n";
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

const how = (h: Webhook) => (!h.lastAt ? tr("webhooks.waiting_for_the_first_request") : !h.ready ? tr("webhooks.finish_setting_up_the_notice") : h.noticeAt ? tr("webhooks.last_notice", { value: when(h.noticeAt) }) : tr("webhooks.ready_no_notices_yet"));

export function Webhooks() {
  useI18n();
  const client = useQueryClient();
  const hooks = useQuery(q.webhooks).data;
  const gadgets = useQuery(q.connections).data?.gadgets ?? [];
  const [making, setMaking] = useState(false);
  const [removing, setRemoving] = useState<Webhook | null>(null);
  const remove = useMutation({
    mutationFn: (h: Webhook) => api(`/api/webhooks/${h.id}`, send("DELETE")),
    onSuccess: (_, h) => void toast.success(tr("webhooks.the_address_for_stopped_working", { value: h.name })),
    onError: (e) => void toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["webhooks"] }),
  });
  const add = (
    <Button onClick={() => setMaking(true)}>
      <Plus /> {tr("webhooks.new_webhook")}
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm text-silver">{tr("webhooks.give_each_system_an_address")}</p>
        {!!hooks?.length && add}
      </div>
      {hooks?.length === 0 && (
        <Empty icon={Icon} title={tr("webhooks.no_webhooks_yet")} text={tr("webhooks.create_one_and_paste_its")}>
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
                <Link to={webhookPath(h.id)} aria-label={tr("webhooks.edit_webhook", { value: h.name })}>
                  <SlidersHorizontal />
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={tr("webhooks.delete_webhook", { value: h.name })} onClick={() => setRemoving(h)}>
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
            <AlertDialogTitle>{tr("webhooks.delete_confirm", { name: removing?.name })}</AlertDialogTitle>
            <AlertDialogDescription>{tr("webhooks.the_system_using_this_address")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && remove.mutate(removing)}>{tr("ai.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// Its own component inside the dialog: opened again, it starts empty.
function Make({ gadgets }: { gadgets: Gadget[] }) {
  useI18n();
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
        <DialogTitle>{tr("webhooks.new_webhook")}</DialogTitle>
        <DialogDescription>{tr("webhooks.the_name_appears_above_each")}</DialogDescription>
      </DialogHeader>
      <div className="mt-4 grid gap-1">
        <Label htmlFor="webhook-name">{tr("keys.name")}</Label>
        <Input id="webhook-name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoFocus />
        {make.error && <p className="text-sm text-red">{make.error.message}</p>}
      </div>
      <div className="mt-4 grid gap-2">
        <Label htmlFor="webhook-gadgets">{tr("keys.which_gadgets")}</Label>
        <GadgetPicker id="webhook-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
      </div>
      <DialogFooter className="mt-6">
        <Button type="submit" disabled={make.isPending || !name.trim() || choice?.length === 0}>
          {tr("webhooks.create_webhook")}
        </Button>
      </DialogFooter>
    </form>
  );
}
