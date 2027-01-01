import { tr, useI18n } from "@/lib/i18n";
// The store: every plugin that Pockon offers, by what it is for. Its pictures and words come from inside its package.
import { useQuery } from "@tanstack/react-query";
import { Check, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { PixelArt } from "@/components/pixel";
import { InstallDialog, type Gadget, type Package, standsOn } from "@/components/plugins";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as q from "@/lib/queries";
import { PluginsFrame } from "./frame";

/** The categories of the packages (server/src/plugins/shop.ts), one by one. */
export const CATEGORY: Record<string, string> = {
  get agents() { return tr("shell.agents"); },
  get games() { return tr("plugins.store.games"); },
  get tools() { return tr("plugins.store.tools"); },
  get home() { return tr("plugins.store.home"); },
  get media() { return tr("plugins.store.music_and_video"); },
  get health() { return tr("plugins.store.health"); },
  get other() { return tr("plugins.store.other"); },
};
export const categoryOf = (p: Package) => CATEGORY[p.shop?.category ?? "other"] ?? CATEGORY.other!;
const SHELVES: { name: string; has: string[] }[] = [
  { get name() { return tr("plugins.store.for_your_agents"); }, has: ["agents"] },
  { get name() { return tr("plugins.store.games_and_tools"); }, has: ["games", "tools"] },
  { get name() { return tr("plugins.store.home_music_and_health"); }, has: ["home", "media", "health"] },
  { get name() { return tr("plugins.store.other"); }, has: ["other"] },
];

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const about = (p: Package) => plain([p.name, p.plugin, p.author, categoryOf(p), p.shop?.tagline, p.shop?.about].join(" "));
const everywhere = (p: Package, gadgets: Gadget[]) => {
  const able = gadgets.filter((g) => g.plugins);
  return able.length > 0 && able.every((g) => standsOn(g, p).to === "none");
};

export function StorePage() {
  useI18n();
  const { data: state } = useQuery(q.plugins);
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState<Package | null>(null);
  if (!state) return null;
  const all = state.packages.filter((p) => !p.mine);
  const sought = plain(words.trim());
  const found = sought ? all.filter((p) => about(p).includes(sought)) : all;
  const bright = all.filter((p) => p.shop?.hero);
  const first = bright.find((p) => !everywhere(p, state.gadgets)) ?? bright[0];
  const card = (p: Package) => <StoreCard key={p.id} pkg={p} gadgets={state.gadgets} onPick={() => setPicked(p)} />;
  return (
    <PluginsFrame
      on="loja"
      state={state}
      action={
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-dim" aria-hidden />
          <Input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={tr("plugins.store.search_plugins")} aria-label={tr("plugins.store.search_plugins")} className="bg-card pl-9" />
        </div>
      }
    >
      {sought ? (
        found.length ? (
          <ul className={GRID}>{found.map(card)}</ul>
        ) : (
          <p className="text-sm text-silver">{tr("plugins.store.no_plugins_matching", { value: words.trim() })}</p>
        )
      ) : (
        <>
          {first && <Highlight pkg={first} />}
          {SHELVES.map(({ name, has }) => {
            const here = all.filter((p) => has.includes(p.shop?.category ?? "other"));
            return (
              here.length > 0 && (
                <section key={name} aria-label={name} className="mt-8 first:mt-0">
                  <h2 className="text-lg font-semibold">{name}</h2>
                  <ul className={`mt-3.5 ${GRID}`}>{here.map(card)}</ul>
                </section>
              )
            );
          })}
        </>
      )}
      <InstallDialog pkg={picked} gadgets={state.gadgets} onClose={() => setPicked(null)} />
    </PluginsFrame>
  );
}

const GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";

function Highlight({ pkg }: { pkg: Package }) {
  useI18n();
  return (
    <section aria-label={tr("plugins.store.featured")} className="notch relative overflow-hidden bg-black md:h-[310px]">
      <div className="relative z-10 flex flex-col items-start justify-center px-5 pt-6 md:h-full md:w-[410px] md:px-10 md:pt-0">
        <p className="text-sm font-semibold text-yellow">{tr("plugins.store.featured_2")}</p>
        <h2 className="mt-3 text-2xl leading-tight font-bold md:text-[32px]">{pkg.shop!.headline}</h2>
        <p className="mt-2 text-silver">{pkg.shop!.pitch}</p>
        <Button asChild className="mt-5">
          <Link to={`/plugins/${pkg.plugin}`}>{tr("plugins.store.view_plugin")}</Link>
        </Button>
      </div>
      <img src={pkg.shop!.hero!} alt="" width={960} height={640} className="mt-4 h-auto w-full md:absolute md:top-0 md:right-0 md:mt-0 md:h-full md:w-auto" />
    </section>
  );
}

function StoreCard({ pkg, gadgets, onPick }: { pkg: Package; gadgets: Gadget[]; onPick: () => void }) {
  useI18n();
  return (
    <li className="notch relative flex flex-col bg-card has-[a:hover]:bg-raised/60">
      {pkg.shop?.banner ? (
        <img src={pkg.shop.banner} alt="" width={1200} height={500} loading="lazy" className="aspect-[12/5] h-auto w-full bg-black object-cover" />
      ) : (
        <div className="grid aspect-[12/5] w-full place-items-center bg-black">
          <PixelArt art={pkg.icon} dot={5} />
        </div>
      )}
      <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
        <div className="flex items-center gap-3">
          <PixelArt art={pkg.icon} dot={3} className="shrink-0" />
          <div className="min-w-0">
            <h3 className="font-semibold">
              {/* The whole card opens the plugin; its button is over it. */}
              <Link to={`/plugins/${pkg.plugin}`} className="after:absolute after:inset-0">
                {pkg.name}
              </Link>
            </h3>
            <p className="text-sm text-silver">{pkg.shop?.tagline ?? tr("plugins.store.by", { value: pkg.author })}</p>
          </div>
        </div>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span className="text-sm text-silver">{categoryOf(pkg)}</span>
          <StoreAction pkg={pkg} gadgets={gadgets} onPick={onPick} />
        </div>
      </div>
    </li>
  );
}

/** The one thing left to do with it: nothing when every gadget has this version. */
export function StoreAction({ pkg, gadgets, onPick, big }: { pkg: Package; gadgets: Gadget[]; onPick: () => void; big?: boolean }) {
  useI18n();
  if (everywhere(pkg, gadgets))
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-sm text-silver">
        <Check className="size-4 text-yellow" aria-hidden /> {tr("plugins.store.installed")}
      </span>
    );
  const able = gadgets.filter((g) => g.plugins).map((g) => standsOn(g, pkg).to);
  const left = able.filter((to) => to !== "none" && to !== "wait");
  const waits = able.includes("wait") && !left.length;
  return (
    <Button size={big ? "default" : "sm"} className="relative z-10 shrink-0" disabled={waits} onClick={onPick}>
      {waits ? tr("plugins.store.installing") : left.includes("update") ? tr("plugins.update") : big ? tr("plugins.store.install_on_gadget") : tr("plugins.install")}
    </Button>
  );
}
