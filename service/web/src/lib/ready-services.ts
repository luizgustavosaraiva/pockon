// The services that connect with one button, in Cérebro › Serviços. This is only a list, as a phone book is: each one is an
// ordinary MCP server on the internet, and the service talks to all of them in the same way (docs/brain.md, "Services").
// One enters only after `Pockon` reached its login page without a client registered by hand, at the address its owner
// publishes. The logos are Simple Icons' (CC0), or, for who has none there, the one of the service's own site.
import logos from "@/design/service-logos.json";

export type Ready = { id: string; name: string; about: string; url: string; asks: [string, string, string] };

export const READY: { group: string; services: Ready[] }[] = [
  {
    group: "Trabalho",
    services: [
      { id: "notion", name: "Notion", about: "Páginas, tarefas e bancos de dados", url: "https://mcp.notion.com/mcp", asks: ["O que eu anotei sobre a viagem no Notion?", "Cria uma página com as ideias de hoje", "Quais tarefas do projeto estão atrasadas?"] },
      { id: "linear", name: "Linear", about: "Tarefas e projetos de software", url: "https://mcp.linear.app/mcp", asks: ["O que eu tenho para hoje no Linear?", "Cria uma tarefa: revisar o contrato", "O que mudou no projeto desde ontem?"] },
      { id: "todoist", name: "Todoist", about: "Sua lista de tarefas", url: "https://ai.todoist.net/mcp", asks: ["O que falta fazer hoje?", "Me lembra no Todoist de pagar o aluguel dia 5", "Marca a tarefa do mercado como feita"] },
      { id: "clickup", name: "ClickUp", about: "Tarefas e documentos da equipe", url: "https://mcp.clickup.com/mcp", asks: ["Quais tarefas estão comigo no ClickUp?", "Cria uma tarefa para o time de vendas", "O que está atrasado nesta semana?"] },
      { id: "jira", name: "Jira e Confluence", about: "Chamados e páginas da Atlassian", url: "https://mcp.atlassian.com/v2/mcp", asks: ["Quais chamados estão comigo?", "Resume a página do último lançamento", "Abre um chamado: erro no pagamento"] },
      { id: "monday", name: "Monday", about: "Quadros e processos", url: "https://mcp.monday.com/mcp", asks: ["Como está o quadro de vendas?", "O que vence nesta semana?", "Muda o item do cliente novo para feito"] },
      { id: "airtable", name: "Airtable", about: "Tabelas e bases de dados", url: "https://mcp.airtable.com/mcp", asks: ["Quantos clientes entraram neste mês?", "Procura o contato da gráfica", "Adiciona uma linha na tabela de ideias"] },
    ],
  },
  {
    group: "Reuniões",
    services: [
      { id: "calendly", name: "Calendly", about: "Marcar e ver horários", url: "https://mcp.calendly.com/", asks: ["Quem marcou comigo amanhã?", "Qual é o meu próximo horário livre?", "Quantas reuniões eu tenho na semana?"] },
      { id: "granola", name: "Granola", about: "Notas das suas reuniões", url: "https://mcp.granola.ai/mcp", asks: ["O que ficou decidido na última reunião?", "O que eu prometi fazer nesta semana?", "Quando falamos de preço com o cliente?"] },
    ],
  },
  {
    group: "E-mail, Google e Slack",
    services: [
      { id: "zapier", name: "Zapier", about: "Gmail, Agenda, Drive, Slack e muitos outros", url: "https://mcp.zapier.com/api/v1/connect", asks: ["Tem algum e-mail importante hoje?", "O que eu tenho na agenda amanhã?", "Avisa no Slack que eu chego às dez"] },
      { id: "composio", name: "Composio", about: "Gmail, Agenda, Drive, Slack e outros", url: "https://connect.composio.dev/mcp", asks: ["Resume os e-mails de hoje", "Marca um almoço na sexta ao meio-dia", "Procura a proposta no Drive"] },
      { id: "resend", name: "Resend", about: "Mandar e-mails", url: "https://mcp.resend.com/mcp", asks: ["Manda este relatório para o meu e-mail", "O último e-mail foi entregue?", "Quais domínios eu tenho no Resend?"] },
    ],
  },
  {
    group: "Seu negócio",
    services: [
      { id: "mercadopago", name: "Mercado Pago", about: "Pagamentos e integrações", url: "https://mcp.mercadopago.com/mcp", asks: ["Quais aplicações eu tenho no Mercado Pago?", "Como eu crio um link de pagamento?", "Minha integração está pronta para vender?"] },
      { id: "stripe", name: "Stripe", about: "Pagamentos e assinaturas", url: "https://mcp.stripe.com/", asks: ["Qual é o meu saldo no Stripe?", "Quem assinou nesta semana?", "Alguma cobrança falhou hoje?"] },
    ],
  },
  {
    group: "Sites e sistemas",
    services: [
      { id: "cloudflare", name: "Cloudflare", about: "Domínios e sites", url: "https://mcp.cloudflare.com/mcp", asks: ["Quais domínios eu tenho?", "Algum domínio está com problema?", "Mostra o DNS do meu site"] },
      { id: "vercel", name: "Vercel", about: "Sites e publicações", url: "https://mcp.vercel.com/", asks: ["A última publicação deu certo?", "Quais projetos eu tenho?", "Por que a publicação falhou?"] },
      { id: "sentry", name: "Sentry", about: "Erros dos seus sistemas", url: "https://mcp.sentry.dev/mcp", asks: ["Apareceu algum erro novo hoje?", "Qual erro afeta mais pessoas?", "Me explica o último erro"] },
      { id: "supabase", name: "Supabase", about: "Bancos de dados e projetos", url: "https://mcp.supabase.com/mcp", asks: ["Quais projetos eu tenho?", "Quantos usuários entraram hoje?", "O banco está com algum aviso?"] },
    ],
  },
];

const bare = (url: string) => url.replace(/\/$/, "");
const ALL = READY.flatMap((g) => g.services);
/** The one of the list at this address, if any: a connected service then shows with its logo. */
export const readyAt = (url: string) => ALL.find((r) => bare(r.url) === bare(url));
export type Logo = { box: string; d: string };
export const logoOf = (id?: string): Logo | undefined => (id ? (logos as Record<string, Logo>)[id] : undefined);
