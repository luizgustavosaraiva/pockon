import { tr, useI18n } from "@/lib/i18n";
// What the person has: each plugin once, with its account and how it stands on each gadget. Their own files come in here.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Link2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { PixelArt, PixelIcon } from "@/components/pixel";
import {
  ConnectDialog,
  type Connecting,
  type Connection,
  DisconnectDialog,
  type Gadget,
  InstallDialog,
  type Installed,
  JobRow,
  LinkDialog,
  type Package,
  shown,
  pathOf,
  size,
  standsOn,
  type State,
  useChange,
  without,
} from "@/components/plugins";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";
import { PluginsFrame } from "./frame";

const STATE: Record<Installed["state"], string> = {
  get on() { return tr("plugins.installed.on"); },
  get off() { return tr("ai.off"); },
  get failed() { return tr("plugins.installed.failed_check_settings_plugins_on"); },
  get asks() { return tr("plugins.installed.waiting_for_approval_on_the"); },
};

type Mine = { id: string; name: string; pkg?: Package; connection?: Connection };

/** Each plugin that is on a gadget, on its way there, connected, or that the person brought. */
function mineOf(state: State): Mine[] {
  const ids = new Set([
    ...state.packages.filter((p) => p.mine).map((p) => p.plugin),
    ...state.gadgets.flatMap((g) => [...(g.plugins?.list.map((p) => p.id) ?? []), ...g.jobs.filter((j) => j.state !== "done").map((j) => j.plugin)]),
    ...state.connections.map((c) => c.plugin),
  ]);
  return [...ids]
    .map((id) => {
      const known = state.packages.filter((p) => p.plugin === id);
      const own = state.connections.filter((c) => c.plugin === id), connection = own.find((c) => !c.gadget) ?? own[0];
      const there = state.gadgets.flatMap((g) => [...(g.plugins?.list ?? []), ...g.jobs.map((j) => ({ id: j.plugin, name: j.name }))]).find((p) => p.id === id);
      // The file the person brought goes before the store's: they brought it to use it.
      const pkg = known.find((p) => p.mine) ?? known[0];
      return { id, pkg, connection, name: pkg?.name ?? connection?.name ?? there?.name ?? id };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function InstalledPage() {
  useI18n();
  const { data: devices = [] } = useQuery(q.devices);
  const { data: state } = useQuery(q.plugins);
  const client = useQueryClient();
  const change = useChange();
  const [picked, setPicked] = useState<{ pkg: Package; on?: Gadget } | null>(null); // `on`: the one gadget it was picked for
  const [removing, setRemoving] = useState<{ gadget: Gadget; plugin: Installed } | null>(null);
  const [connecting, setConnecting] = useState<Connecting | null>(null);
  const [leaving, setLeaving] = useState<Connection | null>(null);
  const [sending, setSending] = useState(false);
  const [linking, setLinking] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  // Back from the platform: how it went is in the address, said once.
  const [params, setParams] = useSearchParams();
  const connected = params.get("conectado"), wrong = params.get("erro");
  const connectedName = state?.connections.find((c) => c.plugin === connected)?.name;
  useEffect(() => {
    if (!(wrong || connectedName)) return;
    if (wrong) toast.error(wrong, { id: "platform" });
    else toast.success(tr("plugins.installed.is_connected", { value: connectedName }), { id: "platform" });
    setParams({}, { replace: true });
  }, [wrong, connectedName, setParams]);

  if (!state) return null;
  const mine = mineOf(state);
  const send = async (f: File | undefined) => {
    if (!f) return;
    setSending(true);
    const r = await change("/api/plugins", { method: "POST", body: f });
    setSending(false);
    const added = r?.packages.find((p) => p.id === r.added);
    if (added) setPicked({ pkg: added });
  };
  const room = state.gadgets.filter((g) => g.plugins).map((g) => `${g.name}, ${size(g.plugins!.free)}`);

  return (
    <PluginsFrame on="instalados" state={state}>
      {!mine.length && (
        <div className="notch flex flex-wrap items-center gap-x-4 gap-y-3 bg-card p-5">
          <p className="min-w-48 flex-1 text-sm text-silver">{tr("plugins.installed.no_plugins_installed_yet")}</p>
          <Button asChild>
            <Link to="/plugins">{tr("plugins.installed.view_store")}</Link>
          </Button>
        </div>
      )}
      <ul className="grid gap-3">
        {mine.map((m) => (
          <li key={m.id} aria-label={m.name} className="notch bg-card px-4.5 py-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {m.pkg ? <PixelArt art={m.pkg.icon} dot={3} className="shrink-0" /> : <PixelIcon name="plugin" dot={3} className="shrink-0 text-yellow" />}
              <div className="min-w-[calc(100%-3.75rem)] flex-1 sm:min-w-0">
                <h2 className="font-semibold">{m.pkg ? <Link to={`/plugins/${m.id}`} className="hover:underline">{m.name}</Link> : m.name}</h2>
                <Standing of={m} state={state} />
              </div>
              <Account of={m} state={state} onConnect={(pkg) => setConnecting({ pkg })} onLeave={setLeaving} />
              {m.pkg?.mine && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr("plugins.installed.remove_from_dashboard", { value: m.name })}
                  onClick={() => change(`/api/plugins/${encodeURIComponent(m.pkg!.id)}`, { method: "DELETE" })}
                >
                  <X />
                </Button>
              )}
            </div>
            <ul className="mt-3">
              {state.gadgets.map((g) => (
                <OnGadget
                  key={g.id}
                  of={m}
                  gadget={g}
                  online={!!devices.find((d) => d.id === g.id)?.online}
                  update={state.packages.find((p) => p.id === g.plugins?.list.find((x) => x.id === m.id)?.update)}
                  onPick={(pkg) => setPicked({ pkg, on: g })}
                  onRemove={(plugin) => setRemoving({ gadget: g, plugin: { ...plugin, name: m.name } })}
                  onDrop={() => change(`/api/plugins/jobs/${g.id}/${m.id}`, { method: "DELETE" })}
                />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {room.length > 0 && <p className="mt-3 text-xs text-silver">{tr("plugins.installed.space_for_plugins")} {room.join(" · ")}</p>}

      <section aria-labelledby="yours" className="mt-8">
        <h2 id="yours" className="text-lg font-semibold">
          {tr("plugins.installed.have_your_own_plugin")}
        </h2>
        <div className="mt-3.5 flex flex-wrap gap-3">
          <Button variant="secondary" disabled={sending} onClick={() => file.current?.click()}>
            <FileUp /> {sending ? tr("files.uploading") : tr("files.upload_file")}
          </Button>
          <Button variant="secondary" onClick={() => setLinking(true)}>
            <Link2 /> {tr("plugins.installed.paste_github_link")}
          </Button>
        </div>
        <input
          ref={file}
          type="file"
          accept=".pockon"
          className="hidden"
          aria-label={tr("plugins.installed.plugin_file")}
          onChange={(e) => {
            void send(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </section>

      <LinkDialog
        open={linking}
        onClose={() => setLinking(false)}
        onAdd={async (link) => {
          const r = await api<State & { added?: string; count: number }>("/api/plugins/link", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ link }),
          });
          client.setQueryData(q.plugins.queryKey, r);
          setLinking(false);
          const added = r.packages.find((p) => p.id === r.added);
          if (added) setPicked({ pkg: added });
          else toast.success(tr("plugins.installed.plugins_added_to_the_list", { value: r.count }));
        }}
      />
      <ConnectDialog of={connecting} state={state} onClose={() => setConnecting(null)} />
      <DisconnectDialog
        state={state}
        connection={leaving}
        onClose={() => setLeaving(null)}
        onDisconnect={(c) => void change(pathOf(c), { method: "DELETE" })}
      />
      <InstallDialog pkg={picked?.pkg ?? null} gadgets={picked?.on ? [picked.on] : state.gadgets} onClose={() => setPicked(null)} />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("plugins.installed.remove_confirm", { plugin: removing?.plugin.name, gadget: removing?.gadget.name })}
            </AlertDialogTitle>
            <AlertDialogDescription>{tr("plugins.installed.this_also_removes_the_data")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-paper hover:bg-destructive/90"
              onClick={() => removing && change(`/api/plugins/on/${removing.gadget.id}/${removing.plugin.id}`, { method: "DELETE" })}
            >
              {tr("devices.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PluginsFrame>
  );
}

const onAny = (id: string, state: State) => state.gadgets.some((g) => g.plugins?.list.some((x) => x.id === id));
/** Whether its platform waits for the person: no account yet, one that ended, or one on another server. */
const toConnect = ({ pkg, connection: c, id }: Mine, state: State) =>
  !!pkg?.connect && (without(state, id).length > 0 || (!!c && (c.lost || (!c.gadget && c.server !== pkg.connect.server))));

function Standing({ of, state }: { of: Mine; state: State }) {
  useI18n();
  const { pkg, connection: c, id } = of;
  const versions = [...new Set(state.gadgets.flatMap((g) => g.plugins?.list.filter((x) => x.id === id).map((x) => x.version) ?? []))];
  const parts = [
    c && !toConnect(of, state) && tr("plugins.connected_to", { value: [...new Set(state.connections.filter((x) => x.plugin === id).map((x) => shown(x.server)))].join(tr("plugins.installed.and")) }),
    versions.length ? tr("plugins.installed.version", { value: versions.join(tr("plugins.installed.and")) }) : pkg && tr("plugins.installed.version", { value: pkg.version }),
    pkg && !pkg.signed && tr("plugins.installed.unreviewed"),
    pkg?.source,
  ].filter(Boolean);
  return (
    <>
      {toConnect(of, state) && (
        <p className="text-sm break-words text-orange">
          {!c ? tr("plugins.installed.connect_your_account") : without(state, id).length ? tr("plugins.installed.connect", { value: without(state, id).map((g) => g.name).join(tr("plugins.installed.and")) }) : c.lost ? tr("plugins.installed.connection_to_expired", { value: shown(c.server) }) : tr("plugins.installed.still_connected_to", { value: shown(c.server) })}
        </p>
      )}
      <p className="text-sm break-words text-silver first-letter:uppercase">{parts.join(" · ")}</p>
      {!pkg && onAny(id, state) && <p className="text-xs text-silver">{tr("plugins.installed.installed_via_cable_upload_its")}</p>}
    </>
  );
}

function Account({ of, state, onConnect, onLeave }: { of: Mine; state: State; onConnect: (p: Package) => void; onLeave: (c: Connection) => void }) {
  useI18n();
  const { pkg, connection: c } = of;
  return (
    <>
      {toConnect(of, state) && (
        <Button size="sm" onClick={() => onConnect(pkg!)}>
          {tr("plans.connect")}
        </Button>
      )}
      {pkg?.connect ? (
        <Button size="sm" variant="secondary" asChild>
          <Link to={`/plugins/${of.id}/ajustes`} aria-label={tr("plugins.installed.settings", { value: of.name })}>
            {tr("brain.index.settings")}
          </Link>
        </Button>
      ) : (
        c && (
          <Button size="sm" variant="secondary" onClick={() => onLeave(c)}>
            {tr("plugins.disconnect")}
          </Button>
        )
      )}
    </>
  );
}

function OnGadget({
  of,
  gadget: g,
  online,
  update,
  onPick,
  onRemove,
  onDrop,
}: {
  of: Mine;
  gadget: Gadget;
  online: boolean;
  update?: Package;
  onPick: (p: Package) => void;
  onRemove: (p: Installed) => void;
  onDrop: () => void;
}) {
  useI18n();
  const job = g.jobs.find((j) => j.plugin === of.id && j.state !== "done");
  const has = g.plugins?.list.find((x) => x.id === of.id);
  const busy = job?.state === "asked";
  const other = !update && has && of.pkg?.mine && standsOn(g, of.pkg).to === "change";
  const words = !g.plugins
    ? tr("plugins.installed.update_the_gadget_to_install")
    : update
      ? tr("plugins.installed.version_available", { value: update.version })
      : has
        ? STATE[has.state]
        : tr("plugins.installed.not_installed");
  const tone = update ? "text-yellow" : has?.state === "failed" || has?.state === "asks" ? "text-orange" : "text-silver";
  return (
    <li aria-label={g.name} className="border-t border-raised py-3 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="font-medium">{g.name}</span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          {!busy && <span className={tone}>{words}</span>}
          {!busy && update && (
            <Button size="sm" onClick={() => onPick(update)}>
              {tr("plugins.update")}
            </Button>
          )}
          {!busy && g.plugins && of.pkg && (!has || other) && (
            <Button size="sm" variant={has ? "secondary" : "default"} onClick={() => onPick(of.pkg!)}>
              {has ? tr("plugins.installed.install", { value: of.pkg.version }) : tr("plugins.install")}
            </Button>
          )}
          {!busy && has && (
            <Button size="sm" variant="secondary" aria-label={tr("plugins.installed.remove_from", { value: of.name, other: g.name })} onClick={() => onRemove(has)}>
              {tr("devices.remove")}
            </Button>
          )}
        </div>
      </div>
      {job && (
        <ul className="mt-2">
          <JobRow job={{ ...job, name: of.name }} online={online} onDrop={onDrop} />
        </ul>
      )}
    </li>
  );
}
