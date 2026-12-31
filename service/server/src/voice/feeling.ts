// How an answer is said (docs/voice.md, Feeling): a voice that knows how takes cues in brackets, such as [warm], among the
// words. They are for the voice alone: neither the screen, nor what is kept, ever has one.
import type { Ready } from "./settings";

// Few, and only what suits an assistant. Each was spoken in Portuguese by Daniel and Adrian on 2026-12-31 and written down
// again by a machine: none was read aloud. An unknown one may be, so only these go.
export const FEELINGS = ["warm", "happy", "excited", "calm", "curious", "surprised", "relieved", "serious", "reassuringly", "playful", "softly", "laughs", "chuckles", "sighs"] as const;

const CUE = /\[([a-z][a-z '-]{1,30})\]/gi;
const known = new Set<string>(FEELINGS);
const tidy = (text: string) => text.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([.,!?…])/g, "$1");

/** Does this voice act on the cues? */
export const feels = (who: Ready | null) => who?.access.provider === "soniox";
/** The words alone. */
export const unfelt = (text: string) => (text.includes("[") ? tidy(text.replace(CUE, "")).trim() : text);
/** What goes to the voice: the words, and the cues it is known to follow. */
export const cued = (text: string) => tidy(text.replace(CUE, (all, cue: string) => (known.has(cue.toLowerCase()) ? all.toLowerCase() : ""))).trim();

export const HOW =
  `Your voice can act. Where the words really carry a feeling, put a cue before them, in English and in brackets, one of: ${FEELINGS.map((f) => `[${f}]`).join(" ")}. ` +
  "One or two in an answer at most, and none in a plain fact. Use no other brackets. The person never sees the cues: do not speak of them.";
