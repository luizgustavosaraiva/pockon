import { rich, tr, relative, decimal, percent, useI18n } from "@/lib/i18n";
// Dispositivos, the dashboard's start: the person's gadgets, adding one with the code its screen shows, finding one (it rings),
// renaming and removing.
import { BellRing, Download, MoreHorizontal, Pencil, Plus, Square, Unlink } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Page } from "@/components/page";
import { PixelIcon } from "@/components/pixel";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import * as q from "@/lib/queries";

export type Device = {
  id: string;
  name: string;
  board: string;
  version: string;
  battery: number | null;
  charging: boolean | null;
  wifi: { ssid: string; rssi: number | null } | null;
  ip: string | null;
  online: boolean;
  lastSeenAt: string | null;
  update: { version: string; size: number } | null;
  updating: { state: "requested" | "downloading" | "failed" | "done"; version: string; why: string | null; at: string | null } | null;
  find:
    | { ringing: true; since: string }
    | { ringing: false; endedHow: "touch" | "button" | "timeout" | "dashboard"; endedAt: string | null }
    | null;
};

// How the last "find" ended, shown for a while under the button.
const ENDED: Record<string, string> = {
  get touch() { return tr("devices.someone_tapped_the_gadget_screen"); },
  get button() { return tr("devices.someone_pressed_a_button_on"); },
  get timeout() { return tr("devices.the_sound_stopped_automatically_after"); },
  get dashboard() { return tr("devices.you_stopped_the_sound_from"); },
};
const ENDED_SHOWN_MS = 10 * 60 * 1000;

export function DevicesPage() {
  useI18n();
  const { data: devices, error } = useQuery(q.devices);
  const failed = error?.message;
  const client = useQueryClient();
  const changed = (d: Device) => client.setQueryData(q.devices.queryKey, (list) => list?.map((x) => (x.id === d.id ? d : x)));
  // A gadget that comes, goes or changes its name does so on every screen that lists them.
  const load = () => {
    for (const { queryKey } of [q.devices, q.plugins, q.connections]) void client.invalidateQueries({ queryKey });
  };
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [removing, setRemoving] = useState<Device | null>(null);

  const install = async (d: Device) => {
    try {
      const r = await api<{ device: Device }>(`/api/devices/${d.id}/update`, { method: "POST" });
      changed(r.device);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const ring = async (d: Device, on: boolean) => {
    try {
      const r = await api<{ device: Device }>(`/api/devices/${d.id}/find`, { method: on ? "POST" : "DELETE" });
      changed(r.device);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <Page
      title={tr("devices.devices")}
      text={tr("devices.your_gadgets_their_battery_network")}
      action={
        devices?.length ? (
          <Button onClick={() => setAdding(true)}>
            <Plus /> {tr("devices.add_gadget")}
          </Button>
        ) : undefined
      }
    >
        {failed && (
          <p role="alert" className="notch-sm mt-5 bg-raised px-4 py-3 text-sm">
            <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
            {failed} {tr("devices.the_list_will_return_automatically")}
          </p>
        )}

        {devices && devices.length === 0 && (
          <section className="notch mt-5 flex flex-col items-center gap-4 bg-card px-6 py-12 text-center">
            <PixelIcon name="wifi" dot={5} className="text-dim" />
            <h2 className="text-lg font-semibold">{tr("devices.no_gadgets_linked_to_your")}</h2>
            <p className="max-w-md text-sm text-silver">
              {rich("devices.pairing", { settings: <b className="text-paper">{tr("devices.settings_dashboard")}</b> })}
            </p>
            <Button size="lg" onClick={() => setAdding(true)}>
              <Plus /> {tr("devices.add_gadget")}
            </Button>
          </section>
        )}

        {!!devices?.length && (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {devices.map((d) => (
              <DeviceCard
                key={d.id}
                d={d}
                onRing={(on) => ring(d, on)}
                onUpdate={() => install(d)}
                onRename={() => setRenaming(d)}
                onRemove={() => setRemoving(d)}
              />
            ))}
          </ul>
        )}


      <AddDialog
        open={adding}
        onOpenChange={setAdding}
        onAdded={(d) => {
          setAdding(false);
          toast.success(tr("devices.is_linked_to_your_account", { value: d.name }));
          load();
        }}
      />
      <RenameDialog
        device={renaming}
        onClose={() => setRenaming(null)}
        onDone={() => {
          setRenaming(null);
          load();
        }}
      />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("devices.unlink", { name: removing?.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("devices.the_gadget_will_keep_working")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-paper hover:bg-destructive/90"
              onClick={async () => {
                const d = removing!;
                try {
                  await api(`/api/devices/${d.id}`, { method: "DELETE" });
                  toast.success(tr("devices.was_removed_from_your_account", { value: d.name }));
                } catch (e) {
                  toast.error((e as Error).message);
                }
                setRemoving(null);
                load();
              }}
            >
              {tr("devices.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}

function DeviceCard({
  d,
  onRing,
  onUpdate,
  onRename,
  onRemove,
}: {
  d: Device;
  onRing: (on: boolean) => void;
  onUpdate: () => void;
  onRename: () => void;
  onRemove: () => void;
}) {
  useI18n();
  return (
    <li className="notch flex flex-col gap-4 bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{d.name}</h3>
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span className={`inline-block size-2 ${d.online ? "bg-yellow" : "bg-dim"}`} aria-hidden />
            <span className={d.online ? "text-yellow" : "text-silver"}>
              {d.online ? tr("devices.online") : d.lastSeenAt ? tr("devices.last_seen", { value: ago(d.lastSeenAt) }) : tr("devices.never_connected")}
            </span>
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={tr("brain.reminder.options_for", { value: d.name })}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onRename}>
              <Pencil /> {tr("devices.rename")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove} className="text-red focus:text-red">
              <Unlink /> {tr("devices.remove_from_account")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
        <dt className="text-silver">{tr("devices.battery")}</dt>
        <dd className="flex items-center gap-2">
          {d.battery == null ? (
            "—"
          ) : (
            <>
              <PixelIcon name={batteryIcon(d.battery, d.charging)} dot={2} className={d.battery <= 15 ? "text-red" : "text-paper"} />
              {percent(d.battery / 100)}{d.charging ? tr("devices.charging") : ""}
            </>
          )}
        </dd>
        <dt className="text-silver">{tr("devices.wi_fi")}</dt>
        <dd className="min-w-0 truncate">
          {d.wifi ? `${d.wifi.ssid}${d.wifi.rssi != null ? ` · ${signal(d.wifi.rssi)}` : ""}` : "—"}
        </dd>
        <dt className="text-silver">{tr("plugins.version")}</dt>
        <dd>
          {d.version}
          {d.update ? <span className="text-yellow"> · {d.update.version} {tr("devices.available")}</span> : null}
        </dd>
        <dt className="text-silver">{tr("devices.board")}</dt>
        <dd className="truncate">{d.board}</dd>
      </dl>
      <UpdateRow d={d} onUpdate={onUpdate} />
      <FindRow d={d} onRing={onRing} />
    </li>
  );
}

const megabytes = (bytes: number) =>
  bytes >= 1_000_000 ? tr("text.mb", { value: decimal(bytes / 1_000_000) }) : tr("text.kb", { value: Math.ceil(bytes / 1000) });
const RECENT_MS = 10 * 60 * 1000;

// Updates: the gadget downloads the new version from the project's release, checks it and restarts into it.
function UpdateRow({ d, onUpdate }: { d: Device; onUpdate: () => void }) {
  useI18n();
  const u = d.updating;
  const recent = u?.at && Date.now() - new Date(u.at).getTime() < RECENT_MS;
  if (u && (u.state === "requested" || u.state === "downloading") && recent)
    return (
      <div className="notch-sm flex items-center gap-2 bg-yellow/10 px-4 py-3 text-sm font-semibold text-yellow" role="status">
        <Download className="size-4 animate-pulse" aria-hidden />
        {u.state === "requested" ? tr("devices.request_sent_the_gadget_will", { value: u.version }) : tr("devices.downloading_and_installing", { value: u.version })}
      </div>
    );
  const note =
    // Only about the version it runs: a gadget flashed by cable since then is past that note.
    u && recent && u.state === "failed" ? (
      <p className="text-sm text-red">{u.why ?? tr("devices.couldnt_install", { value: u.version })}</p>
    ) : u && recent && u.state === "done" && d.version === u.version ? (
      <p className="text-sm text-silver">{tr("devices.updated_to")} {u.version}.</p>
    ) : null;
  if (!d.update) return note;
  return (
    <div className="flex flex-col gap-2">
      <Button disabled={!d.online} onClick={onUpdate} className="self-start">
        <Download /> {tr("devices.update_to")} {d.update.version}
        <span className="font-normal opacity-80">· {megabytes(d.update.size)}</span>
      </Button>
      {!d.online ? (
        <p className="text-sm text-silver">{tr("devices.the_gadget_is_offline_it")}</p>
      ) : (
        note
      )}
    </div>
  );
}

// Find the gadget: it rings at full volume until someone stops it there or here.
function FindRow({ d, onRing }: { d: Device; onRing: (on: boolean) => void }) {
  useI18n();
  const f = d.find;
  if (f?.ringing)
    return (
      <div className="notch-sm flex items-center justify-between gap-3 bg-yellow/10 py-2 pr-2 pl-4" role="status">
        <span className="flex items-center gap-2 text-sm font-semibold text-yellow">
          <BellRing className="size-4 animate-pulse" aria-hidden /> {tr("devices.playing_on_the_gadget")}
        </span>
        <Button variant="secondary" onClick={() => onRing(false)}>
          <Square /> {tr("brain.agenda.stop")}
        </Button>
      </div>
    );
  const ended = f && f.endedAt && Date.now() - new Date(f.endedAt).getTime() < ENDED_SHOWN_MS ? ENDED[f.endedHow] : null;
  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" disabled={!d.online} onClick={() => onRing(true)} className="self-start">
        <BellRing /> {tr("devices.play_sound_to_find")}
      </Button>
      {!d.online ? (
        <p className="text-sm text-silver">{tr("devices.the_gadget_is_offline_it_2")}</p>
      ) : ended ? (
        <p className="text-sm text-silver">{ended}</p>
      ) : null}
    </div>
  );
}

function AddDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onAdded: (d: Device) => void;
}) {
  useI18n();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setCode(""), setName(""), setError(null);
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ device: Device }>("/api/devices/pair", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, name: name.trim() || undefined }),
      });
      onAdded(r.device);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  const digits = code.replace(/\D/g, "").slice(0, 6);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{tr("devices.add_gadget")}</DialogTitle>
            <DialogDescription>
              {tr("devices.open_settings_dashboard_on_the")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code" className="text-silver">
              {tr("plans.code")}
            </Label>
            <Input
              id="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="000 000"
              value={digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits}
              onChange={(e) => setCode(e.target.value)}
              className="h-14 text-center font-mono text-2xl tracking-[0.3em]"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="devname" className="text-silver">
              {tr("devices.name_optional")}
            </Label>
            <Input id="devname" placeholder={tr("devices.example_office_desk")} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="notch-sm bg-raised px-3.5 py-3 text-sm">
              <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" size="lg" className="w-full" disabled={busy || digits.length !== 6}>
              {busy ? tr("devices.linking") : tr("devices.link_to_my_account")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ device, onClose, onDone }: { device: Device | null; onClose: () => void; onDone: () => void }) {
  useI18n();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (device) setName(device.name), setError(null);
  }, [device]);
  return (
    <Dialog open={!!device} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api(`/api/devices/${device!.id}`, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name }),
              });
              onDone();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{tr("devices.rename")}</DialogTitle>
          </DialogHeader>
          <Input aria-label={tr("keys.name")} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          {error && <p className="text-sm text-red">{error}</p>}
          <DialogFooter>
            <Button type="submit" className="w-full sm:w-auto">
              {tr("ai.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function batteryIcon(pct: number, charging: boolean | null): string {
  if (charging) return "battery-charging";
  return pct > 60 ? "battery-full" : pct > 20 ? "battery-half" : "battery-low";
}

function signal(rssi: number): string {
  return rssi >= -60 ? tr("devices.strong_signal") : rssi >= -72 ? tr("devices.good_signal") : tr("devices.weak_signal");
}

function ago(iso: string): string {
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (s > -60) return tr("devices.just_now");
  if (s > -3600) return relative(Math.round(s / 60), "minute");
  if (s > -86400) return relative(Math.round(s / 3600), "hour");
  return relative(Math.round(s / 86400), "day");
}
