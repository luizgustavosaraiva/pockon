// What the assistant is doing now, in a person's words, for the small screens (docs/brain.md, "What it is doing"). For the
// brain's own tools the words are here. For a service's tool the model says them with the call, in `STEP_KEY`, which never
// reaches the service; the service's name under them is always the real one.
import { wordsIn } from "../i18n";
import { forGadget } from "../messages";
import type { Outer } from "./services";

export type Step = { what: string; where: string };
export const STEP_KEY = "pockon_step";

const OWN: Record<string, [pt: string, en: string, fr: string]> = {
  remember: ["Guardando na memória", "Keeping it in mind", "Je le mémorise"],
  forget: ["Esquecendo isso", "Forgetting that", "J'oublie cela"],
  search_memory: ["Procurando na memória", "Looking in my memory", "Je cherche en mémoire"],
  use_skill: ["Lendo como se faz", "Reading how it is done", "Je lis comment faire"],
  remind: ["Marcando na agenda", "Setting it in the agenda", "Je le mets à l'agenda"],
  change_reminder: ["Mudando a agenda", "Changing the agenda", "Je modifie l'agenda"],
  notes: ["Vendo as notas", "Going through the notes", "Je regarde les notes"],
  lists: ["Vendo as listas", "Going through the lists", "Je regarde les listes"],
  start_work: ["Começando o trabalho", "Starting the work", "Je commence la tâche"],
  cancel_work: ["Parando o trabalho", "Stopping the work", "J'arrête la tâche"],
  send_card: ["Preparando o aviso", "Preparing the notice", "Je prépare la notification"],
  ask_person: ["Esperando você", "Waiting for you", "Je vous attends"],
  offer_next: ["Pensando no próximo passo", "Thinking of the next step", "Je pense à la suite"],
  gadget_level: ["Ajustando o gadget", "Setting the gadget", "Je règle l'appareil"],
  gadget_clock: ["Ajustando o relógio", "Setting the clock", "Je règle l'horloge"],
  open_app: ["Abrindo na tela", "Opening it", "J'ouvre l'appli"],
  find_tools: ["Procurando a ferramenta", "Looking for the tool", "Je cherche l'outil"],
  web_search: ["Buscando na internet", "Searching the web", "Je cherche sur Internet"],
  read_page: ["Lendo uma página", "Reading a page", "Je lis une page"],
  list_files: ["Vendo os arquivos", "Going through the files", "Je regarde les fichiers"],
  read_file: ["Lendo o arquivo", "Reading the file", "Je lis le fichier"],
  write_file: ["Escrevendo o arquivo", "Writing the file", "J'écris le fichier"],
  run_command: ["Rodando um programa", "Running a program", "Je lance un programme"],
  download_file: ["Baixando o arquivo", "Downloading the file", "Je télécharge le fichier"],
  deliver_file: ["Preparando a entrega", "Preparing the file", "Je prépare le fichier"],
  delete_files: ["Apagando arquivos", "Deleting files", "J'efface des fichiers"],
};
const AT = { "pt-BR": 0, en: 1, fr: 2 } as const; // where each language is, above
const site = (address: unknown) => {
  try {
    return new URL(String(address)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
const short = (s: string, max: number) => {
  const t = forGadget(s.replace(/\s+/g, " ").trim());
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** Takes what the model says of a service's call out of it, so that it is neither sent nor judged. */
export function splitStep(input: unknown): { input: unknown; said: string } {
  if (!input || typeof input !== "object" || Array.isArray(input) || !(STEP_KEY in input)) return { input, said: "" };
  const { [STEP_KEY]: said, ...rest } = input as Record<string, unknown>;
  return { input: rest, said: typeof said === "string" ? said : "" };
}
/** The same tool, asking also for the words. A service whose input has no list of properties stays as it is. */
export function withStep(input: Record<string, unknown>): Record<string, unknown> {
  const properties = input.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties) || STEP_KEY in properties) return input;
  return { ...input, properties: { ...properties, [STEP_KEY]: { type: "string", description: "What this call does, said to the person in their language, in 2 to 4 words, like \"Buscando os domínios\"." } } };
}

export function stepOf(name: string, input: unknown, said: string, outer: Outer | undefined, language: string): Step | null {
  if (outer) return { what: short(said || outer.tool.title, 34), where: short(outer.service.title, 24) };
  const own = OWN[name];
  if (!own) return null;
  const i = (input ?? {}) as Record<string, unknown>;
  const where = name === "read_page" ? site(i.address) : name === "web_search" ? String(i.query ?? "") : ["read_file", "write_file"].includes(name) ? String(i.path ?? "").split("/").pop()! : "";
  return { what: own[AT[wordsIn(language)]], where: short(where, 28) };
}
const READING = { "pt-BR": "Lendo o resultado", en: "Reading the result", fr: "Je lis le résultat" };
/** After a call, while the model goes through what came. */
export const readingStep = (s: Step, language: string): Step => ({ what: READING[wordsIn(language)], where: s.where });
