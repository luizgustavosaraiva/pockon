import { tr, useI18n } from "@/lib/i18n";
// What the QR code on a gadget's screen opens, /g/<the six numbers>: which gadget it is, and one tap to link it. Never
// without the tap: an address that somebody sent must not link anything by itself.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Logo, PixelText } from "@/components/pixel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

const post = <T,>(path: string, body: unknown) =>
  api<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const six = (typed = "") => typed.replace(/\D/g, "").slice(0, 6);
const spaced = (code: string) => (code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

export function LinkPage() {
  useI18n();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { data: ai } = useQuery(q.ai);
  const inLink = six(useParams().code);
  const [code, setCode] = useState(inLink); // the one being asked about
  const [typing, setTyping] = useState("");
  const [name, setName] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Asked once for each code: a wrong one counts against who asks.
  const seen = useQuery({
    queryKey: ["pair", code],
    queryFn: () => post<{ board: string }>("/api/devices/pair/look", { code }),
    enabled: code.length === 6 && !done,
    retry: false,
    throwOnError: false, // a refused code is said here
    staleTime: Infinity,
    gcTime: 0,
  });
  const step = done ? "done" : seen.data ? "ask" : code.length === 6 && !seen.error ? "looking" : "type";
  const expired = code === inLink && (seen.error as { code?: string } | null)?.code === "WRONG_CODE";

  const link = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true), setError(null);
    try {
      await post("/api/devices/pair", { code, name: name.trim() || undefined });
      for (const { queryKey } of [q.devices, q.plugins, q.connections]) void client.invalidateQueries({ queryKey });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center px-4 py-10">
      <div className="mb-8 flex items-center gap-4">
        <Logo dot={5} />
        <PixelText text="POCKON" dot={4} />
      </div>
      <section className="notch grid gap-5 bg-card p-6">
        {step === "looking" && <p className="text-silver">{tr("link.looking_for_the_gadget")}</p>}

        {step === "ask" && (
          <form onSubmit={link} className="grid gap-5">
            <div className="grid gap-2">
              <h1 className="text-xl font-semibold">{tr("link.link_this_gadget_to_your")}</h1>
              <p className="text-sm text-silver">{seen.data?.board}{tr("link.waiting_now")}</p>
            </div>
            <div className="notch-sm grid gap-1 bg-raised px-3 py-4 text-center">
              <span className="font-mono text-3xl font-semibold tracking-[0.2em] text-yellow">{spaced(code)}</span>
              <span className="text-sm text-silver">{tr("link.make_sure_it_matches_the")}</span>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="name">{tr("devices.name_optional")}</Label>
              <Input id="name" placeholder={tr("devices.example_office_desk")} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Failed text={error} />
            <div className="grid gap-2">
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? tr("devices.linking") : tr("devices.link_to_my_account")}
              </Button>
              <Button type="button" size="lg" variant="secondary" className="w-full" disabled={busy} onClick={() => navigate("/")}>
                {tr("link.its_not_mine")}
              </Button>
            </div>
          </form>
        )}

        {step === "type" && (
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (typing === code) void seen.refetch();
              else setCode(typing);
            }}
          >
            <div className="grid gap-2">
              <h1 className="text-xl font-semibold">{expired ? tr("link.this_code_expired") : tr("link.link_a_gadget")}</h1>
              <p className="text-sm text-silver">
                {expired
                  ? tr("link.your_gadget_already_has_a")
                  : tr("link.enter_the_six_digits_on")}
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="code">{tr("plans.code")}</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000 000"
                value={spaced(typing)}
                onChange={(e) => setTyping(six(e.target.value))}
                className="h-14 text-center font-mono text-2xl tracking-[0.3em]"
              />
            </div>
            <Failed text={expired ? null : (seen.error?.message ?? null)} />
            <Button type="submit" size="lg" className="w-full" disabled={seen.isFetching || typing.length !== 6}>
              {tr("plugins.continue")}
            </Button>
          </form>
        )}

        {step === "done" && (
          <>
            <Check className="size-10 text-yellow" aria-hidden />
            <div className="grid gap-2">
              <h1 className="text-xl font-semibold">{tr("link.gadget_linked")}</h1>
              <p className="text-sm text-silver">
                {tr("link.its_ready_to_use")}{ai && !ai.ready && tr("link.to_talk_to_the_assistant")}
              </p>
            </div>
            <div className="grid gap-2">
              {ai && !ai.ready && (
                <Button size="lg" className="w-full" onClick={() => navigate("/ia")}>
                  {tr("link.choose_ai")}
                </Button>
              )}
              <Button size="lg" variant={ai && !ai.ready ? "secondary" : "default"} className="w-full" onClick={() => navigate("/")}>
                {tr("link.view_gadget")}
              </Button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}

function Failed({ text }: { text: string | null }) {
  useI18n();
  if (!text) return null;
  return (
    <p role="alert" className="notch-sm bg-raised px-3.5 py-3 text-sm">
      <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
      {text}
    </p>
  );
}
