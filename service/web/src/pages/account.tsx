import { LanguagePicker } from "@/components/language";
import { tr, dateTime, useI18n } from "@/lib/i18n";
// Minha conta: name, e-mail, password, and where the account is open.
import { MonitorSmartphone } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import * as q from "@/lib/queries";
import { useSessionChanged, useUser } from "@/lib/session";

const PASSWORD_MIN = 10;
const WORDS: Record<string, string> = {
  get INVALID_PASSWORD() { return tr("account.your_current_password_is_incorrect"); },
  get PASSWORD_TOO_SHORT() { return tr("account.your_new_password_must_be", { value: PASSWORD_MIN }); },
};
type Result = { error: { code?: string; message?: string } | null };
const check = (r: Result) => {
  if (r.error) throw new Error(WORDS[r.error.code ?? ""] ?? tr("account.something_went_wrong_try_again"));
};

export function AccountPage() {
  useI18n();
  const user = useUser();
  const onChange = useSessionChanged();
  return (
    <Page title={tr("account.my_account")}>
      <div className="grid max-w-2xl gap-4">
        <LanguagePicker />
        <Part title={tr("account.profile")} button={tr("account.save_name")} done={tr("account.name_saved")} onChange={onChange} save={async (f) => check(await authClient.updateUser({ name: f.name!.trim() }))}>
          <Field id="name" label={tr("keys.name")} value={user.name} maxLength={60} autoComplete="name" />
        </Part>
        <Part
          title={tr("account.email")}
          text={tr("account.use_this_email_to_sign")}
          button={tr("account.change_email")}
          done={tr("account.email_changed_use_the_new")}
          onChange={onChange}
          save={async (f) => {
            await api("/api/auth/change-email", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ newEmail: f.email, password: f["email-password"] }),
            });
          }}
        >
          <Field id="email" label={tr("account.email")} type="email" value={user.email} autoComplete="email" />
          <Field id="email-password" label={tr("account.your_password")} type="password" autoComplete="current-password" />
        </Part>
        <Part
          title={tr("account.password")}
          text={tr("account.all_other_sessions_will_be")}
          button={tr("account.change_password")}
          done={tr("account.password_changed")}
          onChange={onChange}
          save={async (f) => {
            if (f.new !== f.again) throw new Error(tr("account.the_new_passwords_dont_match"));
            check(await authClient.changePassword({ currentPassword: f.current!, newPassword: f.new!, revokeOtherSessions: true }));
          }}
        >
          <Field id="current" label={tr("account.current_password")} type="password" autoComplete="current-password" />
          <Field id="new" label={tr("account.new_password")} type="password" minLength={PASSWORD_MIN} autoComplete="new-password" hint={tr("account.at_least_characters", { value: PASSWORD_MIN })} />
          <Field id="again" label={tr("account.repeat_new_password")} type="password" minLength={PASSWORD_MIN} autoComplete="new-password" />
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
  useI18n();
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
  useI18n();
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

// "Chrome · Linux", from what the browser says of itself.
function browser(ua?: string | null) {
  const name = /Edg\//.test(ua ?? "") ? "Edge" : /Firefox\//.test(ua ?? "") ? "Firefox" : /Chrome\//.test(ua ?? "") ? "Chrome" : /Safari\//.test(ua ?? "") ? "Safari" : tr("account.other_browser");
  const on = /Android/.test(ua ?? "") ? "Android" : /iPhone|iPad/.test(ua ?? "") ? tr("account.iphone_or_ipad") : /Windows/.test(ua ?? "") ? "Windows" : /Mac OS/.test(ua ?? "") ? "Mac" : /Linux/.test(ua ?? "") ? "Linux" : "";
  return [name, on].filter(Boolean).join(" · ");
}

function Sessions() {
  useI18n();
  const { data: list = [], refetch } = useQuery(q.sessions);
  const others = list.filter((s) => !s.here);
  return (
    <section className="notch grid gap-4 bg-card p-5">
      <h2 className="font-semibold">{tr("account.where_youre_signed_in")}</h2>
      <ul className="grid gap-3 text-sm">
        {[...list.filter((s) => s.here), ...others].map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            <MonitorSmartphone className="size-5 shrink-0 text-dim" aria-hidden />
            <span className="min-w-0 flex-1">
              {browser(s.userAgent)}
              <span className={`block text-xs ${s.here ? "text-yellow" : "text-silver"}`}>
                {s.here ? tr("account.this_browser") : tr("account.last_used", { value: dateTime(new Date(s.updatedAt), { dateStyle: "short", timeStyle: "short" }) })}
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
            if (r.error) return void toast.error(tr("account.something_went_wrong_try_again"));
            toast.success(tr("account.youre_only_signed_in_here"));
            void refetch();
          }}
        >
          {tr("account.sign_out_of_other_sessions")}
        </Button>
      )}
    </section>
  );
}
