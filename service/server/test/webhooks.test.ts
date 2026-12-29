// Webhooks (docs/webhooks.md): any JSON in, the notice the person made of it out.
import { beforeAll, describe, expect, test } from "bun:test";
import { app } from "../src/app";
import { migrateDb } from "../src/db";
import { fieldsOf, fill, TAKEN_PER_MINUTE } from "../src/webhooks";
import { call, ORIGIN, ownerCookie } from "./helpers";

let cookie = "", g: { id: string; token: string };
type Whole = { id: string; url: string; ready: boolean; title: string | null; fields: { path: string; value: string }[]; noticeAt: string | null };
type Got = { id: string; from: string; title: string; text: string };
const ask = async (extra = {}) => ((await (await call("/api/device/status", { token: g.token, body: { version: "9.0.0", battery: 80, ...extra } })).json()) as { messages: Got[] }).messages;
// What is on the gadget, seen at once: it holds only a few.
const status = async () => {
  const open = await ask();
  if (open.length) await ask({ seen: open.map((m) => m.id) });
  return open;
};
const make = async (name: string) => {
  const r = await call("/api/webhooks", { cookie, body: { name, gadgets: [g.id] } });
  expect(r.status).toBe(201);
  return (await r.json()) as Whole;
};
const get = async (id: string) => (await (await call(`/api/webhooks/${id}`, { cookie })).json()) as Whole;
const change = (id: string, body: unknown) => call(`/api/webhooks/${id}`, { cookie, method: "PATCH", body });
const post = (h: Whole, body: string, type = "application/json") =>
  Promise.resolve(app.fetch(new Request(ORIGIN + new URL(h.url).pathname, { method: "POST", headers: { "content-type": type }, body })));
const json = (h: Whole, body: unknown) => post(h, JSON.stringify(body));

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "9.0.0" } })).json();
  const { code } = await (await call("/api/device/status", { token: reg.token, body: { version: "9.0.0", battery: 80, wantCode: true } })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code, name: "Mesa dos webhooks" } })).status).toBe(200);
  g = reg;
});

describe("fields", () => {
  test("nested, lists, a name with a dot, and what is not a value", () => {
    expect(fieldsOf({ a: { b: 1, c: null }, "x.y": true, l: ["p", { q: "r" }], e: {} })).toEqual([
      { path: "a.b", value: "1" }, { path: "x.y", value: "true" }, { path: "l.0", value: "p" }, { path: "l.1.q", value: "r" },
    ]);
    expect(fieldsOf("only a text")).toEqual([{ path: "value", value: "only a text" }]);
    expect(fieldsOf({ a: "x\0y", "{{b}}": 1 })).toEqual([{ path: "a", value: "xy" }, { path: "b", value: "1" }]);
    expect(fieldsOf(Array.from({ length: 5000 }, (_, i) => i)).length).toBe(1000);
  });
  test("a text is filled once: a value with braces is not read as a field", () => {
    const f = [{ path: "a", value: "{{b}}" }, { path: "b", value: "secret" }];
    expect(fill("<{{a}}> {{ b }} {{none}}!", f, 60)).toBe("<{{b}}> secret !");
    expect(fill("{{b}}", [{ path: "b", value: "x".repeat(300) }], 60)).toHaveLength(60);
  });
});

describe("a webhook", () => {
  test("waits for the notice to be made, then tells as made", async () => {
    const h = await make("Erros do site");
    expect(new URL(h.url).pathname).toMatch(/^\/w\/[\w-]{40}$/);
    expect(await (await json(h, { error: { title: "Payment refused", count: 128 } })).json()).toEqual({ status: "kept" });
    expect((await status()).some((m) => m.from === "Erros do site")).toBe(false);
    expect((await get(h.id)).fields).toEqual([{ path: "error.title", value: "Payment refused" }, { path: "error.count", value: "128" }]);

    expect((await change(h.id, { title: "{{error.title}}", body: "Aconteceu {{error.count}} vezes." })).status).toBe(200);
    expect((await json(h, { error: { title: "Cart is down", count: 3 } })).status).toBe(201);
    expect((await status()).filter((m) => m.from === "Erros do site")).toMatchObject([{ title: "Cart is down", text: "Aconteceu 3 vezes." }]);
    expect((await get(h.id)).noticeAt).not.toBeNull();
    // The title's field did not come: the name stands for it.
    await json(h, { other: 1 });
    expect((await status()).map((m) => m.title)).toContain("Erros do site");
  });

  test("tells only when a field has the value", async () => {
    const h = await make("Só críticos");
    await change(h.id, { title: "{{t}}", body: "", only: { path: "level", value: "critical" } });
    expect(await (await json(h, { t: "um", level: "info" })).json()).toEqual({ status: "skipped" });
    expect(await (await json(h, { t: "dois" })).json()).toEqual({ status: "skipped" });
    expect(await (await json(h, { t: "três", level: " Critical" })).json()).toEqual({ status: "sent" });
    expect((await status()).filter((m) => m.from === "Só críticos").map((m) => m.title)).toEqual(["três"]);
    expect((await change(h.id, { only: { path: "level", value: " " } })).status).toBe(400);
    await change(h.id, { only: null });
    expect(await (await json(h, { t: "quatro" })).json()).toEqual({ status: "sent" });
  });

  test("a form, a form with JSON inside, a plain text, nothing, and too much", async () => {
    const h = await make("Formatos");
    await post(h, "a=1&b=dois", "application/x-www-form-urlencoded");
    expect((await get(h.id)).fields).toEqual([{ path: "a", value: "1" }, { path: "b", value: "dois" }]);
    await post(h, `payload=${encodeURIComponent('{"a":{"b":2}}')}`, "application/x-www-form-urlencoded");
    expect((await get(h.id)).fields).toEqual([{ path: "payload.a.b", value: "2" }]);
    await post(h, "Backup pronto", "text/plain");
    expect((await get(h.id)).fields).toEqual([{ path: "text", value: "Backup pronto" }]);
    for (const empty of ["", "{}", "null"]) expect((await post(h, empty)).status).toBe(400);
    expect((await post(h, JSON.stringify({ a: "x".repeat(300_000) }))).status).toBe(413);
  });

  test("the example, and the test of what is not saved", async () => {
    const h = await make("Exemplo");
    const s = (await (await call(`/api/webhooks/${h.id}/sample`, { cookie, method: "POST" })).json()) as Whole;
    expect(s.fields.map((f) => f.path)).toContain("error.title");
    expect((await call(`/api/webhooks/${h.id}/test`, { cookie, body: { title: "{{error.level}}", body: "ok" } })).status).toBe(200);
    expect((await status()).filter((m) => m.from === "Exemplo")).toMatchObject([{ title: "critical", text: "ok" }]);
    expect((await get(h.id)).ready).toBe(false);
  });

  test("a wrong address, another method, too many, and one that was deleted", async () => {
    const h = await make("Limite");
    expect((await post({ ...h, url: `${ORIGIN}/w/nada` }, "{}")).status).toBe(404);
    expect((await call(new URL(h.url).pathname)).status).toBe(405);
    for (let i = 0; i < TAKEN_PER_MINUTE; i++) expect((await json(h, { i })).status).toBe(202);
    expect((await json(h, { i: "mais" })).status).toBe(429);
    const other = await make("Apagado");
    expect((await call(`/api/webhooks/${other.id}`, { cookie, method: "DELETE" })).status).toBe(200);
    expect((await json(other, { a: 1 })).status).toBe(404);
  });

  test("is the owner's only, and its secret is not in the list nor in the log", async () => {
    expect((await call("/api/webhooks")).status).toBe(401);
    const h = await make("Segredo"), secret = new URL(h.url).pathname.slice(3);
    await json(h, { a: 1 });
    await Bun.sleep(50);
    expect(await (await call("/api/webhooks", { cookie })).text()).not.toContain(secret);
    const log = await (await call("/api/calls?via=webhook", { cookie })).text();
    expect(log).toContain("Segredo");
    expect(log).not.toContain(secret);
  });
});
