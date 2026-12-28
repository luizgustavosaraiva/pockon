// The AI plans (docs/ai-plans.md), with programs that stand in for the real ones.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loop } from "../src/brain/think";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "../src/db";
import { user, voiceKey, voiceSettings } from "../src/db/schema";
import { env } from "../src/env";
import { mark, PROGRAMS, stateOf, transcript } from "../src/plans/session";
import { VoiceError } from "../src/voice/ask";
import { think, type Tool, type Turn } from "../src/voice/models";
import { voiceOf } from "../src/voice/settings";
import { whyWords } from "../src/voice/words";
import { call, OWNER, ownerCookie } from "./helpers";

const acc = "00000000-0000-4000-8000-000000000001", program = new URL("fake-program.ts", import.meta.url).pathname;
const tools: Tool[] = ["one", "two"].map((name) => ({ name, description: name, input: { properties: {} } }));
let cookie = "";
const logged = () => readFileSync(join(env.plansDir, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));

beforeAll(async () => {
  env.plansDir = mkdtempSync(join(tmpdir(), "plans-"));
  mkdirSync(join(env.plansDir, acc));
  PROGRAMS.claudecode = [process.execPath, program, "claude"];
  PROGRAMS.codex = [process.execPath, program, "codex"];
  process.env.SECRET_OF_THE_SERVER = "x";
  await migrateDb();
  cookie = await ownerCookie();
});
afterAll(() => rmSync(env.plansDir, { recursive: true, force: true }));
beforeEach(() => mark(acc, null));

async function answer(provider: string, text: string, results: Record<string, { text: string; failed?: boolean }> = {}) {
  const turns: Turn[] = [{ from: "person", text }], a = { provider, key: null, baseUrl: null, account: acc };
  let all = "", steps = 0;
  for (;;) {
    const g = think(a, "sonnet", "Be Pockon.", turns, "t", AbortSignal.timeout(8000), { tools });
    let n = await g.next();
    for (; !n.done; n = await g.next()) all += n.value;
    steps++;
    if (!n.value) return { all, steps, turns };
    turns.push({ from: "calls", text: "", ...n.value }, { from: "results", results: n.value.calls.map((c) => ({ id: c.id, name: c.name, ...results[c.name]! })) });
  }
}
const why = async (p: Promise<unknown>) => p.then(() => null, (e) => e as VoiceError);

describe.each(["claudecode", "codex"])("%s", (id) => {
  test("answers", async () => expect((await answer(id, "Oi")).all).toBe("Olá, Bia."));

  test("uses our tools, and hears what they said", async () => {
    const r = await answer(id, "TWICE", { one: { text: "1" }, two: { text: "2", failed: true } });
    expect(r.all).toBe("1+2!");
    expect(r.turns.filter((t) => t.from === "calls").flatMap((t) => (t.from === "calls" ? t.calls.map((c) => c.name) : [])).sort()).toEqual(["one", "two"]);
  });

  test("at the limit it says until when, and the next question knows", async () => {
    const e = await why(answer(id, "LIMIT"));
    expect(e?.reason).toBe("limit");
    expect(stateOf(acc).until).toBeGreaterThan(Date.now() + 50 * 60_000);
    expect(whyWords("pt-BR", e, "America/Recife")).toMatch(/^Plano do (Claude|ChatGPT) chegou ao limite\. Volta às \d\d:\d\d\. Escolha/);
  });

  test("cut off, it lets go of the program", async () => {
    const stop = new AbortController(), g = think({ provider: id, key: null, baseUrl: null, account: acc }, "sonnet", "", [{ from: "person", text: "TWICE" }], "t", stop.signal, { tools });
    expect((await g.next()).done).toBe(true); // it waits for our tool
    stop.abort();
    for (let i = 0; i < 6; i++) expect((await answer(id, "Oi")).all).toBe("Olá, Bia."); // more than fit at once
  });
});

test("the programs get nothing of the server's secrets", async () => {
  await answer("claudecode", "Oi");
  const l = logged().at(-1);
  expect(l.env).not.toContain("SECRET_OF_THE_SERVER");
  expect(l.env).not.toContain("DATABASE_URL");
  expect(l.args[l.args.indexOf("--tools") + 1]).toBe("");
});
test("Codex is never given a permission, nor this server's files", async () => {
  expect((await answer("codex", "COMMAND")).all).toBe("refused");
  const t = JSON.parse(readFileSync(join(env.plansDir, "threads.jsonl"), "utf8").trim().split("\n").at(-1)!);
  expect(t).toMatchObject({ environments: [], sandbox: "read-only", approvalPolicy: "never", ephemeral: true });
});
test("a sign-in that ended is told, and a folder that is gone too", async () => {
  expect((await why(answer("claudecode", "SIGNEDOUT")))?.reason).toBe("signin");
  expect((await why(answer("claudecode", "Oi")))?.reason).toBe("signin");
  expect(stateOf("00000000-0000-4000-8000-000000000002").out).toBe(true);
});
test("a program that stops says so", async () => expect((await why(answer("claudecode", "DIE")))?.reason).toBe("silent"));

test("the talk so far goes in words", () => {
  expect(transcript([{ from: "person", text: "Oi" }])).toBe("Oi");
  expect(transcript([{ from: "person", text: "Oi" }, { from: "assistant", text: "Olá" }, { from: "person", text: "E aí?" }])).toBe("<conversation_so_far>\nPerson: Oi\nYou: Olá\n</conversation_so_far>\n\nThe person says now:\nE aí?");
});

const ai = (path: string, method = "GET", body?: unknown) => call(`/api/ai${path}`, { method, body, cookie });
const j = async (r: Response | Promise<Response>) => (await r).json() as any;
async function settled(id: string) {
  for (let i = 0; i < 60; i++, await Bun.sleep(100)) {
    const s = await j(ai(`/plans/${id}`));
    if (s.state === "done" || s.state === "failed") return s;
  }
}
const row = async (id: string) => {
  const [u] = await db.select().from(user).where(eq(user.email, OWNER.email));
  return { userId: u!.id, row: (await db.select().from(voiceKey).where(eq(voiceKey.userId, u!.id))).find((k) => k.provider === id) };
};

describe("signing in", () => {
  beforeAll(async () => {
    const { userId } = await row("");
    await db.delete(voiceSettings).where(eq(voiceSettings.userId, userId));
    await db.delete(voiceKey).where(eq(voiceKey.userId, userId));
  });
  test("only the account's owner", async () => expect((await call("/api/ai/plans/claudecode", { method: "POST" })).status).toBe(401));
  test("a plan takes no key", async () => expect((await ai("/accounts/model/claudecode", "PUT", { key: "x" })).status).toBe(404));

  test("Claude: a wrong code leaves nothing behind", async () => {
    expect(await j(ai("/plans/claudecode", "POST"))).toMatchObject({ state: "waiting", url: "https://claude.ai/oauth/authorize?x=1" });
    expect((await ai("/plans/claudecode/code", "PUT", { code: "a b" })).status).toBe(400);
    await ai("/plans/claudecode/code", "PUT", { code: "bad-code" });
    expect((await settled("claudecode")).error).toContain("não aceitou o código");
    expect((await row("claudecode")).row).toBeUndefined();
  });

  test("Claude: with the right code it thinks, and signing in again changes the folder", async () => {
    await ai("/plans/claudecode", "POST");
    await ai("/plans/claudecode/code", "PUT", { code: "good-code" });
    expect(await settled("claudecode")).toMatchObject({ state: "done", plan: "Max" });
    const s = await j(ai("")), a = s.accounts.model.find((x: any) => x.id === "claudecode");
    expect(a).toMatchObject({ set: true, lost: false, hint: "Max", plan: true, here: true, accountId: null });
    expect(s.think).toMatchObject({ provider: "claudecode", model: "sonnet" });
    expect((await j(ai("/models/claudecode"))).models).toEqual([{ id: "sonnet", name: "Sonnet 5.6", efforts: ["low", "high"] }]);
    const { userId, row: old } = await row("claudecode");
    expect((await voiceOf(userId)).small?.model).toBe("haiku");

    await ai("/plans/claudecode", "POST");
    await ai("/plans/claudecode/code", "PUT", { code: "good-code" });
    await settled("claudecode");
    const now = (await row("claudecode")).row!;
    expect(now.account).not.toBe(old!.account);
    for (let i = 0; i < 30 && existsSync(join(env.plansDir, old!.account!)); i++) await Bun.sleep(100);
    expect(existsSync(join(env.plansDir, old!.account!))).toBe(false);
  });

  test("a screen that closes late does not end the newer sign-in", async () => {
    const one = await j(ai("/plans/claudecode", "POST")), two = await j(ai("/plans/claudecode", "POST"));
    await ai(`/plans/claudecode?id=${one.id}`, "DELETE");
    expect(await j(ai("/plans/claudecode"))).toMatchObject({ id: two.id, state: "waiting" });
    await ai(`/plans/claudecode?id=${two.id}`, "DELETE");
    expect((await ai("/plans/claudecode")).status).toBe(404);
  });

  test("ChatGPT: the person types our code there, and it ends by itself", async () => {
    expect(await j(ai("/plans/codex", "POST"))).toMatchObject({ state: "waiting", code: "ABCD-12345", url: "https://auth.openai.com/codex/device" });
    expect(await settled("codex")).toMatchObject({ state: "done", plan: "Plus" });
    const now = await j(ai(""));
    expect([now.think.provider, now.spare.provider]).toEqual(["codex", "claudecode"]); // who answered stays for the limit
    expect((await j(ai("/models/codex"))).models).toEqual([{ id: "gpt-6-luna", name: "GPT-6 Luna", efforts: ["low"] }]);
  });

  test("at the limit the other account answers", async () => {
    const spare = await j(ai("", "PATCH", { think: { provider: "claudecode", model: "sonnet" }, spare: { provider: "codex", model: "gpt-6-luna" } }));
    expect(spare.spare.provider).toBe("codex");
    const { userId, row: mine } = await row("claudecode"), v = await voiceOf(userId);
    const r: any = { brain: { userId }, voice: v, heard: [], signal: AbortSignal.timeout(8000), mode: "work", did: [], outer: [] };
    let all = "";
    for await (const p of loop(r, v.think!, "low", "", [{ from: "person", text: "SIGNEDOUT" }], "t", "pt-BR")) all += p;
    expect(all).toBe("Olá, Bia.");
    expect((await voiceOf(userId)).think!.access.provider).toBe("codex"); // the next one does not even try
    expect((await j(ai(""))).accounts.model.find((x: any) => x.id === "claudecode").lost).toBe(true);
    mark(mine!.account!, null);
  });

  test("deleting the account signs out and deletes the folder", async () => {
    const { row: mine } = await row("claudecode");
    const s = await j(ai("/accounts/model/claudecode", "DELETE"));
    expect(s.think).toBeNull();
    expect(existsSync(join(env.plansDir, mine!.account!))).toBe(false);
    expect(logged().some((l) => l.args.join(" ") === "auth logout" && l.dir.endsWith(mine!.account!))).toBe(true);
  });
});
