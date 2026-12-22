import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/pixel";
import { Toaster } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { HomePage } from "@/pages/home";
import { LoginPage } from "@/pages/login";
import { PermitPage } from "@/pages/permit";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "login"; firstRun: boolean; needsCode: boolean }
  | { kind: "in"; user: { name: string; email: string } };

// An agent sent the person here (docs/mcp.md): to log in first, or straight to "Permitir".
const path = window.location.pathname;
const agentAsks = new URLSearchParams(window.location.search).has("sig");

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const session = await authClient.getSession();
      if (session.data?.user && !(path === "/entrar" && agentAsks)) return setState({ kind: "in", user: session.data.user });
      const { hasOwner, needsSetupCode } = await api<{ hasOwner: boolean; needsSetupCode: boolean }>("/api/state");
      setState({ kind: "login", firstRun: !hasOwner, needsCode: needsSetupCode });
    } catch {
      setState({ kind: "error", message: "O servidor do Pockon não respondeu. Confira a conexão e recarregue a página." });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      {state.kind === "loading" && (
        <div className="grid min-h-dvh place-items-center">
          <Logo dot={6} className="animate-pulse" />
        </div>
      )}
      {state.kind === "error" && (
        <div className="grid min-h-dvh place-items-center px-6 text-center text-silver">{state.message}</div>
      )}
      {state.kind === "login" && <LoginPage firstRun={state.firstRun} needsCode={state.needsCode} onDone={agentAsks ? () => {} : load} />}
      {state.kind === "in" && path === "/permitir" && <PermitPage />}
      {state.kind === "in" && path !== "/permitir" && <HomePage user={state.user} onSignOut={load} />}
      <Toaster />
    </>
  );
}
