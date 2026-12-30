import { tr, useI18n } from "@/lib/i18n";
// Habilidades: ways of doing something, learned from what worked or written by the person.
import { useQuery } from "@tanstack/react-query";
import { Lock, LockOpen, Pencil, Plus, RotateCcw, Trash2, Undo2, Wrench } from "lucide-react";
import { useState } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { send, type Skill, useChange } from "@/lib/brain";
import * as q from "@/lib/queries";
import { type Asked, Confirm, Tag } from "./parts";

export function SkillsTab() {
  useI18n();
  const { data } = useQuery(q.skills);
  const change = useChange();
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  if (!data) return null;
  const list = [...data].sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-silver">{tr("brain.skills.when_an_approach_works_more")}</p>
        <Button className="w-full sm:w-auto" onClick={() => setEditing("new")}>
          <Plus /> {tr("brain.skills.write_a_skill")}
        </Button>
      </div>
      {!list.length ? (
        <Empty icon={Wrench} title={tr("brain.skills.no_skills_yet")} text={tr("brain.skills.write_your_first_skill_like")} />
      ) : (
        <ul className="grid gap-2">
          {list.map((s) => {
            const set = (body: object) => void change(`/skills/${s.id}`, send("PATCH", body));
            return (
              <li key={s.id} className="notch-sm grid gap-2 bg-card px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{s.name}</h2>
                  <Tag>{s.learned ? tr("brain.skills.learned") : tr("brain.skills.yours")}</Tag>
                  {s.state === "archived" && <Tag>{tr("brain.skills.archived")}</Tag>}
                  {s.locked && <Lock className="size-3.5 text-yellow" aria-label={tr("brain.skills.locked")} />}
                </div>
                <p className="text-sm text-silver">{s.description}</p>
                <details className="text-sm">
                  <summary className="cursor-pointer py-1 text-silver">{tr("brain.skills.view_steps")}</summary>
                  <p className="mt-1 whitespace-pre-line">{s.body}</p>
                </details>
                <div className="flex flex-wrap items-center text-xs text-silver">
                  {s.uses ? tr("brain.skills.used", { n: s.uses }) : tr("brain.skills.not_used_yet")}
                  <span className="ml-auto flex flex-wrap">
                    {s.state === "archived" && (
                      <Button variant="ghost" size="sm" onClick={() => set({ state: "active" })}>
                        <RotateCcw /> {tr("brain.memory.restore")}
                      </Button>
                    )}
                    {s.canUndo && (
                      <Button variant="ghost" size="icon" aria-label={tr("brain.skills.undo_the_last_change_to", { value: s.name })} onClick={() => set({ undo: true })}>
                        <Undo2 />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" aria-label={s.locked ? tr("brain.skills.unlock", { value: s.name }) : tr("brain.skills.lock_to_prevent_further_changes", { value: s.name })} onClick={() => set({ locked: !s.locked })}>
                      {s.locked ? <LockOpen /> : <Lock />}
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={tr("brain.skills.edit", { value: s.name })} onClick={() => setEditing(s)}>
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tr("brain.skills.delete", { value: s.name })}
                      onClick={() => setAsked({ title: tr("brain.skills.delete_2", { value: s.name }), text: tr("brain.skills.this_cant_be_undone"), button: tr("ai.delete"), run: () => void change(`/skills/${s.id}`, send("DELETE"), tr("brain.skills.skill_deleted")) })}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Edit key={editing === "new" ? "new" : editing?.id} editing={editing} onClose={() => setEditing(null)} />
      <Confirm ask={asked} onClose={() => setAsked(null)} />
    </div>
  );
}

function Edit({ editing, onClose }: { editing: Skill | "new" | null; onClose: () => void }) {
  useI18n();
  const change = useChange();
  const s = editing === "new" ? null : editing;
  const [name, setName] = useState(s?.name ?? "");
  const [description, setDescription] = useState(s?.description ?? "");
  const [body, setBody] = useState(s?.body ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change(s ? `/skills/${s.id}` : "/skills", send(s ? "PATCH" : "POST", { name, description, body }), tr("brain.skills.skill_saved"));
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{s ? tr("brain.skills.edit_skill") : tr("brain.skills.new_skill")}</DialogTitle>
          <DialogDescription>{tr("brain.skills.pockon_reads_the_steps_when")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="skill-name">{tr("keys.name")}</Label>
            <Input id="skill-name" placeholder={tr("brain.skills.close_the_register")} maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="skill-when">{tr("brain.skills.when_to_use")}</Label>
            <Input id="skill-when" placeholder={tr("brain.skills.when_i_ask_to_close")} maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="skill-body">{tr("brain.skills.steps")}</Label>
            <Textarea id="skill-body" className="min-h-40" maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || name.trim().length < 2 || description.trim().length < 5 || body.trim().length < 10}>
              {tr("ai.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
