import { tr, useI18n } from "@/lib/i18n";
// The settings of one plugin (docs/plugins.md): what only the person can say, such as which server of its platform is theirs.
// Nothing here knows a platform: the package says what there is to set.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { PixelArt } from "@/components/pixel";
import { ConnectDialog, type Connecting, type Connection, DisconnectDialog, type Package, pathOf, shown, standing, type State, whose, without } from "@/components/plugins";
import { Speakers } from "@/components/speakers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export function PluginSettingsPage() {
  useI18n();
  const { plugin } = useParams();
  const { data: state } = useQuery(q.plugins);
  const client = useQueryClient();
  const [connecting, setConnecting] = useState<Connecting | null>(null);
  const [leaving, setLeaving] = useState<Connection | null>(null);
  if (!state) return null;
  const p = state.packages.find((x) => x.plugin === plugin);
  if (!p) return <Navigate to="/plugins/instalados" replace />;
  const setState = (s: State) => client.setQueryData(q.plugins.queryKey, s);
  const accounts = state.connections.filter((x) => x.plugin === p.plugin);
  const wrong = (c: Connection) => c.lost || (!c.gadget && c.server !== p.connect?.server);
  // The next gadget that has no account of its own; with a single gadget there is nothing to tell apart.
  const there = state.gadgets.filter((g) => g.plugins?.list.some((x) => x.id === p.plugin));
  const next = there.length > 1 || without(state, p.plugin).length ? there.find((g) => !accounts.some((c) => c.gadget === g.id)) : undefined;
  const many = there.length > 1 || accounts.length > 1, right = accounts.filter((c) => !wrong(c));
  return (
    <Page
      title={tr("plugins.settings.settings")}
      action={
        <Button variant="secondary" asChild>
          <Link to="/plugins/instalados">
            <ArrowLeft /> {tr("plugins.frame.installed")}
          </Link>
        </Button>
      }
    >
      <div className="flex items-center gap-4">
        <PixelArt art={p.icon} className="shrink-0" />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">{p.name}</h2>
          <p className="text-xs text-silver">
            {p.version} · {p.author}
          </p>
        </div>
      </div>

      {p.connect && (
        <>
          {/* A new address, a new form: what was typed belongs to the one before. */}
          <ServerForm key={p.connect.server} plugin={p} place={p.connect} onSaved={setState} />
          <section aria-labelledby="account" className="notch mt-4 bg-card p-5">
            <h3 id="account" className="font-semibold">
              {accounts.length > 1 ? tr("plugins.settings.accounts") : tr("plugins.settings.account")}
            </h3>
            {!accounts.length && <p className="mt-1 text-sm break-words text-silver">{standing(p.connect.server)}</p>}
            <ul>
              {accounts.map((c) => (
                <li key={c.gadget ?? "all"} aria-label={whose(state, c)} className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-raised py-3 last:border-0">
                  <div className="min-w-48 flex-1 text-sm">
                    {many && <p className="font-medium">{whose(state, c)}</p>}
                    <p className={`break-words ${wrong(c) ? "text-orange" : "text-silver"}`}>{standing(c.gadget ? c.server : p.connect!.server, c)}</p>
                  </div>
                  {wrong(c) && (
                    <Button size="sm" onClick={() => setConnecting({ pkg: p, gadget: c.gadget })}>
                      {tr("plans.connect")}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" aria-label={many ? tr("agents.disconnect", { value: whose(state, c) }) : undefined} onClick={() => setLeaving(c)}>
                    {tr("plugins.disconnect")}
                  </Button>
                </li>
              ))}
            </ul>
            {(!accounts.length || next) && (
              <Button className="mt-3" variant={without(state, p.plugin).length || !accounts.length ? "default" : "secondary"} onClick={() => setConnecting({ pkg: p, gadget: next?.id })}>
                {!accounts.length ? tr("plans.connect") : tr("plugins.settings.connect_to_another_account", { value: next!.name })}
              </Button>
            )}
          </section>
        </>
      )}

      {/* Another account may have others who speak: a new section asks again. */}
      {right.length > 0 && <Speakers key={right.map((c) => `${c.server} ${c.at}`).join()} plugin={p.plugin} />}

      <section aria-labelledby="may" className="notch mt-4 bg-card p-5">
        <h3 id="may" className="font-semibold">
          {tr("plugins.settings.what_it_can_use")}
        </h3>
        {p.permissions.length ? (
          <ul className="mt-2 grid gap-1 text-sm text-silver">
            {p.permissions.map((x) => (
              <li key={x.id}>{x.words}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-silver">{tr("plugins.settings.only_its_own_screen")}</p>
        )}
      </section>

      <ConnectDialog of={connecting} state={state} onClose={() => setConnecting(null)} />
      <DisconnectDialog
        state={state}
        connection={leaving}
        onClose={() => setLeaving(null)}
        onDisconnect={async (x) => {
          try {
            setState(await api<State>(pathOf(x), { method: "DELETE" }));
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </Page>
  );
}

function ServerForm({ plugin, place, onSaved }: { plugin: Package; place: NonNullable<Package["connect"]>; onSaved: (s: State) => void }) {
  useI18n();
  const [address, setAddress] = useState(shown(place.server));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (server: string) => {
    setBusy(true), setError("");
    try {
      const s = await api<State>(`/api/plugins/settings/${plugin.plugin}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ server }),
      });
      onSaved(s);
      toast.success(tr("plugins.settings.server_saved"));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <form
      className="notch mt-6 grid gap-3 bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(address);
      }}
    >
      <Label htmlFor="server" className="text-base font-semibold">
        {tr("plugins.settings.server")}
      </Label>
      <p id="server-help" className="text-sm text-silver">
        {place.own ? tr("plugins.settings.where_your_is_hosted_the", { value: plugin.name, other: shown(place.standard) }) : tr("plugins.settings.this_plugin_only_works_with")}
      </p>
      <Input
        id="server"
        value={address}
        disabled={!place.own}
        maxLength={200}
        placeholder={shown(place.standard)}
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={!!error}
        aria-describedby="server-help server-error"
        onChange={(e) => setAddress(e.target.value)}
      />
      <p id="server-error" role="alert" className="text-sm text-red empty:hidden">
        {error}
      </p>
      {place.own && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || address.trim() === shown(place.server)}>{busy ? tr("plugins.settings.saving") : tr("ai.save")}</Button>
          {place.server !== place.standard && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void save("")}>
              {tr("plugins.settings.use_default")}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
