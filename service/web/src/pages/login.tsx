// Login. On a new Pockon (no account yet) it makes the owner's account instead; the service decides which.
import { useState } from "react";
import { Logo, PixelText } from "@/components/pixel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth";

export function LoginPage({ firstRun, needsCode, onDone }: { firstRun: boolean; needsCode: boolean; onDone: () => void }) {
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
          <span className="text-sm text-silver">Painel do seu gadget</span>
        </div>
      </div>

      <form onSubmit={submit} className="notch flex flex-col gap-4 bg-card p-6">
        <div className="mb-1">
          <PixelText text={firstRun ? "CRIAR CONTA" : "ENTRAR"} dot={3} className="text-paper" />
          {!firstRun && new URLSearchParams(window.location.search).has("sig") && (
            <p className="mt-3 text-sm text-silver">Um agente quer se conectar ao seu Pockon. Entre para decidir.</p>
          )}
          {firstRun && (
            <p className="mt-3 text-sm text-silver">
              Este Pockon ainda não tem dono. A conta que você criar agora é a única que entra no painel.
            </p>
          )}
        </div>
        {firstRun && needsCode && (
          <Field id="setupCode" label="Código de instalação" hint="Aparece no fim da instalação, ou no registro (log) do serviço pockon.">
            <Input id="setupCode" name="setupCode" autoComplete="off" spellCheck={false} required />
          </Field>
        )}
        {firstRun && (
          <Field id="name" label="Seu nome">
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
        )}
        <Field id="email" label="E-mail">
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field id="password" label="Senha" hint={firstRun ? "Pelo menos 10 caracteres." : undefined}>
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
          {busy ? "Aguarde…" : firstRun ? "Criar conta e entrar" : "Entrar"}
        </Button>
      </form>
    </main>
  );
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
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
      return "E-mail ou senha não conferem. Confira e tente de novo.";
    case "PASSWORD_TOO_SHORT":
      return "A senha precisa de pelo menos 10 caracteres.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "Já existe uma conta com esse e-mail. Entre com ela.";
    case "BAD_SETUP_CODE":
      return "Código de instalação errado. Ele aparece no fim da instalação, ou no registro (log) do serviço pockon.";
    case "INVALID_EMAIL":
      return "Esse e-mail não parece certo. Confira.";
  }
  if (e.status === 429) return "Muitas tentativas seguidas. Espere um minuto e tente de novo.";
  return e.message ?? "Não deu certo. Tente de novo em instantes.";
}
