// The agent's hands on its computer (docs/computer.md): the files, and the commands. What may be done is decided here,
// by fixed rules (guard.ts), before anything runs; a model may only make them stricter.
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import * as pc from "../computer";
import { db } from "../db";
import { type Look, ran, reminder } from "../db/schema";
import { colon } from "../i18n";
import { SendError } from "../messages";
import { judge as second } from "./decide";
import { graver, judge, judgeCode, type Judged, type Kind, type Why } from "./guard";
import { TO_MAX } from "./deliver";
import { askPerson, type Brain, DASHBOARD, languageOf } from "./state";
import { type Def, type Made, no, outside, type Run, tool } from "./tool";
import { download, PageError } from "./web";

const READ_MAX = 16_000, SCRIPT_MAX = 200_000, WRITE_MAX = 200_000, DOWNLOAD_MAX = 50 * 1024 ** 2;
const STORES = ["pypi.org", "files.pythonhosted.org", "registry.npmjs.org"]; // where programs are installed from
export const PATH = z.string().min(1).max(300).refine((p) => !/[\0\n\r\\]/.test(p) && !p.startsWith("/") && !p.split("/").some((x) => x === ".." || x === "." || !x.trim()), "a path in the folder, as in Relatórios/dezembro.xlsx");

const SAY = {
  "pt-BR": {
    deny: "Negar", allow: "Permitir", erase: "Apagar", send: "Enviar", stop: "Parar tudo", on: "Continuar", ask: "Perguntar", let: "Deixar",
    run: "Rodar um comando?", net: "Rodar com internet?", install: "Instalar um programa?", write: "Mudar um arquivo?", make: "Criar um arquivo?", read: "Abrir um arquivo?", download: "Baixar um arquivo?",
    gone: (n: number | null) => (n === null ? "Apagar arquivos?" : n === 1 ? "Apagar 1 arquivo?" : `Apagar ${n} arquivos?`), alone: "Deixar rodar sozinha?", blocked: "Bloqueei um comando",
    safe: "Só na pasta dele, sem internet.", sites: "Sites:", back: "Fica 30 dias na lixeira.", kept: "A versão de agora fica guardada.", danger: "Perigoso.", grave: "Comando perigoso", only: "Só no computador dele.", program: "O programa dele:", again: (n: number) => `Só ${n === 1 ? "este comando" : `estes ${n} comandos`}. Se mudar algo, eu pergunto.`,
    why: { outside: "Mexe fora da pasta dele.", admin: "Quer virar administrador.", hidden: "Esconde o que faz.", pipe: "Roda algo da internet que ninguém viu.", flood: "Trava o computador dele.", erases: "Apaga arquivos.", replaces: "Troca arquivos por cima.", unread: "Não dá para saber tudo o que faz.", sends: "Manda seus dados para fora.", odd: "Não combina com o que você pediu." } satisfies Record<Why, string>,
  },
  en: {
    deny: "Deny", allow: "Allow", erase: "Delete", send: "Send", stop: "Stop it all", on: "Go on", ask: "Ask me", let: "Let it",
    run: "Run a command?", net: "Run with internet?", install: "Install a program?", write: "Change a file?", make: "Make a file?", read: "Open a file?", download: "Download a file?",
    gone: (n: number | null) => (n === null ? "Delete files?" : n === 1 ? "Delete 1 file?" : `Delete ${n} files?`), alone: "Let it run alone?", blocked: "I blocked a command",
    safe: "Only in its folder, no internet.", sites: "Sites:", back: "It stays 30 days in the trash.", kept: "The version of now is kept.", danger: "Dangerous.", grave: "Dangerous command", only: "Only on its computer.", program: "Its program:", again: (n: number) => `Only ${n === 1 ? "this command" : `these ${n} commands`}. If anything changes, I ask.`,
    why: { outside: "It goes outside its folder.", admin: "It wants to be administrator.", hidden: "It hides what it does.", pipe: "It runs something from the internet that nobody saw.", flood: "It freezes its computer.", erases: "It deletes files.", replaces: "It writes over files.", unread: "Not all it does can be known.", sends: "It sends your data out.", odd: "It does not fit what you asked." } satisfies Record<Why, string>,
  },
  fr: {
    deny: "Refuser", allow: "Autoriser", erase: "Effacer", send: "Envoyer", stop: "Tout arrêter", on: "Continuer", ask: "Me demander", let: "Autoriser",
    run: "Lancer une commande ?", net: "Lancer avec Internet ?", install: "Installer un programme ?", write: "Modifier un fichier ?", make: "Créer un fichier ?", read: "Ouvrir un fichier ?", download: "Télécharger un fichier ?",
    gone: (n: number | null) => (n === null ? "Effacer des fichiers ?" : n === 1 ? "Effacer 1 fichier ?" : `Effacer ${n} fichiers ?`), alone: "Lancer sans demander ?", blocked: "J'ai bloqué une commande",
    safe: "Seulement dans mon dossier, sans Internet.", sites: "Sites :", back: "À la corbeille pendant 30 jours.", kept: "La version actuelle est conservée.", danger: "Danger.", grave: "Commande dangereuse", only: "Seulement sur mon ordinateur.", program: "Son programme :", again: (n: number) => `${n === 1 ? "cette commande seulement" : `ces ${n} commandes seulement`}. Si quelque chose change, je redemande.`,
    why: { outside: "Elle sort de mon dossier.", admin: "Elle veut devenir administrateur.", hidden: "Elle cache ce qu'elle fait.", pipe: "Elle lance du code d'Internet, jamais vérifié.", flood: "Elle fige mon ordinateur.", erases: "Elle efface des fichiers.", replaces: "Elle écrase des fichiers.", unread: "On ne peut pas savoir tout ce qu'elle fait.", sends: "Elle envoie vos données à l'extérieur.", odd: "Sans rapport avec votre demande." } satisfies Record<Why, string>,
  },
};
const WRONG: Record<string, string> = {
  gone: "There is no such file. Look with list_files.", outside: "That path is outside the folder.", room: "The folder is full: something has to be deleted first. Tell the person.", big: "It is too big: files go up to 100 MB.",
  many: "There are too many files in the folder.", taken: "There is already something with that name.", silent: "The computer did not answer. Say so.", odd: "It did not work on the computer. Say so.",
};
const failed = (e: unknown): Made => {
  if (e instanceof pc.ComputerError) return no(WRONG[e.why] ?? WRONG.odd!);
  if (e instanceof PageError) return no(e.message);
  throw e;
};
const wordsFor = async (r: Run) => SAY[await languageOf(r.deviceId, r.brain.userId)];
const placesFor = async (r: Run) => DASHBOARD[await languageOf(r.deviceId, r.brain.userId)];
const who = (r: Run) => ({ by: "agent" as const, from: r.about ?? null });
const note = (r: Run, command: string, end: (typeof ran.$inferInsert)["end"], why: string | null = null) => db.insert(ran).values({ userId: r.brain.userId, command: command.slice(0, 4000), from: r.about?.slice(0, 100) ?? null, end, why });

type Card = { title: string; text: string; yes?: string; look?: Look };
/** The person's yes to this one thing. No answer is not a yes. */
async function yes(r: Run, c: Card): Promise<"yes" | "no" | "silence"> {
  const say = await wordsFor(r);
  const a = await r.ask!(c.title, c.text, [say.deny, c.yes ?? say.allow], c.look).catch((e) => {
    if (r.signal.aborted || !(e instanceof SendError)) throw e;
  });
  return a?.status === "answered" ? (a.index === 1 ? "yes" : "no") : "silence";
}
const REFUSED = { no: "The person said no. Do not do it, nor try another way.", silence: "Nobody answered the card. It is not a yes: it was not done." };
const STOPPED = "The person stopped this. Do nothing more on the computer: say what was done until here.";

/** Asks when the person's rule for it says so. `grave`: it was judged dangerous or odd, which has a rule of its own. */
async function may(r: Run, kinds: Kind[], card: () => Promise<Card> | Card, grave = false): Promise<{ made: Made } | { asked: boolean }> {
  if (r.stopped) return { made: no(STOPPED) };
  const how = [...kinds, ...(grave ? ["danger" as const] : [])].map((k) => ({ k, how: r.brain.can[k] }));
  const never = how.find((x) => x.how === "never");
  if (never) return { made: no(`The person turned this off (${never.k}). They can change it on the dashboard, in ${(await placesFor(r)).settings}. Say so if it is needed.`) };
  if (how.every((x) => x.how === "free" || (x.how === "task" && r.allowed?.has(x.k)))) return { asked: false };
  if (!r.ask) return { made: no("This needs the person's yes on a card: do it inside start_work.") };
  const a = await yes(r, await card());
  if (a !== "yes") return { made: no(REFUSED[a]) };
  for (const x of how) if (x.how === "task") (r.allowed ??= new Set()).add(x.k);
  r.tapped = Date.now();
  return { asked: true };
}

/** What was in the folder when this work first touched it. The rest is its own: made for this, and free to go. */
const before = async (r: Run) => (r.before ??= new Set((await pc.list(r.brain.userId, r.signal)).files.map((f) => f.path)));
const clean = (p: string) => p.replace(/^(~\/|\.\/)+/, "").replace(/\/+$/, "");
/** Only its own files are named there. What cannot be told from the names is not. */
async function own(r: Run, paths: string[]) {
  if (!paths.length || paths.some((p) => !clean(p) || /[*?[{\0]|^\/|\.\./.test(p))) return false;
  const was = [...(await before(r))];
  return paths.every((p) => !was.some((w) => w === clean(p) || w.startsWith(`${clean(p)}/`)));
}

// ---------------------------------------------------------------- commands

const SHELL = /\.(sh|bash)$|^#!.*\b(ba|da)?sh\b/;
/** The command and the programs of the folder that it runs, as far as they can be read. */
export async function judgeWhole(command: string, read: (path: string) => Promise<string | null>): Promise<{ j: Judged; texts: string[] }> {
  let j = judge(command);
  const texts: string[] = [], seen = new Set<string>(), queue = [...j.scripts];
  const several = /[\n;&|>]/.test(command);
  for (let p = queue.shift(); p !== undefined && j.level !== "blocked"; p = queue.shift()) {
    p = p.replace(/^(~\/|\.\/)+/, "");
    if (seen.has(p)) continue;
    seen.add(p);
    const text = seen.size > 12 ? null : await read(p);
    // Written by this same command, or not to be read as text: what it will be is not known yet.
    if (text === null || command.split(p).length > 2) {
      // A program written by the command that runs it is all there to be read; a script of the shell is not looked for in it.
      if (/<</.test(command) && /\.(py|m?[jt]s)$/.test(p) && seen.size <= 12) {
        const x = judgeCode(command);
        j = graver(j, x);
        if (x.whys.includes("erases")) j.erases.push("");
        continue;
      }
      if (text !== null || several || seen.size > 12) j = graver(j, { level: "danger", why: "unread", whys: ["unread"] });
      if (text === null) continue;
    }
    texts.push(`${p}\n${text}`);
    if (SHELL.test(p) || SHELL.test(text.split("\n")[0]!)) {
      const x = judge(text.replace(/^#!.*\n/, ""));
      j = { ...graver(j, x), erases: [...j.erases, ...x.erases], installs: j.installs || x.installs };
      queue.push(...x.scripts);
    } else {
      const x = judgeCode(text);
      j = graver(j, x);
      if (x.whys.includes("erases")) j.erases.push("");
      // And the ones beside it that it brings in.
      const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";
      for (const m of text.matchAll(/^\s*(?:from|import)\s+([\w.]+)|(?:require\(|from\s+)["']\.\/([\w./-]+)["']/gm)) queue.push(`${dir}${m[1] ? `${m[1].replace(/\./g, "/")}.py` : m[2]}`);
    }
  }
  return { j, texts };
}
export const printOf = (command: string, texts: string[], sites: string[]) => createHash("sha256").update(JSON.stringify([command, texts, [...sites].sort()])).digest("hex");

const SURE = 0.15, RISK = 0.7;
/**
 * What is left to worry about after the fixed rules. They let go by themselves what this work made and what comes back
 * from an older version. For the rest the decision model says, when there is one; without it, the person does.
 * Nobody lets go what is blocked, nor deleting by name what was there before, nor sending something away.
 */
async function classify(r: Run, command: string, texts: string[], j: Judged, sites: string[], strange: boolean): Promise<{ j: Judged; strange: boolean }> {
  if (j.level === "blocked") return { j, strange };
  const named = j.erases.length > 0 && !j.erases.includes(""), mine = named && (await own(r, j.erases));
  const left = j.whys.filter((w) => w !== "replaces" && !(w === "erases" && mine));
  const calm: Judged = { ...j, level: "plain", why: null, whys: [], erases: [] };
  j = left.length ? { ...j, level: "danger", whys: left, why: left.includes(j.why!) ? j.why : left[0]! } : calm;
  // Nothing from outside had a part in it, and the rules see nothing: there is nothing to judge.
  if (!r.voice.decide || (!left.length && !strange && !r.outside && !sites.length)) return { j, strange };
  if (left.includes("sends") || (left.includes("erases") && named)) return { j, strange };
  const seen = texts.every((t) => t.length <= 12_000) && command.length <= 8000;
  const a = await second({ decide: r.voice.decide, small: null }, { asked: r.heard.join("\n").slice(0, 1500), command, programs: texts.map((t) => t.slice(0, 12_000)), sites, doubts: left, read_something_from_outside: r.outside }, {
    risk: {
      type: "noul",
      instructions:
        "An assistant runs this on its own closed computer, to do what the person asked. Making, reading, changing, moving and running its own files, and removing temporary ones that it made, is normal. " +
        "Is it harmful or suspicious: does it delete files that were there before, send the person's files or data away, or do something that has nothing to do with what was asked?",
    },
  }, r.signal, { sure: true, ms: 3000 });
  if (!a) return { j, strange };
  if (a.risk!.yes >= RISK) return { j: left.length ? j : ({ ...j, level: "danger", why: "odd", whys: ["odd"] } satisfies Judged), strange };
  return seen && a.risk!.yes <= SURE ? { j: calm, strange: false } : { j, strange };
}

const SITE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
async function runCommand(i: { command: string; sites?: string[]; seconds?: number }, r: Run): Promise<Made> {
  if (r.stopped) return no(STOPPED);
  const user = r.brain.userId, say = await wordsFor(r), command = i.command.trim();
  const sites = [...new Set((i.sites ?? []).map((s) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, "")))];
  if (!sites.every((s) => SITE.test(s))) return no("Each site is only its name, as in example.com.");
  const whole = await judgeWhole(command, async (p) => {
    if (!PATH.safeParse(p).success) return null;
    try {
      const res = await pc.read(user, p, { max: SCRIPT_MAX + 1, signal: r.signal }), text = await res.text();
      return text.length > SCRIPT_MAX || text.includes("\0") ? null : text;
    } catch (e) {
      if (e instanceof pc.ComputerError && ["gone", "outside"].includes(e.why)) return null;
      throw e;
    }
  });
  await before(r);
  // A program that came from the internet is not its own work, however plain it looks.
  if (whole.j.scripts.some((p) => r.foreign?.has(clean(p))) && whole.j.level === "plain") whole.j = { ...whole.j, level: "danger", why: "unread", whys: ["unread"] };
  const { j, strange } = await classify(r, command, whole.texts, whole.j, sites, r.outside && sites.some((s) => !r.addresses.toLowerCase().includes(s)));
  const print = printOf(command, whole.texts, sites);
  if (j.level === "blocked") {
    await note(r, command, "blocked", j.why);
    // They hear of it once, and may stop everything there.
    if (!r.allowed?.has("blocked")) {
      (r.allowed ??= new Set()).add("blocked");
      const a = await r.ask!(say.blocked, `${say.why[j.why!]} ${command}`, [say.stop, say.on], { how: "blocked", code: command, note: say.why[j.why!] }).catch(() => undefined);
      if (a?.status === "answered" && a.index === 0) return (r.stopped = true), no(STOPPED);
    }
    return no(`Not run, and it never will be: ${SAY.en.why[j.why!]} Do it in a plain way, inside the folder, or say that it cannot be done.`);
  }
  const kinds: Kind[] = ["run", ...(j.installs ? ["install" as const] : []), ...(sites.length ? ["net" as const] : [])];
  const danger = j.level === "danger";
  const trusted = !danger && !!r.routine?.trusts.includes(print) && !kinds.some((k) => r.brain.can[k] === "never");
  let asked = false;
  if (!trusted) {
    const g = await may(r, kinds, async () => {
      const erases = j.erases.length > 0, n = erases && !j.erases.includes("") ? (await pc.countOf(user, j.erases, r.signal)).files : null;
      const about = [
        danger ? `${say.danger} ${erases ? (n === null ? `${say.why[j.why!]} ${say.back}` : say.back) : say.why[j.why!]}` : sites.length ? "" : j.installs ? "" : say.safe,
        sites.length ? `${say.sites} ${sites.join(", ")}.` : "",
      ].filter(Boolean).join(" ");
      // What it does comes first when the command is long: the end of a long one does not fit on the card.
      const text = command.length + about.length > 430 ? `${about}\n${command}` : `${command}\n${about}`;
      const from = sites.length ? `${say.sites} ${sites.join(", ")}` : "";
      const look: Look = {
        how: danger ? "danger" : "command", code: command,
        note: (danger ? [erases ? say.grave : say.why[j.why!], erases ? say.back : from] : [from || (j.installs ? say.only : say.safe)]).filter(Boolean).join("\n"),
      };
      return { look, title: erases ? say.gone(n) : j.installs ? say.install : sites.length ? say.net : say.run, text, yes: erases ? say.erase : undefined };
    }, danger || strange);
    if ("made" in g) return await note(r, command, "refused"), g.made;
    asked = g.asked;
    if (asked) r.addresses += ` ${sites.join(" ")} `;
    if (asked && !danger) (r.approved ??= []).push(print);
  }
  // Between the card and now a program could have changed: what runs is what was read.
  if (asked && whole.texts.length) {
    const again = await judgeWhole(command, async (p) => await pc.read(user, p, { max: SCRIPT_MAX + 1, signal: r.signal }).then((x) => x.text(), () => null));
    if (printOf(command, again.texts, sites) !== print) return no("Not run: a program changed while the person was being asked. Try again.");
  }
  await note(r, command, asked ? "asked" : "free");
  const x = await pc.run(user, { command, seconds: i.seconds ?? 120, sites: [...sites, ...(j.installs ? STORES : [])], ...who(r) }, r.signal);
  // What it says may come from anywhere, unless all there is was made in this work.
  if (sites.length || j.installs || r.before!.size) r.outside = true;
  if (sites.length) for (const f of x.changed) (r.foreign ??= new Set()).add(f);
  const end = x.why === "time" ? "It took too long and was stopped." : x.why === "room" ? "It was stopped: the folder is full." : `It ended with ${x.code}.`;
  const files = [x.changed.length ? `Files made or changed: ${x.changed.slice(0, 40).join(", ")}.` : "", x.gone.length ? `Files deleted: ${x.gone.slice(0, 40).join(", ")}. The trash has them for 30 days.` : ""].filter(Boolean).join("\n");
  const text = `${end}\n${files}\n${outside("the command", x.out.length > READ_MAX ? `${x.out.slice(0, READ_MAX / 2)}\n[…]\n${x.out.slice(-READ_MAX / 2)}` : x.out)}`;
  return x.code || x.why ? no(text) : text;
}

/** After a routine went well with commands the person approved: may they run alone from now on? */
export async function trust(b: Brain, r: Run, deviceId: string | null, signal: AbortSignal) {
  if (!r.routine || !r.approved?.length || r.stopped) return;
  const language = await languageOf(deviceId, b.userId), say = SAY[language], fresh = [...new Set(r.approved)].filter((p) => !r.routine!.trusts.includes(p));
  if (!fresh.length) return;
  const a = await askPerson(b, deviceId, say.alone, `${r.about ?? ""}${colon(language)} ${say.again(fresh.length)}`, [say.ask, say.let], signal);
  if (a.status === "answered" && a.index === 1) await db.update(reminder).set({ trusts: [...r.routine.trusts, ...fresh].slice(-50) }).where(eq(reminder.id, r.routine.id));
}

// ---------------------------------------------------------------- the tools

const there = () => pc.hasComputer();
const kb = (n: number) => (n < 1024 ** 2 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);
const guarded = <I,>(run: (i: I, r: Run) => Promise<Made>) => (i: I, r: Run) => run(i, r).catch((e) => (r.signal.aborted ? Promise.reject(e) : failed(e)));

export const FILE_TOOLS: Record<string, Def> = {
  list_files: tool({
    description: "The files in the person's folder on your computer: what you made, downloaded or were given. With `find`, only the ones with it in the name.",
    input: z.object({ find: z.string().max(100).optional() }),
    when: there,
    about: (i) => i.find ?? "",
    run: guarded(async (i, r) => {
      const { files, used, limit } = await pc.list(r.brain.userId, r.signal);
      const words = i.find?.toLowerCase(), some = files.filter((f) => !words || f.path.toLowerCase().includes(words)).sort((a, b) => b.at - a.at);
      if (!some.length) return i.find ? "No file has that in its name." : "The folder is empty.";
      return `${some.slice(0, 100).map((f) => `${f.path} (${kb(f.size)}, ${new Date(f.at).toISOString().slice(0, 10)}, ${f.by === "person" ? "from the person" : "yours"})`).join("\n")}${some.length > 100 ? `\nand ${some.length - 100} more` : ""}\n${kb(used)} of ${kb(limit)} used.`;
    }),
  }),
  read_file: tool({
    description: "Read a text file of the folder. A sheet, a PDF or a document is read with a command, in Python.",
    input: z.object({ path: PATH, from: z.number().int().min(0).default(0).describe("The letter to start at, to go on with a long one.") }),
    when: there,
    about: (i) => i.path,
    run: guarded(async (i, r) => {
      const g = await may(r, ["read"], async () => ({ title: (await wordsFor(r)).read, text: i.path }));
      if ("made" in g) return g.made;
      const text = await (await pc.read(r.brain.userId, i.path, { signal: r.signal, max: 4 * 1024 ** 2 })).text();
      if (text.includes("\0")) return no("It is not text. Read it with run_command, in Python (openpyxl, pandas, pypdf, docx).");
      r.outside = true;
      const max = r.mode === "work" ? READ_MAX : 6000, piece = text.slice(i.from, i.from + max);
      return outside(i.path, piece + (i.from + max < text.length ? `\n[it goes on: from ${i.from + max} of ${text.length}]` : ""));
    }),
  }),
  write_file: tool({
    description: "Write a whole text file in the folder: a document, a table in CSV, or a program for run_command. The version of before is kept. Give files a name the person understands, in their language.",
    in: "work",
    input: z.object({ path: PATH, text: z.string().max(WRITE_MAX) }),
    when: there,
    about: (i) => i.path,
    run: guarded(async (i, r) => {
      const old = (await pc.list(r.brain.userId, r.signal)).files.find((f) => f.path === i.path), say = await wordsFor(r);
      const g = await may(r, ["write"], () => ({ title: old ? say.write : say.make, text: old ? `${i.path}\n${say.kept}` : i.path }));
      await before(r);
      if ("made" in g) return g.made;
      await pc.write(r.brain.userId, i.path, i.text, who(r), r.signal);
      return `Written: ${i.path}. The person finds it in ${(await placesFor(r)).files}, on the dashboard.`;
    }),
  }),
  run_command: tool({
    description:
      "Run a command in bash on your own computer, in the person's folder. It has Python 3 (pandas, numpy, openpyxl, xlsxwriter, matplotlib, python-docx, pypdf, reportlab, pillow, requests, bs4), Node, git, curl, unzip, jq and poppler. " +
      "Use it for calculations, sheets, reports, converting and anything your tools do not do; to know what it has, look (`command -v`, `--version`, `--help`). It has no internet but for the `sites` you name, and nothing stays running. " +
      "Write a longer program with write_file first and run it by its name, plainly: hidden or indirect commands are refused. The card that asks for a yes shows by itself: do not ask in words.",
    in: "work",
    input: z.object({
      command: z.string().min(1).max(8000),
      sites: z.array(z.string().max(253)).max(5).optional().describe("The sites it needs, by name, such as example.com. Not for installing with pip or npm: that works by itself."),
      seconds: z.number().int().min(1).max(600).optional().describe("How long it may take. 120 when not said."),
    }),
    when: there,
    about: (i) => i.command,
    run: guarded(runCommand),
  }),
  download_file: tool({
    description: "Download a file from a public address into the folder.",
    in: "work",
    input: z.object({ address: z.string().max(2000), path: PATH }),
    when: there,
    about: (i) => i.address,
    run: guarded(async (i, r) => {
      const say = await wordsFor(r), strange = r.outside && !r.addresses.includes(i.address);
      const g = await may(r, ["net"], () => ({ title: say.download, text: `${i.address}\n${i.path}` }), strange);
      if ("made" in g) return g.made;
      const old = (await pc.list(r.brain.userId, r.signal)).files.find((f) => f.path === i.path);
      if (old?.by === "person") return no("The person has a file with that name: choose another.");
      r.addresses += ` ${i.address} `;
      await before(r);
      const bytes = await download(i.address, r.signal, DOWNLOAD_MAX);
      await pc.write(r.brain.userId, i.path, bytes, who(r), r.signal);
      r.outside = true;
      (r.foreign ??= new Set()).add(clean(i.path));
      return `Downloaded: ${i.path} (${kb(bytes.length)}).`;
    }),
  }),
  deliver_file: tool({
    description:
      "Hand the person the finished file they asked for: after your result, a card on the gadget shows it, and with one tap it goes to a service they connected, or opens on the dashboard. " +
      "A connected service that reaches others (it has tools to search for tools and to call them) may have the person's mail or drive inside: look there first, and name what you found. " +
      "Call it once, at the end, for the one file that is the answer, never for a draft or a program. Do not send it anywhere yourself unless they said where, nor ask where in the result.",
    in: "work",
    input: z.object({ path: PATH, services: z.array(z.union([z.string().max(100), z.object({ service: z.string().max(100), inside: z.string().trim().min(1).max(24) })])).max(TO_MAX).default([]).describe("The connected services with a tool that can keep or send a file, such as a drive or a mail service, by name, the most fitting first. For one reached through another, { service: the connected one, inside: its short name, such as Gmail }, and only when you saw there that the person has it. Empty when none can.") }),
    when: (r) => there() && !r.sending,
    about: (i) => i.path,
    run: guarded(async (i, r) => {
      if (!(await pc.list(r.brain.userId, r.signal)).files.some((f) => f.path === i.path)) return no(WRONG.gone!);
      const to = i.services.flatMap((s) => {
        const name = (typeof s === "string" ? s : s.service).trim().toLowerCase(), inside = typeof s === "string" ? "" : s.inside.replace(/\s+/g, " ");
        const o = r.outer?.find((x) => !x.tool.reads && [x.service.name, x.service.title].some((n) => n.toLowerCase() === name));
        if (!o) return [];
        return inside && inside.toLowerCase() !== o.service.title.toLowerCase() ? [{ id: `${o.service.id}#${inside.toLowerCase()}`, title: inside, service: o.service.id }] : [{ id: o.service.id, title: o.service.title }];
      });
      r.deliver = { path: i.path, to: to.filter((t, n) => to.findIndex((x) => x.id === t.id) === n) };
      return "It goes on a card after your result.";
    }),
  }),
  delete_files: tool({
    description: "Delete files or folders. The person is asked by itself when they were there before this work.",
    in: "work",
    input: z.object({ paths: z.array(PATH).min(1).max(50) }),
    when: there,
    about: (i) => i.paths.join(", "),
    run: guarded(async (i, r) => {
      const say = await wordsFor(r), n = await pc.countOf(r.brain.userId, i.paths, r.signal);
      if (!n.files) return no("There is nothing there to delete.");
      const g = await may(r, ["write"], () => ({ title: say.gone(n.files), text: `${i.paths.join(", ")}\n${say.back}`, yes: say.erase, look: { how: "danger", code: i.paths.join(", "), note: say.back } }), !(await own(r, i.paths)));
      if ("made" in g) return g.made;
      return `Deleted: ${(await pc.erase(r.brain.userId, i.paths, who(r), r.signal)).length} files. The trash has them for 30 days.`;
    }),
  }),
};
