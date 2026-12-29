// The API's calls, as the dashboard's API page shows them. A test (server/test/calls.test.ts) checks that every call the
// service answers is here, and nothing else.
export type Field = { name: string; type: string; needed?: boolean; what: string };
export type Call = {
  method: "GET" | "POST" | "DELETE";
  path: string;
  title: string;
  what: string;
  fields: Field[];
  sends?: object;
  answers: object;
};

const GADGET: Field = { name: "gadget", type: "texto", what: "Nome ou id de um gadget. Sem ele, vai para todos os que a chave alcança." };
const FROM: Field = { name: "from", type: "texto, até 24", what: "Quem manda, no lugar do nome da chave." };

export const CALLS: Call[] = [
  {
    method: "POST",
    path: "/notify",
    title: "Mandar um aviso",
    what: "O aviso abre no gadget na hora, com som, mesmo com a tela apagada.",
    fields: [
      { name: "title", type: "texto, até 60", needed: true, what: "O que aconteceu." },
      { name: "text", type: "texto, até 280", what: "O detalhe. No gadget ele rola." },
      { name: "urgent", type: "true ou false", what: "Toca três vezes." },
      GADGET,
      FROM,
    ],
    sends: { title: "Nota de entrada", text: "Chegou a NF 4812 no depósito." },
    answers: { id: "b1c2…", gadgets: [{ id: "a7f0…", name: "Mesa" }] },
  },
  {
    method: "POST",
    path: "/ask",
    title: "Pedir uma aprovação",
    what: "Mostra a pergunta com um ou dois botões e espera o toque. Só o status \"answered\" com a opção certa é uma aprovação.",
    fields: [
      { name: "title", type: "texto, até 60", needed: true, what: "A pergunta." },
      { name: "text", type: "texto, até 280", what: "Exatamente o que será feito." },
      { name: "options", type: "1 ou 2 textos, até 12", what: "Os botões, a recusa primeiro. Padrão: Negar e Aprovar." },
      { name: "timeoutSec", type: "número, 10 a 600", what: "Quanto tempo fica no gadget. Padrão: 120." },
      { name: "wait", type: "true ou false", what: "false responde na hora com \"pending\". Padrão: espera até 240 s." },
      GADGET,
      FROM,
    ],
    sends: { title: "Liberar o pedido 4812?", options: ["Recusar", "Liberar"], timeoutSec: 300 },
    answers: { id: "b1c2…", status: "answered", choice: "Liberar", index: 1, gadget: { id: "a7f0…", name: "Mesa" } },
  },
  {
    method: "POST",
    path: "/question",
    title: "Fazer uma pergunta",
    what: "Mostra uma pergunta com as respostas em lista. A pessoa toca em uma, marca várias ou responde falando. Não é uma aprovação. Precisa do firmware 0.3.26.",
    fields: [
      { name: "question", type: "texto, até 280", needed: true, what: "A pergunta." },
      { name: "options", type: "até 8 de {label, note}", what: "As respostas: label até 60, e note até 90, que explica embaixo." },
      { name: "many", type: "true ou false", what: "Permite marcar mais de uma." },
      { name: "say", type: "true ou false", what: "Permite responder falando. Padrão: true." },
      { name: "part", type: "texto, até 12", what: "Qual de várias perguntas é: \"2 de 3\"." },
      { name: "timeoutSec", type: "número, 10 a 600", what: "Quanto tempo fica no gadget. Padrão: 120." },
      { name: "wait", type: "true ou false", what: "false responde na hora com \"pending\". Padrão: espera até 240 s." },
      GADGET,
      FROM,
    ],
    sends: { question: "Qual banco de dados?", options: [{ label: "Postgres", note: "O que já existe" }, { label: "SQLite" }] },
    answers: { id: "b1c2…", status: "answered", picks: [0], choices: ["Postgres"], said: null, gadget: { id: "a7f0…", name: "Mesa" } },
  },
  {
    method: "GET",
    path: "/ask/:id",
    title: "Ver uma aprovação ou pergunta",
    what: "O resultado de uma aprovação ou pergunta: answered, timeout, cancelled ou pending.",
    fields: [{ name: "wait", type: "segundos, até 240", what: "No endereço (?wait=60): espera a resposta por esse tempo." }],
    answers: { id: "b1c2…", status: "pending" },
  },
  {
    method: "DELETE",
    path: "/ask/:id",
    title: "Cancelar uma aprovação",
    what: "A pergunta sai dos gadgets.",
    fields: [],
    answers: { id: "b1c2…", cancelled: true },
  },
  {
    method: "GET",
    path: "/gadgets",
    title: "Listar os gadgets",
    what: "Os gadgets que a chave alcança, se cada um está online e o idioma dele.",
    fields: [],
    answers: { gadgets: [{ id: "a7f0…", name: "Mesa", online: true, language: "pt-BR" }] },
  },
];

export const ERRORS: [number, string][] = [
  [400, "Um campo está errado; a frase diz qual."],
  [401, "Chave ausente ou errada."],
  [403, "Essa chave não pode fazer isso."],
  [404, "O gadget ou a aprovação não existe para essa chave."],
  [409, "A conta não tem nenhum gadget."],
  [429, "Mais de 20 mensagens em um minuto, ou mais de 5 aprovações esperando."],
];

export function curl(c: Call, base: string, key = "$POCKON_KEY") {
  const url = `${base}/api/v1${c.path.replace(":id", "ID")}`;
  const head = [`curl${c.method === "GET" ? "" : ` -X ${c.method}`} ${url}`, `-H "Authorization: Bearer ${key}"`];
  if (c.sends) head.push(`-H "Content-Type: application/json"`, `-d '${JSON.stringify(c.sends)}'`);
  return head.join(" \\\n  ");
}
