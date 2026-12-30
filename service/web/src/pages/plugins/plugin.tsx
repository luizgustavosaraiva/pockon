import { tr, useI18n } from "@/lib/i18n";
// A plugin's page in the store: what it is, how it looks on the gadget, and what it asks for before it is installed.
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Settings } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { PixelArt } from "@/components/pixel";
import { InstallDialog, Steps, size } from "@/components/plugins";
import { Button } from "@/components/ui/button";
import * as q from "@/lib/queries";
import { categoryOf, StoreAction } from "./store";

export function PluginPage() {
  useI18n();
  const { plugin } = useParams();
  const { data: state } = useQuery(q.plugins);
  const [installing, setInstalling] = useState(false);
  if (!state) return null;
  const known = state.packages.filter((p) => p.plugin === plugin);
  const p = known.find((x) => !x.mine) ?? known[0];
  if (!p) return <Navigate to="/plugins" replace />;
  const { shop } = p;
  const facts = [
    [tr("plugins.version"), p.version],
    [tr("plugins.plugin.size"), size(p.size)],
    [tr("plugins.plugin.works_on"), tr("plugins.plugin.square_and_round")], // one package draws itself on every screen (docs/plugins.md)
    [tr("plugins.plugin.signature"), p.signed ? tr("plugins.reviewed_by_pockon") : tr("plugins.plugin.unreviewed")],
  ];
  const has = state.gadgets.some((g) => g.plugins?.list.some((x) => x.id === p.plugin));
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Link to={p.mine ? "/plugins/instalados" : "/plugins"} className="-ml-1 inline-flex min-h-8 items-center gap-1 text-sm text-silver hover:text-paper">
        <ChevronLeft className="size-4" aria-hidden /> {p.mine ? tr("plugins.frame.installed") : tr("plugins.frame.store")}
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-4">
        <PixelArt art={p.icon} dot={5} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold break-words">{p.name}</h1>
          <p className="text-sm text-silver">
            {tr("plugins.plugin.by")} {p.author} · {categoryOf(p)}
          </p>
          {p.source && <p className="text-xs break-words text-silver">github.com/{p.source}</p>}
        </div>
        <div className="flex items-center gap-3">
          {has && p.connect && (
            <Button variant="secondary" asChild>
              <Link to={`/plugins/${p.plugin}/ajustes`}>
                <Settings /> {tr("brain.index.settings")}
              </Link>
            </Button>
          )}
          <StoreAction pkg={p} gadgets={state.gadgets} onPick={() => setInstalling(true)} big />
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-raised py-4 md:grid-cols-4">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-xs text-silver">{name}</dt>
            <dd className="text-sm">{value}</dd>
          </div>
        ))}
      </dl>

      {!!shop?.screens.length && (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: what scrolls has to be reachable by the keyboard
        <ul aria-label={tr("plugins.plugin.screens")} tabIndex={0} className="mt-6 flex snap-x scroll-px-2 gap-5 overflow-x-auto p-2">
          {shop.screens.map((s, i) => (
            <li key={s.url} className="shrink-0 snap-start">
              <img
                src={s.url}
                alt={tr("plugins.plugin.screen_of", { value: i + 1, other: p.name })}
                width={196}
                height={196}
                className={`size-49 bg-black shadow-[0_0_0_5px_var(--pk-raised),0_0_0_7px_var(--pk-dim)] ${s.round ? "rounded-full" : "rounded-[14%]"}`}
              />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 grid gap-x-9 gap-y-8 md:grid-cols-[1.5fr_1fr]">
        <div className="grid content-start gap-8">
          {shop && (
            <section aria-labelledby="about">
              <h2 id="about" className="text-lg font-semibold">
                {tr("plugins.plugin.about")}
              </h2>
              <p className="mt-3 whitespace-pre-line text-silver">{shop.about}</p>
            </section>
          )}
          {p.connect && shop?.steps && (
            <section aria-labelledby="connect">
              <h2 id="connect" className="mb-3 text-lg font-semibold">
                {tr("plugins.plugin.how_to_connect")}
              </h2>
              <Steps steps={shop.steps} name={p.name} hosted={p.connect.hosted} />
              <p className="mt-4 text-sm text-silver">
                {has ? tr("plugins.plugin.then") : tr("plugins.plugin.after_installing")}{tr("plugins.plugin.press")}{" "}
                {has ? (
                  <Link to="/plugins/instalados" className="font-semibold text-paper underline underline-offset-4">
                    {tr("plans.connect")}
                  </Link>
                ) : (
                  <strong className="font-semibold text-paper">{tr("plans.connect")}</strong>
                )}{" "}
                {tr("plugins.plugin.and_paste_the_link")}
              </p>
            </section>
          )}
          <Lines id="does" title={tr("plugins.plugin.what_you_can_do")} lines={shop?.does} />
        </div>
        <div className="grid content-start gap-8">
          <Lines id="may" title={tr("plugins.plugin.what_it_can_do_on")} lines={p.permissions.length ? p.permissions.map((x) => x.words) : [tr("plugins.plugin.only_use_its_own_screen")]} />
          <Lines id="needs" title={tr("plugins.plugin.requirements")} lines={shop?.needs} />
        </div>
      </div>
      <InstallDialog pkg={installing ? p : null} gadgets={state.gadgets} onClose={() => setInstalling(false)} />
    </main>
  );
}

function Lines({ id, title, lines }: { id: string; title: string; lines?: string[] }) {
  useI18n();
  if (!lines?.length) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <ul className="mt-3 grid list-disc gap-1.5 pl-5 text-silver">
        {lines.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </section>
  );
}
