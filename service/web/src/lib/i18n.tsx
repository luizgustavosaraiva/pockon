import { Fragment, createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import en from "../translations/en.json";
import pt from "../translations/pt-BR.json";

export type Language = "en" | "pt-BR";
export type Key = keyof typeof en;
const messages = { en, "pt-BR": pt satisfies Record<Key, string> };
const storage = "pockon:language";
function savedLanguage() {
  try {
    const value = localStorage.getItem(storage);
    if (value === "en" || value === "pt-BR") return value;
  } catch { /* Private browsing may disable storage. */ }
}
export function initialLanguage(): Language {
  return savedLanguage() ?? (globalThis.navigator?.language?.toLowerCase().startsWith("pt") ? "pt-BR" : "en");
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
export const locale = () => current === "en" ? "en-US" : "pt-BR";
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
  if (!write && (value === "en" || value === "pt-BR")) setLanguage(value);
  return write ? current : undefined;
}

const plural = { en: new Intl.PluralRules("en-US"), "pt-BR": new Intl.PluralRules("pt-BR") };
export function tr(key: Key, vars: Record<string, unknown> = {}) {
  const one = (key + "_one") as Key;
  if (typeof vars.n === "number" && plural[current].select(vars.n) === "one" && one in en) key = one;
  const text = messages[current][key];
  if (!text) console.warn("Missing translation", current, key);
  return (text || en[key] || "").replace(/\{(\w+)\}/g, (token, name) => String(vars[name] ?? token));
}
/** Keep the order of emphasis and links in the translation. */
export function rich(key: Key, vars: Record<string, ReactNode>) {
  return tr(key).split(/(\{\w+\})/).map((part, i) =>
    i % 2 ? <Fragment key={part}>{vars[part.slice(1, -1)]}</Fragment> : part
  );
}
export const number = (n: number, options?: Intl.NumberFormatOptions) => n.toLocaleString(locale(), options);
export const decimal = (n: number) => number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const date = (d: Date, options?: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale(), options);
export const time = (d: Date, options?: Intl.DateTimeFormatOptions) => d.toLocaleTimeString(locale(), options);
export const dateTime = (d: Date, options: Intl.DateTimeFormatOptions) => d.toLocaleString(locale(), options);
const relativeFormats = { en: new Intl.RelativeTimeFormat("en-US", { numeric: "auto" }), "pt-BR": new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" }) };
export const relative = (n: number, unit: Intl.RelativeTimeFormatUnit) => relativeFormats[current].format(n, unit);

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
