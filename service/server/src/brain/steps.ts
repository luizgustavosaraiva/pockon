// What the assistant is doing now, in a person's words, for the small screens (docs/brain.md, "What it is doing"). For the
// brain's own tools the words are here. For a service's tool the model says them with the call, in `STEP_KEY`, which never
// reaches the service; the service's name under them is always the real one.
import { wordsIn } from "../i18n";
import { forGadget } from "../messages";
import type { Outer } from "./services";

export type Step = { what: string; where: string };
export const STEP_KEY = "pockon_step";

const OWN: Record<string, [pt: string, en: string]> = {
  remember: ["Guardando na memória", "Keeping it in mind"], forget: ["Esquecendo isso", "Forgetting that"], search_memory: ["Procurando na memória", "Looking in my memory"],
  use_skill: ["Lendo como se faz", "Reading how it is done"], remind: ["Marcando na agenda", "Setting it in the agenda"], change_reminder: ["Mudando a agenda", "Changing the agenda"],
  notes: ["Vendo as notas", "Going through the notes"], lists: ["Vendo as listas", "Going through the lists"], start_work: ["Começando o trabalho", "Starting the work"],
  cancel_work: ["Parando o trabalho", "Stopping the work"], send_card: ["Preparando o aviso", "Preparing the notice"], ask_person: ["Esperando você", "Waiting for you"],
  offer_next: ["Pensando no próximo passo", "Thinking of the next step"], gadget_level: ["Ajustando o gadget", "Setting the gadget"], gadget_clock: ["Ajustando o relógio", "Setting the clock"],
  open_app: ["Abrindo na tela", "Opening it"], find_tools: ["Procurando a ferramenta", "Looking for the tool"], web_search: ["Buscando na internet", "Searching the web"],
  read_page: ["Lendo uma página", "Reading a page"], list_files: ["Vendo os arquivos", "Going through the files"], read_file: ["Lendo o arquivo", "Reading the file"],
  write_file: ["Escrevendo o arquivo", "Writing the file"], run_command: ["Rodando um programa", "Running a program"], download_file: ["Baixando o arquivo", "Downloading the file"],
  deliver_file: ["Preparando a entrega", "Preparing the file"], delete_files: ["Apagando arquivos", "Deleting files"],
};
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
  const en = wordsIn(language) === "en";
  if (outer) return { what: short(said || outer.tool.title, 34), where: short(outer.service.title, 24) };
  const own = OWN[name];
  if (!own) return null;
  const i = (input ?? {}) as Record<string, unknown>;
  const where = name === "read_page" ? site(i.address) : name === "web_search" ? String(i.query ?? "") : ["read_file", "write_file"].includes(name) ? String(i.path ?? "").split("/").pop()! : "";
  return { what: own[en ? 1 : 0], where: short(where, 28) };
}
/** After a call, while the model goes through what came. */
export const readingStep = (s: Step, language: string): Step => ({ what: wordsIn(language) === "en" ? "Reading the result" : "Lendo o resultado", where: s.where });
