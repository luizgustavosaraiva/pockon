// Minha conta: name, e-mail, password, and where the account is open.
import { MonitorSmartphone } from "lucide-react";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Page } from "@/components/page";
import type { User } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";

const PASSWORD_MIN = 10;
const WORDS: Record<string, string> = {
  INVALID_PASSWORD: "A senha atual está errada.",
  PASSWORD_TOO_SHORT: `A senha nova precisa de ${PASSWORD_MIN} caracteres ou mais.`,
};
type Result = { error: { code?: string; message?: string } | null };
const check = (r: Result) => {
  if (r.error) throw new Error(WORDS[r.error.code ?? ""] ?? r.error.message ?? "Não deu certo. Tente de novo.");
};

export function AccountPage({ user, onChange }: { user: User; onChange: () => void }) {
  return (
    <Page title="MINHA CONTA">
      <div className="grid max-w-2xl gap-4">
        <Part title="Perfil" button="Salvar nome" done="Nome salvo." onChange={onChange} save={async (f) => check(await authClient.updateUser({ name: f.name!.trim() }))}>
          <Field id="name" label="Nome" value={user.name} maxLength={60} autoComplete="name" />
        </Part>
        <Part
          title="E-mail"
          text="É com ele que você entra."
          button="Trocar e-mail"
          done="E-mail trocado. Use o novo para entrar."
          onChange={onChange}
          save={async (f) => {
            await api("/api/auth/change-email", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ newEmail: f.email, password: f["email-password"] }),
            });
          }}
        >
          <Field id="email" label="E-mail" type="email" value={user.email} autoComplete="email" />
          <Field id="email-password" label="Sua senha" type="password" autoComplete="current-password" />
        </Part>
        <Part
          title="Senha"
          text="Quem estiver com a conta aberta em outro lugar sai na hora."
          button="Trocar senha"
          done="Senha trocada."
          onChange={onChange}
          save={async (f) => {
            if (f.new !== f.again) throw new Error("As duas senhas novas não são iguais.");
            check(await authClient.changePassword({ currentPassword: f.current!, newPassword: f.new!, revokeOtherSessions: true }));
          }}
        >
          <Field id="current" label="Senha atual" type="password" autoComplete="current-password" />
          <Field id="new" label="Senha nova" type="password" minLength={PASSWORD_MIN} autoComplete="new-password" hint={`${PASSWORD_MIN} caracteres ou mais`} />
          <Field id="again" label="Repita a senha nova" type="password" minLength={PASSWORD_MIN} autoComplete="new-password" />
        </Part>
        <Sessions />
      </div>
    </Page>
  );
}

function Part(p: {
  title: string;
  text?: string;
  button: string;
  done: string;
  children: ReactNode;
  save: (fields: Record<string, string>) => Promise<void>;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    try {
      await p.save(Object.fromEntries(new FormData(form)) as Record<string, string>);
      for (const i of form.querySelectorAll<HTMLInputElement>("input[type=password]")) i.value = "";
      toast.success(p.done);
      p.onChange();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="notch grid gap-4 bg-card p-5">
      <div>
        <h2 className="font-semibold">{p.title}</h2>
        {p.text && <p className="mt-1 text-sm text-silver">{p.text}</p>}
      </div>
      {p.children}
      {error && (
        <p role="alert" className="text-sm text-red">
          {error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={busy} className="justify-self-start">
        {p.button}
      </Button>
    </form>
  );
}

function Field({ id, label, value, hint, ...input }: { id: string; label: string; value?: string; hint?: string } & React.ComponentProps<"input">) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-silver">
        {label}
      </Label>
      <Input id={id} name={id} defaultValue={value} required {...input} />
      {hint && <p className="text-xs text-silver">{hint}</p>}
    </div>
  );
}

type Session = { id: string; token: string; userAgent?: string | null; updatedAt: Date | string };

// "Chrome · Linux", from what the browser says of itself.
function browser(ua?: string | null) {
  const name = /Edg\//.test(ua ?? "") ? "Edge" : /Firefox\//.test(ua ?? "") ? "Firefox" : /Chrome\//.test(ua ?? "") ? "Chrome" : /Safari\//.test(ua ?? "") ? "Safari" : "Outro navegador";
  const on = /Android/.test(ua ?? "") ? "Android" : /iPhone|iPad/.test(ua ?? "") ? "iPhone ou iPad" : /Windows/.test(ua ?? "") ? "Windows" : /Mac OS/.test(ua ?? "") ? "Mac" : /Linux/.test(ua ?? "") ? "Linux" : "";
  return [name, on].filter(Boolean).join(" · ");
}

function Sessions() {
  const [list, setList] = useState<Session[]>([]);
  const [here, setHere] = useState("");
  const load = useCallback(async () => {
    const [all, now] = await Promise.all([authClient.listSessions(), authClient.getSession()]);
    setList((all.data ?? []) as Session[]);
    setHere(now.data?.session.id ?? "");
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const others = list.filter((s) => s.id !== here);
  return (
    <section className="notch grid gap-4 bg-card p-5">
      <h2 className="font-semibold">Onde a conta está aberta</h2>
      <ul className="grid gap-3 text-sm">
        {[...list.filter((s) => s.id === here), ...others].map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            <MonitorSmartphone className="size-5 shrink-0 text-dim" aria-hidden />
            <span className="min-w-0 flex-1">
              {browser(s.userAgent)}
              <span className={`block text-xs ${s.id === here ? "text-yellow" : "text-silver"}`}>
                {s.id === here ? "Este navegador" : `Usado em ${new Date(s.updatedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <Button
          variant="secondary"
          className="justify-self-start"
          onClick={async () => {
            const r = await authClient.revokeOtherSessions();
            if (r.error) return void toast.error("Não deu certo. Tente de novo.");
            toast.success("A conta só está aberta aqui.");
            load();
          }}
        >
          Sair dos outros
        </Button>
      )}
    </section>
  );
}
