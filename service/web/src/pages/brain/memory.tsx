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
const SHOWN: Record<Shown, string> = { active: "Em uso", ...KIND, archived: "Arquivadas", forgotten: "Esquecidas (somem em 7 dias)" };
const matches = (m: Memory, s: Shown) => (s === "active" || s === "archived" || s === "forgotten" ? m.state === s : m.state === "active" && m.kind === s);
const PAGE = 50;

export function MemoryTab() {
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
        <Question key={`o${m.id}`} title="Você já pediu isso mais de uma vez" text={m.text} note="Como instrução, vale em toda resposta.">
          <Button onClick={() => void change(`/memories/${m.id}/offer`, send("POST", { accept: true }), "Agora é uma instrução.")}>Virar instrução</Button>
          <Button variant="secondary" onClick={() => void change(`/memories/${m.id}/offer`, send("POST", { accept: false }))}>
            Deixar como está
          </Button>
        </Question>
      ))}
      {disputed.map((m) => {
        const other = data.find((o) => o.id === m.disputes);
        const settle = (holds: "this" | "other" | "both") => void change(`/memories/${m.id}/settle`, send("POST", { holds }));
        return (
          <Question key={`d${m.id}`} title="Qual das duas vale?" text={m.text} other={other?.text}>
            <Button onClick={() => settle("this")}>A primeira</Button>
            {other && (
              <Button variant="secondary" onClick={() => settle("other")}>
                A segunda
              </Button>
            )}
            <Button variant="ghost" onClick={() => settle("both")}>
              As duas
            </Button>
          </Question>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Procurar nas memórias" placeholder="Procurar" className="min-w-48 flex-1 bg-card" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={shown} onValueChange={(v) => setShown(v as Shown)}>
          <SelectTrigger className="w-full bg-card sm:w-56" aria-label="Quais memórias mostrar">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(SHOWN).map(([id, name]) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button className="w-full sm:w-auto" onClick={() => setEditing("new")}>
          <Plus /> Adicionar
        </Button>
      </div>

      {!list.length ? (
        <Empty icon={Brain} title={data.length ? "Nada com esse filtro" : "Nenhuma memória ainda"} text={data.length ? "Procure com outras palavras ou mude o filtro." : "Conte algo que ele deva lembrar: “eu moro em Recife”, “me responda curto”. Senhas ele nunca guarda."} />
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
                  title: "Apagar esta memória?",
                  text: "Ela some com o histórico, com a fala de onde veio e do resumo da conversa. Não tem volta.",
                  button: "Apagar",
                  run: () => void change(`/memories/${m.id}`, send("DELETE"), "Memória apagada."),
                })
              }
            />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-between gap-3">
        {list.length > many ? (
          <Button variant="secondary" onClick={() => setMany(many + PAGE)}>
            Mostrar mais
          </Button>
        ) : (
          <span />
        )}
        {data.length > 0 && (
          <Button
            variant="ghost"
            onClick={() =>
              setAsked({
                title: "Apagar todas as memórias?",
                text: `São ${data.length}, com o histórico de cada uma. A conversa continua, e pode ser apagada na outra aba. Não tem volta.`,
                button: "Apagar todas",
                run: () => void change("/memories", send("DELETE"), "Memórias apagadas."),
              })
            }
          >
            <Trash2 /> Apagar todas
          </Button>
        )}
      </div>
      <Edit key={editing === "new" ? "new" : editing?.id} editing={editing} onClose={() => setEditing(null)} />
      <Confirm ask={asked} onClose={() => setAsked(null)} />
    </div>
  );
}

function Question({ title, text, other, note, children }: { title: string; text: string; other?: string; note?: string; children: React.ReactNode }) {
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
  const [open, setOpen] = useState(false);
  const from = m.confirmed ? "escrita ou confirmada por você" : m.by === "person" ? "dita por você" : m.trusted ? "percebida por ele" : "lida em uma página, sem conferir";
  return (
    <li className="notch-sm grid gap-2 bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Tag strong={m.kind === "rule"}>{KIND[m.kind]}</Tag>
        <span className="font-semibold text-silver">{m.subject}</span>
        {m.pinned && <Pin className="size-3.5 text-yellow" aria-label="Fixada" />}
      </div>
      <p className="text-sm">{m.text}</p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-silver">
        <span>
          {day(m.createdAt)} · {from}
          {m.uses > 0 && ` · usada ${m.uses} ${m.uses === 1 ? "vez" : "vezes"}`}
        </span>
        <span className="ml-auto flex">
          {m.state !== "active" ? (
            <Button variant="ghost" size="sm" onClick={() => onSet({ state: "active" })}>
              <RotateCcw /> Trazer de volta
            </Button>
          ) : (
            <>
              {!m.trusted && (
                <Button variant="ghost" size="sm" onClick={() => onSet({ confirmed: true })}>
                  Está certo
                </Button>
              )}
              {(m.older > 0 || m.quote) && (
                <Button variant="ghost" size="icon" aria-label="De onde veio" aria-expanded={open} onClick={() => setOpen(!open)}>
                  <History />
                </Button>
              )}
              <Button variant="ghost" size="icon" aria-label={m.pinned ? "Soltar" : "Fixar: entra em toda resposta"} onClick={() => onSet({ pinned: !m.pinned })}>
                {m.pinned ? <PinOff /> : <Pin />}
              </Button>
              <Button variant="ghost" size="icon" aria-label="Corrigir" onClick={onEdit}>
                <Pencil />
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon" aria-label="Apagar" onClick={onErase}>
            <Trash2 />
          </Button>
        </span>
      </div>
      {open && <Before m={m} />}
    </li>
  );
}

function Before({ m }: { m: Memory }) {
  const { data } = useQuery({ ...q.history(m.id), enabled: m.older > 0 });
  return (
    <div className="grid gap-2 border-t border-graphite pt-2 text-sm text-silver">
      {m.quote && <p>Você disse: “{m.quote}”</p>}
      {data?.map((o) => (
        <p key={o.id}>
          Antes, em {day(o.createdAt)}: <s>{o.text}</s>
        </p>
      ))}
    </div>
  );
}

function Edit({ editing, onClose }: { editing: Memory | "new" | null; onClose: () => void }) {
  const change = useChange();
  const m = editing === "new" ? null : editing;
  const [kind, setKind] = useState<Kind>(m?.kind ?? "fact");
  const [subject, setSubject] = useState(m?.subject ?? "");
  const [text, setText] = useState(m?.text ?? "");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await change(m ? `/memories/${m.id}` : "/memories", send(m ? "PATCH" : "POST", { kind, subject, text }), m ? "Memória corrigida." : "Memória guardada.");
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{m ? "Corrigir a memória" : "Nova memória"}</DialogTitle>
          <DialogDescription>{m ? "O texto de antes fica no histórico dela." : "O que você escreve aqui vale mais do que o que ele percebe sozinho."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1">
            <Label htmlFor="memory-kind">Tipo</Label>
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
            <Label htmlFor="memory-subject">Assunto</Label>
            <Input id="memory-subject" placeholder="Cidade onde moro" maxLength={60} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="memory-text">O que lembrar</Label>
            <Textarea id="memory-text" placeholder="Moro em Recife." maxLength={600} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || subject.trim().length < 2 || text.trim().length < 3}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
