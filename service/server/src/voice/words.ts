// Why a talk did not work, for people: what happened and how to fix it, in the gadget's language. Written to fit the
// gadget's screen: two short sentences.
import { type Part, type Reason, VoiceError } from "./ask";
import { DECIDE } from "../brain/decide";
import { SEARCH } from "../brain/web";
import { MODELS } from "./models";
import { NAMES } from "./providers";

type Language = "pt-BR" | "en";

const DOES: Record<Language, Record<Part, string>> = {
  "pt-BR": { hear: "ouvir", think: "responder", speak: "falar", small: "responder", work: "responder", spare: "responder", decide: "decidir", search: "buscar" },
  en: { hear: "hear", think: "answer", speak: "speak", small: "answer", work: "answer", spare: "answer", decide: "decide", search: "search" },
};

const WHY: Record<Language, Record<Reason, (who: string, does: string, when: string) => string>> = {
  "pt-BR": {
    key: (w) => `${w} recusou a chave. Troque em IA, no painel.`,
    permission: (w, d) => `A chave de ${w} não tem permissão para ${d}. Troque em IA, no painel.`,
    credit: (w) => `Acabou o crédito de ${w}. Confira a conta lá.`,
    voice: (w) => `${w} não tem a voz escolhida. Escolha outra no painel.`,
    paidVoice: (w) => `Essa voz de ${w} pede um plano pago. Escolha outra no painel.`,
    model: (w, d) => `${w} não tem o modelo escolhido para ${d}. Troque em IA, no painel.`,
    busy: (w) => `${w} está ocupado agora. Tente de novo em um minuto.`,
    limit: (w, _, at) => `${w} chegou ao limite.${at ? ` Volta às ${at}.` : ""} Escolha outra conta em IA, no painel.`,
    signin: (w) => `A entrada em ${w} terminou. Entre de novo em IA, no painel.`,
    program: (w) => `Este servidor não tem o programa de ${w}. Atualize o painel.`,
    effort: (w) => `${w} não aceita esse nível de esforço. Escolha outro em IA, no painel.`,
    blocked: (w) => `${w} bloqueou a conta gratuita. Confira a conta lá.`,
    silent: (w) => `${w} não respondeu. Tente de novo.`,
    refused: (w) => `${w} preferiu não responder a isso. Pergunte de outro jeito.`,
    odd: (w, d) => `${w} não conseguiu ${d}. Tente de novo.`,
  },
  en: {
    key: (w) => `${w} refused the key. Change it in IA, on the dashboard.`,
    permission: (w, d) => `The ${w} key may not ${d}. Change it in IA, on the dashboard.`,
    credit: (w) => `${w} is out of credit. Check your account there.`,
    voice: (w) => `${w} does not have the chosen voice. Pick another on the dashboard.`,
    paidVoice: (w) => `That ${w} voice needs a paid plan. Pick another on the dashboard.`,
    model: (w, d) => `${w} does not have the model chosen to ${d}. Change it in IA, on the dashboard.`,
    busy: (w) => `${w} is busy now. Try again in a minute.`,
    limit: (w, _, at) => `${w} is at its limit.${at ? ` Back at ${at}.` : ""} Pick another account in IA, on the dashboard.`,
    signin: (w) => `The sign-in to ${w} ended. Sign in again in IA, on the dashboard.`,
    program: (w) => `This server does not have the program of ${w}. Update the dashboard.`,
    effort: (w) => `${w} does not take that effort level. Pick another in IA, on the dashboard.`,
    blocked: (w) => `${w} blocked the free account. Check your account there.`,
    silent: (w) => `${w} did not answer. Try again.`,
    refused: (w) => `${w} chose not to answer that. Ask another way.`,
    odd: (w, d) => `${w} could not ${d}. Try again.`,
  },
};

const OTHER = {
  "pt-BR": {
    unpaired: "Este gadget não está ligado a uma conta. Abra Painel, em Ajustes.",
    missing: "Falta escolher quem ouve e responde. Abra IA, no painel.",
    mute: "Falta escolher a voz que fala. Abra IA, no painel.",
    nothing: "Não ouvi nada. Segure, fale perto do gadget e solte.",
    empty: "A resposta veio vazia. Tente de novo.",
    broken: "O serviço falhou nesta conversa. Tente de novo.",
    long: "A fala passou de um minuto. Fale um pouco menos.",
    gone: "Este resultado já saiu daqui. Ele está em Cérebro, no painel.",
    source: "Fonte:",
    note: "Sua nota",
    more: "O resto está em Cérebro, no painel.",
    moreMinutes: "O resto está em Gravações, no painel.",
    unheard: "Falta escolher quem ouve. Abra IA, no painel.",
    unwritten: "Falta escolher quem escreve a ata. Abra IA, no painel.",
    nobody: "Ninguém falou nesta gravação.",
    noMinutes: "A ata não saiu",
    decisions: "Decisões",
    tasks: "Tarefas",
    summary: "Resumo",
  },
  en: {
    unpaired: "This gadget is not linked to an account. Open Dashboard, in Settings.",
    missing: "Nobody was chosen to hear and answer. Open IA, on the dashboard.",
    mute: "No voice was chosen to speak. Open IA, on the dashboard.",
    nothing: "I heard nothing. Hold, speak close to the gadget and let go.",
    empty: "The answer came empty. Try again.",
    broken: "The service failed in this conversation. Try again.",
    long: "That was over a minute. Say a little less.",
    gone: "This result is not here any more. It is in Cérebro, on the dashboard.",
    source: "Source:",
    note: "Your note",
    more: "The rest is in Cérebro, on the dashboard.",
    moreMinutes: "The rest is in Gravações, on the dashboard.",
    unheard: "Nobody was chosen to hear. Open IA, on the dashboard.",
    unwritten: "Nobody was chosen to write the minutes. Open IA, on the dashboard.",
    nobody: "Nobody spoke in this recording.",
    noMinutes: "No minutes came out",
    decisions: "Decisions",
    tasks: "Tasks",
    summary: "Summary",
  },
} as const;

// The same provider has the same name in every kind of account.
const CALLED: Record<string, string> = { ...Object.fromEntries([...Object.entries(SEARCH), ...Object.entries(DECIDE), ...Object.entries(MODELS)].map(([id, m]) => [id, m.name])), ...NAMES };
const called = (id: string) => CALLED[id] ?? id;

const language = (l: string): Language => (l === "en" ? "en" : "pt-BR");
export const say = (l: string, id: keyof (typeof OTHER)["en"]) => OTHER[language(l)][id];

/** When a limit is over, with the day when it is not today. */
export function clock(lang: string, iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const o = { timeZone, hour: "2-digit", minute: "2-digit" } as const;
  return at.toLocaleString(lang === "en" ? "en-US" : "pt-BR", at.getTime() - Date.now() < 20 * 3600_000 ? o : { ...o, day: "2-digit", month: "2-digit" });
}

export function whyWords(l: string, e: unknown, timeZone?: string): string {
  if (!(e instanceof VoiceError)) return say(l, "broken");
  const lang = language(l), own = e.provider === "custom";
  const who = own ? (lang === "en" ? "Your server" : "Seu servidor") : called(e.provider);
  return WHY[lang][e.reason](who, DOES[lang][e.part], e.reason === "limit" && timeZone ? clock(lang, e.detail, timeZone) : "");
}
