import { tr, decimal, useI18n } from "@/lib/i18n";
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
  bytes >= 1_000_000 ? tr("text.mb", { value: decimal(bytes / 1_000_000) }) : tr("text.kb", { value: Math.ceil(bytes / 1000) });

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
export const whose = (state: State, c: Connection) => (c.gadget ? (state.gadgets.find((g) => g.id === c.gadget)?.name ?? "Gadget") : tr("gadget_picker.all_gadgets_2"));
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
  useI18n();
  return (
    <AlertDialog open={!!c} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("plugins.disconnect_confirm", { name: c?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {tr("plugins.this_will_disconnect")} {c && shown(c.server)}{c && (c.gadget ? tr("plugins.only_on", { value: whose(state, c) }) : tr("plugins.on_all_gadgets_without_their"))}{tr("plugins.you_can_reconnect_at_any")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-paper hover:bg-destructive/90" onClick={() => c && onDisconnect(c)}>
            {tr("plugins.disconnect")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** How the person's account stands on the plugin's server. `server`: where it is to connect now. */
export function standing(server: string, c?: Connection) {
  if (!c) return tr("plugins.connect_your_account_to_get", { value: shown(server) });
  if (c.lost) return tr("plugins.your_connection_to_expired_connect", { value: shown(c.server) });
  if (c.server !== server) return tr("plugins.still_connected_to_reconnect_to", { value: shown(c.server), other: shown(server) });
  return tr("plugins.connected_to", { value: shown(c.server) });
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
  useI18n();
  if (there.length < 2) return null;
  return (
    <div className="grid gap-2">
      <Label htmlFor="for">{tr("plugins.which_gadget")}</Label>
      <Select value={to} onValueChange={setTo}>
        <SelectTrigger id="for" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {there.map((g) => (
            <SelectItem key={g.id} value={g.id}>
              {tr("plugins.only")} {g.name}
            </SelectItem>
          ))}
          <SelectItem value={ALL}>{tr("gadget_picker.all_gadgets_2")}</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-silver">{to === ALL ? tr("plugins.they_share_an_account") : tr("plugins.only_this_gadget_receives_updates")}</p>
    </div>
  );
}

/** What to connect. `gadget`: the one it is for, null for all of them; without it, the first that has no account. */
export type Connecting = { pkg: Package; gadget?: string | null };
type Dialogs = { state: State; pkg: Package; gadget?: string | null; onClose: () => void };
export function ConnectDialog({ of, state, onClose }: { of: Connecting | null; state: State; onClose: () => void }) {
  useI18n();
  if (!of) return null;
  const p = { ...of, state, onClose };
  return of.pkg.connect?.code ? <CodeDialog key={of.pkg.id} {...p} /> : <LoginDialog key={of.pkg.id} {...p} />;
}

/** How to connect it, in the package's words. The first step opens the person's own server when the platform keeps one. */
export function Steps({ steps, name, hosted }: { steps: Step[]; name: string; hosted?: string }) {
  useI18n();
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
  useI18n();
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
          placeholder={tr("plugins.yourname")}
          aria-label={tr("plugins.your_name_on", { value: after.slice(1) })}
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
        {tr("plugins.open")} {name}
      </Button>
    </div>
  );
}

// The platform shows a link or a code, and the person brings it here. The link has the address in it.
function CodeDialog({ state, pkg, gadget, onClose }: Dialogs) {
  useI18n();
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
            if (place.own && !place.pair && !server) return setWrites(true), setError(tr("plugins.enter_the_address_of_your", { value: pkg.name }));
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
              <DialogTitle>{tr("plugins.connect")} {pkg.name}</DialogTitle>
              <DialogDescription>{steps ? tr("plugins.about_30_seconds") : (place.help ?? tr("plugins.copy_the_link_or_code", { value: pkg.name }))}</DialogDescription>
            </div>
          </DialogHeader>
          {steps && <Steps steps={steps} name={pkg.name} hosted={place.hosted} />}
          <div className="grid gap-2">
            <Label htmlFor="code">{place.pair ? tr("plugins.link_or_code") : tr("plugins.app_link")}</Label>
            <Input
              id="code"
              value={typed}
              required
              maxLength={4096}
              placeholder={place.pair ? tr("plugins.paste_what_you_copied_here") : tr("plugins.paste_the_link_you_copied")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="code-help"
              onChange={(e) => (setTyped(e.target.value), setError(""))}
            />
            <p id="code-help" aria-live="polite" className="text-xs text-silver empty:hidden">
              {found ? (
                <span className="text-paper">
                  ✓ {pkg.name} {tr("plugins.found")} {shown(found)}
                </span>
              ) : (
                place.own &&
                !place.pair &&
                !writes && (
                  <>
                    {tr("plugins.the_address_is_in_the")}{" "}
                    <button type="button" className="text-paper underline underline-offset-4" onClick={() => setWrites(true)}>
                      {tr("plugins.enter_address")}
                    </button>
                  </>
                )
              )}
            </p>
          </div>
          {place.own && writes && !found && (
            <div className="grid gap-2">
              <Label htmlFor="address">{tr("ai.address")}</Label>
              <Input
                id="address"
                value={address}
                required={!place.pair}
                autoFocus
                maxLength={200}
                placeholder={place.hosted ? shown(place.hosted.replace("{name}", tr("plugins.yourname"))) : shown(place.standard)}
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
              {tr("ai.cancel")}
            </Button>
            <Button disabled={busy}>{busy ? tr("plans.connecting") : tr("plans.connect")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// The person signs in and permits on the platform's own page, and comes back here.
function LoginDialog({ state, pkg, gadget, onClose }: Dialogs) {
  useI18n();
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
            <DialogTitle>{tr("plans.connect")} {pkg.name}</DialogTitle>
            <DialogDescription>{shown(pkg.connect!.server)} {tr("plugins.will_open_so_you_can")}</DialogDescription>
          </DialogHeader>
          <ForWhich {...to} />
          {pkg.connect?.own && (
            <p className="text-sm text-silver">
              {tr("plugins.using_another_server")}{" "}
              <Link to={`/plugins/${pkg.plugin}/ajustes`} onClick={onClose} className="text-yellow underline underline-offset-4">
                {tr("plugins.change_it_in_settings")}
              </Link>
            </p>
          )}
          <p role="alert" className="text-sm text-red empty:hidden">
            {error}
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              {tr("ai.cancel")}
            </Button>
            <Button disabled={busy}>{busy ? tr("plugins.opening") : tr("plugins.continue")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function JobRow({ job, online, onDrop }: { job: Job; online: boolean; onDrop: () => void }) {
  useI18n();
  const doing = job.what === "install" ? tr("plugins.installing") : tr("plugins.removing");
  const failed = job.state === "failed";
  return (
    <li className={`notch-sm flex items-center gap-3 px-4 py-2.5 ${failed ? "bg-card" : "bg-yellow/10"}`} role="status">
      <PixelIcon name="plugin" dot={2} className={`shrink-0 ${failed ? "text-red" : "animate-pulse text-yellow"}`} />
      <div className="min-w-0 flex-1 text-sm">
        <span className={`font-semibold ${failed ? "" : "text-yellow"}`}>
          {failed ? tr("plugins.failed", { value: job.name }) : `${doing} ${job.name}`}
        </span>
        {failed && <div className="text-xs text-red">{job.why}</div>}
        {!failed && !online && <div className="text-xs text-silver">{tr("plugins.the_gadget_is_offline_this")}</div>}
      </div>
      <Button variant="ghost" size="icon" aria-label={failed ? tr("plugins.dismiss") : tr("plugins.cancel")} onClick={onDrop}>
        <X />
      </Button>
    </li>
  );
}

// Any repository on GitHub whose release has a .pockon.
export function LinkDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (link: string) => Promise<void> }) {
  useI18n();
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
            <DialogTitle>{tr("plugins.install_from_a_link")}</DialogTitle>
            <DialogDescription>{tr("plugins.the_plugin_authors_repository_you")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="plugin-link">{tr("plugins.github_url")}</Label>
            <Input
              id="plugin-link"
              value={link}
              maxLength={300}
              placeholder={tr("plugins.repository_example")}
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
              {tr("ai.cancel")}
            </Button>
            <Button disabled={busy || !link.trim()}>{busy ? tr("plugins.loading") : tr("plugins.continue")}</Button>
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
  useI18n();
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
                    {done ? (at.some((x) => x.to === "wait") ? tr("plugins.is_already_on_the_way", { value: pkg.name }) : tr("plugins.is_already_installed", { value: pkg.name })) : tr(updates ? "plugins.update_confirm" : "plugins.install_confirm", { name: pkg.name })}
                  </DialogTitle>
                  <DialogDescription>
                    {tr("plugins.version")} {pkg.version}{tr("plugins.by")} {pkg.author}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
            {pkg.signed ? (
              <p className="flex items-center gap-2 text-sm text-silver">
                <ShieldCheck className="size-4 text-yellow" aria-hidden /> {tr("plugins.reviewed_by_pockon")}
              </p>
            ) : (
              <p className="notch-sm flex gap-3 bg-raised px-3.5 py-3 text-sm">
                <Info className="mt-0.5 size-4 shrink-0 text-silver" aria-hidden />
                <span>
                  {tr("plugins.not_reviewed_by_pockon")}{pkg.source && <>{tr("plugins.from")} <b className="break-words">github.com/{pkg.source}</b></>}{tr("plugins.install_only_if_you_trust")}
                </span>
              </p>
            )}
            <div>
              <h4 className="text-sm font-semibold">{pkg.permissions.length ? tr("plugins.requested_permissions") : tr("plugins.no_permissions_requested")}</h4>
              <ul className="mt-2 grid gap-1.5 text-sm">
                {pkg.permissions.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-yellow" aria-hidden /> {p.words}
                  </li>
                ))}
              </ul>
            </div>
            {!able.length ? (
              <p className="text-sm text-silver">{tr("plugins.no_gadgets_support_installing_plugins")}</p>
            ) : (
              (able.length > 1 || done) && (
                <fieldset className="grid gap-2">
                  <legend className="mb-2 text-sm font-semibold">{done ? tr("plugins.on_your_gadgets") : tr("plugins.which_gadgets")}</legend>
                  {at.map(({ g, to, has }) =>
                    to === "none" || to === "wait" ? (
                      <div key={g.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                        <Check className={`size-5 shrink-0 p-0.5 ${to === "none" ? "text-yellow" : "invisible"}`} aria-hidden />
                        {g.name}
                        <span className="text-xs text-silver">{to === "none" ? tr("plugins.version_already_installed", { value: pkg.version }) : tr("plugins.installing_2")}</span>
                      </div>
                    ) : (
                      <label key={g.id} className="flex flex-wrap items-center gap-x-3 text-sm">
                        <Checkbox
                          className="size-5"
                          checked={chosen.includes(g.id)}
                          onCheckedChange={(v) => setChosen((c) => (v === true ? [...c, g.id] : c.filter((x) => x !== g.id)))}
                        />
                        {g.name}
                        {has && <span className="text-xs text-silver">{to === "update" ? tr("plugins.updates_from", { value: has.version }) : tr("plugins.has", { value: has.version })}</span>}
                      </label>
                    ),
                  )}
                </fieldset>
              )
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>
                {done ? tr("plugins.close") : tr("ai.cancel")}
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
                  {updates ? tr("plugins.allow_and_update") : tr("plugins.allow_and_install")}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
