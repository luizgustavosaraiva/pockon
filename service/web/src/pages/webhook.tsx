// One webhook: its address, what came last, and the notice made of it.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Plus, Send, Webhook as Icon } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";
import { Code } from "@/components/code";
import { type Choice, GadgetPicker } from "@/components/gadget-picker";
import { Page } from "@/components/page";
import { when } from "@/components/reach";
import { TemplateField, type TemplateHandle } from "@/components/template-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { WebhookFull } from "@/components/webhooks";
import { api } from "@/lib/api";
import { send } from "@/lib/brain";
import { fill, uses, without } from "@/lib/fields";
import * as q from "@/lib/queries";

const MANY = 12; // fields, before a search is worth its place

export function WebhookPage() {
  const id = useParams().id!;
  const client = useQueryClient();
  const { data: h, error } = useQuery(q.webhook(id));
  const sample = useMutation({
    mutationFn: () => api<WebhookFull>(`/api/webhooks/${id}/sample`, send("POST")),
    onSuccess: (now) => client.setQueryData(q.webhook(id).queryKey, now),
    onError: (e) => void toast.error(e.message),
  });
  const back = (
    <Button asChild variant="ghost">
      <Link to="/desenvolvedor/api/webhooks">
        <ArrowLeft /> Webhooks
      </Link>
    </Button>
  );
  if (!h)
    return (
      <Page title="WEBHOOK" action={back}>
        {error && <p className="text-orange">{error.message}</p>}
      </Page>
    );
  return (
    <Page title={h.name} action={back}>
      <section className="notch grid grid-cols-[minmax(0,1fr)] gap-3 bg-card p-5">
        <h2 className="font-semibold">Endereço</h2>
        <p className="text-sm text-silver">Cole no sistema que vai avisar. Quem tem este endereço consegue mandar avisos: não publique.</p>
        {h.url ? <Code>{h.url}</Code> : <p className="text-sm text-orange">Este endereço não pode mais ser mostrado, mas continua funcionando. Se precisar dele de novo, crie outro webhook.</p>}
      </section>
      {h.fields.length ? (
        <Notice key={h.id} h={h} />
      ) : (
        <section className="notch mt-4 flex flex-col items-center gap-3 bg-card px-6 py-12 text-center">
          <Icon className="size-9 text-yellow" aria-hidden />
          <h2 className="text-lg font-semibold">Esperando o primeiro envio</h2>
          <p className="max-w-md text-sm text-silver">Mande um teste pelo seu sistema. O que chegar aparece aqui, e você escolhe o que vai para o gadget.</p>
          <Button variant="secondary" disabled={sample.isPending} onClick={() => sample.mutate()}>
            <Send /> Usar um exemplo
          </Button>
        </section>
      )}
    </Page>
  );
}

function Notice({ h }: { h: WebhookFull }) {
  const client = useQueryClient();
  const gadgets = useQuery(q.connections).data?.gadgets ?? [];
  const [title, setTitle] = useState(h.title ?? "");
  const [body, setBody] = useState(h.body);
  const [only, setOnly] = useState(h.only);
  const [choice, setChoice] = useState<Choice>(h.gadgets);
  const [find, setFind] = useState("");
  // A field goes where the person was last writing.
  const titleBox = useRef<TemplateHandle>(null), bodyBox = useRef<TemplateHandle>(null);
  const [at, setAt] = useState<"title" | "body">(h.title ? "body" : "title");

  const failed = (e: Error) => void toast.error(e.message);
  const save = useMutation({
    mutationFn: () => api<WebhookFull>(`/api/webhooks/${h.id}`, send("PATCH", { title, body, only, gadgets: choice })),
    onSuccess: (now) => {
      client.setQueryData(q.webhook(h.id).queryKey, now);
      void client.invalidateQueries({ queryKey: q.webhooks.queryKey, exact: true });
      toast.success("Pronto: o próximo envio já avisa assim.");
    },
    onError: failed,
  });
  const test = useMutation({
    mutationFn: () => api(`/api/webhooks/${h.id}/test`, send("POST", { title, body })),
    onSuccess: () => void toast.success("Aviso enviado aos gadgets escolhidos."),
    onError: failed,
  });

  const pick = (path: string) => {
    if (uses(title, path) || uses(body, path)) return setTitle(without(title, path)), setBody(without(body, path));
    const writing = (at === "title" ? titleBox : bodyBox).current?.insert(path);
    if (at === "title" && !writing) setAt("body");
  };
  const value = (path: string) => h.fields.find((f) => f.path === path)?.value ?? "";
  const seen = h.fields.filter((f) => `${f.path} ${f.value}`.toLowerCase().includes(find.trim().toLowerCase()));
  const paths = [...new Set([...(only ? [only.path] : []), ...h.fields.map((f) => f.path)])];
  const saved = JSON.stringify([title, body, only, choice]) === JSON.stringify([h.title ?? "", h.body, h.only, h.gadgets]);
  const bad = !title.trim() || choice?.length === 0 || (!!only && !only.value.trim());

  return (
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
      <section className="notch bg-card p-5">
        <h2 className="font-semibold">O que chegou</h2>
        <p className="mt-1 text-sm text-silver">{when(h.lastAt)}. Toque em um campo para usar no aviso.</p>
        {h.fields.length > MANY && <Input className="mt-3" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Procurar um campo" aria-label="Procurar um campo" />}
        <ul className="mt-3 grid max-h-[32rem] grid-cols-[minmax(0,1fr)] gap-1.5 overflow-y-auto">
          {seen.map((f, i) => {
            const on = uses(title, f.path) || uses(body, f.path);
            return (
              <li key={`${f.path}:${i}`}>
                {/* Pressed without taking the focus: the person goes on writing after the field. */}
                <button type="button" aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(f.path)} className="notch-sm flex min-h-11 w-full items-center gap-3 bg-raised px-3 py-2 text-left text-sm outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs text-silver">{f.path}</span>
                    <span className="block truncate">{f.value || "(vazio)"}</span>
                  </span>
                  {on ? <Check className="size-4 shrink-0 text-yellow" aria-hidden /> : <Plus className="size-4 shrink-0 text-silver" aria-hidden />}
                </button>
              </li>
            );
          })}
          {!seen.length && <li className="text-sm text-silver">Nenhum campo com esse texto.</li>}
        </ul>
      </section>
      <section className="notch grid grid-cols-[minmax(0,1fr)] gap-4 bg-card p-5">
        <h2 className="font-semibold">O aviso</h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label id="notice-title-label">Título</Label>
          <TemplateField ref={titleBox} id="notice-title" value={title} onChange={setTitle} onFocus={() => setAt("title")} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label id="notice-body-label">Texto</Label>
          <TemplateField ref={bodyBox} id="notice-body" value={body} onChange={setBody} onFocus={() => setAt("body")} lines />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <label className="flex items-start justify-between gap-3 text-sm">
            <span>
              Avisar só às vezes
              <span className="block text-silver">Os outros envios ficam no registro, sem som.</span>
            </span>
            <Switch checked={!!only} onCheckedChange={(on) => setOnly(on ? (h.only ?? { path: paths[0]!, value: value(paths[0]!) }) : null)} />
          </label>
          {only && (
            <div className="grid items-center gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <Select value={only.path} onValueChange={(path) => setOnly({ path, value: value(path) })}>
                <SelectTrigger className="w-full min-w-0 font-mono text-xs" aria-label="Campo que decide">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paths.map((p) => (
                    <SelectItem key={p} value={p} className="font-mono text-xs">
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span>é</span>
              <Input value={only.value} maxLength={300} aria-label="Valor que faz avisar" onChange={(e) => setOnly({ ...only, value: e.target.value })} />
            </div>
          )}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label htmlFor="notice-gadgets">Com quais gadgets?</Label>
          <GadgetPicker id="notice-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
        </div>
        <div>
          <h3 className="text-sm font-semibold">No gadget</h3>
          <div className="mt-2 bg-black p-5 break-words" data-testid="preview">
            <div className="text-sm text-silver">{h.name}</div>
            <div className="text-lg font-semibold">{fill(title, h.fields, 60) || h.name}</div>
            <div className="mt-1 text-sm whitespace-pre-line">{fill(body, h.fields, 280)}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={save.isPending || bad || saved} onClick={() => save.mutate()}>
            Salvar
          </Button>
          <Button variant="secondary" disabled={test.isPending || !title.trim()} onClick={() => test.mutate()}>
            <Send /> Testar no gadget
          </Button>
          {!h.ready && <p className="w-full text-sm text-silver">Até você salvar, o que chega fica só aqui, sem avisar.</p>}
        </div>
      </section>
    </div>
  );
}
