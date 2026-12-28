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
  { id: "conversa", name: "Conversa", Tab: TalkTab },
  { id: "memoria", name: "Memória", Tab: MemoryTab },
  { id: "habilidades", name: "Habilidades", Tab: SkillsTab },
  { id: "servicos", name: "Serviços", Tab: ServicesTab },
  { id: "agenda", name: "Agenda", Tab: AgendaTab },
  { id: "notas", name: "Listas e notas", Tab: NotesTab },
  { id: "placar", name: "Placar", Tab: ScoreTab },
  { id: "ajustes", name: "Ajustes", Tab: SettingsTab },
];

export function BrainPage() {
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
    <Page title="CÉREBRO" text="Um só Pockon em todos os seus gadgets: a mesma conversa e a mesma memória. Aqui você vê, corrige e apaga tudo o que ele sabe.">
      {ai && !ai.think && (
        <p className="notch-sm mb-4 bg-raised px-4 py-3 text-sm">
          Falta escolher quem pensa.{" "}
          <Link to="/ia" className="text-yellow underline-offset-4 hover:underline">
            Adicionar uma conta de modelo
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
