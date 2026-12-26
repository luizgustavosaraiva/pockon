// Plugins (docs/plugins.md): the ones that come with Pockon and the files the person sent, what each asks for before it is
// installed, and which ones each gadget has. The gadget downloads and checks it by itself; here is what it said.
import { Check, FileUp, Info, Link2, Settings, ShieldCheck, Trash2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { PixelArt, PixelIcon } from "@/components/pixel";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export type Package = {
  id: string;
  mine: boolean;
  source: string | null;
  plugin: string;
  name: string;
  version: string;
  author: string;
  icon: string;
  size: number;
  signed: boolean;
  permissions: { id: string; words: string }[];
  // standard: the package's own server; code: a code of the platform in place of its login page; help: where it shows it.
  connect: { server: string; standard: string; own: boolean; code: boolean; help?: string } | null;
};
export type Connection = { plugin: string; name: string; server: string; lost: boolean; at: string };
type Installed = { id: string; version: string; name: string; state: "on" | "off" | "failed" | "asks"; signed: boolean; size: number; update: string | null };
type Job = { plugin: string; name: string; what: "install" | "remove"; state: "asked" | "done" | "failed"; why: string | null };
type Gadget = { id: string; name: string; version: string; plugins: { free: number; list: Installed[] } | null; jobs: Job[] };
export type State = { packages: Package[]; gadgets: Gadget[]; connections: Connection[] };

const STATE: Record<Installed["state"], string> = {
  on: "ligado",
  off: "desligado",
  failed: "falhou: veja a tela dele, em Ajustes › Plugins",
  asks: "esperando você permitir na tela do gadget",
};

/** An address as people say it: https goes without saying, plain http does not. */
export const shown = (server: string) => server.replace(/^https:\/\//, "");

const size = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(bytes / 1000)} KB`;

/** What there is to do with this package on a gadget that installs from here. */
function standsOn(g: Gadget, pkg: Package) {
  const has = g.plugins?.list.find((x) => x.id === pkg.plugin);
  if (g.jobs.some((j) => j.plugin === pkg.plugin && j.what === "install" && j.state === "asked")) return { to: "wait", has } as const;
  if (!has) return { to: "install", has } as const;
  if (has.version === pkg.version) return { to: "none", has } as const;
  return { to: has.update === pkg.id ? "update" : "change", has } as const;
}
const listed = (gadgets: Gadget[]) => new Intl.ListFormat("pt-BR").format(gadgets.map((g) => g.name));

/** Where it already is, on its card in the store. */
function Where({ pkg, gadgets }: { pkg: Package; gadgets: Gadget[] }) {
  const has = gadgets.filter((g) => standsOn(g, pkg).to === "none");
  return has.length ? <div className="text-xs break-words text-yellow">Instalado em {listed(has)}</div> : null;
}

/** The one thing left to do with it: nothing when every gadget has this version. */
function StoreAction({ pkg, gadgets, onPick }: { pkg: Package; gadgets: Gadget[]; onPick: () => void }) {
  const able = gadgets.filter((g) => g.plugins).map((g) => standsOn(g, pkg).to);
  if (able.length && able.every((to) => to === "none"))
    return (
      <span className="flex shrink-0 items-center gap-1.5 text-sm text-silver">
        <Check className="size-4 text-yellow" aria-hidden /> Já instalado
      </span>
    );
  const left = able.filter((to) => to !== "none" && to !== "wait");
  const waits = able.includes("wait") && !left.length;
  return (
    <Button size="sm" disabled={!gadgets.length || waits} onClick={onPick}>
      {waits ? "Instalando…" : left.includes("update") ? "Atualizar" : "Instalar"}
    </Button>
  );
}

export function PluginsPage() {
  const { data: devices = [] } = useQuery(q.devices);
  const { data: state } = useQuery(q.plugins);
  const client = useQueryClient();
  const setState = (s: State) => client.setQueryData(q.plugins.queryKey, s);
  const [picked, setPicked] = useState<Package | null>(null);
  const [removing, setRemoving] = useState<{ gadget: Gadget; plugin: Installed } | null>(null);
  const [sending, setSending] = useState(false);
  const [linking, setLinking] = useState(false);
  const [connecting, setConnecting] = useState<Package | null>(null);
  const [disconnecting, setDisconnecting] = useState<Connection | null>(null);
  const file = useRef<HTMLInputElement>(null);

  // Back from the platform: how it went is in the address, said once.
  const [params, setParams] = useSearchParams();
  const connected = params.get("conectado"), wrong = params.get("erro");
  const connectedName = state?.connections.find((c) => c.plugin === connected)?.name;
  useEffect(() => {
    if (!(wrong || connectedName)) return;
    if (wrong) toast.error(wrong, { id: "platform" });
    else toast.success(`${connectedName} está conectado.`, { id: "platform" });
    setParams({}, { replace: true });
  }, [wrong, connectedName, setParams]);

  const change = async (path: string, init: RequestInit) => {
    try {
      const r = await api<State & { added?: string }>(path, init);
      setState(r);
      return r;
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const send = async (f: File | undefined) => {
    if (!f) return;
    setSending(true);
    const r = await change("/api/plugins", { method: "POST", body: f });
    setSending(false);
    const added = r?.packages.find((p) => p.id === r.added);
    if (added) setPicked(added);
  };

  if (!state) return null;
  // The gadget says a name in its own language; the package, when known here, has it in the dashboard's.
  const pack = (plugin: string) => state.packages.find((p) => p.plugin === plugin);
  const named = (p: Installed) => pack(p.id)?.name ?? p.name;
  // The ones with a platform that a gadget has, and any that is still connected.
  const linked = (plugin: string) => state.connections.find((c) => c.plugin === plugin);
  const platforms = state.packages.filter(
    (p) => p.connect && (linked(p.plugin) || state.gadgets.some((g) => g.plugins?.list.some((x) => x.id === p.plugin))),
  );
  const orphans = state.connections.filter((c) => !platforms.some((p) => p.plugin === c.plugin));
  return (
    <Page
      title="PLUGINS"
      text="Cada plugin dá algo novo ao gadget, com um ícone próprio entre os apps. Antes de instalar, você vê o que ele quer usar."
      action={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setLinking(true)}>
            <Link2 /> Colar link
          </Button>
          <Button variant="secondary" disabled={sending} onClick={() => file.current?.click()}>
            <FileUp /> {sending ? "Enviando…" : "Enviar arquivo"}
          </Button>
        </div>
      }
    >
        <input
          ref={file}
          type="file"
          accept=".pockon"
          className="hidden"
          aria-label="Arquivo do plugin"
          onChange={(e) => {
            void send(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      <h2 className="font-semibold">Loja</h2>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {state.packages.map((p) => (
          <li key={p.id} className="notch-sm flex items-center gap-4 bg-card px-4 py-3">
            <PixelArt art={p.icon} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{p.name}</div>
              <div className="text-xs text-silver">
                {p.version} · {p.author} · {size(p.size)}
              </div>
              {!p.signed && <div className="text-xs break-words text-silver">{p.source ? `${p.source} · ` : ""}Não revisado</div>}
              <Where pkg={p} gadgets={state.gadgets} />
            </div>
            {p.connect && <Gear plugin={p} />}
            {p.mine && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Tirar ${p.name} do painel`}
                onClick={() => change(`/api/plugins/${encodeURIComponent(p.id)}`, { method: "DELETE" })}
              >
                <X />
              </Button>
            )}
            <StoreAction pkg={p} gadgets={state.gadgets} onPick={() => setPicked(p)} />
          </li>
        ))}
      </ul>

      {platforms.length + orphans.length > 0 && (
        <section aria-label="Contas" className="mt-6">
          <h2 className="font-semibold">Contas</h2>
          <ul className="mt-2 grid gap-2">
            {platforms.map((p) => {
              const c = linked(p.plugin);
              return (
                <AccountRow key={p.plugin} icon={p.icon} name={p.name} server={p.connect!.server} connection={c} onDisconnect={setDisconnecting}>
                  {(!c || c.lost || c.server !== p.connect!.server) && (
                    <Button size="sm" onClick={() => setConnecting(p)}>
                      Conectar
                    </Button>
                  )}
                </AccountRow>
              );
            })}
            {orphans.map((c) => (
              <AccountRow key={c.plugin} name={c.name} server={c.server} connection={c} onDisconnect={setDisconnecting} />
            ))}
          </ul>
        </section>
      )}

      {state.gadgets.map((g) => (
        <div key={g.id} className="mt-6">
          <h2 className="flex flex-wrap items-baseline gap-x-3 font-semibold">
            {g.name}
            {g.plugins && <span className="text-xs font-normal text-silver">{size(g.plugins.free)} livres para plugins</span>}
          </h2>
          {!g.plugins ? (
            <p className="mt-2 text-sm text-silver">
              A versão {g.version} do Pockon só instala plugins pelo cabo. Atualize o gadget para instalar por aqui.
            </p>
          ) : !g.plugins.list.length && !g.jobs.length ? (
            <p className="mt-2 text-sm text-silver">Nenhum plugin instalado.</p>
          ) : (
            <ul className="mt-2 grid gap-2">
              {g.jobs
                .filter((j) => j.state !== "done")
                .map((j) => (
                  <JobRow key={`job-${j.plugin}`} job={j} online={!!devices.find((d) => d.id === g.id)?.online} onDrop={() => change(`/api/plugins/jobs/${g.id}/${j.plugin}`, { method: "DELETE" })} />
                ))}
              {g.plugins.list.map((on) => ({ ...on, name: named(on) })).map((p) => (
                <li key={p.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-2.5">
                  {pack(p.id) ? (
                    <PixelArt art={pack(p.id)!.icon} className="shrink-0" />
                  ) : (
                    <PixelIcon name="plugin" dot={2} className="shrink-0 text-yellow" />
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold">{p.name}</span>
                    <span className="ml-2 text-xs text-silver">{p.version}</span>
                    <div className={`text-xs ${p.state === "failed" || p.state === "asks" ? "text-orange" : "text-silver"}`}>{STATE[p.state]}</div>
                    {!pack(p.id) && <div className="text-xs text-silver">Veio pelo cabo. Envie o arquivo dele para ver as configurações.</div>}
                  </div>
                  {pack(p.id)?.connect && <Gear plugin={pack(p.id)!} />}
                  {p.update && !g.jobs.some((j) => j.plugin === p.id && j.state === "asked") && (
                    <Button size="sm" variant="secondary" onClick={() => setPicked(state.packages.find((x) => x.id === p.update) ?? null)}>
                      Atualizar
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={g.jobs.some((j) => j.plugin === p.id && j.state === "asked")}
                    aria-label={`Remover ${p.name} de ${g.name}`}
                    onClick={() => setRemoving({ gadget: g, plugin: p })}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <LinkDialog
        open={linking}
        onClose={() => setLinking(false)}
        onAdd={async (link) => {
          const r = await api<State & { added?: string; count: number }>("/api/plugins/link", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ link }),
          });
          setState(r);
          setLinking(false);
          const added = r.packages.find((p) => p.id === r.added);
          if (added) setPicked(added);
          else toast.success(`${r.count} plugins entraram na lista.`);
        }}
      />

      <ConnectDialog pkg={connecting} onClose={() => setConnecting(null)} />

      <DisconnectDialog
        connection={disconnecting}
        onClose={() => setDisconnecting(null)}
        onDisconnect={(c) => void change(`/api/plugins/connections/${c.plugin}`, { method: "DELETE" })}
      />

      <InstallDialog
        pkg={picked}
        gadgets={state.gadgets}
        onClose={() => setPicked(null)}
        onInstall={async (ids) => {
          const r = await change(`/api/plugins/${encodeURIComponent(picked!.id)}/install`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ gadgets: ids }),
          });
          if (r) setPicked(null);
        }}
      />

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remover {removing?.plugin.name} de {removing?.gadget.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>O que ele guardou no gadget também sai.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-paper hover:bg-destructive/90"
              onClick={() => removing && change(`/api/plugins/on/${removing.gadget.id}/${removing.plugin.id}`, { method: "DELETE" })}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}

function Gear({ plugin }: { plugin: Package }) {
  return (
    <Button variant="ghost" size="icon" asChild>
      <Link to={`/plugins/${plugin.plugin}`} aria-label={`Configurações de ${plugin.name}`}>
        <Settings />
      </Link>
    </Button>
  );
}

export function DisconnectDialog({ connection: c, onClose, onDisconnect }: { connection: Connection | null; onClose: () => void; onDisconnect: (c: Connection) => void }) {
  return (
    <AlertDialog open={!!c} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Desconectar {c?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Ele deixa de falar com {c && shown(c.server)}, em todos os gadgets. Você pode conectar de novo quando quiser.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-paper hover:bg-destructive/90" onClick={() => c && onDisconnect(c)}>
            Desconectar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** How the person's account stands on the plugin's server. `server`: where it is to connect now. */
export function standing(server: string, c?: Connection) {
  if (!c) return `Conecte a sua conta em ${shown(server)} para ele funcionar.`;
  if (c.lost) return `A conexão com ${shown(c.server)} terminou. Conecte de novo.`;
  if (c.server !== server) return `Ainda conectado a ${shown(c.server)}. Conecte de novo para usar ${shown(server)}.`;
  return `Conectado a ${shown(c.server)}`;
}

function AccountRow({
  icon,
  name,
  server,
  connection,
  onDisconnect,
  children,
}: {
  icon?: string;
  name: string;
  server: string;
  connection?: Connection;
  onDisconnect: (c: Connection) => void;
  children?: React.ReactNode;
}) {
  return (
    <li className="notch-sm flex flex-wrap items-center gap-3 bg-card px-4 py-2.5">
      {icon ? <PixelArt art={icon} className="shrink-0" /> : <PixelIcon name="plugin" dot={2} className="shrink-0 text-yellow" />}
      <div className="min-w-40 flex-1">
        <span className="font-semibold">{name}</span>
        <div className={`text-xs break-words ${connection && (connection.lost || connection.server !== server) ? "text-orange" : "text-silver"}`}>{standing(server, connection)}</div>
      </div>
      {children}
      {connection && (
        <Button size="sm" variant="secondary" onClick={() => onDisconnect(connection)}>
          Desconectar
        </Button>
      )}
    </li>
  );
}

// What the link that a platform shows to connect an app has in it: the address and the code.
function inLink(text: string) {
  if (!URL.canParse(text.trim())) return null;
  const u = new URL(text.trim()), code = u.searchParams.get("code"), at = u.searchParams.get("url") ?? (/^https?:$/.test(u.protocol) ? u.origin : null);
  return code ? { code, server: at && URL.canParse(at) ? new URL(at).origin : null } : null;
}

export const ConnectDialog = (p: { pkg: Package | null; onClose: () => void }) => (p.pkg?.connect?.code ? <CodeDialog key={p.pkg.id} pkg={p.pkg} onClose={p.onClose} /> : <LoginDialog {...p} />);

// The platform shows a link or a code, and the person brings it here.
function CodeDialog({ pkg, onClose }: { pkg: Package; onClose: () => void }) {
  const place = pkg.connect!;
  const [typed, setTyped] = useState("");
  const [address, setAddress] = useState(place.server === place.standard ? "" : shown(place.server));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const json = { "content-type": "application/json" };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true), setError("");
            try {
              if (place.own) await api(`/api/plugins/settings/${pkg.plugin}`, { method: "PUT", headers: json, body: JSON.stringify({ server: address }) });
              const code = inLink(typed)?.code ?? typed.trim();
              const { url } = await api<{ url: string }>(`/api/plugins/${encodeURIComponent(pkg.id)}/connect`, { method: "POST", headers: json, body: JSON.stringify({ code }) });
              window.location.assign(url);
            } catch (x) {
              setError((x as Error).message), setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Conectar {pkg.name}</DialogTitle>
            <DialogDescription>{place.help ?? `Copie o link ou o código que o ${pkg.name} mostra para conectar um aplicativo.`}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="code">Link ou código</Label>
            <Input
              id="code"
              value={typed}
              required
              autoFocus
              maxLength={500}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setTyped(e.target.value);
                const server = inLink(e.target.value)?.server;
                if (server && place.own) setAddress(shown(server));
              }}
            />
          </div>
          {place.own && (
            <div className="grid gap-2">
              <Label htmlFor="address">Endereço</Label>
              <Input
                id="address"
                value={address}
                required
                maxLength={200}
                placeholder={shown(place.standard)}
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="address-help"
                onChange={(e) => setAddress(e.target.value)}
              />
              <p id="address-help" className="text-xs text-silver">
                Vem preenchido quando você cola o link.
              </p>
            </div>
          )}
          <p role="alert" className="text-sm text-red empty:hidden">
            {error}
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={busy}>{busy ? "Conectando…" : "Conectar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// The person signs in and permits on the platform's own page, and comes back here.
function LoginDialog({ pkg, onClose }: { pkg: Package | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (pkg) setError(""), setBusy(false);
  }, [pkg]);
  return (
    <Dialog open={!!pkg} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true), setError("");
            try {
              const { url } = await api<{ url: string }>(`/api/plugins/${encodeURIComponent(pkg!.id)}/connect`, { method: "POST" });
              window.location.assign(url);
            } catch (x) {
              setError((x as Error).message), setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Conectar {pkg?.name}</DialogTitle>
            <DialogDescription>{pkg && shown(pkg.connect!.server)} se abre para você entrar e permitir. Depois você volta para cá.</DialogDescription>
          </DialogHeader>
          {pkg?.connect?.own && (
            <p className="text-sm text-silver">
              Usa outro servidor?{" "}
              <Link to={`/plugins/${pkg.plugin}`} onClick={onClose} className="text-yellow underline underline-offset-4">
                Troque nas configurações
              </Link>
            </p>
          )}
          <p role="alert" className="text-sm text-red empty:hidden">
            {error}
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={busy}>{busy ? "Abrindo…" : "Continuar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function JobRow({ job, online, onDrop }: { job: Job; online: boolean; onDrop: () => void }) {
  const doing = job.what === "install" ? "Instalando" : "Removendo";
  const failed = job.state === "failed";
  return (
    <li className={`notch-sm flex items-center gap-3 px-4 py-2.5 ${failed ? "bg-card" : "bg-yellow/10"}`} role="status">
      <PixelIcon name="plugin" dot={2} className={`shrink-0 ${failed ? "text-red" : "animate-pulse text-yellow"}`} />
      <div className="min-w-0 flex-1 text-sm">
        <span className={`font-semibold ${failed ? "" : "text-yellow"}`}>
          {failed ? `${job.name}: não deu certo` : `${doing} ${job.name}`}
        </span>
        {failed && <div className="text-xs text-red">{job.why}</div>}
        {!failed && !online && <div className="text-xs text-silver">O gadget está offline: começa quando ele ligar.</div>}
      </div>
      <Button variant="ghost" size="icon" aria-label={failed ? "Dispensar" : "Desistir"} onClick={onDrop}>
        <X />
      </Button>
    </li>
  );
}

// Any repository on GitHub whose release has a .pockon.
function LinkDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (link: string) => Promise<void> }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) setLink(""), setError("");
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true), setError("");
            await onAdd(link).catch((x: Error) => setError(x.message));
            setBusy(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>Instalar por um link</DialogTitle>
            <DialogDescription>O repositório de quem fez o plugin. Antes de instalar, você vê o que ele pede.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="plugin-link">Endereço no GitHub</Label>
            <Input
              id="plugin-link"
              value={link}
              maxLength={300}
              placeholder="github.com/fulano/plugin"
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby="plugin-link-error"
              onChange={(e) => setLink(e.target.value)}
              autoFocus
            />
            <p id="plugin-link-error" role="alert" className="text-sm text-red empty:hidden">
              {error}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={busy || !link.trim()}>{busy ? "Buscando…" : "Continuar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// What it asks for comes before the button: accepting here is accepting it on the gadget, when the project signed it.
function InstallDialog({
  pkg,
  gadgets,
  onClose,
  onInstall,
}: {
  pkg: Package | null;
  gadgets: Gadget[];
  onClose: () => void;
  onInstall: (ids: string[]) => Promise<void>;
}) {
  const able = gadgets.filter((g) => g.plugins);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const at = pkg ? able.map((g) => ({ g, ...standsOn(g, pkg) })) : [];
  const left = at.filter((x) => x.to !== "none" && x.to !== "wait");
  const updates = left.length > 0 && left.every((x) => x.to === "update");
  // Chosen from the start: the only one there is to choose, and the ones with an older version.
  const start = (left.length === 1 ? left : left.filter((x) => x.to === "update")).map((x) => x.g.id).join();
  useEffect(() => {
    if (pkg) setChosen(start ? start.split(",") : []);
  }, [pkg, start]);
  const done = able.length > 0 && !left.length;

  return (
    <Dialog open={!!pkg} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        {pkg && (
          <>
            <DialogHeader>
              <div className="flex items-center gap-4 text-left">
                <PixelArt art={pkg.icon} dot={3} className="shrink-0" />
                <div>
                  <DialogTitle>
                    {done ? (at.some((x) => x.to === "wait") ? `${pkg.name} já está a caminho` : `${pkg.name} já está instalado`) : `${updates ? "Atualizar" : "Instalar"} ${pkg.name}?`}
                  </DialogTitle>
                  <DialogDescription>
                    Versão {pkg.version}, de {pkg.author}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
            {pkg.signed ? (
              <p className="flex items-center gap-2 text-sm text-silver">
                <ShieldCheck className="size-4 text-yellow" aria-hidden /> Revisado pelo Pockon
              </p>
            ) : (
              <p className="notch-sm flex gap-3 bg-raised px-3.5 py-3 text-sm">
                <Info className="mt-0.5 size-4 shrink-0 text-silver" aria-hidden />
                <span>
                  Não revisado pelo Pockon{pkg.source && <>, veio de <b className="break-words">github.com/{pkg.source}</b></>}. Instale se
                  confia em quem fez. O gadget também vai perguntar na tela dele.
                </span>
              </p>
            )}
            <div>
              <h4 className="text-sm font-semibold">{pkg.permissions.length ? "Ele quer:" : "Ele não pede para usar nada."}</h4>
              <ul className="mt-2 grid gap-1.5 text-sm">
                {pkg.permissions.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-yellow" aria-hidden /> {p.words}
                  </li>
                ))}
              </ul>
            </div>
            {!able.length ? (
              <p className="text-sm text-silver">Nenhum gadget instala plugins por aqui ainda: atualize o Pockon dele primeiro.</p>
            ) : (
              (able.length > 1 || done) && (
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-semibold">{done ? "Nos seus gadgets" : "Em quais gadgets?"}</legend>
                  {at.map(({ g, to, has }) =>
                    to === "none" || to === "wait" ? (
                      <div key={g.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                        <Check className={`size-5 shrink-0 p-0.5 ${to === "none" ? "text-yellow" : "invisible"}`} aria-hidden />
                        {g.name}
                        <span className="text-xs text-silver">{to === "none" ? `versão ${pkg.version} já instalada` : "instalando"}</span>
                      </div>
                    ) : (
                      <label key={g.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                        <Checkbox
                          className="size-5"
                          checked={chosen.includes(g.id)}
                          onCheckedChange={(v) => setChosen((c) => (v === true ? [...c, g.id] : c.filter((x) => x !== g.id)))}
                        />
                        {g.name}
                        {has && <span className="text-xs text-silver">{to === "update" ? `atualiza da ${has.version}` : `tem a ${has.version}`}</span>}
                      </label>
                    ),
                  )}
                </fieldset>
              )
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>
                {done ? "Fechar" : "Cancelar"}
              </Button>
              {!done && (
                <Button
                  disabled={busy || !chosen.length}
                  onClick={async () => {
                    setBusy(true);
                    await onInstall(chosen);
                    setBusy(false);
                  }}
                >
                  {updates ? "Permitir e atualizar" : "Permitir e instalar"}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
