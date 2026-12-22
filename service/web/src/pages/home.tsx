// The dashboard's start: the person's gadgets, adding one with the code its screen shows, finding one (it rings),
// renaming and removing.
import { BellRing, Download, LogOut, MoreHorizontal, Pencil, Plus, Square, Unlink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AgentesChat } from "@/components/agentes-chat";
import { Integrations } from "@/components/integrations";
import { Logo, PixelIcon, PixelText } from "@/components/pixel";
import { Voice } from "@/components/voice";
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";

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
  touch: "Alguém tocou na tela do gadget e o som parou.",
  button: "Alguém apertou um botão do gadget e o som parou.",
  timeout: "Tocou por 2 minutos e parou sozinho.",
  dashboard: "Você parou o som pelo painel.",
};
const ENDED_SHOWN_MS = 10 * 60 * 1000;

export function HomePage({ user, onSignOut }: { user: { name: string; email: string }; onSignOut: () => void }) {
  const [voiceAt, setVoiceAt] = useState(0); // who answers changed: the voice's card reads it again
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Device | null>(null);
  const [removing, setRemoving] = useState<Device | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ devices: Device[] }>("/api/devices");
      setDevices(r.devices);
      setFailed(null);
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, []);

  // The gadgets send their status every minute: the list follows, every 2 seconds while one rings.
  // Every 2 seconds too while a gadget is updating, so its progress shows.
  const ringing =
    devices?.some((d) => d.find?.ringing || d.updating?.state === "requested" || d.updating?.state === "downloading") ??
    false;
  useEffect(() => {
    load();
    const t = setInterval(load, ringing ? 2_000 : 20_000);
    return () => clearInterval(t);
  }, [load, ringing]);

  const install = async (d: Device) => {
    try {
      const r = await api<{ device: Device }>(`/api/devices/${d.id}/update`, { method: "POST" });
      setDevices((list) => list?.map((x) => (x.id === d.id ? r.device : x)) ?? null);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const ring = async (d: Device, on: boolean) => {
    try {
      const r = await api<{ device: Device }>(`/api/devices/${d.id}/find`, { method: on ? "POST" : "DELETE" });
      setDevices((list) => list?.map((x) => (x.id === d.id ? r.device : x)) ?? null);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="min-h-dvh">
      <header className="border-b border-graphite">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo dot={3} />
            <PixelText text="POCKON" dot={3} />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-3 px-3" aria-label="Sua conta">
                <span className="notch-sm grid size-7 place-items-center bg-yellow text-sm font-bold text-lead">
                  {user.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="hidden text-silver sm:inline">{user.name}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuLabel className="font-normal">
                <div className="font-semibold text-paper">{user.name}</div>
                <div className="text-xs text-silver">{user.email}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={async () => {
                  await authClient.signOut();
                  onSignOut();
                }}
              >
                <LogOut /> Sair
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <PixelText text="GADGETS" dot={3} className="text-silver" />
          {!!devices?.length && (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Adicionar gadget
            </Button>
          )}
        </div>

        {failed && (
          <p role="alert" className="notch-sm mt-5 bg-raised px-4 py-3 text-sm">
            <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
            {failed} A lista volta sozinha quando o servidor responder.
          </p>
        )}

        {devices && devices.length === 0 && (
          <section className="notch mt-5 flex flex-col items-center gap-4 bg-card px-6 py-12 text-center">
            <PixelIcon name="wifi" dot={5} className="text-dim" />
            <h2 className="text-lg font-semibold">Nenhum gadget ligado à sua conta</h2>
            <p className="max-w-md text-sm text-silver">
              No gadget, abra <b className="text-paper">Ajustes › Painel</b>: ele mostra um código de 6 números. Digite o
              código aqui.
            </p>
            <Button size="lg" onClick={() => setAdding(true)}>
              <Plus /> Adicionar gadget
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

        <Voice key={voiceAt} />
        <AgentesChat onChange={() => setVoiceAt((n) => n + 1)} />
        <Integrations />
      </main>

      <AddDialog
        open={adding}
        onOpenChange={setAdding}
        onAdded={(d) => {
          setAdding(false);
          toast.success(`${d.name} está ligado à sua conta.`);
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
            <AlertDialogTitle>Remover {removing?.name} da sua conta?</AlertDialogTitle>
            <AlertDialogDescription>
              O gadget continua funcionando, mas sai do painel. Para ligar de novo, use o código que ele mostra em Ajustes ›
              Painel.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-paper hover:bg-destructive/90"
              onClick={async () => {
                const d = removing!;
                try {
                  await api(`/api/devices/${d.id}`, { method: "DELETE" });
                  toast.success(`${d.name} saiu da sua conta.`);
                } catch (e) {
                  toast.error((e as Error).message);
                }
                setRemoving(null);
                load();
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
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
  return (
    <li className="notch flex flex-col gap-4 bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{d.name}</h3>
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span className={`inline-block size-2 ${d.online ? "bg-yellow" : "bg-dim"}`} aria-hidden />
            <span className={d.online ? "text-yellow" : "text-silver"}>
              {d.online ? "Online" : d.lastSeenAt ? `Visto ${ago(d.lastSeenAt)}` : "Nunca conectou"}
            </span>
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Opções de ${d.name}`}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onRename}>
              <Pencil /> Renomear
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove} className="text-red focus:text-red">
              <Unlink /> Remover da conta
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
        <dt className="text-silver">Bateria</dt>
        <dd className="flex items-center gap-2">
          {d.battery == null ? (
            "—"
          ) : (
            <>
              <PixelIcon name={batteryIcon(d.battery, d.charging)} dot={2} className={d.battery <= 15 ? "text-red" : "text-paper"} />
              {d.battery}%{d.charging ? " · carregando" : ""}
            </>
          )}
        </dd>
        <dt className="text-silver">Wi-Fi</dt>
        <dd className="min-w-0 truncate">
          {d.wifi ? `${d.wifi.ssid}${d.wifi.rssi != null ? ` · ${signal(d.wifi.rssi)}` : ""}` : "—"}
        </dd>
        <dt className="text-silver">Versão</dt>
        <dd>
          {d.version}
          {d.update ? <span className="text-yellow"> · {d.update.version} disponível</span> : null}
        </dd>
        <dt className="text-silver">Placa</dt>
        <dd className="truncate">{d.board}</dd>
      </dl>
      <UpdateRow d={d} onUpdate={onUpdate} />
      <FindRow d={d} onRing={onRing} />
    </li>
  );
}

const megabytes = (bytes: number) =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(bytes / 1000)} KB`;
const RECENT_MS = 10 * 60 * 1000;

// Updates: the gadget downloads the new version from the project's release, checks it and restarts into it.
function UpdateRow({ d, onUpdate }: { d: Device; onUpdate: () => void }) {
  const u = d.updating;
  const recent = u?.at && Date.now() - new Date(u.at).getTime() < RECENT_MS;
  if (u && (u.state === "requested" || u.state === "downloading") && recent)
    return (
      <div className="notch-sm flex items-center gap-2 bg-yellow/10 px-4 py-3 text-sm font-semibold text-yellow" role="status">
        <Download className="size-4 animate-pulse" aria-hidden />
        {u.state === "requested" ? `Pedido enviado: o gadget vai baixar a ${u.version}` : `Baixando e instalando a ${u.version}`}
      </div>
    );
  const note =
    // Only about the version it runs: a gadget flashed by cable since then is past that note.
    u && recent && u.state === "failed" ? (
      <p className="text-sm text-red">{u.why ?? `A ${u.version} não foi instalada.`}</p>
    ) : u && recent && u.state === "done" && d.version === u.version ? (
      <p className="text-sm text-silver">Atualizado para a {u.version}.</p>
    ) : null;
  if (!d.update) return note;
  return (
    <div className="flex flex-col gap-2">
      <Button disabled={!d.online} onClick={onUpdate} className="self-start">
        <Download /> Atualizar para a {d.update.version}
        <span className="font-normal opacity-80">· {megabytes(d.update.size)}</span>
      </Button>
      {!d.online ? (
        <p className="text-sm text-silver">O gadget está offline: ele atualiza quando estiver ligado e com internet.</p>
      ) : (
        note
      )}
    </div>
  );
}

// Find the gadget: it rings at full volume until someone stops it there or here.
function FindRow({ d, onRing }: { d: Device; onRing: (on: boolean) => void }) {
  const f = d.find;
  if (f?.ringing)
    return (
      <div className="notch-sm flex items-center justify-between gap-3 bg-yellow/10 py-2 pr-2 pl-4" role="status">
        <span className="flex items-center gap-2 text-sm font-semibold text-yellow">
          <BellRing className="size-4 animate-pulse" aria-hidden /> Tocando no gadget
        </span>
        <Button variant="secondary" onClick={() => onRing(false)}>
          <Square /> Parar
        </Button>
      </div>
    );
  const ended = f && f.endedAt && Date.now() - new Date(f.endedAt).getTime() < ENDED_SHOWN_MS ? ENDED[f.endedHow] : null;
  return (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" disabled={!d.online} onClick={() => onRing(true)} className="self-start">
        <BellRing /> Tocar para encontrar
      </Button>
      {!d.online ? (
        <p className="text-sm text-silver">O gadget está offline: ele só toca quando estiver ligado e com internet.</p>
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
            <DialogTitle>Adicionar gadget</DialogTitle>
            <DialogDescription>
              No gadget, abra Ajustes › Painel e digite o código de 6 números que aparece na tela.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code" className="text-silver">
              Código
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
              Nome (opcional)
            </Label>
            <Input id="devname" placeholder="Ex.: Mesa do escritório" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="notch-sm bg-raised px-3.5 py-3 text-sm">
              <span className="mr-2 inline-block size-2 bg-red align-middle" aria-hidden />
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" size="lg" className="w-full" disabled={busy || digits.length !== 6}>
              {busy ? "Ligando…" : "Ligar à minha conta"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ device, onClose, onDone }: { device: Device | null; onClose: () => void; onDone: () => void }) {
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
            <DialogTitle>Renomear</DialogTitle>
          </DialogHeader>
          <Input aria-label="Nome" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          {error && <p className="text-sm text-red">{error}</p>}
          <DialogFooter>
            <Button type="submit" className="w-full sm:w-auto">
              Salvar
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
  return rssi >= -60 ? "sinal forte" : rssi >= -72 ? "sinal bom" : "sinal fraco";
}

const rtf = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });
function ago(iso: string): string {
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (s > -60) return "agora há pouco";
  if (s > -3600) return rtf.format(Math.round(s / 60), "minute");
  if (s > -86400) return rtf.format(Math.round(s / 3600), "hour");
  return rtf.format(Math.round(s / 86400), "day");
}
