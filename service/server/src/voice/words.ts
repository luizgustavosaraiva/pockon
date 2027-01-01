// Why a talk did not work, for people: what happened and how to fix it, in the gadget's language. Written to fit the
// gadget's screen: two short sentences.
import { type Language, localeOf, withLanguage, wordsIn } from "../i18n";
import { type Part, type Reason, VoiceError } from "./ask";
import { DECIDE } from "../brain/decide";
import { SEARCH } from "../brain/web";
import { MODELS } from "./models";
import { NAMES } from "./providers";


const DOES: Record<Language, Record<Part, string>> = {
  "pt-BR": { hear: "ouvir", think: "responder", speak: "falar", small: "responder", work: "responder", spare: "responder", decide: "decidir", search: "buscar" },
  en: { hear: "hear", think: "answer", speak: "speak", small: "answer", work: "answer", spare: "answer", decide: "decide", search: "search" },
  fr: { hear: "écouter", think: "répondre", speak: "parler", small: "répondre", work: "répondre", spare: "répondre", decide: "décider", search: "chercher" },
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
    spent: () => "A voz deste mês acabou. Ela volta no dia 1º.",
    refused: (w) => `${w} preferiu não responder a isso. Pergunte de outro jeito.`,
    odd: (w, d) => `${w} não conseguiu ${d}. Tente de novo.`,
  },
  en: {
    key: (w) => `${w} refused the key. Change it in AI on the dashboard.`,
    permission: (w, d) => `The ${w} key may not ${d}. Change it in AI on the dashboard.`,
    credit: (w) => `${w} is out of credit. Check your account there.`,
    voice: (w) => `${w} does not have the chosen voice. Pick another on the dashboard.`,
    paidVoice: (w) => `That ${w} voice needs a paid plan. Pick another on the dashboard.`,
    model: (w, d) => `${w} does not have the model chosen to ${d}. Change it in AI on the dashboard.`,
    busy: (w) => `${w} is busy now. Try again in a minute.`,
    limit: (w, _, at) => `${w} is at its limit.${at ? ` Back at ${at}.` : ""} Pick another account in AI on the dashboard.`,
    signin: (w) => `The sign-in to ${w} ended. Sign in again in AI on the dashboard.`,
    program: (w) => `This server does not have the program of ${w}. Update the dashboard.`,
    effort: (w) => `${w} does not take that effort level. Pick another in AI on the dashboard.`,
    blocked: (w) => `${w} blocked the free account. Check your account there.`,
    silent: (w) => `${w} did not answer. Try again.`,
    spent: () => "This month's voice is used up. It is back on the 1st.",
    refused: (w) => `${w} chose not to answer that. Ask another way.`,
    odd: (w, d) => `${w} could not ${d}. Try again.`,
  },
  fr: {
    key: (w) => `${w} a refusé la clé. Changez-la dans le dashboard, sous IA.`,
    permission: (w, d) => `${w} n'autorise pas cette clé à ${d}. Changez-la dans le dashboard, sous IA.`,
    credit: (w) => `${w} n'a plus de crédit. Vérifiez votre compte sur son site.`,
    voice: (w) => `${w} n'a pas la voix choisie. Prenez-en une autre dans le dashboard.`,
    paidVoice: (w) => `Cette voix ${w} demande un abonnement payant. Prenez-en une autre dans le dashboard.`,
    model: (w, d) => `${w} n'a pas le modèle choisi pour ${d}. Changez-le dans le dashboard, sous IA.`,
    busy: (w) => `${w} est occupé. Réessayez dans une minute.`,
    limit: (w, _, at) => `${w} a atteint sa limite.${at ? ` De nouveau disponible : ${at}.` : ""} Prenez un autre compte dans le dashboard, sous IA.`,
    signin: (w) => `La connexion à ${w} a expiré. Reconnectez-vous dans le dashboard, sous IA.`,
    program: (w) => `Ce serveur n'a pas le programme ${w}. Mettez le dashboard à jour.`,
    effort: (w) => `${w} n'accepte pas ce niveau d'effort. Changez-le dans le dashboard, sous IA.`,
    blocked: (w) => `${w} a bloqué le compte gratuit. Vérifiez votre compte sur son site.`,
    silent: (w) => `${w} n'a pas répondu. Réessayez.`,
    spent: () => "La voix de ce mois est épuisée. Elle revient le 1er.",
    refused: (w) => `${w} a préféré ne pas répondre. Posez la question autrement.`,
    odd: (w, d) => `${w} n'a pas réussi à ${d}. Réessayez.`,
  },
};

const OTHER = {
  "pt-BR": {
    down: "Este serviço está fora do ar. Tente de novo mais tarde.",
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
    down: "This service is down. Try again later.",
    unpaired: "This gadget is not linked to an account. Open Dashboard, in Settings.",
    missing: "Nobody was chosen to hear and answer. Open AI on the dashboard.",
    mute: "No voice was chosen to speak. Open AI on the dashboard.",
    nothing: "I heard nothing. Hold, speak close to the gadget and let go.",
    empty: "The answer came empty. Try again.",
    broken: "The service failed in this conversation. Try again.",
    long: "That was over a minute. Say a little less.",
    gone: "This result is not here any more. It is in Brain on the dashboard.",
    source: "Source:",
    note: "Your note",
    more: "The rest is in Brain on the dashboard.",
    moreMinutes: "The rest is in Recordings on the dashboard.",
    unheard: "Nobody was chosen to hear. Open AI on the dashboard.",
    unwritten: "Nobody was chosen to write the minutes. Open AI on the dashboard.",
    nobody: "Nobody spoke in this recording.",
    noMinutes: "No minutes came out",
    decisions: "Decisions",
    tasks: "Tasks",
    summary: "Summary",
  },
  fr: {
    down: "Ce service est indisponible. Réessayez plus tard.",
    unpaired: "Pockon n'est associé à aucun compte. Dans Réglages, ouvrez Dashboard.",
    missing: "Choisissez qui écoute et répond. Ouvrez IA dans le dashboard.",
    mute: "Choisissez la voix qui parle. Ouvrez IA dans le dashboard.",
    nothing: "Je n'ai rien entendu. Maintenez, parlez près de Pockon et relâchez.",
    empty: "La réponse est arrivée vide. Réessayez.",
    broken: "Le service a échoué pendant cet échange. Réessayez.",
    long: "Plus d'une minute de parole. Parlez un peu moins longtemps.",
    gone: "Ce résultat n'est plus ici. Il est dans le dashboard, sous Cerveau.",
    source: "Source :",
    note: "Votre note",
    more: "La suite est dans le dashboard, sous Cerveau.",
    moreMinutes: "La suite est dans le dashboard, sous Enregistrements.",
    unheard: "Choisissez qui écoute. Ouvrez IA dans le dashboard.",
    unwritten: "Choisissez qui écrit le compte rendu. Ouvrez IA dans le dashboard.",
    nobody: "Personne n'a parlé dans cet enregistrement.",
    noMinutes: "Pas de compte rendu",
    decisions: "Décisions",
    tasks: "Tâches",
    summary: "Résumé",
  },
} as const;

// The same provider has the same name in every kind of account.
const CALLED: Record<string, { name: string }> = { ...SEARCH, ...DECIDE, ...MODELS };
// Inside a French sentence "Abonnement Claude" would need an article: the plan goes by its short name.
const PLANS_FR: Record<string, string> = { claudecode: "Claude", codex: "ChatGPT" };
/** Asked for each time: a plan's name is a text, in the language of the message. */
const called = (id: string, lang: Language) => (lang === "fr" && PLANS_FR[id]) || withLanguage(lang, () => (NAMES as Record<string, string>)[id] ?? CALLED[id]?.name ?? id);

export const say = (l: string, id: keyof (typeof OTHER)["en"]) => OTHER[wordsIn(l)][id];

/** When a limit is over, with the day when it is not today. */
export function clock(lang: string, iso: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const o = { timeZone, hour: "2-digit", minute: "2-digit" } as const;
  return at.toLocaleString(localeOf(lang), at.getTime() - Date.now() < 20 * 3600_000 ? o : { ...o, day: "2-digit", month: "2-digit" });
}

const OWN: Record<Language, string> = { "pt-BR": "Seu servidor", en: "Your server", fr: "Votre serveur" };
const HERE: Record<Language, string> = { "pt-BR": "Este servidor", en: "This server", fr: "Ce serveur" };
// With a key that is not the person's, there is nothing for them to change or pay.
const THEIRS = new Set<Reason>(["key", "permission", "credit", "paidVoice", "model", "blocked"]);
export function whyWords(l: string, e: unknown, timeZone?: string): string {
  if (!(e instanceof VoiceError)) return say(l, "broken");
  if (e.included && THEIRS.has(e.reason)) return say(l, "down");
  const lang = wordsIn(l);
  const who = e.provider === "custom" ? OWN[lang] : e.provider === "local" ? HERE[lang] : called(e.provider, lang);
  return WHY[lang][e.reason](who, DOES[lang][e.part], e.reason === "limit" && timeZone ? clock(lang, e.detail, timeZone) : "");
}
