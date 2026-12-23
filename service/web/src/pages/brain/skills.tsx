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
  const { data } = useQuery(q.skills);
  const change = useChange();
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  if (!data) return null;
  const list = [...data].sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-silver">Quando um jeito de fazer dá certo mais de uma vez, vira uma habilidade. As que ele aprendeu e ficam 30 dias sem uso são arquivadas.</p>
        <Button className="w-full sm:w-auto" onClick={() => setEditing("new")}>
          <Plus /> Escrever uma
        </Button>
      </div>
      {!list.length ? (
        <Empty icon={Wrench} title="Nenhuma habilidade ainda" text="Escreva a primeira, como “Fechar o caixa: some as vendas, confira o troco e anote”. Ou deixe que ele aprenda com o uso." />
      ) : (
        <ul className="grid gap-2">
          {list.map((s) => {
            const set = (body: object) => void change(`/skills/${s.id}`, send("PATCH", body));
            return (
              <li key={s.id} className="notch-sm grid gap-2 bg-card px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{s.name}</h2>
                  <Tag>{s.learned ? "aprendida" : "sua"}</Tag>
                  {s.state === "archived" && <Tag>arquivada</Tag>}
                  {s.locked && <Lock className="size-3.5 text-yellow" aria-label="Travada" />}
                </div>
                <p className="text-sm text-silver">{s.description}</p>
                <details className="text-sm">
                  <summary className="cursor-pointer py-1 text-silver">Ver os passos</summary>
                  <p className="mt-1 whitespace-pre-line">{s.body}</p>
                </details>
                <div className="flex flex-wrap items-center text-xs text-silver">
                  {s.uses ? `usada ${s.uses} ${s.uses === 1 ? "vez" : "vezes"}` : "ainda sem uso"}
                  <span className="ml-auto flex flex-wrap">
                    {s.state === "archived" && (
                      <Button variant="ghost" size="sm" onClick={() => set({ state: "active" })}>
                        <RotateCcw /> Trazer de volta
                      </Button>
                    )}
                    {s.canUndo && (
                      <Button variant="ghost" size="icon" aria-label={`Desfazer a última mudança em ${s.name}`} onClick={() => set({ undo: true })}>
                        <Undo2 />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" aria-label={s.locked ? `Destravar ${s.name}` : `Travar ${s.name}: ele não muda mais`} onClick={() => set({ locked: !s.locked })}>
                      {s.locked ? <LockOpen /> : <Lock />}
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Editar ${s.name}`} onClick={() => setEditing(s)}>
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Apagar ${s.name}`}
                      onClick={() => setAsked({ title: `Apagar “${s.name}”?`, text: "Não tem volta.", button: "Apagar", run: () => void change(`/skills/${s.id}`, send("DELETE"), "Habilidade apagada.") })}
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
  const change = useChange();
  const s = editing === "new" ? null : editing;
  const [name, setName] = useState(s?.name ?? "");
  const [description, setDescription] = useState(s?.description ?? "");
  const [body, setBody] = useState(s?.body ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change(s ? `/skills/${s.id}` : "/skills", send(s ? "PATCH" : "POST", { name, description, body }), "Habilidade salva.");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{s ? "Editar a habilidade" : "Nova habilidade"}</DialogTitle>
          <DialogDescription>Ele lê os passos quando o assunto aparece.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="skill-name">Nome</Label>
            <Input id="skill-name" placeholder="Fechar o caixa" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="skill-when">Quando usar</Label>
            <Input id="skill-when" placeholder="Quando eu pedir para fechar o caixa do dia" maxLength={200} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="skill-body">Passos</Label>
            <Textarea id="skill-body" className="min-h-40" maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || name.trim().length < 2 || description.trim().length < 5 || body.trim().length < 10}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
