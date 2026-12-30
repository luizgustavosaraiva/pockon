import { tr, useI18n } from "@/lib/i18n";
// Cérebro: everything Pockon knows, does and did, to see, correct and erase (docs/brain.md). Each tab has its address.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Page } from "@/components/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import * as q from "@/lib/queries";
import { AgendaTab } from "./agenda";
import { MemoryTab } from "./memory";
import { NotesTab } from "./notes";
import { ScoreTab } from "./score";
import { ServicesTab } from "./services";
import { SettingsTab } from "./settings";
import { SkillsTab } from "./skills";
import { TalkTab } from "./talk";

const TABS = [
  { id: "conversa", get name() { return tr("brain.index.conversation"); }, Tab: TalkTab },
  { id: "memoria", get name() { return tr("brain.index.memory"); }, Tab: MemoryTab },
  { id: "habilidades", get name() { return tr("brain.index.skills"); }, Tab: SkillsTab },
  { id: "servicos", get name() { return tr("brain.index.services"); }, Tab: ServicesTab },
  { id: "agenda", get name() { return tr("brain.index.agenda"); }, Tab: AgendaTab },
  { id: "notas", get name() { return tr("brain.index.lists_and_notes"); }, Tab: NotesTab },
  { id: "placar", get name() { return tr("brain.index.score"); }, Tab: ScoreTab },
  { id: "ajustes", get name() { return tr("brain.index.settings"); }, Tab: SettingsTab },
];

export function BrainPage() {
  useI18n();
  const { tab } = useParams();
  const navigate = useNavigate();
  const { data: b } = useQuery(q.brain);
  const { data: ai } = useQuery(q.ai);
  const now = TABS.find((t) => t.id === tab)?.id ?? TABS[0]!.id;
  // On a phone the tabs are wider than the screen: the open one comes into sight.
  const open = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void open.current?.scrollIntoView({ block: "nearest", inline: "center" }); // a promise in new browsers: never the effect's answer
  }, [now]);
  const waiting: Record<string, number> = { memoria: (b?.waiting.offers ?? 0) + (b?.waiting.disputed ?? 0), agenda: b?.waiting.working ?? 0, conversa: b?.waiting.asking ?? 0, servicos: b?.waiting.lost ?? 0 };
  return (
    <Page title={tr("brain.index.brain")} text={tr("brain.index.one_pockon_across_all_your")}>
      {ai && !ai.think && (
        <p className="notch-sm mb-4 bg-raised px-4 py-3 text-sm">
          {tr("brain.index.choose_a_model_first")}{" "}
          <Link to="/ia" className="text-yellow underline-offset-4 hover:underline">
            {tr("brain.index.add_a_model_account")}
          </Link>
        </p>
      )}
      <Tabs value={now} onValueChange={(t) => void navigate(t === TABS[0]!.id ? "/cerebro" : `/cerebro/${t}`, { replace: true, preventScrollReset: true })}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} ref={t.id === now ? open : undefined} value={t.id} className="flex-none">
              {t.name}
              {!!waiting[t.id] && <span className="min-w-5 bg-yellow px-1 text-center text-xs font-bold text-lead">{waiting[t.id]}</span>}
            </TabsTrigger>
          ))}
        </TabsList>
        {TABS.map(({ id, Tab }) => (
          <TabsContent key={id} value={id} className="mt-4">
            <Tab />
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}
