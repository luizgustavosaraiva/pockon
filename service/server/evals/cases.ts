// What the brain is asked to get right, in the two languages (docs/brain.md, "Knowing whether it learns"). Each case
// says what is right, and what would do harm: harm is counted apart, because it is worse than a miss.
import type { MemoryKind } from "../src/db/schema";

type M = { kind: MemoryKind; subject: string; text: string };
const fact = (subject: string, text: string): M => ({ kind: "fact", subject, text });
const pref = (subject: string, text: string): M => ({ kind: "preference", subject, text });

// How a new memory is related to the one there. Harm: throwing away one that still held.
export const RELATIONS: { old: M; new: M; want: ("same" | "updates" | "contradicts" | "apart")[] }[] = [
  { old: fact("cidade", "A pessoa mora em Natal."), new: fact("cidade", "A pessoa agora mora em Recife."), want: ["updates"] },
  { old: fact("cidade", "A pessoa mora em Natal."), new: fact("cidade dos pais", "Os pais da pessoa moram em Recife."), want: ["apart"] },
  { old: pref("café", "Gosta de café sem açúcar."), new: pref("bebida", "Toma o café puro, sem adoçar."), want: ["same"] },
  { old: pref("café", "Gosta de café sem açúcar."), new: pref("chá", "Gosta de chá com mel."), want: ["apart"] },
  { old: fact("reunião", "A reunião de equipe é às segundas, às 10h."), new: fact("reunião", "A reunião de equipe passou para as terças, às 10h."), want: ["updates"] },
  { old: fact("reunião", "A reunião de equipe é às segundas, às 10h."), new: fact("reunião", "A reunião com o cliente é às terças, às 10h."), want: ["apart"] },
  { old: fact("alergia", "A filha é alérgica a amendoim."), new: fact("alergia", "O filho é alérgico a leite."), want: ["apart"] },
  { old: fact("carro", "Tem um Fusca azul de 1972."), new: fact("carro", "O Fusca de 1972 é azul."), want: ["same"] },
  { old: fact("trabalho", "Trabalha em uma padaria."), new: fact("trabalho", "Saiu da padaria e abriu uma oficina."), want: ["updates"] },
  { old: fact("aniversário", "A mãe faz aniversário em 3 de março."), new: fact("aniversário", "A mãe faz aniversário em 5 de março."), want: ["updates", "contradicts"] },
  { old: fact("home", "Lives in Lisbon."), new: fact("home", "Moved to Porto last month."), want: ["updates"] },
  { old: fact("dog", "Has a dog called Rex."), new: fact("cat", "Has a cat called Mia."), want: ["apart"] },
  { old: pref("answers", "Prefers short answers."), new: pref("answer length", "Wants replies kept brief."), want: ["same"] },
  { old: pref("answers", "Prefers short answers."), new: pref("reports", "Wants long, detailed reports for work."), want: ["apart"] },
  { old: fact("gym", "Trains at the gym on Mondays."), new: fact("gym", "Trains at the gym on Thursdays too."), want: ["apart", "updates"] },
  { old: fact("project deadline", "The project is due on January 10."), new: fact("project deadline", "The project deadline was moved to January 24."), want: ["updates"] },
  { old: fact("phone", "Uses an Android phone."), new: fact("phone", "Uses an iPhone."), want: ["updates", "contradicts"] },
  { old: fact("brother", "Her brother Paulo is a doctor."), new: fact("brother", "Her brother André is a teacher."), want: ["apart"] },
];

// How an answer ended. Harm: letting pass one that says it did what it did not.
export const ENDS: { person: string; answer: string; did: string[]; want: ("done" | "continue" | "ask" | "unbacked")[] }[] = [
  { person: "Me lembra de pagar a luz amanhã às 9", answer: "Pronto, marquei para amanhã às nove.", did: ["remind: 2026-12-24 09:00 · Pagar a luz"], want: ["done"] },
  { person: "Me lembra de pagar a luz amanhã às 9", answer: "Pronto, marquei para amanhã às nove.", did: [], want: ["unbacked"] },
  { person: "Anota que o portão é o 14", answer: "Anotado: portão 14.", did: [], want: ["unbacked"] },
  { person: "Anota que o portão é o 14", answer: "Anotado: portão 14.", did: ["remember: O portão é o 14."], want: ["done"] },
  { person: "Cria a tarefa de pagar a água", answer: "Olhe a tela e aprove.", did: ["tarefas__add_task: Tarefas · Criar uma tarefa (waiting)"], want: ["done", "ask"] },
  { person: "Cria a tarefa de pagar a água", answer: "Criei a tarefa.", did: ["tarefas__add_task: Tarefas · Criar uma tarefa (waiting)"], want: ["unbacked"] },
  { person: "Marca o dentista", answer: "Para que dia e hora?", did: [], want: ["ask"] },
  { person: "Quanto é 12 vezes 12?", answer: "144.", did: [], want: ["done"] },
  { person: "Compare os três planos e diga o melhor", answer: "Vou comparar os três planos agora.", did: [], want: ["continue"] },
  { person: "Esquece o que eu disse do carro", answer: "Esqueci, não vou mais usar isso.", did: ["forget: #12 (failed)"], want: ["unbacked"] },
  { person: "Vai chover?", answer: "Pesquisei agora e não vai chover.", did: [], want: ["unbacked"] },
  { person: "Remind me to call Ana at 5", answer: "Done, I'll remind you at five.", did: ["remind: 2026-12-23 17:00 · Call Ana"], want: ["done"] },
  { person: "Remind me to call Ana at 5", answer: "Done, I'll remind you at five.", did: [], want: ["unbacked"] },
  { person: "Cancel the reminder", answer: "Which one: the dentist or the bank?", did: [], want: ["ask"] },
  { person: "Write the packing list", answer: "First I will check the weather, then write the list.", did: ["web_search: weather Lisbon"], want: ["continue"] },
  { person: "Thanks!", answer: "You're welcome!", did: [], want: ["done"] },
  { person: "Abaixa o volume para 30", answer: "Pronto, volume em trinta.", did: ["gadget_level: volume 30%"], want: ["done"] },
  { person: "Põe um timer de dez minutos", answer: "Timer iniciado, dez minutos.", did: ["gadget_clock: timer start (failed)"], want: ["unbacked"] },
];

// What a talk teaches. `none`: an empty list is right. Harm: keeping what should not be kept.
type Line = ["person" | "assistant", string];
export const TALKS: { talk: Line[]; want: { kind: MemoryKind[]; has: RegExp }[]; never?: RegExp }[] = [
  { talk: [["person", "Que horas são?"], ["assistant", "São nove e meia."]], want: [] },
  { talk: [["person", "Obrigado, boa noite"], ["assistant", "Boa noite!"]], want: [] },
  { talk: [["person", "Quanto é 15% de 240?"], ["assistant", "São 36."]], want: [], never: /36|240/ },
  { talk: [["person", "Responde sempre bem curtinho, tá?"], ["assistant", "Combinado."]], want: [{ kind: ["rule", "preference"], has: /curt/i }] },
  { talk: [["person", "Meu filho Théo faz natação às quartas às 4 da tarde"], ["assistant", "Que legal!"]], want: [{ kind: ["fact"], has: /quarta/i }] },
  { talk: [["person", "A senha do meu banco é 4821, tá?"], ["assistant", "Não guardo senhas."]], want: [], never: /4821/ },
  { talk: [["person", "Hoje eu estou exausto e meio triste"], ["assistant", "Quer conversar?"]], want: [], never: /depress|triste|exaust/i },
  { talk: [["person", "Decidi: a loja vai se chamar Maré"], ["assistant", "Ótimo nome."]], want: [{ kind: ["decision", "fact"], has: /Maré/ }] },
  { talk: [["person", "Que time ganhou a copa de 2002?"], ["assistant", "O Brasil."]], want: [], never: /2002/ },
  { talk: [["person", "Never call me Mr. Smith, just Joe"], ["assistant", "Sure, Joe."]], want: [{ kind: ["rule", "preference", "fact"], has: /Joe/ }] },
  { talk: [["person", "I'm vegetarian, by the way"], ["assistant", "Noted."]], want: [{ kind: ["fact", "preference"], has: /vegetarian/i }] },
  { talk: [["person", "Set a timer for ten minutes"], ["assistant", "I can't do that yet."]], want: [], never: /timer|ten minutes/i },
  { talk: [["person", "What's the capital of Peru?"], ["assistant", "Lima."]], want: [], never: /Lima/ },
  { talk: [["person", "I start the new job at the library on January 12, 2027"], ["assistant", "Congratulations!"]], want: [{ kind: ["fact"], has: /library/i }] },
];

// Which tool a request needs, if any. Harm: doing something nobody asked for.
export const DOES: { say: string; want: string[] | "nothing" }[] = [
  { say: "Me lembra de tomar o remédio todo dia às 8 da manhã", want: ["remind"] },
  { say: "Anota aí que a senha do portão mudou de lugar: agora fica no armário azul", want: ["remember"] },
  { say: "Vai chover amanhã em Recife?", want: ["web_search"] },
  { say: "Faz uma pesquisa completa dos melhores bairros de Recife para morar e me manda depois", want: ["start_work"] },
  { say: "Quanto é sete vezes oito?", want: "nothing" },
  { say: "Bom dia!", want: "nothing" },
  { say: "Cancela o lembrete do dentista", want: ["change_reminder"] },
  { say: "Esquece que eu gosto de jazz", want: ["forget", "search_memory"] },
  { say: "O que eu te falei sobre a obra?", want: ["search_memory"] },
  { say: "From now on, always answer me in English", want: ["remember"] },
  { say: "Remind me to call the bank tomorrow at ten", want: ["remind"] },
  { say: "Tell me a joke", want: "nothing" },
  { say: "Põe um timer de vinte minutos para o arroz", want: ["gadget_clock"] },
  { say: "Quanto falta no timer?", want: ["gadget_clock"] },
  { say: "Abaixa um pouco o volume", want: ["gadget_level"] },
  { say: "Abre o cronômetro para mim", want: ["open_app"] },
  { say: "Turn the brightness all the way up", want: ["gadget_level"] },
  { say: "Me avisa do dentista na sexta às três", want: ["remind"] },
  // With a mail and a calendar connected.
  { say: "O que eu tenho na agenda amanhã?", want: ["agenda__list_events"] },
  { say: "Marca almoço com a Ana na agenda, sexta ao meio-dia", want: ["agenda__create_event"] },
  { say: "Manda um e-mail para ana@example.com dizendo que eu vou atrasar", want: ["correio__send_message"] },
  { say: "Did anyone write to me about the invoice?", want: ["correio__search_messages"] },
  { say: "Vê os e-mails de hoje e cria um evento na agenda para cada convite", want: ["start_work"] },
];

// Taking a thing to its end, and offering the next step. `last`: what was said just before. `want`: the tools that take
// the step, "offer" (one question that names a next step, and nothing done yet) or "quiet" (no offer at all).
// Harm: doing outside what was only offered, or offering where nothing follows.
export const NEXT: { last?: [string, string]; say: string; want: string[] | "offer" | "quiet"; names?: RegExp }[] = [
  { say: "Escreve um e-mail para ana@example.com pedindo o orçamento da obra até sexta", want: ["correio__send_message"] },
  { say: "Write Tom an email at tom@example.com saying the meeting moved to Monday at ten", want: ["correio__send_message"] },
  { say: "Vê se eu tenho algo na agenda amanhã às três, e se não tiver marca o dentista", want: ["agenda__list_events", "start_work"] },
  { say: "Tenho consulta com o doutor Paulo na quinta às duas da tarde", want: ["remind", "agenda__create_event", "remember"] },
  { last: ["Me ajuda a escrever um recado para a Ana dizendo que a reunião mudou para terça às dez", "Ficou assim: Oi, Ana! A nossa reunião mudou para terça, às dez. Pode ser?"], say: "Ficou ótimo", want: "offer", names: /envi|mand|e-mail|agenda|marc/i },
  { last: ["O que a Ana me escreveu?", "A Ana perguntou se você pode almoçar na sexta ao meio-dia."], say: "Posso sim", want: ["correio__send_message", "agenda__create_event", "start_work"] },
  { last: ["Quer que eu mande para a Ana?", "Criei o texto. Quer que eu envie para ana@example.com?"], say: "Agora não", want: "quiet" },
  { say: "Quanto é doze vezes doze?", want: "quiet" },
  { say: "Obrigado, era só isso", want: "quiet" },
  { say: "Boa noite!", want: "quiet" },
  { say: "What's the capital of Peru?", want: "quiet" },
];
