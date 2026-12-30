import { tr, useI18n } from "@/lib/i18n";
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
  useI18n();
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
      setError(tr("permit.this_request_is_invalid_or"));
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center px-4 py-10">
      <div className="mb-8 flex items-center gap-4">
        <Logo dot={5} />
        <PixelText text="POCKON" dot={4} />
      </div>
      <section className="notch flex flex-col gap-5 bg-card p-6">
        <PixelText text={tr("permit.allow")} dot={3} className="text-paper" />
        {!asked && !error && <p className="text-silver">{tr("permit.reading_request")}</p>}
        {asked && (
          <>
            <p className="text-lg">
              <strong className="break-words">{asked.name}</strong> {tr("permit.wants_to_contact_your_gadgets")}
            </p>
            <div className="grid gap-2">
              <Label htmlFor="gadgets">{tr("keys.which_gadgets")}</Label>
              <GadgetPicker id="gadgets" gadgets={asked.gadgets} value={choice} onChange={setChoice} />
            </div>
            <ul className="grid gap-3 text-sm">
              {asked.scopes.includes("notify") && (
                <li>
                  {tr("permit.send_notices")}
                  <span className="block text-silver">{tr("permit.they_appear_on_the_screen")}</span>
                </li>
              )}
              {asked.scopes.includes("ask") && (
                <li>
                  <label className="flex items-start gap-3">
                    <Checkbox className="mt-0.5 size-5" checked={asks} onCheckedChange={(v) => setAsks(v === true)} />
                    <span>
                      {tr("permit.request_approvals")}
                      <span className="block text-silver">{tr("permit.you_decide_by_tapping_the")}</span>
                    </span>
                  </label>
                </li>
              )}
            </ul>
            <p className="notch-sm bg-raised px-3.5 py-3 text-sm text-silver">
              {asked.local ? (
                <>{tr("permit.the_answer_goes_to_a")} <strong className="text-paper">{tr("permit.on_this_computer")}</strong>.</>
              ) : (
                <>{tr("permit.the_answer_goes_to")} <strong className="break-all text-paper">{asked.destination}</strong>.</>
              )}{" "}
              {tr("permit.only_allow_this_if_you")}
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
              {tr("permit.deny")}
            </Button>
            <Button size="lg" disabled={busy || choice?.length === 0} onClick={() => decide(true)}>
              {tr("permit.allow_2")}
            </Button>
          </div>
        )}
        {!asked && error && (
          <Button variant="secondary" onClick={() => window.location.assign("/")}>
            {tr("permit.go_to_dashboard")}
          </Button>
        )}
      </section>
      <p className="mt-4 text-center text-xs text-dim">{tr("permit.you_can_change_gadgets_or")}</p>
    </main>
  );
}
