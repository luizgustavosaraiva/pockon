// What every screen of the dashboard has: its title in Pockon Pixel, a line saying what it is for and its main action.
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PixelText } from "@/components/pixel";

export function Page({ title, text, action, children }: { title: string; text?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 aria-label={title} className="flex min-h-10 items-center">
          <PixelText text={title} dot={3} className="h-auto max-w-full" />
        </h1>
        {action}
      </div>
      {text && <p className="mt-3 max-w-2xl text-sm text-silver">{text}</p>}
      <div className="mt-6">{children}</div>
    </main>
  );
}

export function Empty({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  return (
    <section className="notch mt-5 flex flex-col items-center gap-4 bg-card px-6 py-12 text-center">
      <Icon className="size-9 text-dim" aria-hidden />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-silver">{text}</p>
      {children}
    </section>
  );
}
