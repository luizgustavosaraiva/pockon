// The settings of one plugin (docs/plugins.md): what only the person can say, such as which server of its platform is theirs.
// Nothing here knows a platform: the package says what there is to set.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { PixelArt } from "@/components/pixel";
import { ConnectDialog, type Connection, DisconnectDialog, type Package, shown, standing, type State } from "@/components/plugins";
import { Speakers } from "@/components/speakers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export function PluginSettingsPage() {
  const { plugin } = useParams();
  const { data: state } = useQuery(q.plugins);
  const client = useQueryClient();
  const [connecting, setConnecting] = useState<Package | null>(null);
  const [leaving, setLeaving] = useState<Connection | null>(null);
  if (!state) return null;
  const p = state.packages.find((x) => x.plugin === plugin);
  if (!p) return <Navigate to="/plugins/instalados" replace />;
  const setState = (s: State) => client.setQueryData(q.plugins.queryKey, s);
  const c = state.connections.find((x) => x.plugin === p.plugin);
  const wrong = c && (c.lost || c.server !== p.connect?.server);
  return (
    <Page
      title="CONFIGURAÇÕES"
      action={
        <Button variant="secondary" asChild>
          <Link to="/plugins/instalados">
            <ArrowLeft /> Instalados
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
          <section aria-labelledby="account" className="notch mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 bg-card p-5">
            <div className="min-w-48 flex-1">
              <h3 id="account" className="font-semibold">
                Conta
              </h3>
              <p className={`mt-1 text-sm break-words ${wrong ? "text-orange" : "text-silver"}`}>{standing(p.connect.server, c)}</p>
            </div>
            {(!c || wrong) && <Button onClick={() => setConnecting(p)}>Conectar</Button>}
            {c && (
              <Button variant="secondary" onClick={() => setLeaving(c)}>
                Desconectar
              </Button>
            )}
          </section>
        </>
      )}

      {/* Another account may have others who speak: a new section asks again. */}
      {c && !wrong && <Speakers key={`${c.server} ${c.at}`} plugin={p.plugin} />}

      <section aria-labelledby="may" className="notch mt-4 bg-card p-5">
        <h3 id="may" className="font-semibold">
          O que ele pode usar
        </h3>
        {p.permissions.length ? (
          <ul className="mt-2 grid gap-1 text-sm text-silver">
            {p.permissions.map((x) => (
              <li key={x.id}>{x.words}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-silver">Nada além da tela dele.</p>
        )}
      </section>

      <ConnectDialog pkg={connecting} onClose={() => setConnecting(null)} />
      <DisconnectDialog
        connection={leaving}
        onClose={() => setLeaving(null)}
        onDisconnect={async (x) => {
          try {
            setState(await api<State>(`/api/plugins/connections/${x.plugin}`, { method: "DELETE" }));
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </Page>
  );
}

function ServerForm({ plugin, place, onSaved }: { plugin: Package; place: NonNullable<Package["connect"]>; onSaved: (s: State) => void }) {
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
      toast.success("Servidor salvo.");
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
        Servidor
      </Label>
      <p id="server-help" className="text-sm text-silver">
        {place.own ? `Onde fica o seu ${plugin.name}. O padrão é ${shown(place.standard)}.` : "Este plugin só funciona com este servidor."}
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
          <Button disabled={busy || address.trim() === shown(place.server)}>{busy ? "Salvando…" : "Salvar"}</Button>
          {place.server !== place.standard && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void save("")}>
              Usar o padrão
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
