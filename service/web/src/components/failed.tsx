import { tr, useI18n } from "@/lib/i18n";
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
  useI18n();
  const e = useRouteError();
  const { busy, again } = useAgain();
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Empty icon={TriangleAlert} title={tr("failed.this_page_couldnt_load")} text={tr("failed.the_rest_of_the_dashboard")}>
        <code className="max-w-full text-xs break-words text-silver">{e instanceof Error ? e.message : String(e)}</code>
        <Button disabled={busy} onClick={again}>
          {tr("failed.try_again")}
        </Button>
      </Empty>
    </main>
  );
}

export function ServerSilent() {
  useI18n();
  const { busy, again } = useAgain();
  return (
    <div className="grid min-h-dvh place-content-center justify-items-center gap-4 px-6 text-center text-silver">
      <p>{tr("failed.the_pockon_server_didnt_respond")}</p>
      <Button disabled={busy} onClick={again}>
        {tr("failed.try_again")}
      </Button>
    </div>
  );
}
