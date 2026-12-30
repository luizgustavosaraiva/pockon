import { tr, useI18n } from "@/lib/i18n";
// The API's keys (docs/api.md): for scripts, ERPs and what has no browser. A key is shown whole only once, when made; the
// list shows its start and when it was last used.
import { Check, Copy, KeyRound, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { type Choice, type Gadget, GadgetPicker } from "@/components/gadget-picker";
import { Empty } from "@/components/page";
import { PickDialog, type Picking, Reaches, when } from "@/components/reach";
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

export type Key = { id: string; name: string; prefix: string; scopes: string[]; gadgets: Choice; createdAt: string; lastUsedAt: string | null };

export function Keys() {
  useI18n();
  const keys = useQuery(q.keys).data;
  const gadgets = useQuery(q.connections).data?.gadgets ?? [];
  const client = useQueryClient();
  const [picking, setPicking] = useState<Picking | null>(null);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Key | null>(null);

  const load = () => void client.invalidateQueries({ queryKey: q.keys.queryKey });

  const remove = async (k: Key) => {
    try {
      await api(`/api/keys/${k.id}`, { method: "DELETE" });
      toast.success(tr("keys.the_key_stopped_working", { value: k.name }));
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const add = (
    <Button onClick={() => setMaking(true)}>
      <Plus /> {tr("keys.new_key")}
    </Button>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm text-silver">{tr("keys.create_a_key_for_each")}</p>
        {!!keys?.length && add}
      </div>
      {keys?.length === 0 && (
        <Empty icon={KeyRound} title={tr("keys.no_keys_yet")} text={tr("keys.a_key_lets_a_system")}>
          {add}
        </Empty>
      )}
      {!!keys?.length && (
        <ul className="mt-4 grid gap-2">
          {keys.map((k) => (
            <li key={k.id} className="notch-sm flex items-center gap-3 bg-card px-4 py-3">
              <KeyRound className="size-5 shrink-0 text-dim" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{k.name}</div>
                <div className="text-xs text-silver">
                  <code>{k.prefix}…</code> · {k.scopes.includes("ask") ? tr("keys.notices_and_approvals") : tr("keys.notices_only")} {tr("keys.created_on")} {when(k.createdAt)} {tr("keys.last_used")} {when(k.lastUsedAt)}
                </div>
                <Reaches choice={k.gadgets} gadgets={gadgets} />
              </div>
              <Button variant="ghost" size="icon" aria-label={tr("keys.choose_gadgets_for_key", { value: k.name })} onClick={() => setPicking({ name: k.name, path: `/api/keys/${k.id}`, gadgets: k.gadgets })}>
                <SlidersHorizontal />
              </Button>
              <Button variant="ghost" size="icon" aria-label={tr("keys.delete_key", { value: k.name })} onClick={() => setRemoving(k)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PickDialog picking={picking} gadgets={gadgets} onClose={() => setPicking(null)} onSaved={load} />
      <MakeDialog
        gadgets={gadgets}
        open={making}
        onOpenChange={setMaking}
        onMade={(m) => {
          setMaking(false);
          setMade(m);
          load();
        }}
      />
      <MadeDialog made={made} onClose={() => setMade(null)} />
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("keys.delete_confirm", { name: removing?.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("keys.systems_using_this_key_will")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("ai.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => removing && remove(removing)}>{tr("ai.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function MakeDialog({
  gadgets,
  open,
  onOpenChange,
  onMade,
}: {
  gadgets: Gadget[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onMade: (m: { key: string; name: string }) => void;
}) {
  useI18n();
  const [name, setName] = useState("");
  const [asks, setAsks] = useState(true);
  const [choice, setChoice] = useState<Choice>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setName(""), setAsks(true), setChoice(null), setError(null);
  }, [open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ key: string; name: string }>("/api/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, scopes: asks ? ["notify", "ask"] : ["notify"], gadgets: choice }),
      });
      onMade(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{tr("keys.new_api_key")}</DialogTitle>
            <DialogDescription>{tr("keys.the_name_appears_above_each")}</DialogDescription>
          </DialogHeader>
          <div className="mt-4 grid gap-1">
            <Label htmlFor="key-name">{tr("keys.name")}</Label>
            <Input id="key-name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoFocus />
            {error && <p className="text-sm text-red">{error}</p>}
          </div>
          <div className="mt-4 grid gap-2">
            <Label htmlFor="key-gadgets">{tr("keys.which_gadgets")}</Label>
            <GadgetPicker id="key-gadgets" gadgets={gadgets} value={choice} onChange={setChoice} />
          </div>
          <label className="mt-4 flex items-start gap-3 text-sm">
            <Checkbox className="mt-0.5 size-5" checked={asks} onCheckedChange={(v) => setAsks(v === true)} />
            <span>
              {tr("keys.can_request_approvals")}
              <span className="block text-silver">{tr("keys.uncheck_for_systems_that_only")}</span>
            </span>
          </label>
          <DialogFooter className="mt-6">
            <Button type="submit" disabled={busy || !name.trim() || choice?.length === 0}>
              {tr("keys.create_key")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MadeDialog({ made, onClose }: { made: { key: string; name: string } | null; onClose: () => void }) {
  useI18n();
  const [copied, setCopied] = useState(false);
  const base = window.location.origin;
  const [use, setUse] = useState(0);
  const key = made?.key ?? "";
  const USES = [
    {
      name: "Claude Code",
      how: tr("keys.run_this_in_a_terminal"),
      code: `claude mcp add --scope user --transport http pockon ${base}/mcp \\\n  --header "Authorization: Bearer ${key}"`,
    },
    {
      name: tr("keys.claude_code_permissions"),
      how: tr("keys.add_this_to_claude_settings"),
      code: JSON.stringify(
        {
          hooks: {
            PermissionRequest: [
              {
                hooks: [
                  { type: "http", url: `${base}/api/v1/hooks/claude-code`, timeout: 600, headers: { Authorization: `Bearer ${key}` } },
                ],
              },
            ],
            PostToolUse: [
              {
                hooks: [
                  { type: "http", url: `${base}/api/v1/hooks/claude-code`, timeout: 5, headers: { Authorization: `Bearer ${key}` } },
                ],
              },
            ],
          },
        },
        null,
        2,
      ),
    },
    {
      name: "Gemini CLI",
      how: tr("keys.run_this_in_a_terminal_2"),
      code: `gemini mcp add --scope user --transport http pockon ${base}/mcp \\\n  --header "Authorization: Bearer ${key}"`,
    },
    {
      name: tr("keys.another_agent"),
      how: tr("keys.use_any_mcp_client_that"),
      code: JSON.stringify(
        { mcpServers: { pockon: { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } } } },
        null,
        2,
      ),
    },
    {
      name: "Script",
      how: tr("keys.sends_a_test_notice_to"),
      code: tr("keys.curl_x_post_api_v1", { value: base, other: key }),
    },
  ];
  const shown = USES[use]!;

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    if (text !== key) return void toast.success(tr("keys.copied"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={!!made} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr("keys.created_title", { name: made?.name })}</DialogTitle>
          <DialogDescription>
            {tr("keys.copy_it_now_you_wont")}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 flex items-center gap-2">
          <code className="notch-sm min-w-0 flex-1 truncate bg-raised px-3 py-2 text-sm">{made?.key}</code>
          <Button variant="secondary" onClick={() => copy(key)}>
            {copied ? <Check /> : <Copy />} {copied ? tr("keys.copied_2") : tr("code.copy")}
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label={tr("keys.where_to_use_the_key")}>
          {USES.map((u, i) => (
            <Button
              key={u.name}
              type="button"
              role="tab"
              aria-selected={i === use}
              variant={i === use ? "default" : "secondary"}
              size="sm"
              onClick={() => setUse(i)}
            >
              {u.name}
            </Button>
          ))}
        </div>
        <p className="mt-3 text-sm text-silver">{shown.how}</p>
        <pre className="notch-sm mt-2 overflow-x-auto bg-raised p-3 text-xs">{shown.code}</pre>
        <Button variant="secondary" size="sm" className="mt-2 justify-self-start" onClick={() => copy(shown.code)}>
          <Copy /> {tr("code.copy")}
        </Button>
        <DialogFooter className="mt-4">
          <Button onClick={onClose}>{tr("ai.ready")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
