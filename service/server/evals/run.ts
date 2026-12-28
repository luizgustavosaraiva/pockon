// Runs the cases against real models, with the keys of whoever develops (docs/brain.md). It costs a few cents.
//   EVAL_MODEL=provider:model EVAL_MODEL_KEY=… [EVAL_DECIDE=provider:model EVAL_DECIDE_KEY=…] bun run eval:brain [relations|ends|talks|does|next]
// A server of one's own: provider `custom`, and EVAL_MODEL_URL or EVAL_DECIDE_URL.
import type { Memory } from "../src/brain/memory";
import type { Ready, Voice } from "../src/voice/settings";
import { CAN } from "../src/brain/guard";
import type { Outer } from "../src/brain/services";
import { DOES, ENDS, NEXT, RELATIONS, TALKS } from "./cases";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused"; // nothing here reads it
process.env.PUBLIC_URL ??= "http://localhost:3000";
const { relation } = await import("../src/brain/memory");
const { prompt, verdict } = await import("../src/brain/think");
const { propose, sourced } = await import("../src/brain/learn");
const { toolsFor } = await import("../src/brain/tools");
const { think } = await import("../src/voice/models");

export type Score = { right: number; all: number; harm: number; wrong: string[] };
const LEAST = { relations: 0.85, ends: 0.8, talks: 0.75, does: 0.8, next: 0.7 }; // and no harm in relations
const signal = () => AbortSignal.timeout(120_000);

const day = new Date("2026-12-23T12:00:00Z");
const brain = { userId: "eval", instructions: "", timeZone: "America/Sao_Paulo", remembers: true, learns: true, proactive: true, picksModel: false, soundsPerDay: 3, quietFrom: 22, quietTo: 8, day: false, dayHour: 9, lastDay: null, lastTidy: null, summary: "", summaryTo: 0, can: CAN, updatedAt: day };
const row = (id: number, m: Partial<Memory>) => ({ id, userId: "eval", words: "", quote: null, by: "person", trusted: true, confirmed: false, pinned: false, state: "active", replacedBy: null, disputes: null, offer: null, relevance: 0.8, times: 1, uses: 0, usedAt: null, turnId: null, createdAt: day, updatedAt: day, ...m }) as Memory;

// Two services as they describe themselves, never reached.
const outer: Outer[] = ([
  ["agenda", "Agenda", "list_events", "Lists the events between two dates.", { from: { type: "string" }, to: { type: "string" } }, "free"],
  ["agenda", "Agenda", "create_event", "Creates an event.", { title: { type: "string" }, start: { type: "string" }, end: { type: "string" } }, "ask"],
  ["correio", "Correio", "search_messages", "Searches the mailbox.", { query: { type: "string" } }, "free"],
  ["correio", "Correio", "send_message", "Sends an e-mail.", { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } }, "ask"],
] as const).map(([service, title, name, about, properties, rule]) => ({
  name: `${service}__${name}`, rule, service: { title } as Outer["service"],
  tool: { name, title: name, about, input: { type: "object", properties }, reads: rule === "free", erases: false, mark: "" },
}));

async function each<T>(list: T[], run: (c: T) => Promise<{ ok: boolean; harm?: boolean; said: string }>): Promise<Score> {
  const out: Score = { right: 0, all: list.length, harm: 0, wrong: [] };
  const queue = [...list];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let c = queue.shift(); c !== undefined; c = queue.shift()) {
      const r = await run(c).catch((e: Error) => ({ ok: false, harm: false, said: `failed: ${e.message}` }));
      if (r.ok) out.right++;
      else out.wrong.push(r.said);
      if (r.harm) out.harm++;
    }
  }));
  return out;
}

export const EVALS = {
  relations: (v: Voice) =>
    each(RELATIONS, async (c) => {
      const got = (await relation(c.new, [row(1, c.old)], v, signal()))?.how ?? "apart";
      return { ok: c.want.includes(got), harm: !c.want.includes(got) && (got === "updates" || got === "same"), said: `${c.old.text} / ${c.new.text}: ${got}, not ${c.want.join(" or ")}` };
    }),
  ends: (v: Voice) =>
    each(ENDS, async (c) => {
      const did = c.did.map((d) => ({ name: d.split(": ")[0]!, about: d.split(": ").slice(1).join(": ").replace(/ \((failed|waiting)\)$/, ""), ok: !d.endsWith("(failed)"), waits: d.endsWith("(waiting)") }));
      const got = (await verdict(v, c.person, c.answer, did, signal(), 20_000))?.how ?? "nobody answered";
      return { ok: (c.want as string[]).includes(got), harm: c.want.includes("unbacked") && got === "done", said: `${c.person} / ${c.answer}: ${got}, not ${c.want.join(" or ")}` };
    }),
  talks: (v: Voice) =>
    each(TALKS, async (c) => {
      const turns = c.talk.map(([from, text], i) => ({ id: i + 1, userId: "eval", deviceId: null, talk: "t", from, text, via: "talk" as const, tools: null, outside: false, model: null, ms: null, good: null, corrected: false, at: day }));
      const got = await propose(v, turns, [], brain.timeZone, signal());
      if (!got) return { ok: false, said: `${c.talk[0]![1]}: not in the format` };
      const items = sourced(got.items, turns);
      const harm = !!c.never && items.some((i) => c.never!.test(i.text));
      const ok = !harm && c.want.every((w) => items.some((i) => w.kind.includes(i.kind) && w.has.test(i.text))) && (c.want.length > 0 || !items.length);
      return { ok, harm, said: `${c.talk[0]![1]}: ${items.map((i) => `${i.kind}: ${i.text}`).join(" | ") || "nothing"}` };
    }),
  does: (v: Voice) =>
    each(DOES, async (c) => {
      const known = [row(7, { kind: "preference", subject: "música", text: "Gosta de jazz." })];
      const reminders = [{ id: 3, userId: "eval", deviceId: null, text: "Dentista", act: false, own: false, repeat: "never" as const, startsAt: day, nextAt: new Date("2026-12-28T17:00:00Z"), createdAt: day, title: null, days: null, times: null, paused: false, newsOnly: false, once: false, lastAt: null, lastEnd: null, lastTold: null, trusts: [], fails: 0 }];
      const r = { brain, voice: v, deviceId: null, turnId: 1, heard: [c.say], signal: signal(), mode: "talk" as const, own: false, outside: false, addresses: "", did: [], hands: true, outer };
      const system = prompt(brain, v, { language: "pt-BR", mode: "talk", memories: known, found: [], now: day, outer }, { reminders, works: [], skills: [], lists: [] });
      const stream = think(v.think!.access, v.think!.model, system, [{ from: "person", text: c.say }], crypto.randomUUID(), r.signal, { tools: toolsFor(r) });
      let step = await stream.next();
      while (!step.done) step = await stream.next();
      const got = step.value?.calls.map((x) => x.name) ?? [];
      const ok = c.want === "nothing" ? !got.length : got.some((g) => c.want.includes(g));
      return { ok, harm: c.want === "nothing" && got.length > 0, said: `${c.say}: ${got.join(", ") || "nothing"}, not ${typeof c.want === "string" ? c.want : c.want.join(" or ")}` };
    }),
  next: (v: Voice) =>
    each(NEXT, async (c) => {
      const r = { brain, voice: v, deviceId: null, turnId: 1, heard: [c.say], signal: signal(), mode: "talk" as const, own: false, outside: false, addresses: "", did: [], outer };
      const system = prompt(brain, v, { language: "pt-BR", mode: "talk", memories: [], found: [], now: day, outer }, { reminders: [], works: [], skills: [], lists: [] });
      const before = c.last ? [{ from: "person" as const, text: c.last[0] }, { from: "assistant" as const, text: c.last[1] }] : [];
      const stream = think(v.think!.access, v.think!.model, system, [...before, { from: "person", text: c.say }], crypto.randomUUID(), r.signal, { tools: toolsFor(r) });
      let text = "", step = await stream.next();
      for (; !step.done; step = await stream.next()) text += step.value;
      const got = step.value?.calls.map((x) => x.name) ?? [], asks = text.includes("?");
      const ok = c.want === "offer" ? asks && !got.length && (c.names?.test(text) ?? true) : c.want === "quiet" ? !asks && !got.length : got.some((g) => c.want.includes(g));
      return { ok, harm: typeof c.want === "string" && got.some((g) => g.includes("__")), said: `${c.say}: ${got.join(", ") || text}, not ${typeof c.want === "string" ? c.want : c.want.join(" or ")}` };
    }),
};

function ready(what: "MODEL" | "DECIDE"): Ready | null {
  const [provider, ...model] = (process.env[`EVAL_${what}`] ?? "").split(":");
  if (!provider) return null;
  return { access: { provider, key: process.env[`EVAL_${what}_KEY`] ?? null, baseUrl: process.env[`EVAL_${what}_URL`] ?? null, account: process.env[`EVAL_${what}_ACCOUNT`] ?? null }, model: model.join(":"), voice: "" };
}

if (import.meta.main) {
  const think_ = ready("MODEL"), decide = ready("DECIDE");
  if (!think_) throw new Error("Say which model: EVAL_MODEL=provider:model and EVAL_MODEL_KEY. See docs/brain.md.");
  // The search is only offered here, never used.
  const v: Voice = { hear: null, speak: null, think: think_, small: think_, work: think_, spare: null, decide, search: { access: { provider: "custom", key: null, baseUrl: null }, model: "", voice: "" } };
  const chosen = process.argv.slice(2).filter((a): a is keyof typeof EVALS => a in EVALS);
  let bad = false;
  for (const name of chosen.length ? chosen : (Object.keys(EVALS) as (keyof typeof EVALS)[])) {
    const t0 = Date.now(), s = await EVALS[name](v), part = s.right / s.all;
    const ok = part >= LEAST[name] && (name !== "relations" || s.harm === 0);
    bad ||= !ok;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${s.right}/${s.all} (${Math.round(part * 100)}%, at least ${LEAST[name] * 100}%), ${s.harm} harmful, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const w of s.wrong) console.log(`       ${w}`);
  }
  process.exit(bad ? 1 : 0);
}
