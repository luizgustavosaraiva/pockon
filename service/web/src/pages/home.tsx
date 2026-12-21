// The dashboard's start: the person's gadgets. Linking a gadget to the account comes in the next part of the service.
import { LogOut } from "lucide-react";
import { Logo, PixelIcon, PixelText } from "@/components/pixel";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth";

export function HomePage({ user, onSignOut }: { user: { name: string; email: string }; onSignOut: () => void }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-graphite">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo dot={3} />
            <PixelText text="POCKON" dot={3} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-3 px-3">
                <span className="notch-sm grid size-7 place-items-center bg-yellow text-sm font-bold text-lead">
                  {user.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="hidden text-silver sm:inline">{user.name}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="font-semibold text-paper">{user.name}</div>
                <div className="text-xs text-silver">{user.email}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={async () => {
                  await authClient.signOut();
                  onSignOut();
                }}
              >
                <LogOut /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <PixelText text="GADGETS" dot={3} className="text-silver" />
        <section className="notch mt-5 flex flex-col items-center gap-4 bg-card px-6 py-12 text-center">
          <PixelIcon name="wifi" dot={5} className="text-dim" />
          <h2 className="text-lg font-semibold">Nenhum gadget ligado à sua conta</h2>
          <p className="max-w-md text-sm text-silver">
            Ligar um gadget ao painel chega na próxima versão: o gadget mostra um código na tela e você digita o código
            aqui.
          </p>
        </section>
      </main>
    </div>
  );
}
