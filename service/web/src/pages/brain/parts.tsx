// What the brain's tabs share.
import type { ReactNode } from "react";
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

export const Tag = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
  <span className={`px-1.5 py-0.5 text-xs font-semibold ${strong ? "bg-yellow text-lead" : "bg-raised text-silver"}`}>{children}</span>
);

export type Asked = { title: string; text: string; button: string; run: () => void };
/** Asks before what cannot be undone. */
export function Confirm({ ask, onClose }: { ask: Asked | null; onClose: () => void }) {
  return (
    <AlertDialog open={!!ask} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
          <AlertDialogDescription>{ask?.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={ask?.run}>{ask?.button}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
