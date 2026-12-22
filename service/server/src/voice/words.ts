// Why a talk did not work, for people: what happened and how to fix it, in the gadget's language. Written to fit the
// gadget's screen: two short sentences.
import { LinkError } from "../clients/link";
import { NAMES, type Part, type Reason, VoiceError } from "./providers";

/** An error already in words for the person, in the gadget's language. */
export class Told extends Error {}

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
    deny: "Negar",
    approve: "Aprovar",
    agentDone: "{} terminou, sem mensagem.",
    agentMore: "O resto está no agentes.chat.",
    agentWorks: "{} ainda está trabalhando nisso. A resposta chega aqui como aviso.",
    agentNeeds: "{} precisa da sua aprovação.",
    agentAsks: "{} fez uma pergunta.",
    agentAnswered: "{} respondeu.",
    agentStopped: "{} parou.",
    agentFailed: "{} não conseguiu terminar. Veja o motivo no agentes.chat.",
    agentCanceled: "A tarefa de {} foi cancelada no agentes.chat.",
    agentSilent: "{} não respondeu a esta mensagem. Confira no agentes.chat se está ativo.",
    agentLost: "Perdi a resposta de {}.",
    agentSee: "Abra a conversa no agentes.chat.",
    approvalElsewhere: "Decida no agentes.chat.",
    approvalBig: "Não cabe inteiro nesta tela. Decida no agentes.chat.",
    approvalFailed: "A decisão não chegou",
    linkEnded: "A ligação com o agentes.chat acabou. Conecte de novo no painel.",
    linkRefused: "O agentes.chat não aceitou o pedido. Tente de novo.",
    linkBusy: "Muitos pedidos ao agentes.chat. Tente de novo em um minuto.",
    linkSilent: "O agentes.chat não respondeu. Tente de novo.",
    linkNotThere: "Não há um agentes.chat com apps de IA nesse endereço. Confira o endereço.",
  },
  en: {
    unpaired: "This gadget is not linked to an account. Open Dashboard, in Settings.",
    missing: "Nobody was chosen to hear and answer. Open Voz, on the dashboard.",
    nothing: "I heard nothing. Hold, speak close to the gadget and let go.",
    empty: "The answer came empty. Try again.",
    broken: "The service failed in this conversation. Try again.",
    long: "That was over a minute. Say a little less.",
    deny: "Deny",
    approve: "Approve",
    agentDone: "{} finished, with no message.",
    agentMore: "The rest is in agentes.chat.",
    agentWorks: "{} is still working on it. The answer comes here as a notice.",
    agentNeeds: "{} needs your approval.",
    agentAsks: "{} asked a question.",
    agentAnswered: "{} answered.",
    agentStopped: "{} stopped.",
    agentFailed: "{} could not finish. See why in agentes.chat.",
    agentCanceled: "The task for {} was canceled in agentes.chat.",
    agentSilent: "{} did not answer this message. Check in agentes.chat that it is active.",
    agentLost: "I lost the answer from {}.",
    agentSee: "Open the conversation in agentes.chat.",
    approvalElsewhere: "Decide in agentes.chat.",
    approvalBig: "It does not fit whole on this screen. Decide in agentes.chat.",
    approvalFailed: "The decision did not arrive",
    linkEnded: "The agentes.chat login ended. Connect again on the dashboard.",
    linkRefused: "agentes.chat did not accept the request. Try again.",
    linkBusy: "Too many requests to agentes.chat. Try again in a minute.",
    linkSilent: "agentes.chat did not answer. Try again.",
    linkNotThere: "There is no agentes.chat with AI apps at that address. Check the address.",
  },
} as const;

const language = (l: string): Language => (l === "en" ? "en" : "pt-BR");
export const say = (l: string, id: keyof (typeof OTHER)["en"], who = "") => OTHER[language(l)][id].replace("{}", who);

export function whyWords(l: string, e: unknown): string {
  if (e instanceof Told) return e.message;
  if (e instanceof LinkError) return say(l, ({ ended: "linkEnded", refused: "linkRefused", busy: "linkBusy", silent: "linkSilent", notThere: "linkNotThere" } as const)[e.reason]);
  if (!(e instanceof VoiceError)) return say(l, "broken");
  const lang = language(l), own = e.provider === "custom";
  const who = own ? (lang === "en" ? "Your server" : "Seu servidor") : NAMES[e.provider];
  return WHY[lang][e.reason](who, DOES[lang][e.part]);
}
