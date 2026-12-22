// "Permitir": an agent wants to reach the person's gadgets (docs/mcp.md). The name is what the agent says of itself, so
// the screen also shows where the answer goes, which it cannot fake.
import { useEffect, useState } from "react";
import { Logo, PixelText } from "@/components/pixel";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";

type Asked = { name: string; local: boolean; destination: string; scopes: string[] };

export function PermitPage() {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [asks, setAsks] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Asked>(`/api/connections/request${window.location.search}`)
      .then(setAsked)
      .catch((e) => setError((e as Error).message));
  }, []);

  const decide = async (accept: boolean) => {
    if (!asked) return;
    setBusy(true);
    setError(null);
    const scope = asked.scopes.filter((s) => s !== "ask" || asks).join(" ");
    // On success the browser goes back to the agent by itself.
    const res = await authClient.oauth2.consent(accept ? { accept, scope } : { accept });
    if (res.error) {
      setBusy(false);
      setError("Este pedido venceu ou não é válido. Volte ao agente e conecte de novo.");
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center px-4 py-10">
      <div className="mb-8 flex items-center gap-4">
        <Logo dot={5} />
        <PixelText text="POCKON" dot={4} />
      </div>
      <section className="notch flex flex-col gap-5 bg-card p-6">
        <PixelText text="PERMITIR?" dot={3} className="text-paper" />
        {!asked && !error && <p className="text-silver">Lendo o pedido…</p>}
        {asked && (
          <>
            <p className="text-lg">
              <strong className="break-words">{asked.name}</strong> quer falar com os seus gadgets.
            </p>
            <ul className="grid gap-3 text-sm">
              {asked.scopes.includes("notify") && (
                <li>
                  Mandar avisos
                  <span className="block text-silver">Aparecem na tela, com som.</span>
                </li>
              )}
              {asked.scopes.includes("ask") && (
                <li>
                  <label className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-5 shrink-0 accent-yellow"
                      checked={asks}
                      onChange={(e) => setAsks(e.target.checked)}
                    />
                    <span>
                      Pedir aprovações
                      <span className="block text-silver">Quem decide é você, tocando no gadget.</span>
                    </span>
                  </label>
                </li>
              )}
            </ul>
            <p className="notch-sm bg-raised px-3.5 py-3 text-sm text-silver">
              {asked.local ? (
                <>A resposta vai para um programa <strong className="text-paper">neste computador</strong>.</>
              ) : (
                <>A resposta vai para <strong className="break-all text-paper">{asked.destination}</strong>.</>
              )}{" "}
              Só permita se foi você que começou agora.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="notch-sm bg-raised px-3.5 py-3 text-sm text-paper">
            <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
            {error}
          </p>
        )}
        {asked && (
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => decide(false)}>
              Negar
            </Button>
            <Button size="lg" disabled={busy} onClick={() => decide(true)}>
              Permitir
            </Button>
          </div>
        )}
        {!asked && error && (
          <Button variant="secondary" onClick={() => window.location.assign("/")}>
            Ir para o painel
          </Button>
        )}
      </section>
      <p className="mt-4 text-center text-xs text-dim">Você desconecta quando quiser, no painel, em Integrações.</p>
    </main>
  );
}
