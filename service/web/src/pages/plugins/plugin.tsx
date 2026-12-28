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
  const { plugin } = useParams();
  const { data: state } = useQuery(q.plugins);
  const [installing, setInstalling] = useState(false);
  if (!state) return null;
  const known = state.packages.filter((p) => p.plugin === plugin);
  const p = known.find((x) => !x.mine) ?? known[0];
  if (!p) return <Navigate to="/plugins" replace />;
  const { shop } = p;
  const facts = [
    ["Versão", p.version],
    ["Tamanho", size(p.size)],
    ["Funciona em", "Quadrada e redonda"], // one package draws itself on every screen (docs/plugins.md)
    ["Assinatura", p.signed ? "Revisado pelo Pockon" : "Não revisado"],
  ];
  const has = state.gadgets.some((g) => g.plugins?.list.some((x) => x.id === p.plugin));
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
      <Link to={p.mine ? "/plugins/instalados" : "/plugins"} className="-ml-1 inline-flex min-h-8 items-center gap-1 text-sm text-silver hover:text-paper">
        <ChevronLeft className="size-4" aria-hidden /> {p.mine ? "Instalados" : "Loja"}
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-4">
        <PixelArt art={p.icon} dot={5} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold break-words">{p.name}</h1>
          <p className="text-sm text-silver">
            Por {p.author} · {categoryOf(p)}
          </p>
          {p.source && <p className="text-xs break-words text-silver">github.com/{p.source}</p>}
        </div>
        <div className="flex items-center gap-3">
          {has && p.connect && (
            <Button variant="secondary" asChild>
              <Link to={`/plugins/${p.plugin}/ajustes`}>
                <Settings /> Ajustes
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
        <ul aria-label="Telas" tabIndex={0} className="mt-6 flex snap-x scroll-px-2 gap-5 overflow-x-auto p-2">
          {shop.screens.map((s, i) => (
            <li key={s.url} className="shrink-0 snap-start">
              <img
                src={s.url}
                alt={`Tela ${i + 1} de ${p.name}`}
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
                Sobre
              </h2>
              <p className="mt-3 whitespace-pre-line text-silver">{shop.about}</p>
            </section>
          )}
          {p.connect && shop?.steps && (
            <section aria-labelledby="connect">
              <h2 id="connect" className="mb-3 text-lg font-semibold">
                Como conectar
              </h2>
              <Steps steps={shop.steps} name={p.name} hosted={p.connect.hosted} />
              <p className="mt-4 text-sm text-silver">
                {has ? "Depois" : "Depois de instalar"}, aperte{" "}
                {has ? (
                  <Link to="/plugins/instalados" className="font-semibold text-paper underline underline-offset-4">
                    Conectar
                  </Link>
                ) : (
                  <strong className="font-semibold text-paper">Conectar</strong>
                )}{" "}
                e cole o link.
              </p>
            </section>
          )}
          <Lines id="does" title="O que dá para fazer" lines={shop?.does} />
        </div>
        <div className="grid content-start gap-8">
          <Lines id="may" title="O que ele pode fazer no gadget" lines={p.permissions.length ? p.permissions.map((x) => x.words) : ["Nada além da tela dele"]} />
          <Lines id="needs" title="Do que precisa" lines={shop?.needs} />
        </div>
      </div>
      <InstallDialog pkg={installing ? p : null} gadgets={state.gadgets} onClose={() => setInstalling(false)} />
    </main>
  );
}

function Lines({ id, title, lines }: { id: string; title: string; lines?: string[] }) {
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
