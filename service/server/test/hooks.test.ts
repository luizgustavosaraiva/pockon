import { beforeAll, expect, test } from "bun:test";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { describe as what } from "../src/hooks";
import { call, ORIGIN, ownerCookie } from "./helpers";

let key = "", g = { id: "", token: "" };
const status = (extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token: g.token, body: { version: "0.1.0", battery: 80, ...extra } });

beforeAll(async () => {
  await migrateDb();
  const cookie = await ownerCookie();
  key = (await (await call("/api/keys", { cookie, body: { name: "Claude Code" } })).json()).key;
  g = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status({ wantCode: true })).json();
  await call("/api/devices/pair", { cookie, body: { code, name: "Hooks" } });
  await status();
});

const hook = (body: object, signal?: AbortSignal) =>
  Promise.resolve(
    app.fetch(
      new Request(`${ORIGIN}/api/v1/hooks/claude-code`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      }),
    ),
  );
const bash = (command: string) => ({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command }, cwd: "/home/x/loja" });
const open = async () => (await (await status()).json()).messages as { id: string; kind: string; title: string; text: string }[];
const next = async (text: string) => {
  for (let i = 0; i < 60; i++, await Bun.sleep(50)) {
    const m = (await open()).find((m) => m.text === text);
    if (m) return m;
  }
  throw new Error(`"${text}" never reached the gadget`);
};

test("the tap allows or denies the command shown", async () => {
  for (const [choice, behavior] of [[1, "allow"], [0, "deny"]] as const) {
    const asking = hook(bash(`npm publish ${choice}`));
    const m = await next(`npm publish ${choice}`);
    expect(m.title).toBe("Rodar este comando?");
    await status({ answers: [{ id: m.id, choice }] });
    expect((await (await asking).json()).hookSpecificOutput.decision.behavior).toBe(behavior);
  }
});

test("decided on the computer: it leaves the gadget", async () => {
  const stop = new AbortController();
  const asking = hook(bash("git push"), stop.signal);
  await next("git push");
  stop.abort();
  await asking.catch(() => {});
  for (let i = 0; i < 40 && (await open()).some((m) => m.text === "git push"); i++) await Bun.sleep(50);
  expect((await open()).some((m) => m.text === "git push")).toBe(false);
});

test("what cannot be read whole on the gadget is never allowed there", async () => {
  expect(what("Bash", { command: "echo ok" }).text).toBe("echo ok");
  expect(what("Bash", { command: `echo ${"a".repeat(300)}; rm -rf /` }).text).toBeNull();
  expect(what("Bash", { command: `echo ${"é".repeat(262)}; rm -rf ~` }).text).toBeNull(); // 277 letters, 539 bytes: the gadget would cut the end
  expect(what("Bash", { command: `echo ${"é".repeat(253)}` }).text).not.toBeNull(); // 511 bytes: all of it shows
  expect(what("Bash", { command: "echo 🚀" }).text).toBeNull();
  expect(what("Bash", { command: "rm très.txt" }).text).toBeNull(); // an older gadget would show another name
  expect(await (await hook(bash(`echo ${"a".repeat(300)}`))).json()).toEqual({});
  expect((await next("Não cabe inteiro nesta tela. Decida no computador.")).kind).toBe("notice");
});

test("other events decide nothing", async () => {
  expect(await (await hook({ hook_event_name: "Stop" })).json()).toEqual({});
  expect(await (await hook({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: {} })).json()).toEqual({});
  expect((await call("/api/v1/hooks/claude-code", { body: bash("x") })).status).toBe(401);
});
