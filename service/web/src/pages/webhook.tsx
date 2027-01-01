import { tr, useI18n } from "@/lib/i18n";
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
  useI18n();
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
        <ArrowLeft /> {tr("api.webhooks")}
      </Link>
    </Button>
  );
  if (!h)
    return (
      <Page title={tr("webhook.webhook")} action={back}>
        {error && <p className="text-orange">{error.message}</p>}
      </Page>
    );
  return (
    <Page title={h.name} action={back}>
      <section className="notch grid grid-cols-[minmax(0,1fr)] gap-3 bg-card p-5">
        <h2 className="font-semibold">{tr("ai.address")}</h2>
        <p className="text-sm text-silver">{tr("webhook.paste_this_into_the_sending")}</p>
        {h.url ? <Code>{h.url}</Code> : <p className="text-sm text-orange">{tr("webhook.this_address_can_no_longer")}</p>}
      </section>
      {h.fields.length ? (
        <Notice key={h.id} h={h} />
      ) : (
        <section className="notch mt-4 flex flex-col items-center gap-3 bg-card px-6 py-12 text-center">
          <Icon className="size-9 text-yellow" aria-hidden />
          <h2 className="text-lg font-semibold">{tr("webhook.waiting_for_the_first_request")}</h2>
          <p className="max-w-md text-sm text-silver">{tr("webhook.send_a_test_from_your")}</p>
          <Button variant="secondary" disabled={sample.isPending} onClick={() => sample.mutate()}>
            <Send /> {tr("webhook.use_an_example")}
          </Button>
        </section>
      )}
    </Page>
  );
}

function Notice({ h }: { h: WebhookFull }) {
  useI18n();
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
      toast.success(tr("webhook.ready_the_next_request_will"));
    },
    onError: failed,
  });
  const test = useMutation({
    mutationFn: () => api(`/api/webhooks/${h.id}/test`, send("POST", { title, body })),
    onSuccess: () => void toast.success(tr("webhook.notice_sent_to_the_selected")),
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
        <h2 className="font-semibold">{tr("webhook.received_data")}</h2>
        <p className="mt-1 text-sm text-silver">{when(h.lastAt)}{tr("webhook.tap_a_field_to_use")}</p>
        {h.fields.length > MANY && <Input className="mt-3" value={find} onChange={(e) => setFind(e.target.value)} placeholder={tr("webhook.find_a_field")} aria-label={tr("webhook.find_a_field")} />}
        <ul className="mt-3 grid max-h-[32rem] grid-cols-[minmax(0,1fr)] gap-1.5 overflow-y-auto">
          {seen.map((f, i) => {
            const on = uses(title, f.path) || uses(body, f.path);
            return (
              <li key={`${f.path}:${i}`}>
                {/* Pressed without taking the focus: the person goes on writing after the field. */}
                <button type="button" aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(f.path)} className="notch-sm flex min-h-11 w-full items-center gap-3 bg-raised px-3 py-2 text-left text-sm outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs text-silver">{f.path}</span>
                    <span className="block truncate">{f.value || tr("webhook.empty")}</span>
                  </span>
                  {on ? <Check className="size-4 shrink-0 text-yellow" aria-hidden /> : <Plus className="size-4 shrink-0 text-silver" aria-hidden />}
                </button>
              </li>
            );
          })}
          {!seen.length && <li className="text-sm text-silver">{tr("webhook.no_fields_match_this_text")}</li>}
        </ul>
      </section>
      <section className="notch grid grid-cols-[minmax(0,1fr)] gap-4 bg-card p-5">
        <h2 className="font-semibold">{tr("webhook.notice")}</h2>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label id="notice-title-label">{tr("webhook.title")}</Label>
          <TemplateField ref={titleBox} id="notice-title" value={title} onChange={setTitle} onFocus={() => setAt("title")} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label id="notice-body-label">{tr("webhook.text")}</Label>
          <TemplateField ref={bodyBox} id="notice-body" value={body} onChange={setBody} onFocus={() => setAt("body")} lines />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <label className="flex items-start justify-between gap-3 text-sm">
            <span>
              {tr("webhook.send_notices_only_sometimes")}
              <span className="block text-silver">{tr("webhook.other_requests_are_logged_silently")}</span>
            </span>
            <Switch checked={!!only} onCheckedChange={(on) => setOnly(on ? (h.only ?? { path: paths[0]!, value: value(paths[0]!) }) : null)} />
          </label>
          {only && (
            <div className="grid items-center gap-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <Select value={only.path} onValueChange={(path) => setOnly({ path, value: value(path) })}>
                <SelectTrigger className="w-full min-w-0 font-mono text-xs" aria-label={tr("webhook.field_to_check")}>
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
              <span>{tr("webhook.equals")}</span>
              <Input value={only.value} maxLength={300} aria-label={tr("webhook.value_that_triggers_a_notice")} onChange={(e) => setOnly({ ...only, value: e.target.value })} />
            </div>
          )}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <Label htmlFor="notice-gadgets">{tr("keys.which_gadgets")}</Label>
          <GadgetPicker id="notice-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
        </div>
        <div>
          <h3 className="text-sm font-semibold">{tr("brain.on_gadget")}</h3>
          <div className="mt-2 bg-black p-5 break-words" data-testid="preview">
            <div className="text-sm text-silver">{h.name}</div>
            <div className="text-lg font-semibold">{fill(title, h.fields, 60) || h.name}</div>
            <div className="mt-1 text-sm whitespace-pre-line">{fill(body, h.fields, 280)}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={save.isPending || bad || saved} onClick={() => save.mutate()}>
            {tr("ai.save")}
          </Button>
          <Button variant="secondary" disabled={test.isPending || !title.trim()} onClick={() => test.mutate()}>
            <Send /> {tr("webhook.test_on_gadget")}
          </Button>
          {!h.ready && <p className="w-full text-sm text-silver">{tr("webhook.until_you_save_requests_only")}</p>}
        </div>
      </section>
    </div>
  );
}
