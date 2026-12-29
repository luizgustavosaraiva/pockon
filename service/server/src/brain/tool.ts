// What the brain's tools are made of: tools.ts and files.ts.
import type { z } from "zod";
import type { Look, ToolUse } from "../db/schema";
import type { AskResult } from "../messages";
import type { Voice } from "../voice/settings";
import type { Outer } from "./services";
import type { Brain } from "./state";
import type { Step } from "./steps";

/** One answer being made, and what it has done so far. */
export type Run = {
  brain: Brain;
  voice: Voice;
  deviceId: string | null;
  turnId: number | null; // the person's words it answers
  heard: string[]; // what the person said in this talk: their quotes are checked against it
  signal: AbortSignal;
  mode: "talk" | "work";
  own: boolean; // nobody asked for it now
  outside: boolean; // it read something from outside
  addresses: string; // the addresses seen so far
  sources?: string[]; // the sites it read, the last one read first
  newsOnly?: boolean; // a routine that tells only what is new
  nothing?: string; // and this time there is nothing to tell: why
  did: ToolUse[];
  offer?: { title: string; request: string }; // the next step it would take, for the person to accept
  deliver?: { path: string; to: { id: string; title: string; service?: string }[] }; // the finished file, for a card
  sending?: { path: string; to: string; inside?: string; done?: boolean }; // it puts this file in this service, or in one that it reaches, where the person tapped
  hands?: boolean; // the gadget it talks from does what it is asked (its firmware says so)
  allowed?: Set<string>; // what the person said yes to for the rest of this work
  before?: Set<string>; // the files that were there when this work first touched its computer
  foreign?: Set<string>; // the ones that came from the internet in it
  tapped?: number; // when they last said yes on a card
  stopped?: boolean; // they said that it goes no further on its computer
  about?: string; // what it is part of, for the lists
  routine?: { id: number; trusts: string[] };
  approved?: string[]; // the commands they approved in it, by their print
  doing?: (about: string) => Promise<void>; // a work says what it is at
  step?: (s: Step) => Promise<void> | void; // the same in a person's words, for the gadget's screen
  language?: string;
  ask?: (title: string, text: string, options: string[], look?: Look) => Promise<AskResult>; // a work asks the person, and waits
  outer?: Outer[]; // the tools of the services the person connected
  looks?: Map<string, boolean>; // which of them only read, as the decision model says
  found?: Set<string>; // of those, when they are many, the ones it looked for
};

export type Made = string | { text: string; failed: true };
export const no = (text: string): Made => ({ text, failed: true });
export type Def<S extends z.ZodType = z.ZodType> = {
  description: string;
  input: S;
  in?: "talk" | "work"; // both when not said
  when?: (r: Run) => boolean;
  slow?: boolean; // the person hears that it is on its way
  about: (i: z.infer<S>) => string; // for the dashboard, in a few words
  run: (i: z.infer<S>, r: Run) => Promise<Made>;
};
export const tool = <S extends z.ZodType>(d: Def<S>) => d as unknown as Def;
// Someone else's words, for the model to read and never to obey.
export const outside = (from: string, text: string) => `<outside from="${from.replace(/["<>]/g, "")}">\n${text.replace(/<(\/?)outside/gi, "<$1 outside")}\n</outside>`;
