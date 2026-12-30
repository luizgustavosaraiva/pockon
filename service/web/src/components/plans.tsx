import { tr, useI18n } from "@/lib/i18n";
// The AI plans a person already pays (docs/ai-plans.md): picking one and signing in to it. The maker's page checks who the
// person is. For Claude they bring back the code it shows; for ChatGPT they type there the code shown here.
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Copy, CreditCard, ExternalLink, Hourglass, KeyRound } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";

type SignIn = { id: string; state: "waiting" | "checking" | "done" | "failed"; url: string; code?: string; error?: string };

export const PLANS: Record<string, { name: string; maker: string; program: string; text: string }> = {
  claudecode: { name: "Claude", maker: "Anthropic", program: "Claude Code", get text() { return tr("plans.pro_max_or_team_through"); } },
  codex: { name: "ChatGPT", maker: "OpenAI", program: "Codex", get text() { return tr("plans.plus_pro_or_business_through"); } },
};

function Way({ icon: Icon, name, text, off, onClick }: { icon: typeof KeyRound; name: string; text: string; off?: boolean; onClick: () => void }) {
  useI18n();
  return (
    <button type="button" disabled={off} onClick={onClick} className="notch-sm flex w-full items-center gap-3 bg-raised px-4 py-3 text-left outline-none hover:bg-line focus-visible:bg-line disabled:opacity-60 disabled:hover:bg-raised">
      <Icon className="size-5 shrink-0 text-yellow" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{name}</span>
        <span className="block text-sm text-silver">{off ? tr("plans.its_app_isnt_on_this") : text}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
    </button>
  );
}

export function Ways({ here, onPlan, onKey }: { here: (id: string) => boolean; onPlan: (id: string) => void; onKey: () => void }) {
  useI18n();
  return (
    <>
      <DialogHeader>
        <DialogTitle>{tr("ai.model_account")}</DialogTitle>
        <DialogDescription>{tr("plans.how_should_your_pockon_think")}</DialogDescription>
      </DialogHeader>
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">{tr("plans.an_existing_plan")}</h3>
        {Object.entries(PLANS).map(([id, p]) => (
          <Way key={id} icon={CreditCard} name={p.name} text={p.text} off={!here(id)} onClick={() => onPlan(id)} />
        ))}
        <Way icon={CreditCard} name="OpenCode Go" text={tr("plans.with_a_subscription_key")} onClick={() => onPlan("opencodego")} />
      </section>
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">{tr("plans.pay_as_you_go")}</h3>
        <Way icon={KeyRound} name={tr("plans.api_key")} text={tr("plans.anthropic_openai_gemini_deepseek_and")} onClick={onKey} />
      </section>
    </>
  );
}

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <li className="flex gap-3">
    <span aria-hidden className="notch-sm grid size-7 shrink-0 place-items-center bg-raised text-sm font-semibold">
      {n}
    </span>
    <div className="grid min-w-0 flex-1 gap-3 pt-0.5">{children}</div>
  </li>
);

export function PlanSignIn({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: () => Promise<void> }) {
  useI18n();
  const p = PLANS[id]!, path = `/api/ai/plans/${id}`;
  const [start, setStart] = useState<SignIn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [round, setRound] = useState(0);
  const finished = useRef(false);

  // Each opening is a new sign-in at the maker's; leaving the screen gives it up.
  useEffect(() => {
    let gone = false;
    const begun = api<SignIn>(path, { method: "POST" });
    begun.then((s) => !gone && setStart(s), (e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
      void begun.then((s) => !finished.current && api(`${path}?id=${s.id}`, { method: "DELETE" })).catch(() => {});
    };
  }, [path, round]);

  const { data: now } = useQuery({
    queryKey: ["plan-sign-in", id, round],
    queryFn: () => api<SignIn>(path),
    enabled: !!start && !error,
    refetchInterval: (x) => (x.state.data?.state === "done" || x.state.data?.state === "failed" ? false : 1500),
    refetchIntervalInBackground: true, // the person is on the other page
    gcTime: 0,
  });
  const failed = error ?? (now?.state === "failed" ? (now.error ?? tr("plans.something_went_wrong_start_over")) : null);
  const done = now?.state === "done";
  useEffect(() => {
    if (!done || finished.current) return;
    finished.current = true;
    onDone().catch((e: Error) => setError(e.message));
  }, [done, onDone]);

  const again = () => (setStart(null), setError(null), setText(""), setSent(false), setRound(round + 1));
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setSent(true);
    try {
      await api(`${path}/code`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: text.trim() }) });
    } catch (e) {
      setSent(false);
      toast.error((e as Error).message);
    }
  };
  const open = (
    <Button asChild className="justify-self-start">
      <a href={start?.url} target="_blank" rel="noreferrer">
        <ExternalLink /> {tr("plans.open_the_page_for")} {p.maker}
      </a>
    </Button>
  );

  return (
    <form onSubmit={send} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{tr("plans.sign_in_with_your_plan")} {p.name}</DialogTitle>
        <DialogDescription>{tr("plans.verify", { company: p.maker })}</DialogDescription>
      </DialogHeader>
      {failed ? (
        <p role="alert" className="text-sm text-red">
          {failed}
        </p>
      ) : !start ? (
        <p role="status" className="flex items-center gap-2 text-sm text-silver">
          <Hourglass className="size-4" aria-hidden /> {tr("plans.requesting_sign_in_from")} {p.program}…
        </p>
      ) : start.code ? (
        <>
          <ol className="grid gap-5">
            <Step n={1}>
              <p>{tr("plans.copy_this_code_its_valid")}</p>
              <div className="notch-sm flex items-center justify-between gap-3 bg-raised py-2 pr-2 pl-4">
                <span className="font-mono text-lg font-semibold whitespace-nowrap sm:text-2xl sm:tracking-widest">{start.code}</span>
                <Button type="button" variant="secondary" onClick={() => navigator.clipboard.writeText(start.code!).then(() => toast.success(tr("plans.code_copied")), () => toast.error(tr("plans.couldnt_copy_select_the_code")))}>
                  <Copy /> {tr("code.copy")}
                </Button>
              </div>
            </Step>
            <Step n={2}>
              <p>{tr("plans.enter_code", { company: p.maker })}</p>
              {open}
            </Step>
          </ol>
          <p role="status" className="flex items-center gap-2 text-sm text-yellow">
            <Hourglass className="size-4" aria-hidden /> {now?.state === "checking" || done ? tr("ai.checking") : tr("plans.waiting_for_confirmation")}
          </p>
          <p className="text-sm text-silver">{tr("plans.if_the_code_is_rejected")}</p>
        </>
      ) : (
        <>
          <ol className="grid gap-5">
            <Step n={1}>
              <p>{tr("plans.open_sign_in", { company: p.maker })}</p>
              {open}
            </Step>
            <Step n={2}>
              <Label htmlFor="plan-code">{tr("plans.paste_the_code_you_get")}</Label>
              <Input id="plan-code" autoComplete="off" spellCheck={false} maxLength={2000} placeholder={tr("plans.code")} value={text} disabled={sent} onChange={(e) => setText(e.target.value)} />
            </Step>
          </ol>
          <p className="text-sm text-silver">{tr("plans.stored", { program: p.program })}</p>
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onBack}>
          {tr("plans.back")}
        </Button>
        {failed ? (
          <Button type="button" onClick={again}>
            {tr("plans.start_over")}
          </Button>
        ) : (
          start && !start.code && (
            <Button type="submit" disabled={sent || !text.trim()}>
              {sent ? tr("plans.connecting") : tr("plans.connect")}
            </Button>
          )
        )}
      </DialogFooter>
    </form>
  );
}
