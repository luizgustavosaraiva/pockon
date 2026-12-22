// Why a talk did not work, for people: what happened and how to fix it, in the gadget's language. Written to fit the
// gadget's screen: two short sentences.
import { NAMES, type Part, type Reason, VoiceError } from "./providers";

type Language = "pt-BR" | "en";

const DOES: Record<Language, Record<Part, string>> = {
  "pt-BR": { hear: "ouvir", think: "responder", speak: "falar" },
  en: { hear: "hear", think: "answer", speak: "speak" },
};

const WHY: Record<Language, Record<Reason, (who: string, does: string) => string>> = {
  "pt-BR": {
    key: (w) => `${w} recusou a chave. Troque em Voz, no painel.`,
    permission: (w, d) => `A chave de ${w} não tem permissão para ${d}. Troque em Voz, no painel.`,
    credit: (w) => `Acabou o crédito de ${w}. Confira a conta lá.`,
    voice: (w) => `${w} não tem a voz escolhida. Escolha outra no painel.`,
    paidVoice: (w) => `Essa voz de ${w} pede um plano pago. Escolha outra no painel.`,
    model: (w, d) => `${w} não tem o modelo escolhido para ${d}. Troque em Voz, no painel.`,
    busy: (w) => `${w} está ocupado agora. Tente de novo em um minuto.`,
    blocked: (w) => `${w} bloqueou a conta gratuita. Confira a conta lá.`,
    silent: (w) => `${w} não respondeu. Tente de novo.`,
    odd: (w, d) => `${w} não conseguiu ${d}. Tente de novo.`,
  },
  en: {
    key: (w) => `${w} refused the key. Change it in Voz, on the dashboard.`,
    permission: (w, d) => `The ${w} key may not ${d}. Change it in Voz, on the dashboard.`,
    credit: (w) => `${w} is out of credit. Check your account there.`,
    voice: (w) => `${w} does not have the chosen voice. Pick another on the dashboard.`,
    paidVoice: (w) => `That ${w} voice needs a paid plan. Pick another on the dashboard.`,
    model: (w, d) => `${w} does not have the model chosen to ${d}. Change it in Voz, on the dashboard.`,
    busy: (w) => `${w} is busy now. Try again in a minute.`,
    blocked: (w) => `${w} blocked the free account. Check your account there.`,
    silent: (w) => `${w} did not answer. Try again.`,
    odd: (w, d) => `${w} could not ${d}. Try again.`,
  },
};

const OTHER = {
  "pt-BR": {
    unpaired: "Este gadget não está ligado a uma conta. Abra Painel, em Ajustes.",
    missing: "Falta escolher quem ouve e responde. Abra Voz, no painel.",
    nothing: "Não ouvi nada. Segure, fale perto do gadget e solte.",
    empty: "A resposta veio vazia. Tente de novo.",
    broken: "O serviço falhou nesta conversa. Tente de novo.",
    long: "A fala passou de um minuto. Fale um pouco menos.",
  },
  en: {
    unpaired: "This gadget is not linked to an account. Open Dashboard, in Settings.",
    missing: "Nobody was chosen to hear and answer. Open Voz, on the dashboard.",
    nothing: "I heard nothing. Hold, speak close to the gadget and let go.",
    empty: "The answer came empty. Try again.",
    broken: "The service failed in this conversation. Try again.",
    long: "That was over a minute. Say a little less.",
  },
} as const;

const language = (l: string): Language => (l === "en" ? "en" : "pt-BR");
export const say = (l: string, id: keyof (typeof OTHER)["en"]) => OTHER[language(l)][id];

export function whyWords(l: string, e: unknown): string {
  if (!(e instanceof VoiceError)) return say(l, "broken");
  const lang = language(l), own = e.provider === "custom";
  const who = own ? (lang === "en" ? "Your server" : "Seu servidor") : NAMES[e.provider];
  return WHY[lang][e.reason](who, DOES[lang][e.part]);
}
