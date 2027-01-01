import { tr, useI18n } from "@/lib/i18n";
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
  useI18n();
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
      <p className="max-w-xl text-sm text-silver">{tr("brain.services.connect_a_service_and_ask")}</p>
      {(came || failed) && (
        <div role="status" className="notch-sm flex flex-wrap items-center gap-3 bg-raised px-4 py-3 text-sm">
          <p className="min-w-0 flex-1">{came ? tr("brain.services.is_connected_review_what_it", { value: came.title }) : failed}</p>
          <Button variant="ghost" size="sm" onClick={() => setParams({}, { replace: true })}>
            {tr("brain.services.got_it")}
          </Button>
        </div>
      )}
      {!!data.length && (
        <section>
          <h2 className="font-semibold">{tr("brain.services.connected")}</h2>
        <ul className="mt-2 grid gap-2">
          {data.map((s) => (
            <li key={s.id} className="notch-sm grid gap-3 bg-card px-4 py-3">
              <div className="flex items-center gap-3">
                <Tile name={s.title} logo={logoOf(readyAt(s.url)?.id)} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold break-words">{s.title}</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs break-all text-silver">
                    {hostOf(s.url)}
                    {!s.on && <Tag>{tr("brain.services.off")}</Tag>}
                  </p>
                </div>
                <Switch aria-label={tr("brain.services.use", { value: s.title })} checked={s.on} onCheckedChange={(on) => void change(`/services/${s.id}`, send("PATCH", { on }))} />
              </div>
              {s.lost && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="min-w-0 flex-1 text-sm text-orange">{s.how === "key" ? tr("brain.services.the_key_is_no_longer") : tr("brain.services.sign_in_is_no_longer")} {tr("brain.services.pockon_wont_use_this_service")}</p>
                  <Button size="sm" className="h-10" disabled={busy === s.id} onClick={() => void again(s)}>
                    <Link2 /> {tr("brain.services.reconnect")}
                  </Button>
                </div>
              )}
              <Tools key={String(came?.id === s.id)} s={s} open={came?.id === s.id} onRules={(rules) => void change(`/services/${s.id}`, send("PATCH", { rules }))} />
              <div className="flex flex-wrap items-center gap-y-1 text-xs text-silver">
                <span>{tr("brain.services.actions_checked_on")} {when(s.checkedAt)}</span>
                <span className="ml-auto flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr("brain.services.check_actions_for", { value: s.title })}
                    disabled={busy === s.id}
                    onClick={async () => {
                      setBusy(s.id);
                      await change(`/services/${s.id}/refresh`, send("POST"), tr("brain.services.actions_checked"));
                      setBusy(null);
                    }}
                  >
                    <RefreshCw className={busy === s.id ? "animate-spin" : ""} />
                  </Button>
                  {s.how !== "open" && !s.lost && (
                    <Button variant="ghost" size="icon" aria-label={s.how === "key" ? tr("brain.services.replace_key_for", { value: s.title }) : tr("brain.services.sign_in_to_again", { value: s.title })} onClick={() => void again(s)}>
                      <Pencil />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr("agents.disconnect", { value: s.title })}
                    onClick={() =>
                      setAsked({
                        title: tr("brain.services.disconnect", { value: s.title }),
                        text: tr("brain.services.pockon_immediately_loses_access_and"),
                        button: tr("plugins.disconnect"),
                        run: () => void change(`/services/${s.id}`, send("DELETE"), tr("agents.disconnected", { value: s.title })),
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
  useI18n();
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
  useI18n();
  const [look, setLook] = useState("");
  const typed = look.trim(), words = ADDRESS.test(typed) ? [] : plain(typed).split(/\s+/).filter(Boolean);
  const has = new Set(connected.map((s) => readyAt(s.url)?.id));
  const groups = READY.map((g) => ({ ...g, services: g.services.filter((r) => !has.has(r.id) && words.every((w) => plain(`${r.name} ${r.about} ${g.group}`).includes(w))) })).filter((g) => g.services.length);
  return (
    <section>
      <h2 className="font-semibold">{tr("brain.services.ready_to_connect")}</h2>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.length > 1) onOther(typed);
        }}
      >
        <Input type="search" className="bg-card" aria-label={tr("brain.services.find_a_service_or_paste")} placeholder={tr("brain.services.find_a_service_or_paste")} autoComplete="off" value={look} onChange={(e) => setLook(e.target.value)} />
        {ADDRESS.test(typed) && (
          <Button type="submit" className="h-11">
            <Link2 /> {tr("plans.connect")}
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
                <Button size="sm" variant="secondary" className="h-10" aria-label={tr("brain.services.connect", { value: r.name })} onClick={() => onPick(r)}>
                  {tr("plans.connect")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="notch-sm mt-6 flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3 text-sm">
        <span>{groups.length || !words.length ? tr("brain.services.cant_find_it_any_service") : tr("brain.services.isnt_on_this_list_try", { value: typed })}</span>
        <Button variant="ghost" onClick={() => onOther(typed)}>
          {words.length ? <Search /> : <Plus />} {words.length ? tr("brain.services.search_public_directory") : tr("brain.services.paste_an_address")}
        </Button>
      </div>
    </section>
  );
}

// Before the service's own page opens: what happens there, and what to ask for after.
function Permit({ r, onClose, onDone }: { r: Ready | null; onClose: () => void; onDone: (c: Connected) => Promise<void> }) {
  useI18n();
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
            <DialogTitle>{tr("brain.services.connect_2")} {r.name}</DialogTitle>
          </div>
          <DialogDescription>{tr("brain.services.sign_in_and_grant_access")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 text-sm">
          <p className="font-semibold">{tr("brain.services.then_ask_your_gadget")}</p>
          {r.asks.map((a) => (
            <p key={a} className="notch-sm bg-raised px-3 py-2">
              {tr("text.quoted", { value: a })}
            </p>
          ))}
          <p className="mt-2 text-silver">{tr("brain.services.pockon_can_read_on_its")}</p>
          {why && (
            <p role="alert" className="text-orange">
              {why}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {tr("brain.services.not_now")}
          </Button>
          <Button disabled={busy} onClick={() => void go()}>
            <Link2 /> {busy ? tr("plugins.opening") : tr("plugins.continue")} <ExternalLink />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SOME = 12; // with more than these, a box to look for one

function Tools({ s, open: first, onRules }: { s: Service; open: boolean; onRules: (rules: Record<string, Rule>) => void }) {
  useI18n();
  const [open, setOpen] = useState(first);
  const [look, setLook] = useState("");
  const words = plain(look).split(/\s+/).filter(Boolean);
  const list = s.tools.filter((t) => words.every((w) => plain(`${t.title} ${t.name} ${t.about}`).includes(w)));
  const n = (rule: Rule) => s.tools.filter((t) => t.rule === rule).length;
  const changed = s.tools.some((t) => t.changed);
  if (!s.tools.length) return <p className="text-sm text-silver">{tr("brain.services.this_service_offers_no_actions")}</p>;
  return (
    <div className="grid gap-3">
      <button type="button" aria-expanded={open} className="flex min-h-10 items-center gap-2 text-left text-sm" onClick={() => setOpen(!open)}>
        <ChevronDown className={`size-4 shrink-0 text-dim transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
        <span>
          {tr("brain.services.summary", { free: n("free"), n: n("ask") })}
          {n("off") > 0 && tr("brain.services.disabled", { value: n("off") })}
        </span>
        {changed && <Tag strong>{tr("brain.services.changed")}</Tag>}
      </button>
      {open && (
        <>
          {s.tools.length > SOME && <Input type="search" aria-label={tr("brain.services.search_actions", { value: s.title })} placeholder={tr("brain.services.find_an_action")} value={look} onChange={(e) => setLook(e.target.value)} />}
          <ul className="grid gap-2">
            {list.map((t) => (
              <li key={t.name} className="notch-sm grid gap-3 bg-raised px-4 py-3 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center">
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold break-words">
                    {t.title}
                    {t.erases && <Tag>{tr("brain.services.can_delete")}</Tag>}
                  </h3>
                  {t.about && <p className="mt-1 line-clamp-2 text-xs break-words text-silver">{t.about}</p>}
                  {t.changed && <p className="mt-1 text-xs text-orange">{tr("brain.services.the_service_changed_this_action")}</p>}
                  {t.rule === "free" && !t.reads && <p className="mt-1 text-xs text-orange">{tr("brain.services.makes_changes_without_asking_even")}</p>}
                </div>
                <Select value={t.rule} onValueChange={(v) => onRules({ [t.name]: v as Rule })}>
                  <SelectTrigger className="w-full" aria-label={tr("brain.services.what_to_do_with", { value: t.title })}>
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
          {!list.length && <p className="text-sm text-silver">{tr("brain.services.no_actions_match_your_search")}</p>}
        </>
      )}
    </div>
  );
}

function Connect({ start, onClose, onDone }: { start: string | null; onClose: () => void; onDone: (r: Connected) => Promise<void> }) {
  useI18n();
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
          <DialogTitle>{tr("brain.services.connect_a_service")}</DialogTitle>
          <DialogDescription>{url ? tr("brain.services.requires_a_key", { value: url }) : tr("brain.services.if_sign_in_is_required")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {!url ? (
            <div className="grid gap-1">
              <Label htmlFor="service-text">{tr("brain.services.name_or_address")}</Label>
              <div className="flex gap-2">
                <Input id="service-text" placeholder={tr("brain.services.notion_or_https_mcp_example")} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
                <Button type="submit" disabled={text.trim().length < 2 || !!busy || isFetching}>
                  {ADDRESS.test(text.trim()) ? <Link2 /> : <Search />} {ADDRESS.test(text.trim()) ? tr("plans.connect") : tr("brain.memory.search")}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-1">
                <Label htmlFor="service-key">{tr("brain.services.key")}</Label>
                <Input id="service-key" type="password" autoComplete="off" value={more.key} onChange={set("key")} />
                <p className="text-xs text-silver">{tr("brain.services.create_it_on_the_services")}</p>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer py-1 text-silver">{tr("brain.services.advanced")}</summary>
                <div className="mt-2 grid gap-4">
                  <div className="grid gap-1">
                    <Label htmlFor="service-header">{tr("brain.services.key_header")}</Label>
                    <Input id="service-header" placeholder="Authorization" value={more.header} onChange={set("header")} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-1">
                      <Label htmlFor="service-client">{tr("brain.services.your_oauth_client")}</Label>
                      <Input id="service-client" placeholder="client id" autoComplete="off" value={more.clientId} onChange={set("clientId")} />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor="service-secret">{tr("brain.services.client_secret")}</Label>
                      <Input id="service-secret" type="password" autoComplete="off" value={more.clientSecret} onChange={set("clientSecret")} />
                    </div>
                  </div>
                  <div className="grid gap-1">
                    <p className="text-xs text-silver">{tr("brain.services.redirect_url_to_paste_into")}</p>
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
                <p className="animate-pulse text-sm text-silver">{tr("brain.services.searching")}</p>
              ) : error ? (
                <p className="text-sm text-orange">{(error as Error).message}</p>
              ) : !found?.length ? (
                <p className="text-sm text-silver">{tr("brain.services.no_match_in_the_public")}</p>
              ) : (
                <>
                  <p className="text-xs text-silver">{tr("brain.services.the_service_operator_receives_what")}</p>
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
                {tr("plans.back")}
              </Button>
              <Button type="submit" disabled={!!busy || !(more.key.trim() || more.clientId.trim())}>
                {busy ? tr("plans.connecting") : tr("plans.connect")}
              </Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Found({ f, busy, onPick }: { f: Listed; busy: string | null; onPick: () => void }) {
  useI18n();
  return (
    <li>
      <button type="button" disabled={!!busy} className="notch-sm grid w-full gap-1 bg-raised px-4 py-3 text-left text-sm hover:bg-secondary disabled:opacity-60" onClick={onPick}>
        <span className="flex flex-wrap items-center gap-2 font-semibold break-words">
          {f.title}
          {busy === f.url && <span className="animate-pulse text-xs text-silver">{tr("brain.services.connecting")}</span>}
        </span>
        <span className={`flex items-center gap-1.5 text-xs break-all ${f.named ? "text-yellow" : "text-silver"}`}>
          {f.named ? <BadgeCheck className="size-4 shrink-0" aria-hidden /> : <Globe className="size-4 shrink-0" aria-hidden />}
          {f.own ? tr("brain.services.published_by", { value: f.site }) : tr("brain.services.third_party_at", { value: f.site, other: hostOf(f.url) })}
        </span>
        {f.about && <span className="line-clamp-2 text-xs text-silver">{f.about}</span>}
      </button>
    </li>
  );
}

function NewKey({ s, onClose, onDone }: { s: Service | null; onClose: () => void; onDone: (r: Connected) => Promise<void> }) {
  useI18n();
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
          <DialogTitle>{tr("brain.services.new_key_for")} {s?.title}</DialogTitle>
          <DialogDescription>{tr("brain.services.the_previous_key_is_removed")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="service-new-key">{tr("brain.services.key")}</Label>
            <Input id="service-new-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !key.trim()}>
              {busy ? tr("ai.checking") : tr("brain.services.replace")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
