import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth";
import { chooseBeforeLogin, languages, needsChoice, useI18n, type Language } from "@/lib/i18n";

const options = (Object.keys(languages) as Language[]).map(id => [id, languages[id].name] as const);
export function LanguagePicker({ login = false, menu = false }) {
  const { language, setLanguage, t } = useI18n();
  const [first, setFirst] = useState(() => login && needsChoice());
  function choose(next: Language) {
    setFirst(false);
    if (login) return chooseBeforeLogin(next);
    setLanguage(next);
    void authClient.updateUser({ language: next }).then(({ error }) => {
      if (error) toast.error(t("language.failed"));
    }).catch(() => toast.error(t("language.failed")));
  }
  if (menu) return <>
    <DropdownMenuLabel>{t("language.title")}</DropdownMenuLabel>
    <DropdownMenuRadioGroup value={language} onValueChange={v => choose(v as Language)}>
      {options.map(([id, label]) => <DropdownMenuRadioItem key={id} value={id} lang={id}>{label}</DropdownMenuRadioItem>)}
    </DropdownMenuRadioGroup>
  </>;
  return <section className={login ? "my-4" : "notch grid gap-3 bg-card p-5"}>
    {(!login || first) && <h2 className="mb-2 font-semibold">{t(first ? "language.choose" : "language.title")}</h2>}
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("language.title")}>
      {options.map(([id, label]) => <Button type="button" key={id} lang={id} variant="secondary" aria-pressed={language === id}
        className="flex-1 aria-pressed:text-yellow aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-yellow"
        onClick={() => choose(id)}>{language === id && <span aria-hidden>✓</span>}{label}</Button>)}
    </div>
  </section>;
}
