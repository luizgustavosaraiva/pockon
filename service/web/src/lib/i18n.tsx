import { Fragment, createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import en from "../translations/en.json";
import fr from "../translations/fr.json";
import pt from "../translations/pt-BR.json";

export type Key = keyof typeof en;
type Messages = Record<Key, string>;
/** The dashboard's languages, in the order people see them. The first two are whole; what another misses is in English. */
export const languages = {
  "pt-BR": { name: "Português", locale: "pt-BR", messages: pt satisfies Messages },
  en: { name: "English", locale: "en-US", messages: en },
  fr: { name: "Français", locale: "fr-FR", messages: fr },
} satisfies Record<string, { name: string; locale: string; messages: Partial<Messages> }>;
export type Language = keyof typeof languages;
const isLanguage = (value: unknown): value is Language => typeof value === "string" && Object.hasOwn(languages, value);
const messages = (id: Language): Partial<Messages> => languages[id].messages;
const storage = "pockon:language";
function savedLanguage() {
  try {
    const value = localStorage.getItem(storage);
    if (isLanguage(value)) return value;
  } catch { /* Private browsing may disable storage. */ }
}
export function initialLanguage(): Language {
  const browser = globalThis.navigator?.language?.toLowerCase().split("-")[0];
  return savedLanguage() ?? (Object.keys(languages) as Language[]).find(id => id.split("-")[0] === browser) ?? "en";
}
let current = initialLanguage();
let chosen = !!savedLanguage();
let pending = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const language = () => current;
export const locale = () => languages[current].locale;
export const needsChoice = () => !chosen;
export function setLanguage(value: Language) {
  current = value;
  chosen = true;
  try { localStorage.setItem(storage, value); } catch { /* Keep the in-memory choice. */ }
  for (const listener of listeners) listener();
}
export function chooseBeforeLogin(value: Language) {
  pending = true;
  setLanguage(value);
}
export function accountLanguage(value: unknown) {
  const write = pending || !value;
  pending = false;
  if (!write && isLanguage(value)) setLanguage(value);
  return write ? current : undefined;
}

export function tr(key: Key, vars: Record<string, unknown> = {}) {
  const one = (key + "_one") as Key;
  if (typeof vars.n === "number" && new Intl.PluralRules(locale()).select(vars.n) === "one" && one in en) key = one;
  return (messages(current)[key] || en[key] || "").replace(/\{(\w+)\}/g, (token, name) => String(vars[name] ?? token));
}
/** Keep the order of emphasis and links in the translation. */
export function rich(key: Key, vars: Record<string, ReactNode>) {
  return tr(key).split(/(\{\w+\})/).map((part, i) =>
    i % 2 ? <Fragment key={part}>{vars[part.slice(1, -1)]}</Fragment> : part
  );
}
export const number = (n: number, options?: Intl.NumberFormatOptions) => n.toLocaleString(locale(), options);
export const decimal = (n: number) => number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** A share from 0 to 1: "43%", or "43 %" where the language puts a space. */
export const percent = (n: number) => number(Math.round(n * 100) / 100, { style: "percent" });
export const date = (d: Date, options?: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale(), options);
export const time = (d: Date, options?: Intl.DateTimeFormatOptions) => d.toLocaleTimeString(locale(), options);
export const dateTime = (d: Date, options: Intl.DateTimeFormatOptions) => d.toLocaleString(locale(), options);
export const relative = (n: number, unit: Intl.RelativeTimeFormatUnit) => new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(n, unit);

const Context = createContext<Language | null>(null);
export function I18nProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const value = useSyncExternalStore(subscribe, language);
  useEffect(() => {
    document.documentElement.lang = locale();
    return subscribe(() => {
      if (language() !== value) void client.invalidateQueries({ predicate: q => q.queryKey[0] !== "session" });
    });
  }, [value, client]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useI18n() {
  return { language: useContext(Context) ?? language(), setLanguage, t: tr, number, date, time, relative };
}
