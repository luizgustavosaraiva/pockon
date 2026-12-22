// Which gadgets a connected agent or a key reaches: the line that says it, and the dialog that changes it.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type Choice, choiceText, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca";

export function Reaches({ choice, gadgets }: { choice: Choice; gadgets: Gadget[] }) {
  return <div className="mt-0.5 text-xs text-silver">Alcança: <span className="text-paper">{choiceText(choice, gadgets)}</span></div>;
}

export type Picking = { name: string; path: string; gadgets: Choice };

export function PickDialog({ picking, gadgets, onClose, onSaved }: { picking: Picking | null; gadgets: Gadget[]; onClose: () => void; onSaved: () => void }) {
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
      toast.success(`${picking.name} agora alcança ${choiceText(choice, gadgets)}.`);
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
          <DialogTitle>Gadgets de {picking?.name}</DialogTitle>
          <DialogDescription>Vale já no próximo aviso, sem conectar de novo.</DialogDescription>
        </DialogHeader>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="pick-gadgets">Com quais gadgets?</Label>
          <GadgetPicker id="pick-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
        </div>
        <DialogFooter className="mt-6">
          <Button disabled={busy || choice?.length === 0} onClick={save}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
