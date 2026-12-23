// When something breaks: a screen says so in its own place, and the menu stays. The service not answering at all takes
// the whole page. Both try again without a reload.
import { useQueryClient, useQueryErrorResetBoundary } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useRevalidator, useRouteError } from "react-router";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";

function useAgain() {
  const { reset } = useQueryErrorResetBoundary();
  const { revalidate, state } = useRevalidator();
  const client = useQueryClient();
  const again = async () => {
    reset();
    // What is kept may be what broke the screen: the router asks for it anew.
    await client.invalidateQueries({ refetchType: "none" });
    await revalidate();
  };
  return { busy: state === "loading", again };
}

export function ScreenFailed() {
  const e = useRouteError();
  const { busy, again } = useAgain();
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Empty icon={TriangleAlert} title="Esta tela falhou" text="O resto do painel continua funcionando. Tente de novo ou abra outra tela pelo menu.">
        <code className="max-w-full text-xs break-words text-silver">{e instanceof Error ? e.message : String(e)}</code>
        <Button disabled={busy} onClick={again}>
          Tentar de novo
        </Button>
      </Empty>
    </main>
  );
}

export function ServerSilent() {
  const { busy, again } = useAgain();
  return (
    <div className="grid min-h-dvh place-content-center justify-items-center gap-4 px-6 text-center text-silver">
      <p>O servidor do Pockon não respondeu. Confira a conexão.</p>
      <Button disabled={busy} onClick={again}>
        Tentar de novo
      </Button>
    </div>
  );
}
