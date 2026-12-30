// Each request has its own language, including asynchronous handlers and streams.
import { AsyncLocalStorage } from "node:async_hooks";
import en from "./translations/en.json";
import pt from "./translations/pt-BR.json";

export type Language = "en" | "pt-BR";
type Key = keyof typeof en;
const messages = { en, "pt-BR": pt satisfies Record<Key, string> };
const requests = new AsyncLocalStorage<{ language: Language }>();
export function preferred(header?: string): Language {
  const choices = header?.toLowerCase().split(",").map(part => {
    const [tag, q] = part.trim().split(/;\s*q=/);
    return { tag: tag?.split("-")[0], weight: q === undefined ? 1 : Number(q) };
  }).filter(c => c.weight > 0 && (c.tag === "pt" || c.tag === "en")).sort((a, b) => b.weight - a.weight);
  return choices?.[0]?.tag === "pt" || !header ? "pt-BR" : "en";
}
/** The language of the words for someone who uses `value`: one without its own words here reads English. */
export const wordsIn = (value: string): Language => (Object.hasOwn(messages, value) ? (value as Language) : "en");
/** A language's name, as a model is told which one to write in. */
export const languageName = (value: string) => (value === "pt-BR" ? "Brazilian Portuguese" : new Intl.DisplayNames("en", { type: "language" }).of(value) ?? "English");
/** What a gadget may say that it shows: "en", "pt-BR", "fr". */
export const LANGUAGE_CODE = /^[a-z]{2}(-[A-Z]{2})?$/;
export const withLanguage = <T>(language: Language, run: () => T) => requests.run({ language }, run);
export const requestLanguage = () => requests.getStore()?.language ?? "pt-BR";
export function gadgetLanguage(value: unknown) {
  const request = requests.getStore();
  if (request && typeof value === "string" && LANGUAGE_CODE.test(value)) request.language = wordsIn(value);
}
export function tr(key: Key, vars: Record<string, unknown> = {}) {
  const text = messages[requestLanguage()][key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (token, name) => String(vars[name] ?? token));
}
