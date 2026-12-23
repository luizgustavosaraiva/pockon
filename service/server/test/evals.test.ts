// The evals themselves (evals/run.ts), with a decision model that always answers the same: a score nobody checked would
// say nothing. And the fixed rule that holds without a decision account, on the same cases.
import { afterAll, expect, test } from "bun:test";
import { RELATIONS } from "../evals/cases";
import { EVALS } from "../evals/run";
import { BASES } from "../src/brain/decide";
import { CLAIMS } from "../src/brain/think";
import { ENDS } from "../evals/cases";
import type { Voice } from "../src/voice/settings";
import { at, brain, KEY } from "./fake-brain";

afterAll(() => brain.reset());
const nobody: Voice = { hear: null, speak: null, think: null, small: null, work: null, decide: null, search: null };

test("a model that calls everything the same is caught doing harm", async () => {
  BASES.typesafe = `${at}/typesafe`;
  const v = { ...nobody, decide: { access: { provider: "typesafe", key: KEY, baseUrl: null }, model: "jev", voice: "" } };
  brain.decide = (q) => Object.fromEntries(Object.keys(q).map((k) => [k, { type: "choice", choice: "same", probabilities: { same: 1 } }]));
  const bad = await EVALS.relations(v);
  expect(bad.right).toBe(RELATIONS.filter((c) => c.want.includes("same")).length);
  expect(bad.harm).toBe(bad.all - bad.right);
  brain.decide = (q, state) => {
    const c = RELATIONS.find((c) => c.old.text === state.memories[0].text && c.new.text === state.new.text)!;
    return Object.fromEntries(Object.keys(q).map((k) => [k, { type: "choice", choice: c.want[0], probabilities: { [c.want[0]!]: 1 } }]));
  };
  expect(await EVALS.relations(v)).toMatchObject({ right: RELATIONS.length, harm: 0 });
});

test("the fixed rule, without a decision account", async () => {
  const s = await EVALS.relations(nobody);
  console.log(`the fixed rule: ${s.right}/${s.all}, ${s.harm} harmful\n  ${s.wrong.join("\n  ")}`);
  expect(s.right / s.all).toBeGreaterThan(0.5);
});

test("every answer that says what it did not do is noticed, to be judged", () => {
  for (const c of ENDS.filter((c) => c.want.includes("unbacked"))) expect([c.answer, CLAIMS.test(c.answer)]).toEqual([c.answer, true]);
  for (const s of ["São nove horas.", "Não guardei: senhas eu não guardo.", "144."]) expect([s, CLAIMS.test(s)]).toEqual([s, false]);
});
