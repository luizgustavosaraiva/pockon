import { tr, dateTime, useI18n } from "@/lib/i18n";
// Which gadgets a connected agent or a key reaches: the line that says it, and the dialog that changes it.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type Choice, choiceText, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export const when = (iso: string | null) =>
  iso ? dateTime(new Date(iso), { dateStyle: "short", timeStyle: "short" }) : tr("reach.never");

export function Reaches({ choice, gadgets }: { choice: Choice; gadgets: Gadget[] }) {
  useI18n();
  return <div className="mt-0.5 text-xs text-silver">{tr("reach.access")} <span className="text-paper">{choiceText(choice, gadgets)}</span></div>;
}

export type Picking = { name: string; path: string; gadgets: Choice };

export function PickDialog({ picking, gadgets, onClose, onSaved }: { picking: Picking | null; gadgets: Gadget[]; onClose: () => void; onSaved: () => void }) {
  useI18n();
  const [choice, setChoice] = useState<Choice>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (picking) setChoice(picking.gadgets);
  }, [picking]);

  const save = async () => {
    if (!picking) return;
    setBusy(true);
    try {
      await api(picking.path, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gadgets: choice }),
      });
      toast.success(tr("reach.can_now_reach", { value: picking.name, other: choiceText(choice, gadgets) }));
      onClose();
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!picking} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("reach.gadgets_for")} {picking?.name}</DialogTitle>
          <DialogDescription>{tr("reach.changes_take_effect_with_the")}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="pick-gadgets">{tr("keys.which_gadgets")}</Label>
          <GadgetPicker id="pick-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
        </div>
        <DialogFooter className="mt-6">
          <Button disabled={busy || choice?.length === 0} onClick={save}>
            {tr("ai.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
