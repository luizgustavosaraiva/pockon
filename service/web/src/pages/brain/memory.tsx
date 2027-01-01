import { tr, useI18n } from "@/lib/i18n";
// Memória: what it knows of the person, where each thing came from, and the few questions only they can answer.
import { useQuery } from "@tanstack/react-query";
import { Brain, History, Pencil, Pin, PinOff, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { day, type Kind, KIND, type Memory, plain, send, useChange } from "@/lib/brain";
import * as q from "@/lib/queries";
import { type Asked, Confirm, Tag } from "./parts";

type Shown = "active" | "archived" | "forgotten" | Kind;
const shownOptions = (): Record<Shown, string> => ({ get active() { return tr("brain.memory.in_use"); }, ...KIND, get archived() { return tr("brain.memory.archived"); }, get forgotten() { return tr("brain.memory.forgotten_removed_after_7_days"); } });
const matches = (m: Memory, s: Shown) => (s === "active" || s === "archived" || s === "forgotten" ? m.state === s : m.state === "active" && m.kind === s);
const PAGE = 50;

export function MemoryTab() {
  useI18n();
  const { data } = useQuery(q.memories);
  const change = useChange();
  const [shown, setShown] = useState<Shown>("active");
  const [search, setSearch] = useState("");
  const [many, setMany] = useState(PAGE);
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  if (!data) return null;
  const words = plain(search).split(/\s+/).filter(Boolean);
  const list = data.filter((m) => matches(m, shown) && words.every((w) => plain(`${m.subject} ${m.text}`).includes(w)));
  list.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const offers = data.filter((m) => m.offer === "open" && m.state !== "forgotten");
  const disputed = data.filter((m) => m.disputes && m.state === "active");

  return (
    <div className="grid gap-4">
      {offers.map((m) => (
        <Question key={`o${m.id}`} title={tr("brain.memory.youve_asked_for_this_more")} text={m.text} note={tr("brain.memory.as_an_instruction_it_applies")}>
          <Button onClick={() => void change(`/memories/${m.id}/offer`, send("POST", { accept: true }), tr("brain.memory.saved_as_an_instruction"))}>{tr("brain.memory.make_an_instruction")}</Button>
          <Button variant="secondary" onClick={() => void change(`/memories/${m.id}/offer`, send("POST", { accept: false }))}>
            {tr("brain.memory.leave_as_is")}
          </Button>
        </Question>
      ))}
      {disputed.map((m) => {
        const other = data.find((o) => o.id === m.disputes);
        const settle = (holds: "this" | "other" | "both") => void change(`/memories/${m.id}/settle`, send("POST", { holds }));
        return (
          <Question key={`d${m.id}`} title={tr("brain.memory.which_one_is_correct")} text={m.text} other={other?.text}>
            <Button onClick={() => settle("this")}>{tr("brain.memory.the_first")}</Button>
            {other && (
              <Button variant="secondary" onClick={() => settle("other")}>
                {tr("brain.memory.the_second")}
              </Button>
            )}
            <Button variant="ghost" onClick={() => settle("both")}>
              {tr("brain.memory.both")}
            </Button>
          </Question>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label={tr("brain.memory.search_memories")} placeholder={tr("brain.memory.search")} className="min-w-48 flex-1 bg-card" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={shown} onValueChange={(v) => setShown(v as Shown)}>
          <SelectTrigger className="w-full bg-card sm:w-56" aria-label={tr("brain.memory.which_memories_to_show")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(shownOptions()).map(([id, name]) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button className="w-full sm:w-auto" onClick={() => setEditing("new")}>
          <Plus /> {tr("brain.memory.add")}
        </Button>
      </div>

      {!list.length ? (
        <Empty icon={Brain} title={data.length ? tr("brain.memory.no_matches") : tr("brain.memory.no_memories_yet")} text={data.length ? tr("brain.memory.try_different_words_or_change") : tr("brain.memory.tell_pockon_something_to_remember")} />
      ) : (
        <ul className="grid gap-2">
          {list.slice(0, many).map((m) => (
            <Row
              key={m.id}
              m={m}
              onEdit={() => setEditing(m)}
              onSet={(set) => void change(`/memories/${m.id}`, send("PATCH", set))}
              onErase={() =>
                setAsked({
                  title: tr("brain.memory.delete_this_memory"),
                  text: tr("brain.memory.this_removes_its_history_the"),
                  button: tr("ai.delete"),
                  run: () => void change(`/memories/${m.id}`, send("DELETE"), tr("brain.memory.memory_deleted")),
                })
              }
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-between gap-3">
        {list.length > many ? (
          <Button variant="secondary" onClick={() => setMany(many + PAGE)}>
            {tr("brain.memory.show_more")}
          </Button>
        ) : (
          <span />
        )}
        {data.length > 0 && (
          <Button
            variant="ghost"
            onClick={() =>
              setAsked({
                title: tr("brain.memory.delete_all_memories"),
                text: tr("brain.memory.this_removes_memories_and_their", { value: data.length }),
                button: tr("brain.memory.delete_all"),
                run: () => void change("/memories", send("DELETE"), tr("brain.memory.memories_deleted")),
              })
            }
          >
            <Trash2 /> {tr("brain.memory.delete_all")}
          </Button>
        )}
      </div>
      <Edit key={editing === "new" ? "new" : editing?.id} editing={editing} onClose={() => setEditing(null)} />
      <Confirm ask={asked} onClose={() => setAsked(null)} />
    </div>
  );
}

function Question({ title, text, other, note, children }: { title: string; text: string; other?: string; note?: string; children: React.ReactNode }) {
  useI18n();
  return (
    <section className="notch grid gap-3 bg-raised p-5" aria-label={title}>
      <h2 className="font-semibold text-yellow">{title}</h2>
      <p className="text-sm">{text}</p>
      {other && <p className="border-t border-graphite pt-3 text-sm">{other}</p>}
      {note && <p className="text-sm text-silver">{note}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function Row({ m, onEdit, onSet, onErase }: { m: Memory; onEdit: () => void; onSet: (s: object) => void; onErase: () => void }) {
  useI18n();
  const [open, setOpen] = useState(false);
  const from = m.confirmed ? tr("brain.memory.written_or_confirmed_by_you") : m.by === "person" ? tr("brain.memory.said_by_you") : m.trusted ? tr("brain.memory.inferred_by_pockon") : tr("brain.memory.read_on_a_page_unverified");
  return (
    <li className="notch-sm grid gap-2 bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Tag strong={m.kind === "rule"}>{KIND[m.kind]}</Tag>
        <span className="font-semibold text-silver">{m.subject}</span>
        {m.pinned && <Pin className="size-3.5 text-yellow" aria-label={tr("brain.memory.pinned")} />}
      </div>
      <p className="text-sm">{m.text}</p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-silver">
        <span>
          {day(m.createdAt)} · {from}
          {m.uses > 0 && tr("brain.memory.used", { n: m.uses })}
        </span>
        <span className="ml-auto flex">
          {m.state !== "active" ? (
            <Button variant="ghost" size="sm" onClick={() => onSet({ state: "active" })}>
              <RotateCcw /> {tr("brain.memory.restore")}
            </Button>
          ) : (
            <>
              {!m.trusted && (
                <Button variant="ghost" size="sm" onClick={() => onSet({ confirmed: true })}>
                  {tr("brain.memory.thats_right")}
                </Button>
              )}
              {(m.older > 0 || m.quote) && (
                <Button variant="ghost" size="icon" aria-label={tr("brain.memory.source")} aria-expanded={open} onClick={() => setOpen(!open)}>
                  <History />
                </Button>
              )}
              <Button variant="ghost" size="icon" aria-label={m.pinned ? tr("brain.memory.unpin") : tr("brain.memory.pin_to_include_in_every")} onClick={() => onSet({ pinned: !m.pinned })}>
                {m.pinned ? <PinOff /> : <Pin />}
              </Button>
              <Button variant="ghost" size="icon" aria-label={tr("brain.memory.correct")} onClick={onEdit}>
                <Pencil />
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon" aria-label={tr("ai.delete")} onClick={onErase}>
            <Trash2 />
          </Button>
        </span>
      </div>
      {open && <Before m={m} />}
    </li>
  );
}

function Before({ m }: { m: Memory }) {
  useI18n();
  const { data } = useQuery({ ...q.history(m.id), enabled: m.older > 0 });
  return (
    <div className="grid gap-2 border-t border-graphite pt-2 text-sm text-silver">
      {m.quote && <p>{tr("brain.memory.you_said", { value: m.quote })}</p>}
      {data?.map((o) => (
        <p key={o.id}>
          {tr("brain.memory.previously_on")} {day(o.createdAt)}{tr("text.colon")}<s>{o.text}</s>
        </p>
      ))}
    </div>
  );
}

function Edit({ editing, onClose }: { editing: Memory | "new" | null; onClose: () => void }) {
  useI18n();
  const change = useChange();
  const m = editing === "new" ? null : editing;
  const [kind, setKind] = useState<Kind>(m?.kind ?? "fact");
  const [subject, setSubject] = useState(m?.subject ?? "");
  const [text, setText] = useState(m?.text ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change(m ? `/memories/${m.id}` : "/memories", send(m ? "PATCH" : "POST", { kind, subject, text }), m ? tr("brain.memory.memory_corrected") : tr("brain.memory.memory_saved"));
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{m ? tr("brain.memory.correct_memory") : tr("brain.memory.new_memory")}</DialogTitle>
          <DialogDescription>{m ? tr("brain.memory.the_previous_text_stays_in") : tr("brain.memory.what_you_write_here_takes")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="memory-kind">{tr("brain.memory.type")}</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
              <SelectTrigger id="memory-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(KIND).map(([id, name]) => (
                  <SelectItem key={id} value={id}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="memory-subject">{tr("brain.memory.topic")}</Label>
            <Input id="memory-subject" placeholder={tr("brain.memory.where_i_live")} maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="memory-text">{tr("brain.memory.what_to_remember")}</Label>
            <Textarea id="memory-text" placeholder={tr("brain.memory.i_live_in_recife")} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || subject.trim().length < 2 || text.trim().length < 3}>
              {tr("ai.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
