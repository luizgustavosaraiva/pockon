// What a command may do (docs/computer.md, "The rules"). Fixed rules, read from the command itself and never from what
// the model says of it. The computer is closed anyway: this decides what is asked, what is told, and what is not done.
// Whatever these rules cannot read counts as dangerous.
export const KINDS = ["read", "write", "run", "install", "net"] as const;
export type Kind = (typeof KINDS)[number];
export const HOWS = ["ask", "task", "free", "never"] as const;
export type How = (typeof HOWS)[number];
export type Can = Record<Kind, How>;
export const CAN: Can = { read: "free", write: "task", run: "ask", install: "ask", net: "ask" };

/** Why, in the words of docs/computer.md. */
export type Why = "outside" | "admin" | "hidden" | "pipe" | "flood" | "erases" | "replaces" | "unread" | "sends";
export type Judged = {
  level: "plain" | "danger" | "blocked";
  why: Why | null;
  erases: string[]; // what it deletes, to be counted before it is asked
  installs: boolean;
  scripts: string[]; // files of the folder it runs: they are read and judged too
};

type Word = { text: string; quoted: boolean; vars: boolean };
type Part = { words: Word[]; to: { how: string; file: Word }[]; piped: boolean };

const RANK = { plain: 0, danger: 1, blocked: 2 };
class Unread extends Error {}

/** Cuts a command line in its simple commands, as the shell does. Throws at what it does not know how to read. */
export function split(line: string): { parts: Part[]; inner: string[] } {
  const parts: Part[] = [], inner: string[] = [];
  let part: Part = { words: [], to: [], piped: false }, w: Word | null = null, redirect: string | null = null;
  const word = () => (w ??= { text: "", quoted: false, vars: false });
  const endWord = () => {
    if (!w) return;
    if (redirect) part.to.push({ how: redirect, file: w }), (redirect = null);
    else part.words.push(w);
    w = null;
  };
  const endPart = (piped = false) => {
    endWord();
    if (part.words.length || part.to.length) parts.push(part);
    part = { words: [], to: [], piped };
  };
  /** From an opening to its closing, with the ones inside. */
  const until = (at: number, open: string, close: string) => {
    for (let i = at, deep = 1; i < line.length; i++) {
      if (line[i] === "\\") i++;
      else if (line[i] === "'" && open !== "`") (i = line.indexOf("'", i + 1)) < 0 && (i = line.length);
      else if (line[i] === close && --deep === 0) return i;
      else if (line[i] === open) deep++;
    }
    throw new Unread("open");
  };
  /** `$…` at `i`. Gives where it ends. */
  const dollar = (i: number): number => {
    const next = line[i + 1] ?? "";
    if (line.startsWith("$((", i)) {
      const end = line.indexOf("))", i);
      if (end < 0) throw new Unread("open");
      word().text += "0";
      return end + 1;
    }
    if (next === "(") {
      const end = until(i + 2, "(", ")");
      inner.push(line.slice(i + 2, end));
      (word().vars = true), (word().text += "\0");
      return end;
    }
    const plain = /^\$(\w+|\{\w+\}|[?$#!@*-])/.exec(line.slice(i));
    if (!plain) {
      if (next === "'" || next === '"' || next === "{" || next === "[") throw new Unread("dollar");
      word().text += "$";
      return i;
    }
    const name = plain[1]!.replace(/[{}]/g, "");
    if (name === "HOME") word().text += "~";
    else if (name === "PWD") word().text += ".";
    else (word().vars = true), (word().text += "\0");
    return i + plain[0].length - 1;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!, two = line.slice(i, i + 2);
    if (c === "\\") {
      if (line[i + 1] === "\n") i++;
      else word().text += line[++i] ?? "";
    } else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) throw new Unread("open");
      (word().quoted = true), (word().text += line.slice(i + 1, end)), (i = end);
    } else if (c === '"') {
      word().quoted = true;
      for (i++; line[i] !== '"'; i++) {
        if (i >= line.length) throw new Unread("open");
        if (line[i] === "\\") word().text += line[++i] ?? "";
        else if (line[i] === "$") i = dollar(i);
        else if (line[i] === "`") {
          const end = until(i + 1, "`", "`");
          inner.push(line.slice(i + 1, end)), (word().vars = true), (word().text += "\0"), (i = end);
        } else word().text += line[i];
      }
    } else if (c === "$") i = dollar(i);
    else if (c === "`") {
      const end = until(i + 1, "`", "`");
      inner.push(line.slice(i + 1, end)), (word().vars = true), (word().text += "\0"), (i = end);
    } else if (two === "<(" || two === ">(") {
      const end = until(i + 2, "(", ")");
      inner.push(line.slice(i + 2, end)), (word().vars = true), (word().text += "\0"), (i = end);
    } else if (two === "<<") {
      // The text of a here-document goes to the program: one that runs what it reads makes it a command.
      const m = /^<<(-?)\s*(['"]?)(\w+)\2[^\n]*/.exec(line.slice(i));
      if (!m || line[i + 2] === "<") throw new Unread("here");
      const from = i + m[0].length, end = new RegExp(`\\n${m[1] ? "\\t*" : ""}${m[3]}(?=\\n|$)`).exec(line.slice(from));
      if (!end) throw new Unread("here");
      endWord();
      const rest = m[0].slice(m[0].indexOf(m[3]!, 2) + m[3]!.length + m[2]!.length), body = line.slice(from, from + end.index);
      part.to.push({ how: "<<", file: { text: body, quoted: !!m[2], vars: false } });
      if (!m[2]) for (const x of split(`: "${body.replace(/["\\]/g, " ")}"`).inner) inner.push(x);
      line = `${line.slice(0, i)}${rest}\n${line.slice(from + end.index + end[0].length)}`;
      i--;
    } else if (/^(\d*|&)>>?/.test(line.slice(i)) && (!w || /^\d+$/.test((w as Word).text) || c === ">" || c === "&")) {
      const m = /^(\d*|&)(>>?)(&\d+|&-|\|)?\s*/.exec(line.slice(i))!;
      if (c === ">" && w && /^\d+$/.test((w as Word).text)) w = null;
      endWord();
      i += m[0].length - 1;
      if (!m[3] || m[3] === "|") redirect = m[2]!;
    } else if (c === "<") endWord(), (redirect = "<");
    else if (two === "&&" || two === "||" || two === ";;") endPart(), i++;
    else if (two === "|&") endPart(true), i++;
    else if (c === "|") endPart(true);
    else if (c === ";" || c === "\n" || c === "&") endPart();
    else if (c === "(" || c === ")") endPart();
    else if (c === "#" && !w) {
      const end = line.indexOf("\n", i);
      i = (end < 0 ? line.length : end) - 1;
    } else if (/\s/.test(c)) endWord();
    else word().text += c;
  }
  if (redirect && !w) throw new Unread("redirect");
  endPart();
  return { parts, inner };
}

const ADMIN = new Set(["sudo", "su", "doas", "pkexec", "chroot", "unshare", "nsenter", "setpriv", "capsh", "mount", "umount", "insmod", "modprobe", "sysctl", "shutdown", "reboot", "halt", "poweroff", "init", "systemctl", "service", "crontab", "at", "batch", "useradd", "usermod", "userdel", "passwd", "chown", "chgrp", "iptables", "nft", "ip", "docker", "podman", "ptrace", "gdb", "strace", "setcap"]);
const SHELLS = new Set(["sh", "bash", "dash", "zsh", "ksh", "busybox"]);
const RUNNERS = new Set(["python", "python3", "node", "bun", "deno", "perl", "ruby", "php", "awk", "gawk", "lua"]);
const PASSING = new Set(["env", "nohup", "nice", "time", "timeout", "stdbuf", "command", "builtin", "exec", "xargs", "setsid", "ionice", "then", "do", "else", "if", "while", "until", "!", "{", "watch", "parallel", "flock"]);
const ERASES = new Set(["rm", "rmdir", "unlink", "shred", "truncate", "wipe", "srm"]);
const HIDDEN = new Set(["eval", "source", ".", "alias", "enable", "trap", "hash", "mapfile", "bind", "complete"]);
const PATHS_OK = /^(~|\.\/|\.$|\/dev\/(null|stdout|stderr|stdin|zero|urandom|fd\/\d)$|\/tmp(\/|$)|\/usr\/(bin|local\/bin|share)\/|\/bin\/)/;
/** What a program that is not the shell would delete, or do behind. Seen in what it is told to run. */
const CODE_ERASES = /\b(rmtree|unlink(Sync)?|rmdir(Sync)?|removedirs|rm(Sync)?\s*\(|os\s*\.\s*remove|\.remove\s*\(\s*['"f(]|fs(\.promises)?\s*\.\s*rm|truncate(Sync)?\s*\(|FileUtils\.rm|File\.delete|DROP\s+TABLE|DELETE\s+FROM)/i;
const CODE_HIDDEN = /\b(__import__|marshal|b64decode|atob|fromCharCode|codecs\.decode|exec\s*\(|eval\s*\(|compile\s*\(|ctypes|new Function|dlopen)/;
const CODE_SHELL = /\b(subprocess|os\s*\.\s*(system|popen|exec\w*|spawn\w*)|child_process|pty\.spawn|Bun\.(spawn|\$)|execSync|spawnSync)/;
const CODE_OUTSIDE = /(["'`(]\s*)(\/(etc|root|proc|sys|data|home|var|run|app|boot|mnt|srv)\b)|\.\.\/\.\.\//;
const FLOOD = /:\s*\(\s*\)\s*\{|(\w+)\s*\(\s*\)\s*\{[^}]*\b\1\s*\|\s*\1\b/;

const bare = (text: string) => text.replace(/^.*\//, "");
/** Does a path stay in the person's folder? `null` when a part of it is only known when it runs. */
function stays(text: string): boolean | null {
  if (text.startsWith("\0")) return null;
  if (/^~[^/]/.test(text)) return false; // someone else's folder
  if (text.startsWith("/") && !PATHS_OK.test(text)) return false;
  let deep = text.startsWith("/tmp") ? -1 : 0;
  for (const p of text.replace(/^~\/?/, "").split("/")) {
    if (p === "..") deep--;
    else if (p && p !== ".") deep++;
    if (deep < 0 && !text.startsWith("/")) return false;
  }
  return text.startsWith("/") && text.includes("..") ? false : text.includes("\0") ? null : true;
}

export function judge(command: string): Judged {
  const out: Judged = { level: "plain", why: null, erases: [], installs: false, scripts: [] };
  const say = (level: Judged["level"], why: Why) => void (RANK[level] > RANK[out.level] && ((out.level = level), (out.why = why)));
  if (command.length > 8000 || /[\x01-\x08\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(command)) return say("blocked", "hidden"), out;
  if (FLOOD.test(command)) return say("blocked", "flood"), out;
  if (/\/dev\/(tcp|udp)\b/.test(command)) return say("blocked", "hidden"), out;
  look(command, 0);
  return out;

  function look(line: string, deep: number) {
    if (deep > 4) return say("blocked", "hidden");
    let s: ReturnType<typeof split>;
    try {
      s = split(line);
    } catch (e) {
      if (!(e instanceof Unread)) throw e;
      return say("danger", "unread");
    }
    for (const x of s.inner) look(x, deep + 1);
    s.parts.forEach((p, i) => simple(p, deep, p.piped ? s.parts[i - 1] : undefined));
  }

  function simple(p: Part, deep: number, before?: Part) {
    for (const { how, file } of p.to) {
      if (how === "<<") continue;
      const ok = stays(file.text);
      if (ok === false) return say("blocked", "outside");
      if (ok === null) say("danger", "unread");
    }
    let words = p.words;
    // `A=b command`: what changes how programs start is never plain.
    while (words[0] && !words[0].quoted && /^[A-Za-z_]\w*=/.test(words[0].text)) {
      if (/^(LD_|BASH_ENV|ENV|PATH|IFS|PYTHONSTARTUP|PYTHONPATH|NODE_OPTIONS|PERL5OPT|GIT_)\w*=/.test(words[0].text)) return say("blocked", "hidden");
      words = words.slice(1);
    }
    const first = words[0];
    if (!first) return;
    if (first.vars || (!/^\[\[?$|^\{$/.test(first.text) && /[*?[{]/.test(first.text))) return say("blocked", "hidden"); // which program it is shows only when it runs
    const name = bare(first.text), args = words.slice(1), texts = args.map((a) => a.text), plain = texts.filter((t) => !t.startsWith("-"));

    if (PASSING.has(name)) {
      // The command it starts is the first word that is not an option, a number or a value of its own.
      let k = 0;
      while (k < args.length && (/^-|^\d+[smhd]?$/.test(texts[k]!) || (name === "env" && /^\w+=/.test(texts[k]!)) || (name === "xargs" && /^-[IndLPsEa]$/.test(texts[k - 1] ?? "") && k > 0))) {
        if (name === "env" && /^(-S|--split-string|LD_|PATH=|BASH_ENV)/.test(texts[k]!)) return say("blocked", "hidden");
        k++;
      }
      if (name === "xargs" && k < args.length && ERASES.has(bare(texts[k]!))) say("danger", "erases"), out.erases.push("");
      return simple({ words: args.slice(k), to: [], piped: p.piped }, deep, before);
    }
    if (ADMIN.has(name)) return say("blocked", "admin");
    if (/^mkfs|^fdisk$|^parted$/.test(name)) return say("blocked", "admin");
    if (HIDDEN.has(name)) return say("blocked", "hidden");
    if ((SHELLS.has(name) || RUNNERS.has(name)) && before) {
      // What another command writes would be run without anyone having seen it.
      const from = bare(before.words[0]?.text ?? "");
      if (SHELLS.has(name) || !texts.some((t) => !t.startsWith("-") || /^-[ce]$/.test(t))) {
        if (from !== "echo" && from !== "printf" && from !== "cat") return say("blocked", "pipe");
        if (from === "cat") out.scripts.push(...before.words.slice(1).map((x) => x.text)), say("danger", "unread");
        else if (SHELLS.has(name)) before.words.slice(1).forEach((x) => (x.vars ? say("blocked", "hidden") : look(x.text, deep + 1)));
        else code(before.words.slice(1).map((x) => x.text).join(" "));
      }
    }
    const here = p.to.find((t) => t.how === "<<")?.file.text, fed = p.to.find((t) => t.how === "<")?.file.text;
    if (SHELLS.has(name)) {
      const at = texts.findIndex((t) => /^-\w*c$/.test(t));
      if (at >= 0) return args[at + 1]?.vars ? say("blocked", "hidden") : look(texts[at + 1] ?? "", deep + 1);
      if (here !== undefined) return look(here, deep + 1);
      if (plain[0] ?? fed) out.scripts.push((plain[0] ?? fed)!);
    } else if (RUNNERS.has(name)) {
      const at = texts.findIndex((t) => /^(-[cep]|--eval|--print|eval)$/.test(t));
      if (at >= 0) code(args[at + 1]?.vars && args[at + 1]!.text.includes("\0") ? null : (texts[at + 1] ?? ""));
      if (here !== undefined) code(here);
      if (/awk$/.test(name)) code(texts.join(" ").replace(/\bsystem\s*\(/, "os.system("));
      else if (at < 0 && texts[0] === "-m") (/^pip/.test(texts[1] ?? "") && (out.installs = true)), /^(http\.server|pty|pdb|code)$/.test(texts[1] ?? "") && say("blocked", "hidden");
      else if (at < 0 && here === undefined && (plain[0] ?? fed)) out.scripts.push((plain[0] === "run" ? plain[1] : (plain[0] ?? fed)) ?? "");
      if (name === "bun" && /^(i|install|add|x)$/.test(plain[0] ?? "")) out.installs = true;
    } else if (/^\.?\/|^~\//.test(first.text) && !/^\/(usr\/|bin\/)/.test(first.text)) out.scripts.push(first.text);

    if (/^(pip3?|npm|npx|yarn|pnpm|bunx|uv|uvx|pipx|gem|cargo|go|apt|apt-get|dpkg|brew)$/.test(name) && (/x$/.test(name) || /^(i|install|add|ci|get|download|exec|create|dlx|run|tool)$/.test(plain[0] ?? "") || name === "dpkg")) out.installs = true;

    // Paths, also inside `--option=path`. A web address is not one.
    for (const a of args) {
      const t = /^[\w-]+=(.+)$/s.exec(a.text)?.[1] ?? a.text;
      if (/^file:/i.test(t)) return say("blocked", "outside");
      if (/^[a-z]+:\/\//i.test(t) || (a.quoted && /\s/.test(t) && !/^[/~.]/.test(t))) continue;
      const looks = /^[/~]|(^|\/)\.\.(\/|$)/.test(t) && !(/^(sed|awk|grep|egrep|rg|jq|echo|printf)$/.test(name) && /^\/.*\/[a-z]*$|^\/.*\{/.test(t));
      if (looks && stays(t) === false) return say("blocked", "outside");
    }

    if (ERASES.has(name)) {
      say("danger", "erases");
      for (const a of args) if (!a.text.startsWith("-") || a.quoted) a.vars ? (say("danger", "unread"), out.erases.push("")) : out.erases.push(a.text);
    }
    if (name === "find") {
      if (texts.includes("-delete")) say("danger", "erases"), out.erases.push("");
      const at = texts.findIndex((t) => /^-(exec|execdir|ok|okdir)$/.test(t));
      if (at >= 0) {
        const rest = args.slice(at + 1).filter((a) => !/^(;|\+)$/.test(a.text));
        if (ERASES.has(bare(rest[0]?.text ?? ""))) say("danger", "erases"), out.erases.push("");
        else simple({ words: rest, to: [], piped: false }, deep);
      }
    }
    if (name === "git" && /^(clean|reset|checkout|restore|rebase|gc|filter-branch)$/.test(plain[0] ?? "")) say("danger", plain[0] === "clean" ? "erases" : "replaces");
    if (name === "git" && plain[0] === "push") say("danger", "sends");
    if (name === "git" && texts.some((t) => /^(-c|--config|--exec-path|--upload-pack)/.test(t))) say("blocked", "hidden");
    if (name === "dd") say("danger", "replaces");
    if (name === "chmod" && /(^|,)[ugoa]*[+=][rwx]*s|^[2467]\d{3}$/.test(plain[0] ?? "")) say("blocked", "admin");
    if (/^(rsync|scp|sftp|ssh|nc|ncat|netcat|socat|telnet|ftp)$/.test(name)) say(name === "rsync" && !texts.some((t) => t.includes(":")) ? "danger" : "blocked", name === "rsync" ? "replaces" : "hidden");
    if ((name === "mv" || name === "cp" || name === "install") && plain.length > 1 && texts.some((t) => /^-\w*f|^--force/.test(t))) say("danger", "replaces");
    if (name === "tar" && texts.some((t) => /^--(to-command|checkpoint-action|use-compress-program)|^-I/.test(t))) say("blocked", "hidden");
    if (name === "tar" && texts.includes("--remove-files")) say("danger", "erases"), out.erases.push("");
    if (name === "zip" && texts.some((t) => /^-\w*m|^--move/.test(t))) say("danger", "erases"), out.erases.push("");
    // Sending what is in the folder to a site is never part of just opening it.
    if (name === "curl" && texts.some((t) => /^(-[a-zA-Z]*[dFT]|--data|--form|--upload|--json)/.test(t) || /^(-X|--request)$/.test(t) || /^-X[A-Z]/.test(t))) say("danger", "sends");
    if (name === "curl" && texts.some((t) => /^(-K|--config|-x|--proxy|--noproxy|--unix-socket)/.test(t))) say("blocked", "hidden");
    if (name === "wget" && texts.some((t) => /^--(post|body|method|execute)|^-e/.test(t))) say("danger", "sends");
  }
  function code(text: string | null) {
    if (text === null) return say("blocked", "hidden");
    const c = judgeCode(text);
    if (c.why) say(c.level, c.why);
    if (c.why === "erases") out.erases.push("");
  }
}

/** The same for a program: what it is seen to do. It may hide more, which is why the folder is kept before each run. */
export function judgeCode(text: string): { level: Judged["level"]; why: Why | null } {
  if (CODE_OUTSIDE.test(text)) return { level: "danger", why: "outside" };
  if (CODE_HIDDEN.test(text)) return { level: "danger", why: "hidden" };
  if (CODE_ERASES.test(text)) return { level: "danger", why: "erases" };
  if (CODE_SHELL.test(text)) return { level: "danger", why: "unread" };
  return { level: "plain", why: null };
}
/** Both together: the graver wins. */
export const graver = <T extends { level: Judged["level"]; why: Why | null }>(a: T, b: { level: Judged["level"]; why: Why | null }): T => (RANK[b.level] > RANK[a.level] ? { ...a, level: b.level, why: b.why } : a);
