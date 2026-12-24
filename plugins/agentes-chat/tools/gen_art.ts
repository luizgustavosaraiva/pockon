// Writes bot_art.h from the drawing of the agents in agentes.chat (packages/ui/src/agent/engine.js): the colors, the eyes,
// the expressions and the accessories, exactly as they are there.
// Run: bun plugins/agentes-chat/tools/gen_art.ts <path to engine.js> plugins/agentes-chat/bot_art.h
const [from, to] = process.argv.slice(2);
const e = await import(from);
type Eye = { w: number; h: number; cy: number; kind?: string; right?: Eye };
const hex = (h: string) => `0x${h.slice(1, 7).toUpperCase()}`;
const eye = (s: Eye) => `{${s.w}f, ${s.h}f, ${s.cy}f, EYE_${(s.kind ?? "pill").toUpperCase()}}`;
const list = (type: string, name: string, rows: string[]) => `static const ${type} ${name}[] = {\n${rows.map((r) => `    ${r},\n`).join("")}};\n\n`;

let c = `// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// Made by tools/gen_art.ts from agentes.chat's packages/ui/src/agent/engine.js. Do not edit by hand.
#pragma once
#include <stdint.h>

typedef enum { EYE_PILL, EYE_ARC, EYE_LID, EYE_CUP, EYE_SPIRAL, EYE_HEART, EYE_STAR, EYE_CROSS, EYE_RING, EYE_SLANT } eye_kind_t;
typedef struct { float w, h, cy; eye_kind_t kind; } eye_t;
typedef struct { const char *name; uint32_t top, bottom; } bot_color_t;
typedef struct { const char *name; eye_t left, right; } bot_eyes_t;
typedef struct { char letter; uint32_t rgb; } bot_ink_t;
typedef struct { const char *name; int8_t ox, oy, count; const char *const *rows; } bot_worn_t;

#define BODY_RADIUS ${e.BODY_RADIUS}f
#define BODY_CUT ${e.BODY_CUT}f
static const float EYE_X[2] = {${e.EYE_X.map((v: number) => `${v}f`).join(", ")}};
static const eye_t EYE_WRITING = ${eye(e.WRITING_EYE)};

`;
c += list("bot_color_t", "COLORS", Object.entries(e.AGENT_GRADIENTS as Record<string, string[]>).map(([n, [a, b]]) => `{"${n}", ${hex(a!)}, ${hex(b!)}}`));
const both = ([n, s]: [string, Eye]) => `{"${n}", ${eye(s)}, ${eye(s.right ?? s)}}`;
c += list("bot_eyes_t", "EYES", Object.entries(e.EYE_STYLES as Record<string, Eye>).map(both));
c += list("bot_eyes_t", "EXPRESSIONS", Object.entries(e.EXPRESSIONS as Record<string, Eye>).map(both));
c += "// As the platform draws them on a dark ground.\n";
c += list("bot_ink_t", "INKS", Object.keys(e.ACCESSORY_PALETTE).map((ch) => `{'${ch}', ${hex(e.accessoryInk(ch, true))}}`));
c += "// A letter that is a checker of two others.\n";
c += list("char", "CHECKS", []).replace("[] = {\n}", `[][4] = {${Object.entries(e.ACCESSORY_CHECK as Record<string, string[]>).map(([k, v]) => `"${k}${v.join("")}"`).join(", ")}}`);
const worn = Object.entries(e.ACCESSORIES as Record<string, { ox: number; oy: number; rows: string[] }>);
for (const [n, a] of worn) c += list("char *const", `ROWS_${n.toUpperCase()}`, a.rows.map((r) => JSON.stringify(r))).trimEnd() + "\n";
c += "\n" + list("bot_worn_t", "WORN", worn.map(([n, a]) => `{"${n}", ${a.ox}, ${a.oy}, ${a.rows.length}, ROWS_${n.toUpperCase()}}`)).trimEnd() + "\n";
await Bun.write(to!, c);
