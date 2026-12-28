// Listas e notas: what the person asked to keep, the same as in "Meu dia" on the gadget.
import { useQuery } from "@tanstack/react-query";
import { ListChecks, Pencil, Plus, StickyNote, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { type List, type Note, send, useChange, when } from "@/lib/brain";
import * as q from "@/lib/queries";

type Writing = { what: "note"; note?: Note } | { what: "list"; list?: List };

export function NotesTab() {
  const { data: lists } = useQuery(q.lists);
  const { data: notes } = useQuery(q.notes);
  const change = useChange();
  const [writing, setWriting] = useState<Writing | null>(null);
  if (!lists || !notes) return null;
  // Erased by mistake, it comes back.
  const erase = (path: string, done: string) => void change(path, send("DELETE"), done, () => void change(path, send("PATCH", { gone: false })));
  return (
    <div className="grid gap-8">
      <section className="grid gap-3" aria-labelledby="notes-lists">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="notes-lists" className="text-lg font-semibold">
            Listas
          </h2>
          <Button onClick={() => setWriting({ what: "list" })}>
            <Plus /> Nova lista
          </Button>
        </div>
        {!lists.length ? (
          <Empty icon={ListChecks} title="Nenhuma lista" text="Peça no gadget: “põe leite e café na lista do mercado”." />
        ) : (
          <ul className="grid items-start gap-3 md:grid-cols-2">
            {lists.map((l) => (
              <ListCard key={l.id} l={l} onRename={() => setWriting({ what: "list", list: l })} onErase={() => erase(`/lists/${l.id}`, "Lista apagada.")} />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="notes-notes">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="notes-notes" className="text-lg font-semibold">
            Notas
          </h2>
          <Button onClick={() => setWriting({ what: "note" })}>
            <Plus /> Nova nota
          </Button>
        </div>
        {!notes.length ? (
          <Empty icon={StickyNote} title="Nenhuma nota" text="Peça no gadget: “anota que a chave ficou com o porteiro”." />
        ) : (
          <ul className="grid items-start gap-3 md:grid-cols-2">
            {notes.map((n) => (
              <li key={n.id} className="notch-sm grid gap-2 bg-card px-4 py-3">
                <p className="text-sm break-words whitespace-pre-line">{n.text}</p>
                <div className="flex items-center gap-1 text-xs text-silver">
                  <span className="flex-1">{when(n.createdAt)}</span>
                  <Button variant="ghost" size="icon" aria-label={`Editar a nota: ${n.text.slice(0, 40)}`} onClick={() => setWriting({ what: "note", note: n })}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={`Apagar a nota: ${n.text.slice(0, 40)}`} onClick={() => erase(`/notes/${n.id}`, "Nota apagada.")}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {writing && <Write w={writing} onClose={() => setWriting(null)} />}
    </div>
  );
}

function ListCard({ l, onRename, onErase }: { l: List; onRename: () => void; onErase: () => void }) {
  const change = useChange();
  const [text, setText] = useState("");
  const left = l.items.filter((i) => !i.done).length;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim() && (await change(`/lists/${l.id}/items`, send("POST", { items: [text.trim()] })))) setText("");
  };
  return (
    <li className="notch-sm grid gap-2 bg-card px-4 py-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold break-words">{l.name}</h3>
          <p className="text-xs text-silver">{!l.items.length ? "vazia" : left ? `${left} a fazer` : "tudo feito"}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label={`Mudar o nome da lista ${l.name}`} onClick={onRename}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon" aria-label={`Apagar a lista ${l.name}`} onClick={onErase}>
          <Trash2 />
        </Button>
      </div>
      {!!l.items.length && (
        <ul>
          {[...l.items].sort((a, b) => a.id - b.id).map((i) => (
            <li key={i.id} className="flex items-center gap-1">
              <Label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3 font-normal">
                <Checkbox checked={i.done} onCheckedChange={(on) => void change(`/items/${i.id}`, send("PATCH", { done: on === true }))} />
                <span className={`min-w-0 break-words ${i.done ? "text-dim line-through" : ""}`}>{i.text}</span>
              </Label>
              <Button variant="ghost" size="icon" aria-label={`Tirar ${i.text}`} onClick={() => void change(`/items/${i.id}`, send("DELETE"))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex items-center gap-2">
        <Input aria-label={`Novo item em ${l.name}`} placeholder="Novo item" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="secondary" size="icon" aria-label={`Pôr em ${l.name}`} disabled={!text.trim()}>
          <Plus />
        </Button>
      </form>
    </li>
  );
}

function Write({ w, onClose }: { w: Writing; onClose: () => void }) {
  const change = useChange();
  const note = w.what === "note", old = w.what === "note" ? w.note?.text : w.list?.name, id = w.what === "note" ? w.note?.id : w.list?.id;
  const [text, setText] = useState(old ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change(`/${note ? "notes" : "lists"}${id ? `/${id}` : ""}`, send(id ? "PATCH" : "POST", note ? { text: text.trim() } : { name: text.trim() }), note ? "Nota salva." : "Lista salva.");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{note ? (id ? "Editar a nota" : "Nova nota") : id ? "Nome da lista" : "Nova lista"}</DialogTitle>
          <DialogDescription>Aparece em Meu dia, em todos os gadgets ligados.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="write-text">{note ? "Nota" : "Nome"}</Label>
            {note ? (
              <Textarea id="write-text" className="min-h-32" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
            ) : (
              <Input id="write-text" placeholder="Mercado" maxLength={40} value={text} onChange={(e) => setText(e.target.value)} />
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !text.trim()}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
