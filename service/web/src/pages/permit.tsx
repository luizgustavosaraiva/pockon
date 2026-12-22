// "Permitir": an agent wants to reach the person's gadgets (docs/mcp.md). The name is what the agent says of itself, so
// the screen also shows where the answer goes, which it cannot fake.
import { useEffect, useState } from "react";
import { Logo, PixelText } from "@/components/pixel";
import { type Choice, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";

type Asked = { name: string; local: boolean; destination: string; scopes: string[]; gadgets: Gadget[]; chosen?: Choice };

export function PermitPage() {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [asks, setAsks] = useState(true);
  const [choice, setChoice] = useState<Choice>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Asked>(`/api/connections/request${window.location.search}`)
      .then((a) => {
        setAsked(a);
        // What it had, when it connects again. With one gadget there is nothing to pick; with more, the person picks.
        setChoice(a.chosen !== undefined ? a.chosen : a.gadgets.length > 1 ? [] : a.gadgets.length ? [a.gadgets[0]!.id] : null);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  const decide = async (accept: boolean) => {
    if (!asked) return;
    setBusy(true);
    setError(null);
    const scope = asked.scopes.filter((s) => s !== "ask" || asks).join(" ");
    if (accept)
      try {
        await api(`/api/connections/request${window.location.search}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ gadgets: choice }),
        });
      } catch (e) {
        setBusy(false);
        return setError((e as Error).message);
      }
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
            <div className="grid gap-2">
              <Label htmlFor="gadgets">Com quais gadgets?</Label>
              <GadgetPicker id="gadgets" gadgets={asked.gadgets} value={choice} onChange={setChoice} />
            </div>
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
                    <Checkbox className="mt-0.5 size-5" checked={asks} onCheckedChange={(v) => setAsks(v === true)} />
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
            <Button size="lg" disabled={busy || choice?.length === 0} onClick={() => decide(true)}>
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
      <p className="mt-4 text-center text-xs text-dim">No painel, em Integrações, você troca os gadgets ou desconecta quando quiser.</p>
    </main>
  );
}
