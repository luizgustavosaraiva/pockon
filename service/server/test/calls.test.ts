// Registros (src/calls.ts), the API's page and the account.
import { beforeAll, expect, test } from "bun:test";
import { CALLS } from "../../web/src/lib/api-docs";
import { db, migrateDb } from "../src/db";
import { callLog } from "../src/db/schema";
import { publicApi } from "../src/messages";
import { call, OWNER, ownerCookie } from "./helpers";

type Row = { id: number; via: string; by: string; what: string; status: number; why: string | null; ms: number };
let cookie: string;
let key: string;

// Each is written after its answer: a slow machine takes longer.
const written = async (n: number) => {
  for (let i = 0; i < 300 && (await db.$count(callLog)) < n; i++) await Bun.sleep(15);
};
const calls = async (query = "") => {
  const r = await call(`/api/calls${query}`, { cookie });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json() as Promise<{ calls: Row[]; more: boolean; today: { calls: number; failed: number } }>;
};

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  await Bun.sleep(60); // the last calls of the other files, on the same database
  await db.delete(callLog);
  key = ((await (await call("/api/keys", { cookie, body: { name: "ERP" } })).json()) as { key: string }).key;
});

test("every call the API answers is in its page, and nothing else", () => {
  const real = publicApi.routes.filter((r) => r.method !== "ALL" && !r.path.includes("/hooks")).map((r) => `${r.method} ${r.path}`);
  expect([...new Set(real)].sort()).toEqual(CALLS.map((c) => `${c.method} ${c.path}`).sort());
});

test("API, MCP and hook calls are recorded, with why they failed and without what was written", async () => {
  await call("/api/v1/gadgets", { token: key });
  await call("/api/v1/notify", { token: key, body: { title: "segredo do cliente", gadget: "nenhum" } });
  await call("/api/v1/ask/nao-existe-9", { token: key });
  await call("/api/v1/hooks/claude-code", { token: key, body: { hook_event_name: "Outro" } });
  await call("/api/v1/gadgets", { token: "pk_errada" }); // whose would it be?
  await written(4);
  const r = await calls();
  const by = Object.fromEntries(r.calls.map((c) => [c.what, c]));
  expect(by["GET /gadgets"]).toMatchObject({ via: "api", by: "ERP", status: 200, why: null });
  expect(by["POST /notify"]!.status).toBeGreaterThanOrEqual(400);
  expect(by["POST /notify"]!.why).toBeTruthy();
  expect(by["GET /ask/:id"]!.status).toBe(404);
  expect(by["claude-code"]).toMatchObject({ via: "hook", status: 200 });
  expect(r.calls.length).toBe(4);
  expect(r.today).toEqual({ calls: 4, failed: 2 });
  expect(JSON.stringify(r)).not.toContain("segredo");
});

test("filters and pages", async () => {
  expect((await calls("?failed=1")).calls.length).toBe(2);
  expect((await calls("?via=hook")).calls.length).toBe(1);
  for (let i = 0; i < 52; i++) await call("/api/v1/gadgets", { token: key });
  await written(56);
  const first = await calls();
  expect([first.calls.length, first.more]).toEqual([50, true]);
  const rest = await calls(`?before=${first.calls.at(-1)!.id}`);
  expect([rest.calls.length, rest.more]).toEqual([6, false]);
  expect((await call("/api/calls?via=x", { cookie })).status).toBe(400);
  expect((await call("/api/calls")).status).toBe(401);
});

test("a new e-mail needs the password, and then is the login", async () => {
  const change = (password?: string) => call("/api/auth/change-email", { cookie, body: { newEmail: "nova@example.com", password } });
  expect((await change()).status).toBe(400);
  expect((await change("senha-errada-123")).status).toBe(400);
  expect((await call("/api/auth/change-email", { body: { newEmail: "x@example.com", password: OWNER.password } })).status).toBe(400);
  expect((await change(OWNER.password)).status).toBe(200);
  expect((await call("/api/auth/sign-in/email", { body: { email: "nova@example.com", password: OWNER.password } })).status).toBe(200);
  // Back as it was: the other files use this account.
  const back = await call("/api/auth/change-email", { cookie, body: { newEmail: OWNER.email, password: OWNER.password } });
  expect(back.status).toBe(200);
});
