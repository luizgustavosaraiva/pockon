// What the plugins' screens share (pages/plugins/): what the service says of them, and the dialogs that install one, connect
// it to its platform and bring one of the person's own. The gadget downloads and checks a plugin by itself.
import { Check, Info, ShieldCheck, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  // standard: the package's own server; hosted: where the platform keeps one for each person, at {name}; code: a code of the platform in place of its login page; help: where it shows it.
  connect: { server: string; standard: string; own: boolean; hosted?: string; code: boolean; pair?: boolean; help?: string } | null;
  shop?: Shop; // what the store shows of it, from its package
};
type Step = { do: string; more?: string };
type Shop = {
  category: string;
  tagline: string;
  about: string;
  does?: string[];
  needs?: string[];
  headline?: string;
  pitch?: string;
  steps?: Step[];
  banner: string | null;
  hero: string | null;
  screens: { url: string; round: boolean }[];
};
// gadget: the one it is for; null: all that have none of their own.
export type Connection = { plugin: string; gadget: string | null; name: string; server: string; lost: boolean; at: string };
export type Installed = { id: string; version: string; name: string; state: "on" | "off" | "failed" | "asks"; signed: boolean; size: number; update: string | null };
export type Job = { plugin: string; name: string; what: "install" | "remove"; state: "asked" | "done" | "failed"; why: string | null };
export type Gadget = { id: string; name: string; version: string; plugins: { free: number; list: Installed[] } | null; jobs: Job[] };
export type State = { packages: Package[]; gadgets: Gadget[]; connections: Connection[] };

/** An address as people say it: https goes without saying, plain http does not. */
export const shown = (server: string) => server.replace(/^https:\/\//, "");

export const size = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(bytes / 1000)} KB`;

/** What there is to do with this package on a gadget that installs from here. */
export function standsOn(g: Gadget, pkg: Package) {
  const has = g.plugins?.list.find((x) => x.id === pkg.plugin);
  if (g.jobs.some((j) => j.plugin === pkg.plugin && j.what === "install" && j.state === "asked")) return { to: "wait", has } as const;
  if (!has) return { to: "install", has } as const;
  if (has.version === pkg.version) return { to: "none", has } as const;
  return { to: has.update === pkg.id ? "update" : "change", has } as const;
}

const has = (g: Gadget, plugin: string) => !!g.plugins?.list.some((x) => x.id === plugin);
/** The connection a gadget uses: its own, or the one of all. */
export const usedBy = (state: State, plugin: string, gadget: string) =>
  state.connections.find((c) => c.plugin === plugin && c.gadget === gadget) ?? state.connections.find((c) => c.plugin === plugin && !c.gadget);
/** The gadgets with this plugin that have no account to use. */
export const without = (state: State, plugin: string) => state.gadgets.filter((g) => has(g, plugin) && !usedBy(state, plugin, g.id));
/** Whose a connection is, in words. */
export const whose = (state: State, c: Connection) => (c.gadget ? (state.gadgets.find((g) => g.id === c.gadget)?.name ?? "Gadget") : "Todos os gadgets");
export const pathOf = (c: Connection) => `/api/plugins/connections/${c.plugin}${c.gadget ? `?gadget=${encodeURIComponent(c.gadget)}` : ""}`;

/** Changes something of the plugins and shows what came of it. A failure is said, and gives nothing back. */
export function useChange() {
  const client = useQueryClient();
  return async (path: string, init: RequestInit) => {
    try {
      const state = await api<State & { added?: string }>(path, init);
      client.setQueryData(q.plugins.queryKey, state);
      return state;
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
}

export function DisconnectDialog({ state, connection: c, onClose, onDisconnect }: { state: State; connection: Connection | null; onClose: () => void; onDisconnect: (c: Connection) => void }) {
  return (
    <AlertDialog open={!!c} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Desconectar {c?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Ele deixa de falar com {c && shown(c.server)}{c && (c.gadget ? `, só em ${whose(state, c)}` : ", em todos os gadgets que não têm conta própria")}. Você pode conectar de novo quando quiser.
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

// What the link that a platform shows to connect an app has in it: the address and the code.
function inLink(text: string) {
  if (!URL.canParse(text.trim())) return null;
  const u = new URL(text.trim()), code = u.searchParams.get("code"), at = u.searchParams.get("url") ?? (/^https?:$/.test(u.protocol) ? u.origin : null);
  return code ? { code, server: at && URL.canParse(at) ? new URL(at).origin : null } : null;
}

// Each gadget has an account of its own, or uses the one of all. The first without one is the one to connect.
const ALL = "todos";
function useFor(state: State, plugin: string, first?: string | null) {
  const there = state.gadgets.filter((g) => has(g, plugin)), start = first === null ? ALL : (first ?? without(state, plugin)[0]?.id ?? there[0]?.id ?? ALL);
  const [to, setTo] = useState(start);
  return { there, to, setTo, gadget: to === ALL ? {} : { gadget: to } };
}
function ForWhich({ there, to, setTo }: ReturnType<typeof useFor>) {
  if (there.length < 2) return null;
  return (
    <div className="grid gap-2">
      <Label htmlFor="for">Para qual gadget?</Label>
      <Select value={to} onValueChange={setTo}>
        <SelectTrigger id="for" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {there.map((g) => (
            <SelectItem key={g.id} value={g.id}>
              Só {g.name}
            </SelectItem>
          ))}
          <SelectItem value={ALL}>Todos os gadgets</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-silver">{to === ALL ? "Eles usam a mesma conta." : "O que chega nesta conta só aparece nele."}</p>
    </div>
  );
}

/** What to connect. `gadget`: the one it is for, null for all of them; without it, the first that has no account. */
export type Connecting = { pkg: Package; gadget?: string | null };
type Dialogs = { state: State; pkg: Package; gadget?: string | null; onClose: () => void };
export function ConnectDialog({ of, state, onClose }: { of: Connecting | null; state: State; onClose: () => void }) {
  if (!of) return null;
  const p = { ...of, state, onClose };
  return of.pkg.connect?.code ? <CodeDialog key={of.pkg.id} {...p} /> : <LoginDialog key={of.pkg.id} {...p} />;
}

/** How to connect it, in the package's words. The first step opens the person's own server when the platform keeps one. */
export function Steps({ steps, name, hosted }: { steps: Step[]; name: string; hosted?: string }) {
  return (
    <ol className="grid list-decimal gap-4 pl-5 text-sm">
      {steps.map((s, i) => (
        <li key={s.do}>
          <strong className="font-semibold">{s.do}</strong> {s.more && <span className="text-silver">{s.more}</span>}
          {!i && hosted && <OpenHosted hosted={hosted} name={name} />}
        </li>
      ))}
    </ol>
  );
}

function OpenHosted({ hosted, name }: { hosted: string; name: string }) {
  const [mine, setMine] = useState("");
  const [before, after] = hosted.split("{name}") as [string, string];
  // The whole address may be pasted too.
  const who = mine.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[./].*$/, "");
  const ok = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(who);
  const open = () => ok && window.open(hosted.replace("{name}", who), "_blank", "noopener");
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <label className="flex h-11 min-w-0 notch-sm items-center bg-graphite px-3.5 text-silver in-data-[slot=dialog-content]:bg-background focus-within:inset-ring-2 focus-within:inset-ring-ring">
        <span aria-hidden>{before}</span>
        <input
          value={mine}
          placeholder="seunome"
          aria-label={`Seu nome em ${after.slice(1)}`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="field-sizing-content min-w-8 bg-transparent text-paper outline-none placeholder:text-muted-foreground"
          onChange={(e) => setMine(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), open())}
        />
        <span aria-hidden>{after}</span>
      </label>
      <Button type="button" variant="secondary" disabled={!ok} onClick={open}>
        Abrir o {name}
      </Button>
    </div>
  );
}

// The platform shows a link or a code, and the person brings it here. The link has the address in it.
function CodeDialog({ state, pkg, gadget, onClose }: Dialogs) {
  const to = useFor(state, pkg.plugin, gadget);
  const place = pkg.connect!, steps = pkg.shop?.steps;
  const [typed, setTyped] = useState("");
  const [address, setAddress] = useState(place.server === place.standard ? "" : shown(place.server));
  const [writes, setWrites] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const link = place.pair ? null : inLink(typed), found = place.own ? link?.server : null; // a pairing goes whole: only its translator reads it
  const json = { "content-type": "application/json" };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const server = found ? shown(found) : address.trim();
            if (place.own && !place.pair && !server) return setWrites(true), setError(`Escreva o endereço do seu ${pkg.name}, ou cole o link inteiro.`);
            setBusy(true), setError("");
            try {
              if (place.own && server) await api(`/api/plugins/settings/${pkg.plugin}`, { method: "PUT", headers: json, body: JSON.stringify({ server }) });
              const { url } = await api<{ url: string }>(`/api/plugins/${encodeURIComponent(pkg.id)}/connect`, {
                method: "POST",
                headers: json,
                body: JSON.stringify({ code: link?.code ?? typed.trim(), ...to.gadget }),
              });
              window.location.assign(url);
            } catch (x) {
              setError((x as Error).message), setBusy(false);
              if ((x as { code?: string }).code === "NEEDS_ADDRESS") setWrites(true);
            }
          }}
        >
          <DialogHeader className="flex-row items-center gap-4 text-left">
            <PixelArt art={pkg.icon} dot={3} className="shrink-0" />
            <div className="grid gap-1">
              <DialogTitle>Conectar o {pkg.name}</DialogTitle>
              <DialogDescription>{steps ? "Uns 30 segundos" : (place.help ?? `Copie o link ou o código que o ${pkg.name} mostra para conectar um aplicativo.`)}</DialogDescription>
            </div>
          </DialogHeader>
          {steps && <Steps steps={steps} name={pkg.name} hosted={place.hosted} />}
          <div className="grid gap-2">
            <Label htmlFor="code">{place.pair ? "Link ou código" : "Link do app"}</Label>
            <Input
              id="code"
              value={typed}
              required
              maxLength={4096}
              placeholder={place.pair ? "Cole aqui o que você copiou" : "Cole aqui o link que você copiou"}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="code-help"
              onChange={(e) => (setTyped(e.target.value), setError(""))}
            />
            <p id="code-help" aria-live="polite" className="text-xs text-silver empty:hidden">
              {found ? (
                <span className="text-paper">
                  ✓ {pkg.name} encontrado: {shown(found)}
                </span>
              ) : (
                place.own &&
                !place.pair &&
                !writes && (
                  <>
                    O endereço vem no link. Só tem o código?{" "}
                    <button type="button" className="text-paper underline underline-offset-4" onClick={() => setWrites(true)}>
                      Escrever o endereço
                    </button>
                  </>
                )
              )}
            </p>
          </div>
          {place.own && writes && !found && (
            <div className="grid gap-2">
              <Label htmlFor="address">Endereço</Label>
              <Input
                id="address"
                value={address}
                required={!place.pair}
                autoFocus
                maxLength={200}
                placeholder={place.hosted ? shown(place.hosted.replace("{name}", "seunome")) : shown(place.standard)}
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          )}
          <ForWhich {...to} />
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
function LoginDialog({ state, pkg, gadget, onClose }: Dialogs) {
  const to = useFor(state, pkg.plugin, gadget);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true), setError("");
            try {
              const { url } = await api<{ url: string }>(`/api/plugins/${encodeURIComponent(pkg.id)}/connect`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(to.gadget) });
              window.location.assign(url);
            } catch (x) {
              setError((x as Error).message), setBusy(false);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Conectar {pkg.name}</DialogTitle>
            <DialogDescription>{shown(pkg.connect!.server)} se abre para você entrar e permitir. Depois você volta para cá.</DialogDescription>
          </DialogHeader>
          <ForWhich {...to} />
          {pkg.connect?.own && (
            <p className="text-sm text-silver">
              Usa outro servidor?{" "}
              <Link to={`/plugins/${pkg.plugin}/ajustes`} onClick={onClose} className="text-yellow underline underline-offset-4">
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

export function JobRow({ job, online, onDrop }: { job: Job; online: boolean; onDrop: () => void }) {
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
export function LinkDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (link: string) => Promise<void> }) {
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
export function InstallDialog({
  pkg,
  gadgets,
  onClose,
}: {
  pkg: Package | null;
  gadgets: Gadget[];
  onClose: () => void;
}) {
  const change = useChange();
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
                    const done = await change(`/api/plugins/${encodeURIComponent(pkg.id)}/install`, {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ gadgets: chosen }),
                    });
                    setBusy(false);
                    if (done) onClose();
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
