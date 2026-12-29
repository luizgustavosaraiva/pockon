// A text that takes fields inside: each one is a piece that is written around and deleted whole. The browser edits it
// (contentEditable) and the template with {{path}} is read back from it, so React never draws over the person's cursor.
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { pieces } from "@/lib/fields";

const EDGE = "\u200b"; // the cursor needs something to stand on beside a piece that cannot be edited

function chip(path: string) {
  const el = document.createElement("span");
  el.dataset.field = path;
  el.contentEditable = "false";
  el.className = "mx-0.5 inline-block max-w-full truncate bg-raised px-1.5 align-bottom font-mono text-xs leading-6 text-yellow";
  el.textContent = path;
  return el;
}

function read(box: HTMLElement): string {
  let out = "";
  const walk = (n: Node) => {
    if (n instanceof HTMLElement && n.dataset.field) out += `{{${n.dataset.field}}}`;
    else if (n.nodeName === "BR") out += "\n";
    else if (n.nodeType === Node.TEXT_NODE) out += n.textContent!.replaceAll(EDGE, "").replaceAll("\u00a0", " ");
    else n.childNodes.forEach(walk);
  };
  box.childNodes.forEach(walk);
  return out;
}

/** `insert` answers whether the person is writing here: the cursor then goes on right after the field. */
export type TemplateHandle = { insert: (path: string) => boolean };

export function TemplateField({ id, value, onChange, lines, onFocus, ref }: { id: string; value: string; onChange: (v: string) => void; lines?: boolean; onFocus?: () => void; ref?: Ref<TemplateHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const cursor = useRef<Range | null>(null); // where it was: a tap on a field takes the focus away

  useEffect(() => {
    if (!box.current || read(box.current) === value) return;
    cursor.current = null;
    box.current.replaceChildren(...pieces(value).flatMap((p) => (typeof p === "string" ? [document.createTextNode(p)] : [chip(p.path), document.createTextNode(EDGE)])));
  }, [value]);

  const remember = () => {
    const s = window.getSelection();
    if (s?.rangeCount && box.current?.contains(s.anchorNode)) cursor.current = s.getRangeAt(0).cloneRange();
  };

  useImperativeHandle(ref, () => ({
    insert(path) {
      const el = box.current!, at = cursor.current;
      const after = document.createTextNode(EDGE);
      if (at && el.contains(at.startContainer)) {
        at.deleteContents();
        at.insertNode(after);
        at.insertNode(chip(path));
      } else {
        const now = read(el);
        if (now && !/\s$/.test(now)) el.append(" ");
        el.append(chip(path), after);
      }
      const next = document.createRange();
      next.setStart(after, 1);
      next.collapse(true);
      cursor.current = next;
      const writing = document.activeElement === el;
      if (writing) {
        const s = window.getSelection();
        s?.removeAllRanges();
        s?.addRange(next.cloneRange());
      }
      onChange(read(el));
      return writing;
    },
  }));

  return (
    <div
      ref={box}
      role="textbox"
      aria-labelledby={`${id}-label`}
      aria-multiline={!!lines}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      className={`notch-sm w-full min-w-0 bg-background px-3.5 py-2.5 text-base break-words whitespace-pre-wrap outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring ${lines ? "min-h-20" : "min-h-11"}`}
      onInput={(e) => (remember(), onChange(read(e.currentTarget)))}
      onKeyDown={(e) => void (e.key === "Enter" && !lines && e.preventDefault())}
      onKeyUp={remember}
      onMouseUp={remember}
      onBlur={remember}
      onFocus={onFocus}
    />
  );
}
