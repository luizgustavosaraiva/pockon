// What the service says of the brain (docs/brain.md), and the words the screens use for it.
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";

/** How far the agent goes by itself in one kind of thing. */
export type How = "ask" | "task" | "free" | "never";
export type Brain = {
  instructions: string;
  timeZone: string;
  serverZone: string;
  remembers: boolean;
  learns: boolean;
  proactive: boolean;
  picksModel: boolean;
  soundsPerDay: number;
  quietFrom: number;
  quietTo: number;
  computer: boolean; // this server has one for the agent
  can: Record<"read" | "write" | "run" | "install" | "net", How>;
  ran: { id: number; command: string; from: string | null; at: string; end: "asked" | "free" | "refused" | "blocked" }[];
  day: boolean;
  dayHour: number;
  summary: string;
  waiting: { offers: number; disputed: number; working: number; asking: number; lost: number };
};
export type Kind = "rule" | "preference" | "fact" | "decision" | "lesson" | "how_to";
export type Memory = {
  id: number;
  kind: Kind;
  subject: string;
  text: string;
  quote: string | null;
  by: "person" | "agent";
  trusted: boolean;
  confirmed: boolean;
  pinned: boolean;
  state: "active" | "archived" | "forgotten";
  disputes: number | null;
  offer: "open" | "refused" | null;
  times: number;
  uses: number;
  usedAt: string | null;
  createdAt: string;
  updatedAt: string;
  older: number;
};
export type Older = { id: number; text: string; quote: string | null; createdAt: string };
export type Skill = {
  id: string;
  name: string;
  description: string;
  body: string;
  learned: boolean;
  locked: boolean;
  state: "active" | "archived";
  uses: number;
  usedAt: string | null;
  canUndo: boolean;
};
export type Repeat = "never" | "daily" | "weekdays" | "days" | "weekly" | "monthly";
/** `words`: when it is, as the service says it. `nextAt` is null while it is paused. */
export type Reminder = { id: number; title: string | null; text: string; act: boolean; own: boolean; repeat: Repeat; words: string; nextAt: string | null; paused: boolean; newsOnly: boolean; gadget: string | null;
  days: number[] | null; times: string[] | null; startsAt: string; last: { at: string; end: "told" | "nothing" | "failed" | null; told: string | null } | null; fails: number };
export type Note = { id: number; text: string; outside: boolean; createdAt: string; updatedAt: string };
export type Item = { id: number; text: string; done: boolean };
export type List = { id: number; name: string; updatedAt: string; items: Item[] };
export type ToolUse = { name: string; about: string; ok: boolean; waits?: boolean };
export type Rule = "free" | "ask" | "off";
export type Service = {
  id: string;
  title: string;
  url: string;
  how: "open" | "key" | "login";
  on: boolean;
  lost: boolean;
  checkedAt: string;
  tools: { name: string; title: string; about: string; reads: boolean; erases: boolean; rule: Rule; chosen: boolean; changed: boolean }[];
};
/** One of the public list. `own`: published by whoever has the site it is on. `named`: and the site has the name looked for. */
export type Listed = { title: string; about: string; url: string; site: string; own: boolean; named: boolean; keyed: boolean };
export type Work = {
  source: string | null;
  id: number;
  title: string;
  request: string;
  own: boolean;
  state: "waiting" | "working" | "done" | "failed" | "cancelled";
  doing: string;
  tools: ToolUse[];
  ask: { title: string; text: string; options: string[] } | null; // what it waits for the person to answer
  result: string | null;
  why: string | null;
  createdAt: string;
  endedAt: string | null;
  gadget: string | null;
};
export type Turn = {
  id: number;
  talk: string;
  from: "person" | "assistant";
  text: string;
  via: "talk" | "write" | "work" | "notice";
  tools: ToolUse[];
  outside: boolean;
  model: string | null;
  ms: number | null;
  good: boolean | null;
  corrected: boolean;
  at: string;
  gadget: string | null;
  memories: { id: number; text: string }[];
};
type Tally = { answers: number; wrong: number; good: number };
export type Score = {
  weeks: (Tally & { from: string })[];
  all: Tally;
  withMemory: Tally;
  without: Tally;
  usualMs: number | null;
  tools: { all: number; failed: number };
  memories: { all: number; used: number; learned: number };
  skills: { all: number; used: number };
  works: { done: number; failed: number };
};

export const KIND: Record<Kind, string> = { rule: "Regra", preference: "Preferência", fact: "Fato", decision: "Decisão", lesson: "Lição", how_to: "Como fazer" };
export const REPEAT: Record<Repeat, string> = { never: "Uma vez", daily: "Todo dia", weekdays: "De segunda a sexta", days: "Em alguns dias da semana", weekly: "Toda semana", monthly: "Todo mês" };
export const RULE: Record<Rule, string> = { free: "Sem pedir", ask: "Pede o seu sim", off: "Não usa" };
const TOOL: Record<string, string> = {
  find_tools: "Procurou nos serviços",
  remember: "Guardou",
  forget: "Esqueceu",
  search_memory: "Procurou na memória",
  use_skill: "Usou a habilidade",
  remind: "Marcou",
  cancel_reminder: "Cancelou o lembrete", // of before change_reminder
  change_reminder: "Mudou na agenda",
  nothing_new: "Viu que não há novidade",
  notes: "Notas",
  lists: "Listas",
  start_work: "Começou",
  cancel_work: "Parou o trabalho",
  send_card: "Mandou o cartão",
  ask_person: "Perguntou",
  web_search: "Pesquisou",
  read_page: "Leu a página",
  gadget_level: "Mudou no gadget",
  gadget_clock: "No gadget",
  open_app: "Abriu no gadget",
  list_files: "Olhou os arquivos",
  read_file: "Leu",
  write_file: "Escreveu",
  run_command: "Rodou",
  download_file: "Baixou",
  delete_files: "Apagou",
  offer_next: "Propôs",
};
const ON_GADGET: Record<string, string> = {
  brightness: "brilho", stopwatch: "cronômetro", look: "ver", start: "iniciar", pause: "pausar", resume: "continuar", stop: "parar",
};
const aboutOf = (t: ToolUse) => (/^gadget_/.test(t.name) ? t.about.replace(/[a-z]+/g, (w) => ON_GADGET[w] ?? w) : t.about);
// A service's tool has two underscores in its name, and says by itself whose it is.
export const toolWords = (t: ToolUse) => `${t.name.includes("__") ? "" : `${TOOL[t.name] ?? t.name}: `}${aboutOf(t)}${t.waits ? " (pediu o seu sim)" : ""}`;
export const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const send = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

/** Changes something of the brain, and brings what the screens show up to date. False when the service refused. */
export function useChange() {
  const client = useQueryClient();
  return async (path: string, init: RequestInit, done?: string, undo?: () => void): Promise<boolean> => {
    try {
      await api(`/api/brain${path}`, init);
      await client.invalidateQueries({ queryKey: ["brain"] });
      if (done) toast.success(done, undo && { action: { label: "Desfazer", onClick: undo } });
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
}
