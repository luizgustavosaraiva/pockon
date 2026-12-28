// Signing in to a plan from the dashboard. The maker's own program makes the link, checks the person on the maker's own
// page and keeps the sign-in in the account's folder. Pockon passes on the code that Claude's page shows, and keeps none.
import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { Codex, endCodex } from "./codex";
import { empty, envOf, folder, mark, type PlanId, PROGRAMS } from "./session";

const LASTS_MS = 15 * 60_000;
export type SignIn = { id: string; state: "waiting" | "checking" | "done" | "failed"; url: string; code?: string; plan?: string; error?: string };
type Live = SignIn & { account: string; write?: (code: string) => void; stop: () => void };
const live = new Map<string, Live>();
const show = ({ id, state, url, code, plan, error }: Live): SignIn => ({ id, state, url, code, plan, error });

const PLAN: Record<string, string> = { pro: "Pro", max: "Max", ultra: "Ultra", team: "Team", enterprise: "Enterprise", plus: "Plus", business: "Business", free: "Free", go: "Go", edu: "Edu" };
const planName = (p: unknown) => (typeof p === "string" && /^[\w -]{1,30}$/.test(p) ? (PLAN[p] ?? p) : "");

async function run(id: PlanId, account: string, args: string[]): Promise<string> {
  const p = Bun.spawn([...PROGRAMS[id], ...args], { cwd: empty(), env: envOf(account), stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 15_000 });
  return new Response(p.stdout).text();
}

/** Signs out there, and deletes the folder. */
export async function forgetPlan(id: PlanId, account: string) {
  endCodex(account);
  await run(id, account, id === "codex" ? ["logout"] : ["auth", "logout"]).catch(() => "");
  await rm(folder(account), { recursive: true, force: true });
  mark(account, null);
}

const until = async (ok: () => boolean, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(100)) if (ok()) return true;
  return false;
};

/** `keep` is told when the person is in: which folder has the sign-in, and the plan's name. */
export async function begin(userId: string, id: PlanId, keep: (account: string, plan: string) => Promise<void>): Promise<SignIn> {
  const who = `${userId}:${id}`;
  cancel(userId, id);
  const account = crypto.randomUUID();
  mkdirSync(folder(account), { recursive: true, mode: 0o700 });
  let stopProgram = () => {};
  const s: Live = {
    id: crypto.randomUUID(), state: "waiting", url: "", account,
    stop: () => {
      clearTimeout(timer);
      stopProgram();
    },
  };
  live.set(who, s);
  const fail = (error: string) => {
    if (s.state === "done" || s.state === "failed") return;
    (s.state = "failed"), (s.error = error);
    s.stop();
    void rm(folder(account), { recursive: true, force: true });
  };
  const timer = setTimeout(() => fail("O tempo para entrar acabou. Comece de novo."), LASTS_MS);
  timer.unref?.();
  const finish = async (plan: string) => {
    if (s.state === "failed" || live.get(who) !== s) return;
    try {
      await keep(account, plan);
      (s.state = "done"), (s.plan = plan);
      s.stop();
    } catch (e) {
      console.warn(`${id}: ${(e as Error).message}`);
      fail("A conta entrou, mas não consegui guardá-la. Tente de novo.");
    }
  };

  if (id === "codex") {
    const c = new Codex(account);
    stopProgram = () => c.end();
    c.onAccount = async (method, p) => {
      if (method !== "account/login/completed") return;
      if (!p.success) return fail("A OpenAI não confirmou a entrada. Comece de novo.");
      s.state = "checking";
      const a = await c.ask("account/read", {}).catch(() => null);
      if (a?.account?.type === "chatgpt") await finish(planName(a.account.planType));
      else fail("A OpenAI não confirmou a entrada. Comece de novo.");
    };
    try {
      await c.ready;
      const l = await c.ask("account/login/start", { type: "chatgptDeviceCode" });
      (s.url = l.verificationUrl), (s.code = l.userCode);
    } catch (e) {
      console.warn(`codex: ${(e as Error).message}`);
      fail("A OpenAI não deu o código. Ligue a entrada por código em ChatGPT › Configurações › Segurança e tente de novo.");
    }
  } else {
    const p = Bun.spawn([...PROGRAMS.claudecode, "auth", "login", "--claudeai"], { cwd: empty(), env: envOf(account), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    stopProgram = () => p.kill();
    let said = "";
    for (const out of [p.stdout, p.stderr]) void (async () => {
      const d = new TextDecoder();
      for await (const c of out) said = (said + d.decode(c, { stream: true })).slice(-8000);
    })().catch(() => {});
    s.write = (code) => (p.stdin.write(`${code}\n`), p.stdin.flush());
    void p.exited.then(async () => {
      if (s.state === "failed") return;
      s.state = "checking";
      let j: any = null;
      try {
        j = JSON.parse(await run(id, account, ["auth", "status", "--json"]));
      } catch {}
      if (j?.loggedIn) await finish(planName(j.subscriptionType));
      else fail("A Anthropic não aceitou o código. Comece de novo e copie o código inteiro.");
    });
    // The link comes inside a terminal's own marks.
    await until(() => !!(s.url = said.match(/https:\/\/[^\s\x07\x1b]+\/oauth\/authorize[^\s\x07\x1b]*/)?.[0] ?? "") || s.state !== "waiting", 15_000);
    if (!s.url) fail("O Claude Code não deu o link. Tente de novo.");
  }
  if (s.url && !/^https:\/\/([\w-]+\.)*(claude\.ai|claude\.com|anthropic\.com|openai\.com|chatgpt\.com)\//.test(s.url)) fail("O link para entrar não é da empresa certa.");
  return show(s);
}

export function code(userId: string, id: PlanId, text: string): SignIn | null {
  const s = live.get(`${userId}:${id}`);
  if (!s) return null;
  if (s.state === "waiting" && s.write) {
    s.state = "checking";
    s.write(text);
  }
  return show(s);
}
export const look = (userId: string, id: PlanId): SignIn | null => {
  const s = live.get(`${userId}:${id}`);
  return s ? show(s) : null;
};
/** `only`: this sign-in and not a newer one, when a screen that closes speaks after the next one opened. */
export function cancel(userId: string, id: PlanId, only?: string) {
  const s = live.get(`${userId}:${id}`);
  if (only && s?.id !== only) return;
  live.delete(`${userId}:${id}`);
  if (!s || s.state === "done" || s.state === "failed") return;
  s.state = "failed";
  s.error = "Essa entrada foi cancelada. Comece de novo.";
  s.stop();
  void rm(folder(s.account), { recursive: true, force: true });
}
