import { tr, useI18n } from "@/lib/i18n";
// The two sides of the Plugins screen: the store, and what the person has. Each has its own address.
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { Page } from "@/components/page";
import type { State } from "@/components/plugins";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TAB =
  "flex-none px-0.5 pb-2 text-base group-data-[orientation=horizontal]/tabs:after:bottom-0 group-data-[orientation=horizontal]/tabs:after:h-[3px] after:bg-yellow";

export function PluginsFrame({ on, state, action, children }: { on: "loja" | "instalados"; state: State; action?: ReactNode; children: ReactNode }) {
  useI18n();
  const go = useNavigate();
  const updates = state.gadgets.reduce((n, g) => n + (g.plugins?.list.filter((p) => p.update).length ?? 0), 0);
  return (
    <Page title={tr("plugins.frame.plugins")} action={action}>
      <Tabs value={on} onValueChange={(to) => void go(to === "loja" ? "/plugins" : "/plugins/instalados")}>
        <TabsList variant="line" className="h-11 w-full gap-6 border-b border-raised p-0">
          <TabsTrigger value="loja" className={TAB}>
            {tr("plugins.frame.store")}
          </TabsTrigger>
          <TabsTrigger value="instalados" className={TAB}>
            {tr("plugins.frame.installed")}
            {updates > 0 && (
              <Badge className="notch-sm rounded-none">
                {updates}
                <span className="sr-only">{updates === 1 ? tr("plugins.frame.update") : tr("plugins.frame.updates")}</span>
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="mt-6">{children}</div>
    </Page>
  );
}
