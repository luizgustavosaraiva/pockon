// MCP: how each agent is connected, and what it can do then (docs/mcp.md).
import { Code } from "@/components/code";
import { Page } from "@/components/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TOOLS = [
  ["pockon_notify", "Manda um aviso, com som."],
  ["pockon_ask", "Pede uma aprovação e espera o seu toque."],
  ["pockon_question", "Faz uma pergunta com até 8 respostas em lista. Você toca em uma, marca várias ou responde falando."],
  ["pockon_ask_result", "Continua esperando uma aprovação ou uma resposta."],
  ["pockon_cancel", "Tira do gadget o que não precisa mais."],
  ["pockon_gadgets", "Lista os gadgets que você liberou para ele."],
];

// Codex, Antigravity and OpenCode have questions of their own that only show at the computer: this tells them to use ours.
const ASK_HERE =
  "Quando precisar de uma decisão ou resposta minha, use a ferramenta pockon_question do servidor pockon, com as opções em lista. Se voltar pending, continue esperando com pockon_ask_result. Se ninguém responder, pergunte aqui.";

type Use = { name: string; steps: string[]; code: string; rules?: string };

export function McpPage() {
  const url = `${window.location.origin}/mcp`;
  const uses: Use[] = [
    {
      name: "Claude Code",
      steps: ["Rode no terminal. O navegador abre para você permitir."],
      code: `claude mcp add --scope user --transport http pockon ${url}\nclaude mcp login pockon`,
    },
    {
      name: "Claude",
      steps: ["No site ou no aplicativo, abra Configurações › Conectores › Adicionar conector personalizado.", "Cole este endereço e toque em Conectar."],
      code: url,
    },
    { name: "Codex", steps: ["Rode no terminal. O navegador abre sozinho."], code: `codex mcp add pockon --url ${url}`, rules: "~/.codex/AGENTS.md" },
    {
      name: "Antigravity",
      steps: ["Rode no terminal.", "Depois, dentro do Antigravity, digite /mcp, escolha pockon e toque em Authenticate."],
      code: `agy mcp add pockon ${url}`,
      rules: "~/.gemini/GEMINI.md",
    },
    {
      name: "OpenCode",
      steps: ["Rode no terminal. O navegador abre para você permitir."],
      code: `opencode mcp add pockon --global --url ${url}\nopencode mcp auth pockon`,
      rules: "~/.config/opencode/AGENTS.md",
    },
    {
      name: "Gemini CLI",
      steps: ["Rode no terminal. Depois, dentro do Gemini, digite /mcp auth pockon."],
      code: `gemini mcp add --scope user --transport http pockon ${url}`,
    },
    { name: "Outro", steps: ["Em qualquer agente com MCP por HTTP e login pelo navegador (OAuth), use este endereço."], code: url },
  ];
  return (
    <Page title="MCP" text="O jeito de um agente falar com os seus gadgets. Você permite pelo navegador e escolhe quais gadgets ele alcança.">
      <Tabs defaultValue={uses[0]!.name}>
        <TabsList>
          {uses.map((u) => (
            <TabsTrigger key={u.name} value={u.name} className="flex-none">
              {u.name}
            </TabsTrigger>
          ))}
        </TabsList>
        {uses.map((u) => (
          <TabsContent key={u.name} value={u.name} className="notch mt-2 grid grid-cols-[minmax(0,1fr)] gap-4 bg-card p-5">
            <ol className="grid gap-1 text-sm">
              {u.steps.map((s, i) => (
                <li key={s}>
                  {u.steps.length > 1 && <b className="mr-2 text-yellow">{i + 1}.</b>}
                  {s}
                </li>
              ))}
            </ol>
            <Code>{u.code}</Code>
            {u.name === "Claude Code" && (
              <p className="text-sm text-silver">
                Para responder pelo gadget as perguntas e permissões que ele mostra no terminal, crie uma chave em API e use “Permissões do Claude Code”.
              </p>
            )}
            {u.rules && (
              <>
                <p className="text-sm">
                  Para ele perguntar no gadget, junte isto ao arquivo <code className="text-yellow">{u.rules}</code>:
                </p>
                <Code>{ASK_HERE}</Code>
              </>
            )}
            <p className="text-sm text-silver">Para testar, peça a ele: “me avise no Pockon quando terminar”.</p>
          </TabsContent>
        ))}
      </Tabs>

      <h2 className="mt-10 font-semibold">O que o agente passa a poder fazer</h2>
      <ul className="mt-3 grid gap-2">
        {TOOLS.map(([name, what]) => (
          <li key={name} className="notch-sm grid gap-x-6 gap-y-1 bg-card px-4 py-3 text-sm sm:grid-cols-[12rem_1fr]">
            <code className="text-yellow">{name}</code>
            <span>{what}</span>
          </li>
        ))}
      </ul>
    </Page>
  );
}
