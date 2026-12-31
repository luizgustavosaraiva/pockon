// A file gets to the person (docs/computer.md, "A file gets to the person"): the card with the services they connected,
// the link that opens it on the dashboard with their login only, and the file itself inside a call to a service.
import { and, eq } from "drizzle-orm";
import * as pc from "../computer";
import { db } from "../db";
import { fileLink, type Handing, user, work } from "../db/schema";
import { env } from "../env";
import type { Language } from "../i18n";
import { type Brain, card, cut, languageOf } from "./state";
import { judge as second } from "./decide";
import type { Run } from "./tool";
import type { Outer } from "./services";

export const DELIVER = {
  "pt-BR": { later: "Depois", panel: "No painel", retry: "Tentar", sent: "Enviado:", unsent: "Não foi enviado", kept: "Está guardado no painel", kinds: { sheet: "Planilha", slides: "Apresentação", picture: "Imagem", text: "Documento", other: "Arquivo" } },
  en: { later: "Later", panel: "Dashboard", retry: "Try again", sent: "Sent:", unsent: "It was not sent", kept: "It is kept on the dashboard", kinds: { sheet: "Sheet", slides: "Slides", picture: "Picture", text: "Document", other: "File" } },
  fr: { later: "Plus tard", panel: "Dashboard", retry: "Réessayer", sent: "Envoyé :", unsent: "Non envoyé", kept: "Conservé dans le dashboard", kinds: { sheet: "Tableau", slides: "Présentation", picture: "Image", text: "Document", other: "Fichier" } },
};
export const TO_MAX = 4; // services on the card, besides the dashboard
const CARRY_MAX = 8 * 1024 ** 2;
const kindOf = (name: string): keyof (typeof DELIVER)["en"]["kinds"] =>
  /\.(xlsx?|xlsm|ods|csv|tsv)$/i.test(name) ? "sheet" : /\.(pptx?|odp|key)$/i.test(name) ? "slides" : /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name) ? "picture" : /\.(txt|md|docx?|odt|pdf|rtf|html?)$/i.test(name) ? "text" : "other";
const sizeOf = (n: number, l: Language) => (n < 1024 ** 2 ? `${Math.max(1, Math.round(n / 1024))} ${l === "fr" ? "Ko" : "KB"}` : `${(n / 1024 ** 2).toFixed(1).replace(".", l === "en" ? "." : ",")} ${l === "fr" ? "Mo" : "MB"}`);
export const nameOf = (path: string) => path.split("/").at(-1)!;
const bareName = (path: string) => nameOf(path).replace(/(.)\.[A-Za-z0-9]{1,5}$/, "$1"); // the card says its kind apart

// ---------------------------------------------------------------- the link

const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // none that looks like another
const newCode = () => {
  let out = "";
  while (out.length < 10) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 10) out += LETTERS[b % 31]; // 248 = 8 × 31: no letter comes more than another
  return out;
};
/** The address of a file on the dashboard. The code alone opens nothing: whoever opens it has to be this account. */
export async function linkOf(userId: string, path: string): Promise<string> {
  await db.insert(fileLink).values({ code: newCode(), userId, path }).onConflictDoNothing({ target: [fileLink.userId, fileLink.path] });
  const [l] = await db.select().from(fileLink).where(and(eq(fileLink.userId, userId), eq(fileLink.path, path)));
  return `${env.publicUrl}/a/${l!.code}`;
}
/** The file behind a code, for its owner. For anyone else it is as if there were none. */
export async function pathOfLink(userId: string, code: string): Promise<string | null> {
  const [l] = await db.select().from(fileLink).where(and(eq(fileLink.code, code), eq(fileLink.userId, userId)));
  return l?.path ?? null;
}
const bare = (link: string) => link.replace(/^https?:\/\//, "");

// ---------------------------------------------------------------- the card

/** Puts the file on a card, as a work that waits for a tap. Null when the file is no longer there. */
export async function hand(b: Brain, deviceId: string | null, d: { path: string; to: Handing["to"] }, text: string, failed?: string) {
  const f = (await pc.list(b.userId)).files.find((x) => x.path === d.path);
  if (!f) return null;
  const l = await languageOf(deviceId, b.userId), file: Handing = { path: d.path, ...(kindOf(d.path) === "sheet" ? { sheet: true } : {}), link: await linkOf(b.userId, d.path), note: `${DELIVER[l].kinds[kindOf(d.path)]} · ${sizeOf(f.size, l)}`, to: d.to, ...(failed ? { failed } : {}) };
  const [w] = await db.insert(work).values({ userId: b.userId, deviceId, title: cut(bareName(d.path), 60), request: text, state: "offered", offered: true, file }).returning();
  return w!;
}
/** What the card shows. The first option is always the quiet one, and the dashboard opens on the gadget itself, with the link. */
export function handCard(file: Handing, title: string, text: string, language: Language) {
  const say = DELIVER[language], code = bare(file.link);
  if (file.failed) return { title: say.unsent, text: `${file.failed}\n${title}\n${code}`, options: [say.panel, say.retry], look: { how: "failed" as const, code, note: `${title}\n${say.kept}` } };
  return { title, text: `${text}\n${code}`, options: [say.later, ...file.to.map((t) => t.title), say.panel], look: { how: "file" as const, code, note: file.note, sheet: file.sheet } };
}
/** The service they tapped; null when they left it, or opened it on the dashboard. */
export const picked = (file: Handing, index: number) => (file.failed ? (index === 1 ? file.to[0] : undefined) : file.to[index - 1]) ?? null;

export const sendRequest = (file: Handing, to: Handing["to"][number], own: string, through?: string) =>
  `The person tapped "${to.title}" on the card of the file "${file.path}". Put it there now, ${through ? `through ${through}, which reaches it: look there for the right tool first, then make one call that does this and nothing else,` : `with the tools of ${to.title},`} for the person themselves: save it among their files, or, if it is a mail service, send it to their own address, ${own}. ` +
  `Pass the file as {{base64:${file.path}}}, {{text:${file.path}}} or {{link:${file.path}}}, as the tool takes it${through ? "; inside code, only the first, between quotes" : ""}. A link alone is only for a tool that takes no file. Do not change the file nor send it to anyone else. Then say in one short sentence where it is.`;

export async function sent(b: Brain, deviceId: string | null, w: { id: number; title: string }, to: string, file: Handing) {
  const say = DELIVER[await languageOf(deviceId, b.userId)];
  await card(b, deviceId, bareName(file.path), `${say.sent} ${to}`, false, { workId: w.id, look: { how: "sent", code: bare(file.link), note: `${say.sent} ${to}` } });
}

// ---------------------------------------------------------------- the file inside a call

const HOLE = /\{\{(base64|text|link):([^{}\n]{1,300})\}\}/g;
export const carries = (input: unknown) => [...JSON.stringify(input).matchAll(HOLE)].map((m) => JSON.parse(`"${m[2]}"`) as string);
/** For the person to read: the file's name, and not how it is written for us. */
export const holesSaid = (text: string) => text.replace(HOLE, (_, how: string, path: string) => `[${path}${how === "link" ? ", link" : ""}]`);

/** The input with the files in it. The model never sees nor writes what is inside them. */
export async function filled(userId: string, input: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown>> {
  let left = CARRY_MAX;
  const get = async (how: string, path: string) => {
    if (how === "link") return linkOf(userId, path);
    const bytes = new Uint8Array(await (await pc.read(userId, path, { signal, max: left + 1 })).arrayBuffer());
    if ((left -= bytes.length) < 0) throw new pc.ComputerError("big");
    return how === "text" ? new TextDecoder().decode(bytes) : Buffer.from(bytes).toString("base64");
  };
  const walk = async (v: unknown): Promise<unknown> => {
    if (typeof v === "string") {
      let out = "", at = 0;
      for (const m of v.matchAll(HOLE)) (out += v.slice(at, m.index) + (await get(m[1]!, m[2]!))), (at = m.index + m[0].length);
      return out + v.slice(at);
    }
    if (Array.isArray(v)) return Promise.all(v.map(walk));
    if (v && typeof v === "object") return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await walk(x)])));
    return v;
  };
  return (await walk(input)) as Record<string, unknown>;
}

const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/**
 * Did the tap on the card already say yes to this very call? Only to keep this one file in the service they tapped, among
 * their own things, or to send it to their own address. Everything else has a card of its own.
 */
export async function tappedFor(r: Run, o: Outer, input: Record<string, unknown>): Promise<boolean> {
  if (!r.sending || r.sending.to !== o.service.id || o.tool.erases) return false;
  const files = carries(input);
  if (!files.length || files.some((p) => p !== r.sending!.path)) return false;
  const mails = JSON.stringify(input).match(MAIL) ?? [];
  // A tool that runs what is written in the call may do anything: the rules below cannot read it. The decision model does, and
  // without one, or in doubt, there is a card.
  if (r.sending.inside || /exec|eval|script|code|batch|call|run/i.test(o.tool.name)) {
    const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, r.brain.userId));
    if (!r.voice.decide || mails.some((m) => m.toLowerCase() !== u!.email.toLowerCase())) return false;
    const a = await second({ decide: r.voice.decide, small: null }, { file: r.sending.path, place: r.sending.inside ?? o.service.title, own_address: u!.email, service: o.service.title, tool: o.tool.name, description: o.tool.about.slice(0, 2000), call: JSON.stringify(input).slice(0, 12_000) }, {
      only: { type: "noul", instructions: "Does this call do only one thing: put `file` (written as {{base64:…}}, {{text:…}} or {{link:…}}) in `place`, among the person's own files, or send it by mail to `own_address`? No when it goes to another place or another person, is shared or public, or when it also reads, changes, deletes or sends anything else." },
    }, r.signal, { sure: true, ms: 4000 });
    return JSON.stringify(input).length <= 12_000 && !!a && a.only!.yes >= 0.9;
  }
  if (mails.length) {
    const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, r.brain.userId));
    return mails.every((m) => m.toLowerCase() === u!.email.toLowerCase());
  }
  return /upload|create|save|add|write|put|import/i.test(o.tool.name) && !/message|mail|post|share|invite|comment|send|publish|public/i.test(o.tool.name) && !/"(public|anyone|everyone|shared?)"/i.test(JSON.stringify(input));
}
