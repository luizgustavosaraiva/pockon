// Each request has its own language, including asynchronous handlers and streams.
import { AsyncLocalStorage } from "node:async_hooks";
import en from "./translations/en.json";
import fr from "./translations/fr.json";
import pt from "./translations/pt-BR.json";

export type Language = "en" | "pt-BR" | "fr";
type Key = keyof typeof en;
// French is the community's: a text it does not have yet is in English.
const messages: Record<Language, Partial<Record<Key, string>>> = { en, "pt-BR": pt satisfies Record<Key, string>, fr };
const TAGS: Record<string, Language> = { en: "en", pt: "pt-BR", fr: "fr" };
const requests = new AsyncLocalStorage<{ language: Language }>();
export function preferred(header?: string): Language {
  const choices = header?.toLowerCase().split(",").map(part => {
    const [tag, q] = part.trim().split(/;\s*q=/);
    const code = tag!.split("-")[0]!;
    return { language: Object.hasOwn(TAGS, code) ? TAGS[code] : undefined, weight: q === undefined ? 1 : Number(q) };
  }).filter(c => c.weight > 0 && c.language).sort((a, b) => b.weight - a.weight);
  return header ? choices?.[0]?.language ?? "en" : "pt-BR";
}
/** The language of the words for someone who uses `value`: one without its own words here reads English. */
export const wordsIn = (value: string): Language => (Object.hasOwn(messages, value) ? (value as Language) : "en");
/** For dates and hours. */
export const localeOf = (value: string) => ({ en: "en-US", "pt-BR": "pt-BR", fr: "fr-FR" })[wordsIn(value)];
/** French puts a space before it. */
export const colon = (value: string) => (wordsIn(value) === "fr" ? " :" : ":");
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
