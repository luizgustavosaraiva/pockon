// The boxes where the plugins' translators run: QuickJS inside WebAssembly, in a thread of its own. A box has no network,
// files, clock to wait on, nor anything of the service: only text that comes in and text that goes out. What the text may
// ask for is decided outside, in box.ts.
import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten-core";
import inside from "./inside.js" with { type: "text" };

const MEMORY = 32 << 20, STACK = 256 << 10, TURN_MS = 500, OUT_MAX = 1 << 20;

export type ToWorker = { box: string; open?: string; in?: string; close?: true };
export type FromWorker = { box: string; out?: string; died?: string };

declare const self: { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage(m: FromWorker): void };

type Box = { rt: QuickJSRuntime; cx: QuickJSContext; give?: QuickJSHandle; until: number; over?: string };
const boxes = new Map<string, Box>();
const quick = newQuickJSWASMModuleFromVariant(variant as never);

function close(id: string) {
  const b = boxes.get(id);
  if (!b) return;
  boxes.delete(id);
  b.give?.dispose();
  b.cx.dispose();
  b.rt.dispose();
}

/** One turn: `run`, then what it left ready to go on. */
function turn(id: string, b: Box, run: () => ReturnType<QuickJSContext["evalCode"]>, keep = false) {
  b.until = performance.now() + TURN_MS;
  let error: string | undefined;
  const r = run();
  if (r.error) (error = String(b.cx.dump(r.error)?.message ?? "error")), r.error.dispose();
  else if (keep) b.give = r.value;
  else r.value.dispose();
  if (!error) {
    const jobs = b.rt.executePendingJobs();
    if (jobs.error) (error = String(b.cx.dump(jobs.error)?.message ?? "error")), jobs.error.dispose();
  }
  if ((error = b.over ?? error)) close(id), self.postMessage({ box: id, died: error.slice(0, 300) });
  return !error;
}

self.onmessage = async ({ data: m }) => {
  const Q = await quick;
  if (m.close) return close(m.box);
  if (m.open !== undefined) {
    close(m.box);
    const rt = Q.newRuntime();
    rt.setMemoryLimit(MEMORY);
    rt.setMaxStackSize(STACK);
    const cx = rt.newContext(), b: Box = { rt, cx, until: 0 };
    // Whoever takes too long is closed, whatever the code did with the interruption.
    rt.setInterruptHandler(() => performance.now() > b.until && !!(b.over = "it took too long"));
    boxes.set(m.box, b);
    cx.newFunction("__out", (h) => {
      const text = cx.getString(h);
      if (text.length > OUT_MAX) b.over = "it sent too much";
      else self.postMessage({ box: m.box, out: text });
    }).consume((f) => cx.setProp(cx.global, "__out", f));
    if (turn(m.box, b, () => cx.evalCode(inside, "pockon.js"), true)) turn(m.box, b, () => cx.evalCode(m.open!, "translator.js"));
    return;
  }
  const b = boxes.get(m.box);
  if (b && m.in !== undefined) turn(m.box, b, () => b.cx.newString(m.in!).consume((t) => b.cx.callFunction(b.give!, b.cx.undefined, t)));
};
