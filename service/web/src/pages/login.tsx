import { LanguagePicker } from "@/components/language";
import { tr, useI18n } from "@/lib/i18n";
// Login. On a new Pockon (no account yet) it makes the owner's account instead; the service decides which.
import { useState } from "react";
import { Logo, PixelText } from "@/components/pixel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth";

export function LoginPage({ firstRun, needsCode, onDone }: { firstRun: boolean; needsCode: boolean; onDone: () => void }) {
  useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")).trim();
    const password = String(f.get("password"));
    setBusy(true);
    setError(null);
    const res = firstRun
      ? await authClient.signUp.email({
          name: String(f.get("name")).trim(),
          email,
          password,
          ...(needsCode ? { setupCode: String(f.get("setupCode")).trim() } : {}),
        } as Parameters<typeof authClient.signUp.email>[0])
      : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (res.error) setError(words(res.error));
    else onDone();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[400px] flex-col justify-center px-4 py-10">
      <div className="mb-8 flex items-center gap-4">
        <Logo dot={5} />
        <div className="flex flex-col gap-2">
          <PixelText text="POCKON" dot={4} />
          <span className="text-sm text-silver">{tr("login.your_gadget_dashboard")}</span>
        </div>
      </div>

      <LanguagePicker login />
      <form onSubmit={submit} className="notch flex flex-col gap-4 bg-card p-6">
        <div className="mb-1">
          <PixelText text={firstRun ? tr("login.create_account") : tr("login.sign_in")} dot={3} className="text-paper" />
          {!firstRun && new URLSearchParams(window.location.search).has("sig") && (
            <p className="mt-3 text-sm text-silver">{tr("login.an_agent_wants_to_connect")}</p>
          )}
          {firstRun && (
            <p className="mt-3 text-sm text-silver">
              {tr("login.this_pockon_has_no_owner")}
            </p>
          )}
        </div>
        {firstRun && needsCode && (
          <Field id="setupCode" label={tr("login.setup_code")} hint={tr("login.shown_at_the_end_of")}>
            <Input id="setupCode" name="setupCode" autoComplete="off" spellCheck={false} required />
          </Field>
        )}
        {firstRun && (
          <Field id="name" label={tr("login.your_name")}>
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
        )}
        <Field id="email" label={tr("account.email")}>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field id="password" label={tr("account.password")} hint={firstRun ? tr("login.at_least_10_characters") : undefined}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={firstRun ? "new-password" : "current-password"}
            minLength={firstRun ? 10 : undefined}
            required
          />
        </Field>
        {error && (
          <p role="alert" className="notch-sm bg-raised px-3.5 py-3 text-sm text-paper">
            <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={busy} className="mt-2 w-full">
          {busy ? tr("login.please_wait") : firstRun ? tr("login.create_account_and_sign_in") : tr("login.sign_in_2")}
        </Button>
      </form>
    </main>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  useI18n();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-silver">
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-dim">{hint}</p>}
    </div>
  );
}

// better-auth's codes, in words that say what to do.
function words(e: { code?: string; message?: string; status?: number }): string {
  switch (e.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return tr("login.incorrect_email_or_password_check");
    case "PASSWORD_TOO_SHORT":
      return tr("login.your_password_must_be_at");
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return tr("login.an_account_already_exists_with");
    case "BAD_SETUP_CODE":
      return tr("login.incorrect_setup_code_find_it");
    case "INVALID_EMAIL":
      return tr("login.check_your_email_address");
  }
  if (e.status === 429) return tr("login.too_many_attempts_wait_a");
  return tr("login.something_went_wrong_try_again");
}
