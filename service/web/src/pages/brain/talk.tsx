// Conversa: what was said on every gadget, what each answer was made with, and writing to it from here.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquareText, Send, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { send, toolWords, type Turn, useChange, when } from "@/lib/brain";
import * as q from "@/lib/queries";
import { type Asked, Asking, Confirm, Tag } from "./parts";

export function TalkTab() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery(q.turns);
  const { data: works } = useQuery(q.works);
  const client = useQueryClient();
  const change = useChange();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [text, setText] = useState("");
  const [going, setGoing] = useState<{ said: string; answer: string } | null>(null);
  const turns = inTalks(data?.pages.flatMap((p) => p.turns) ?? []);

  const say = async () => {
    const said = text.trim();
    if (!said || going) return;
    setText("");
    setGoing({ said, answer: "" });
    try {
      const res = await fetch("/api/brain/say", { credentials: "include", ...send("POST", { text: said }) });
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `O servidor respondeu ${res.status}.`);
      const read = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (let answer = ""; ; ) {
        const { done, value } = await read.read();
        if (done) break;
        answer += value;
        setGoing({ said, answer });
      }
    } catch (e) {
      toast.error((e as Error).message);
      setText(said); // nothing typed is lost
    }
    await client.invalidateQueries({ queryKey: ["brain"] });
    setGoing(null);
  };

  if (!data) return null;
  return (
    <div className="grid gap-4">
      <form
        className="notch grid gap-3 bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void say();
        }}
      >
        <Textarea
          aria-label="Escrever para o Pockon"
          placeholder="Escreva para o Pockon"
          className="min-h-16"
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void say();
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-silver">É a mesma conversa do gadget.</p>
          <Button type="submit" disabled={!text.trim() || !!going}>
            <Send /> {going ? "Respondendo…" : "Enviar"}
          </Button>
        </div>
      </form>

      {works?.map((w) => w.ask && <Asking key={w.id} w={w} />)}
      {going && (
        <div className="grid gap-2" aria-live="polite">
          <Said>{going.said}</Said>
          <div className="notch-sm bg-card px-4 py-3 text-sm whitespace-pre-line text-yellow">{going.answer || <span className="animate-pulse text-silver">Pensando…</span>}</div>
        </div>
      )}
      {!turns.length && !going ? (
        <Empty icon={MessageSquareText} title="Nenhuma conversa ainda" text="Segure a tela do Assistente no gadget e fale, ou escreva acima." />
      ) : (
        <ul className="grid gap-2">
          {turns.map((t) => (
            <li key={t.id}>{t.from === "person" ? <Person t={t} onErase={() => setAsked(erasing(t, change))} /> : <Answer t={t} onRate={(good) => void change(`/turns/${t.id}`, send("PATCH", { good }))} />}</li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-between gap-3">
        {hasNextPage ? (
          <Button variant="secondary" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            Mostrar mais antigas
          </Button>
        ) : (
          <span />
        )}
        {turns.length > 0 && (
          <Button
            variant="ghost"
            onClick={() =>
              setAsked({
                title: "Apagar toda a conversa?",
                text: "Some de todos os gadgets, com o resumo. As memórias continuam. Não tem volta.",
                button: "Apagar tudo",
                run: () => void change("/turns", send("DELETE"), "Conversa apagada."),
              })
            }
          >
            <Trash2 /> Apagar a conversa
          </Button>
        )}
      </div>
      <Confirm ask={asked} onClose={() => setAsked(null)} />
    </div>
  );
}

/** The newest talk first, and inside each one what was said comes before its answer. */
function inTalks(newest: Turn[]): Turn[] {
  const talks: Turn[][] = [[]];
  for (const t of newest) {
    talks.at(-1)!.unshift(t);
    if (t.from === "person") talks.push([]);
  }
  return talks.flat();
}

const erasing = (t: Turn, change: ReturnType<typeof useChange>): Asked => ({
  title: "Apagar esta fala?",
  text: "Ela some com a resposta, e o resumo da conversa é refeito sem ela. Não tem volta.",
  button: "Apagar",
  run: () => void change(`/turns/${t.id}`, send("DELETE"), "Fala apagada."),
});

// Who is who by colour: the person in the grey plate, Pockon in yellow.
const Said = ({ children }: { children: string }) => <div className="notch-sm ml-auto max-w-[85%] bg-raised px-4 py-3 text-sm whitespace-pre-line">{children}</div>;

function Person({ t, onErase }: { t: Turn; onErase: () => void }) {
  return (
    <div className="grid justify-items-end gap-1 pt-3">
      <Said>{t.text}</Said>
      <div className="flex items-center gap-1 text-xs text-silver">
        {when(t.at)} · {t.gadget ?? "painel"}
        <Button variant="ghost" size="icon-sm" aria-label="Apagar esta fala" onClick={onErase}>
          <Trash2 />
        </Button>
      </div>
    </div>
  );
}

function Answer({ t, onRate }: { t: Turn; onRate: (good: boolean | null) => void }) {
  const about = [when(t.at), t.via === "work" ? "trabalho" : "", t.model, t.ms ? `${(t.ms / 1000).toFixed(1).replace(".", ",")} s` : ""].filter(Boolean).join(" · ");
  const more = t.tools.length + t.memories.length;
  return (
    <div className="notch-sm mr-auto grid max-w-[92%] gap-2 bg-card px-4 py-3 text-sm">
      <p className="whitespace-pre-line text-yellow">{t.text}</p>
      {more > 0 && (
        <details className="text-xs text-silver">
          <summary className="cursor-pointer py-1">Como chegou nisso ({more})</summary>
          <ul className="mt-1 grid gap-1">
            {t.tools.map((x, i) => (
              <li key={i} className="break-words">
                {toolWords(x)}
                {!x.ok && <span className="text-orange"> (não funcionou)</span>}
              </li>
            ))}
            {t.memories.map((m) => (
              <li key={m.id}>Lembrou: {m.text}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-silver">
        <span className="min-w-0 break-words">{about}</span>
        {t.corrected && <Tag>você corrigiu</Tag>}
        <span className="ml-auto flex">
          <Button variant="ghost" size="icon-sm" aria-label="Boa resposta" aria-pressed={t.good === true} className={t.good === true ? "text-yellow" : ""} onClick={() => onRate(t.good === true ? null : true)}>
            <ThumbsUp />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Resposta ruim" aria-pressed={t.good === false} className={t.good === false ? "text-orange" : ""} onClick={() => onRate(t.good === false ? null : false)}>
            <ThumbsDown />
          </Button>
        </span>
      </div>
    </div>
  );
}
