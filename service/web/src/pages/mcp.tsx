import { tr, useI18n } from "@/lib/i18n";
// MCP: how each agent is connected, and what it can do then (docs/mcp.md).
import { Code } from "@/components/code";
import { Page } from "@/components/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const tools = () => [
  ["pockon_notify", tr("mcp.sends_a_notice_with_sound")],
  ["pockon_ask", tr("mcp.requests_approval_and_waits_for")],
  ["pockon_question", tr("mcp.asks_a_question_with_up")],
  ["pockon_ask_result", tr("mcp.keeps_waiting_for_approval_or")],
  ["pockon_cancel", tr("mcp.removes_an_item_from_the")],
  ["pockon_gadgets", tr("mcp.lists_the_gadgets_youve_granted")],
];

// Codex, Antigravity and OpenCode have questions of their own that only show at the computer: this tells them to use ours.
const askHere = () =>
  tr("mcp.when_you_need_my_decision");

type Use = { name: string; steps: string[]; code: string; rules?: string };

export function McpPage() {
  useI18n();
  const url = `${window.location.origin}/mcp`;
  const uses: Use[] = [
    {
      name: "Claude Code",
      steps: [tr("mcp.run_this_in_a_terminal")],
      code: `claude mcp add --scope user --transport http pockon ${url}\nclaude mcp login pockon`,
    },
    {
      name: "Claude",
      steps: [tr("mcp.on_the_website_or_in"), tr("mcp.paste_this_address_and_select")],
      code: url,
    },
    { name: "Codex", steps: [tr("mcp.run_this_in_a_terminal_2")], code: `codex mcp add pockon --url ${url}`, rules: "~/.codex/AGENTS.md" },
    {
      name: "Antigravity",
      steps: [tr("keys.run_this_in_a_terminal_2"), tr("mcp.then_type_mcp_in_antigravity")],
      code: `agy mcp add pockon ${url}`,
      rules: "~/.gemini/GEMINI.md",
    },
    {
      name: "OpenCode",
      steps: [tr("mcp.run_this_in_a_terminal")],
      code: `opencode mcp add pockon --global --url ${url}\nopencode mcp auth pockon`,
      rules: "~/.config/opencode/AGENTS.md",
    },
    {
      name: "Gemini CLI",
      steps: [tr("mcp.run_this_in_a_terminal_3")],
      code: `gemini mcp add --scope user --transport http pockon ${url}`,
    },
    { name: tr("mcp.other"), steps: [tr("mcp.use_this_address_in_any")], code: url },
  ];
  return (
    <Page title="MCP" text={tr("mcp.let_an_agent_contact_your")}>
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
                {tr("mcp.to_answer_terminal_questions_and")}
              </p>
            )}
            {u.rules && (
              <>
                <p className="text-sm">
                  {tr("mcp.to_receive_questions_on_your")} <code className="text-yellow">{u.rules}</code>{tr("text.colon")}
                </p>
                <Code>{askHere()}</Code>
              </>
            )}
            <p className="text-sm text-silver">{tr("mcp.to_test_it_ask_notify")}</p>
          </TabsContent>
        ))}
      </Tabs>

      <h2 className="mt-10 font-semibold">{tr("mcp.what_the_agent_can_do")}</h2>
      <ul className="mt-3 grid gap-2">
        {tools().map(([name, what]) => (
          <li key={name} className="notch-sm grid gap-x-6 gap-y-1 bg-card px-4 py-3 text-sm sm:grid-cols-[12rem_1fr]">
            <code className="text-yellow">{name}</code>
            <span>{what}</span>
          </li>
        ))}
      </ul>
    </Page>
  );
}
