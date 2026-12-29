// Serviços: what the person connects for Pockon to use outside (docs/brain.md, "Services"), and what each may do alone.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, ChevronDown, ExternalLink, Globe, Link2, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { Code } from "@/components/code";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { type Listed, plain, RULE, type Rule, send, type Service, useChange, when } from "@/lib/brain";
import * as q from "@/lib/queries";
import { type Logo, logoOf, READY, type Ready, readyAt } from "@/lib/ready-services";
import { type Asked, Confirm, Tag } from "./parts";

type Connected = { go?: string; service?: Service };
const ADDRESS = /^https?:\/\/|^[^\s/]+\.[^\s/]+\/|^[^\s/]+\.[a-z]{2,}$/i;
const hostOf = (url: string) => new URL(url).host;

export function ServicesTab() {
  const { data } = useQuery(q.services);
  const change = useChange();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams(); // how the login went, when the browser comes back from the service
  const [adding, setAdding] = useState<string | null>(null); // what the dialog starts with
  const [picked, setPicked] = useState<Ready | null>(null);
  const [keying, setKeying] = useState<Service | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return null;
  const came = data.find((s) => s.id === params.get("conectado")), failed = params.get("erro");
  const arrived = async (r: Connected) => {
    if (r.go) return window.location.assign(r.go);
    await client.invalidateQueries({ queryKey: ["brain"] });
    setAdding(null), setPicked(null), setKeying(null);
    if (r.service) setParams({ conectado: r.service.id }, { replace: true });
  };
  const again = async (s: Service) => {
    if (s.how === "key") return setKeying(s);
    setBusy(s.id);
    try {
      await arrived(await api<Connected>(`/api/brain/services/${s.id}/connect`, send("POST", {})));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  return (
    <div className="grid gap-4">
      <p className="max-w-xl text-sm text-silver">Ligue um serviço e peça no gadget. O que só lê, ele faz sozinho. O que muda alguma coisa pede o seu sim em um cartão.</p>
      {(came || failed) && (
        <div role="status" className="notch-sm flex flex-wrap items-center gap-3 bg-raised px-4 py-3 text-sm">
          <p className="min-w-0 flex-1">{came ? `${came.title} está conectado. Confira abaixo o que ele pode fazer.` : failed}</p>
          <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
            Entendi
          </Button>
        </div>
      )}
      {!!data.length && (
        <section>
          <h2 className="font-semibold">Conectados</h2>
        <ul className="mt-2 grid gap-2">
          {data.map((s) => (
            <li key={s.id} className="notch-sm grid gap-3 bg-card px-4 py-3">
              <div className="flex items-center gap-3">
                <Tile name={s.title} logo={logoOf(readyAt(s.url)?.id)} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold break-words">{s.title}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs break-all text-silver">
                    {hostOf(s.url)}
                    {!s.on && <Tag>desligado</Tag>}
                  </p>
                </div>
                <Switch aria-label={`Usar ${s.title}`} checked={s.on} onCheckedChange={(on) => void change(`/services/${s.id}`, send("PATCH", { on }))} />
              </div>
              {s.lost && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="min-w-0 flex-1 text-sm text-orange">{s.how === "key" ? "Não aceita mais a chave." : "Não aceita mais a entrada."} O Pockon não usa este serviço até você conectar de novo.</p>
                  <Button size="sm" className="h-10" disabled={busy === s.id} onClick={() => void again(s)}>
                    <Link2 /> Conectar de novo
                  </Button>
                </div>
              )}
              <Tools key={String(came?.id === s.id)} s={s} open={came?.id === s.id} onRules={(rules) => void change(`/services/${s.id}`, send("PATCH", { rules }))} />
              <div className="flex flex-wrap items-center gap-y-1 text-xs text-silver">
                <span>ações conferidas em {when(s.checkedAt)}</span>
                <span className="ml-auto flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Conferir as ações de ${s.title}`}
                    disabled={busy === s.id}
                    onClick={async () => {
                      setBusy(s.id);
                      await change(`/services/${s.id}/refresh`, send("POST"), "Ações conferidas.");
                      setBusy(null);
                    }}
                  >
                    <RefreshCw className={busy === s.id ? "animate-spin" : ""} />
                  </Button>
                  {s.how !== "open" && !s.lost && (
                    <Button variant="ghost" size="icon" aria-label={s.how === "key" ? `Trocar a chave de ${s.title}` : `Entrar de novo em ${s.title}`} onClick={() => void again(s)}>
                      <Pencil />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Desconectar ${s.title}`}
                    onClick={() =>
                      setAsked({
                        title: `Desconectar ${s.title}?`,
                        text: "O Pockon perde o acesso na hora, e as suas escolhas para as ações somem. No serviço, nada muda.",
                        button: "Desconectar",
                        run: () => void change(`/services/${s.id}`, send("DELETE"), `${s.title} foi desconectado.`),
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        </section>
      )}
      <Directory connected={data} onPick={setPicked} onOther={setAdding} />
      <Permit key={`permit ${picked?.id}`} r={picked} onClose={() => setPicked(null)} onDone={arrived} />
      <Connect key={`add ${adding}`} start={adding} onClose={() => setAdding(null)} onDone={arrived} />
      <NewKey key={`key ${keying?.id}`} s={keying} onClose={() => setKeying(null)} onDone={arrived} />
      <Confirm ask={asked} onClose={() => setAsked(null)} />
    </div>
  );
}

function Tile({ name, logo }: { name: string; logo?: Logo }) {
  return (
    <span className="notch-sm grid size-10 shrink-0 place-items-center bg-raised font-bold text-yellow" aria-hidden>
      {logo ? (
        <svg viewBox={logo.box} className="size-5 fill-paper">
          <path d={logo.d} />
        </svg>
      ) : (
        name[0]
      )}
    </span>
  );
}

// The ones that connect with a button. Any other is found by its name or its address.
function Directory({ connected, onPick, onOther }: { connected: Service[]; onPick: (r: Ready) => void; onOther: (text: string) => void }) {
  const [look, setLook] = useState("");
  const typed = look.trim(), words = ADDRESS.test(typed) ? [] : plain(typed).split(/\s+/).filter(Boolean);
  const has = new Set(connected.map((s) => readyAt(s.url)?.id));
  const groups = READY.map((g) => ({ ...g, services: g.services.filter((r) => !has.has(r.id) && words.every((w) => plain(`${r.name} ${r.about} ${g.group}`).includes(w))) })).filter((g) => g.services.length);
  return (
    <section>
      <h2 className="font-semibold">Prontos para conectar</h2>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.length > 1) onOther(typed);
        }}
      >
        <Input type="search" className="bg-card" aria-label="Procurar um serviço, ou colar um endereço" placeholder="Procurar um serviço, ou colar um endereço" autoComplete="off" value={look} onChange={(e) => setLook(e.target.value)} />
        {ADDRESS.test(typed) && (
          <Button type="submit" className="h-11">
            <Link2 /> Conectar
          </Button>
        )}
      </form>
      {groups.map((g) => (
        <div key={g.group} className="mt-6">
          <h3 className="text-sm text-silver">{g.group}</h3>
          <ul className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 md:grid-cols-[repeat(2,minmax(0,1fr))]">
            {g.services.map((r) => (
              <li key={r.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
                <Tile name={r.name} logo={logoOf(r.id)} />
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold">{r.name}</h4>
                  <p className="text-xs text-silver">{r.about}</p>
                </div>
                <Button size="sm" variant="secondary" className="h-10" aria-label={`Conectar ${r.name}`} onClick={() => onPick(r)}>
                  Conectar
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="notch-sm mt-6 flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3 text-sm">
        <span>{groups.length || !words.length ? "Não achou? Qualquer serviço com um servidor MCP pela internet serve." : `“${typed}” não está nesta lista, mas pode estar na lista pública.`}</span>
        <Button variant="ghost" onClick={() => onOther(typed)}>
          {words.length ? <Search /> : <Plus />} {words.length ? "Procurar na lista pública" : "Colar um endereço"}
        </Button>
      </div>
    </section>
  );
}

// Before the service's own page opens: what happens there, and what to ask for after.
function Permit({ r, onClose, onDone }: { r: Ready | null; onClose: () => void; onDone: (c: Connected) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  if (!r) return null;
  const go = async () => {
    setBusy(true), setWhy("");
    try {
      await onDone(await api<Connected>("/api/brain/services", send("POST", { url: r.url })));
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <Tile name={r.name} logo={logoOf(r.id)} />
            <DialogTitle>Conectar: {r.name}</DialogTitle>
          </div>
          <DialogDescription>A página do serviço abre, você entra lá e permite. O Pockon não vê a sua senha.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          <p className="font-semibold">Depois, peça no gadget:</p>
          {r.asks.map((a) => (
            <p key={a} className="notch-sm bg-raised px-3 py-2">
              “{a}”
            </p>
          ))}
          <p className="mt-2 text-silver">Consultar ele faz sozinho. Criar, mudar ou apagar aparece no gadget para você aprovar. Dá para mudar isso depois.</p>
          {why && (
            <p role="alert" className="text-orange">
              {why}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Agora não
          </Button>
          <Button disabled={busy} onClick={() => void go()}>
            <Link2 /> {busy ? "Abrindo…" : "Continuar"} <ExternalLink />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SOME = 12; // with more than these, a box to look for one

function Tools({ s, open: first, onRules }: { s: Service; open: boolean; onRules: (rules: Record<string, Rule>) => void }) {
  const [open, setOpen] = useState(first);
  const [look, setLook] = useState("");
  const words = plain(look).split(/\s+/).filter(Boolean);
  const list = s.tools.filter((t) => words.every((w) => plain(`${t.title} ${t.name} ${t.about}`).includes(w)));
  const n = (rule: Rule) => s.tools.filter((t) => t.rule === rule).length;
  const changed = s.tools.some((t) => t.changed);
  if (!s.tools.length) return <p className="text-sm text-silver">Este serviço não oferece nenhuma ação.</p>;
  return (
    <div className="grid gap-3">
      <button type="button" aria-expanded={open} className="flex min-h-10 items-center gap-2 text-left text-sm" onClick={() => setOpen(!open)}>
        <ChevronDown className={`size-4 shrink-0 text-dim transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
        <span>
          {n("free")} sem pedir, {n("ask")} {n("ask") === 1 ? "pede" : "pedem"} o seu sim
          {n("off") > 0 && `, ${n("off")} fora de uso`}
        </span>
        {changed && <Tag strong>mudou</Tag>}
      </button>
      {open && (
        <>
          {s.tools.length > SOME && <Input type="search" aria-label={`Procurar nas ações de ${s.title}`} placeholder="Procurar uma ação" value={look} onChange={(e) => setLook(e.target.value)} />}
          <ul className="grid gap-2">
            {list.map((t) => (
              <li key={t.name} className="notch-sm grid gap-3 bg-raised px-4 py-3 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center">
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold break-words">
                    {t.title}
                    {t.erases && <Tag>pode apagar</Tag>}
                  </h3>
                  {t.about && <p className="mt-1 line-clamp-2 text-xs break-words text-silver">{t.about}</p>}
                  {t.changed && <p className="mt-1 text-xs text-orange">O serviço mudou esta ação depois da sua escolha: voltou a pedir o seu sim.</p>}
                  {t.rule === "free" && !t.reads && <p className="mt-1 text-xs text-orange">Muda coisas sem perguntar, mesmo quando um texto de fora pedir.</p>}
                </div>
                <Select value={t.rule} onValueChange={(v) => onRules({ [t.name]: v as Rule })}>
                  <SelectTrigger className="w-full" aria-label={`O que fazer com ${t.title}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(RULE).map(([id, name]) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            ))}
          </ul>
          {!list.length && <p className="text-sm text-silver">Nenhuma ação com essas palavras.</p>}
        </>
      )}
    </div>
  );
}

function Connect({ start, onClose, onDone }: { start: string | null; onClose: () => void; onDone: (r: Connected) => Promise<void> }) {
  const [text, setText] = useState(start ?? "");
  const [look, setLook] = useState(start && !ADDRESS.test(start) ? start : ""); // a name is looked for at once
  const [url, setUrl] = useState<string | null>(null); // the one chosen, once it wants more than the address
  const [more, setMore] = useState({ key: "", header: "", clientId: "", clientSecret: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const { data: found, isFetching, error } = useQuery(q.findServices(look));
  const set = (k: keyof typeof more) => (e: React.ChangeEvent<HTMLInputElement>) => setMore({ ...more, [k]: e.target.value });

  const connect = async (to: string, wantsKey = false) => {
    setWhy("");
    if (wantsKey && !url) return setUrl(to);
    setBusy(to);
    try {
      await onDone(await api<Connected>("/api/brain/services", send("POST", { url: to, ...(url ? more : {}) })));
    } catch (e) {
      const { message, code } = e as Error & { code?: string };
      setWhy(message);
      if (code === "client" || code === "key") setUrl(to);
    }
    setBusy(null);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = text.trim();
    if (url) void connect(url);
    else if (ADDRESS.test(typed)) void connect(typed);
    else setLook(typed), setWhy("");
  };
  return (
    <Dialog open={start !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Conectar um serviço</DialogTitle>
          <DialogDescription>{url ? `${url} pede uma chave.` : "Se ele pedir para entrar, a página dele abre aqui mesmo e você permite lá."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {!url ? (
            <div className="grid gap-1">
              <Label htmlFor="service-text">Nome ou endereço</Label>
              <div className="flex gap-2">
                <Input id="service-text" placeholder="Notion, ou https://mcp.exemplo.com/mcp" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" disabled={text.trim().length < 2 || !!busy || isFetching}>
                  {ADDRESS.test(text.trim()) ? <Link2 /> : <Search />} {ADDRESS.test(text.trim()) ? "Conectar" : "Procurar"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-1">
                <Label htmlFor="service-key">Chave</Label>
                <Input id="service-key" type="password" autoComplete="off" value={more.key} onChange={set("key")} />
                <p className="text-xs text-silver">Você cria no site do serviço. Dê a ela só o que o Pockon precisa. Fica cifrada no seu servidor.</p>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer py-1 text-silver">Avançado</summary>
                <div className="mt-2 grid gap-4">
                  <div className="grid gap-1">
                    <Label htmlFor="service-header">Cabeçalho da chave</Label>
                    <Input id="service-header" placeholder="Authorization" value={more.header} onChange={set("header")} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-1">
                      <Label htmlFor="service-client">Cliente OAuth seu</Label>
                      <Input id="service-client" placeholder="client id" autoComplete="off" value={more.clientId} onChange={set("clientId")} />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor="service-secret">Segredo do cliente</Label>
                      <Input id="service-secret" type="password" autoComplete="off" value={more.clientSecret} onChange={set("clientSecret")} />
                    </div>
                  </div>
                  <div className="grid gap-1">
                    <p className="text-xs text-silver">Endereço de retorno, para colar no cliente que você criar lá:</p>
                    <Code>{`${window.location.origin}/api/brain/services/connected`}</Code>
                  </div>
                </div>
              </details>
            </>
          )}
          {why && (
            <p role="alert" className="text-sm text-orange">
              {why}
            </p>
          )}
          {!url && look && (
            <div className="grid gap-2" aria-live="polite">
              {isFetching ? (
                <p className="animate-pulse text-sm text-silver">Procurando…</p>
              ) : error ? (
                <p className="text-sm text-orange">{(error as Error).message}</p>
              ) : !found?.length ? (
                <p className="text-sm text-silver">Nada com esse nome na lista pública. Procure no site do serviço por “MCP” e cole o endereço.</p>
              ) : (
                <>
                  <p className="text-xs text-silver">Quem cuida do serviço recebe o que o Pockon mandar. Qualquer um pode usar o nome de outro: confira o endereço.</p>
                  <ul className="grid gap-2">
                    {found.map((f) => (
                      <Found key={f.url} f={f} busy={busy} onPick={() => void connect(f.url, f.keyed)} />
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {url && (
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => (setUrl(null), setWhy(""))}>
                Voltar
              </Button>
              <Button type="submit" disabled={!!busy || !(more.key.trim() || more.clientId.trim())}>
                {busy ? "Conectando…" : "Conectar"}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Found({ f, busy, onPick }: { f: Listed; busy: string | null; onPick: () => void }) {
  return (
    <li>
      <button type="button" disabled={!!busy} className="notch-sm grid w-full gap-1 bg-raised px-4 py-3 text-left text-sm hover:bg-secondary disabled:opacity-60" onClick={onPick}>
        <span className="flex flex-wrap items-center gap-2 font-semibold break-words">
          {f.title}
          {busy === f.url && <span className="animate-pulse text-xs text-silver">conectando…</span>}
        </span>
        <span className={`flex items-center gap-1.5 text-xs break-all ${f.named ? "text-yellow" : "text-silver"}`}>
          {f.named ? <BadgeCheck className="size-4 shrink-0" aria-hidden /> : <Globe className="size-4 shrink-0" aria-hidden />}
          {f.own ? `Publicado por ${f.site}` : `De outra pessoa: ${f.site}, em ${hostOf(f.url)}`}
        </span>
        {f.about && <span className="line-clamp-2 text-xs text-silver">{f.about}</span>}
      </button>
    </li>
  );
}

function NewKey({ s, onClose, onDone }: { s: Service | null; onClose: () => void; onDone: (r: Connected) => Promise<void> }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onDone(await api<Connected>(`/api/brain/services/${s!.id}/connect`, send("POST", { key: key.trim() })));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <Dialog open={!!s} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Chave nova para {s?.title}</DialogTitle>
          <DialogDescription>A de antes sai, e as suas escolhas para as ações continuam.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="service-new-key">Chave</Label>
            <Input id="service-new-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !key.trim()}>
              {busy ? "Conferindo…" : "Trocar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
