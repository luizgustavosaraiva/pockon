import { tr, useI18n } from "@/lib/i18n";
// What the brain's tabs share.
import { useState, type ReactNode } from "react";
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
import { send, useChange, type Work } from "@/lib/brain";

export const Tag = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
  <span className={`px-1.5 py-0.5 text-xs font-semibold ${strong ? "bg-yellow text-lead" : "bg-raised text-silver"}`}>{children}</span>
);

/** The card that is on the gadget, whole: the first answer counts, here or there. */
export function Asking({ w }: { w: Work }) {
  useI18n();
  const change = useChange();
  const [busy, setBusy] = useState(false);
  if (!w.ask) return null;
  const answer = async (choice: number) => {
    setBusy(true);
    await change(`/works/${w.id}/answer`, send("POST", { choice }));
    setBusy(false);
  };
  return (
    <section aria-label={w.ask.title} className="notch-sm grid gap-3 bg-raised px-4 py-3 text-sm">
      <h3 className="font-semibold break-words">{w.ask.title}</h3>
      {w.ask.text && <p className="max-h-60 overflow-y-auto break-words whitespace-pre-line">{w.ask.text}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {w.ask.options.map((o, i) => (
          <Button key={o} variant={i ? "default" : "secondary"} disabled={busy} onClick={() => void answer(i)}>
            {o}
          </Button>
        ))}
        <span className="text-xs text-silver">{tr("brain.parts.also_on_the_gadget")}</span>
      </div>
    </section>
  );
}

export type Asked = { title: string; text: string; button: string; run: () => void };
/** Asks before what cannot be undone. */
export function Confirm({ ask, onClose }: { ask: Asked | null; onClose: () => void }) {
  useI18n();
  return (
    <AlertDialog open={!!ask} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
          <AlertDialogDescription>{ask?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={ask?.run}>{ask?.button}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
