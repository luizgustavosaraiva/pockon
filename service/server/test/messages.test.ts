import { beforeAll, describe, expect, test } from "bun:test";
import { migrateDb } from "../src/db";
import { brainOf, askPerson } from "../src/brain/state";
import { cutBytes, drawnIn, forGadget, nameIn, within } from "../src/messages";
import { call, ownerCookie } from "./helpers";

let cookie = "";
let key = "";

beforeAll(async () => {
  await migrateDb();
  cookie = await ownerCookie();
  const made = await call("/api/keys", { cookie, body: { name: "Claude Code" } });
  expect(made.status).toBe(201);
  key = (await made.json()).key;
});

const status = (token: string, extra: Record<string, unknown> = {}) =>
  call("/api/device/status", { token, body: { version: "0.1.0", battery: 80, ...extra } });

async function pairedGadget(name: string) {
  const reg = await (await call("/api/device/register", { body: { board: "b", version: "0.1.0" } })).json();
  const { code } = await (await status(reg.token, { wantCode: true })).json();
  expect((await call("/api/devices/pair", { cookie, body: { code, name } })).status).toBe(200);
  await status(reg.token); // online
  return reg as { id: string; token: string };
}

const api = (path: string, body?: unknown, method?: string) => call(`/api/v1${path}`, { token: key, body, method });

describe("API keys", () => {
  test("a request without a key, or with a wrong one, is refused with how to fix it", async () => {
    const none = await call("/api/v1/gadgets");
    expect(none.status).toBe(401);
    expect((await none.json()).error).toContain("em API");
    expect((await call("/api/v1/gadgets", { token: "pk_wrong" })).status).toBe(401);
  });

  test("the dashboard lists keys without the key itself, and deleting one stops it", async () => {
    const made = await (await call("/api/keys", { cookie, body: { name: "ERP" } })).json();
    const list = (await (await call("/api/keys", { cookie })).json()).keys;
    const row = list.find((k: { id: string }) => k.id === made.id);
    expect(row.prefix).toBe(made.key.slice(0, 10));
    expect(JSON.stringify(list)).not.toContain(made.key);
    expect((await call("/api/v1/gadgets", { token: made.key })).status).toBe(200);
    expect((await call(`/api/keys/${made.id}`, { cookie, method: "DELETE" })).status).toBe(200);
    expect((await call("/api/v1/gadgets", { token: made.key })).status).toBe(401);
  });
});

describe("notices and approvals", () => {
  test("a notice reaches a waiting gadget at once, and leaves once seen", async () => {
    const g = await pairedGadget("Mesa");
    const t = Date.now();
    const waiting = status(g.token, { wait: 10, have: [] });
    await Bun.sleep(150);
    const sent = await api("/notify", { gadget: g.id, title: "Testes terminaram", text: "142 passaram." });
    expect(sent.status).toBe(201);
    const { messages } = await (await waiting).json();
    expect(Date.now() - t).toBeLessThan(3000);
    expect(messages).toEqual([
      { id: expect.any(String), kind: "notice", from: "Claude Code", title: "Testes terminaram", text: "142 passaram." },
    ]);
    // Holding it, nothing new: the request waits.
    const t2 = Date.now();
    await status(g.token, { wait: 1, have: [messages[0].id] });
    expect(Date.now() - t2).toBeGreaterThanOrEqual(900);
    const after = await (await status(g.token, { have: [messages[0].id], seen: [messages[0].id] })).json();
    expect(after.messages).toEqual([]);
  });

  test("an approval waits for the tap and returns the option chosen", async () => {
    const g = await pairedGadget("Bolso");
    const asking = api("/ask", { gadget: "bolso", title: "Rodar npm publish?", options: ["Negar", "Aprovar"] });
    let got: { id: string; options: string[] } | undefined;
    for (let i = 0; i < 40 && !got; i++, await Bun.sleep(50))
      got = (await (await status(g.token)).json()).messages.find((m: { kind: string }) => m.kind === "ask");
    expect(got!.options).toEqual(["Negar", "Aprovar"]);
    await status(g.token, { have: [got!.id], answers: [{ id: got!.id, choice: 1 }] });
    const result = await (await asking).json();
    expect(result).toMatchObject({ status: "answered", choice: "Aprovar", index: 1, gadget: { id: g.id, name: "Bolso" } });
    expect((await (await api(`/ask/${result.id}`)).json()).status).toBe("answered");
  });

  test("without an answer the approval times out and leaves the gadget", async () => {
    const g = await pairedGadget("Cozinha");
    const r = await (await api("/ask", { gadget: g.id, title: "Liberar?", timeoutSec: 10, wait: false })).json();
    expect(r.status).toBe("pending");
    const { messages } = await (await status(g.token)).json();
    expect(messages.length).toBe(1);
    const late = await (await api(`/ask/${r.id}?wait=12`)).json();
    expect(late.status).toBe("timeout");
    expect((await (await status(g.token)).json()).messages).toEqual([]);
  }, 20000);

  test("the first answer closes the approval on the other gadgets; a cancel closes it everywhere", async () => {
    const a = await pairedGadget("A");
    const b = await pairedGadget("B");
    const r = await (await api("/ask", { title: "Os dois?", wait: false })).json();
    const ma = (await (await status(a.token)).json()).messages.find((m: { title: string }) => m.title === "Os dois?");
    const mb = (await (await status(b.token)).json()).messages.find((m: { title: string }) => m.title === "Os dois?");
    expect(ma && mb).toBeTruthy();
    const waitingB = status(b.token, { wait: 10, have: [mb.id] });
    await Bun.sleep(100);
    await status(a.token, { answers: [{ id: ma.id, choice: 0 }] });
    expect((await (await waitingB).json()).messages.find((m: { id: string }) => m.id === mb.id)).toBeUndefined();
    expect((await (await api(`/ask/${r.id}`)).json()).choice).toBe("Negar");

    const r2 = await (await api("/ask", { title: "Cancelar?", wait: false })).json();
    expect((await (await api(`/ask/${r2.id}`, undefined, "DELETE")).json()).cancelled).toBe(true);
    expect((await (await api(`/ask/${r2.id}`)).json()).status).toBe("cancelled");
  });

  test("bad requests say what is wrong", async () => {
    const r = await api("/ask", { title: "x", options: ["um", "dois", "três"] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("options");
    expect((await api("/notify", { title: "x", gadget: "nenhum" })).status).toBe(404);
  });
});

test("text is brought to what the gadget's fonts draw", () => {
  expect(forGadget("“Olá” — pedido do Muñoz 🚀 ok")).toBe('"Olá" – pedido do Munoz ok');
  expect(forGadget("Le billet coûte 12\u00a0€. Il a dit «\u00a0bonjour\u00a0», « merci » et «salut».")).toBe('Le billet coûte 12 EUR. Il a dit "bonjour", "merci" et "salut".');
  expect(forGadget("−3 °C, peut\u2011être 50 m² ou 2 m³")).toBe("-3 °C, peut-être 50 m2 ou 2 m3");
});

test("a gadget gets the letters of French only when its firmware speaks it, and never a \"?\"", async () => {
  const text = "Où est Noël ? Très cher cœur, une île, ex æquo. ŒUVRE", plain = "Ou est Noel ? Tres cher coeur, une ile, ex aequo. OEUVRE";
  expect(forGadget(text)).toBe(text.replace("æ", "ae"));
  expect(forGadget("Prêt\u202f? 10\u00a0000")).toBe("Prêt ? 10 000"); // the spaces of French that do not break
  expect(drawnIn("fr", forGadget(text))).toBe(text.replace("æ", "ae"));
  for (const l of ["en", "pt-BR", "de"]) expect(drawnIn(l, forGadget(text))).toBe(plain);
  expect(drawnIn("pt-BR", "Ação: você, à noite, é ótimo… ü")).toBe("Ação: você, à noite, é ótimo… ü");

  const older = await pairedGadget("Ancien"), french = await pairedGadget("Neuf");
  await status(french.token, { language: "fr" });
  expect((await api("/ask", { title: "Très bien ?", text, options: ["Où", "Là"], wait: false })).status).toBe(200);
  const seen = async (token: string, more = {}) => ((await (await status(token, more)).json()).messages as { title: string; text: string; options: string[] }[]).at(-1);
  expect(await seen(french.token, { language: "fr" })).toMatchObject({ title: "Très bien ?", text: text.replace("æ", "ae"), options: ["Où", "Là"] });
  expect(await seen(older.token)).toMatchObject({ title: "Tres bien ?", text: plain, options: ["Ou", "Là"] });
  // Once it has the message, its letters do not make it news again: the request waits.
  const { messages } = await (await status(french.token, { language: "fr" })).json(), t = Date.now();
  await status(french.token, { language: "fr", have: messages.map((m: { id: string }) => m.id), wait: 1 });
  expect(Date.now() - t).toBeGreaterThan(900);
  // The same gadget, back on a firmware without them.
  expect(await seen(french.token, { language: "en" })).toMatchObject({ title: "Tres bien ?" });
});

test("a text is cut between two letters, never inside one, where the gadget's room ends", async () => {
  expect([cutBytes("èèè", 5), cutBytes("èèè", 6), cutBytes("a…", 3), cutBytes("a…", 4)]).toEqual(["èè", "èèè", "a", "a…"]);
  expect([within("è".repeat(5), 10), within("è".repeat(5) + "a", 10)]).toEqual(["èèèèè", "èèè…"]);

  const french = await pairedGadget("Long"), plain = await pairedGadget("Court");
  const last = async (token: string, language: string) => ((await (await status(token, { language })).json()).messages as { text: string }[]).at(-1)!.text;
  await status(french.token, { language: "fr" });
  for (const [text, shown] of [
    ["è".repeat(255) + "a", "è".repeat(255) + "a"], // 511 bytes: all of it
    ["è".repeat(256), "è".repeat(254) + "…"], // 512
    ["a" + "è".repeat(279), "a" + "è".repeat(253) + "…"],
  ] as const) {
    expect((await api("/notify", { title: "Long", text })).status).toBe(201);
    expect(await last(french.token, "fr")).toBe(shown);
    expect(Buffer.byteLength(shown)).toBeLessThanOrEqual(511);
    expect(await last(plain.token, "en")).toBe(text.replaceAll("è", "e")); // plain letters fit
    for (const g of [french, plain]) await status(g.token, { seen: (await (await status(g.token)).json()).messages.map((m: { id: string }) => m.id) });
  }
});

test("a long command with accents still says that all of it is on the dashboard", async () => {
  const g = await pairedGadget("Commande");
  await status(g.token, { language: "fr" });
  const session = await (await call("/api/auth/get-session", { cookie })).json() as { user: { id: string } };
  const stop = new AbortController(), command = `rm ${"è".repeat(300)}`;
  const asked = askPerson(await brainOf(session.user.id), g.id, "Lancer une commande ?", command, ["Refuser", "Autoriser"], stop.signal, undefined, { look: { how: "danger", code: command, note: `${"é".repeat(48)}\n${"è".repeat(48)}` } });
  const { messages: [m] } = await (await status(g.token, { language: "fr", have: [], wait: 5 })).json();
  stop.abort();
  await asked;
  expect(m.text).toEndWith("è… (en entier dans le dashboard)");
  expect(m.code).toEndWith("è…");
  expect(m.note).toEndWith("è…");
  expect([m.text, m.code, m.note].map((s) => Buffer.byteLength(s)).map((n, i) => n <= [511, 99, 119][i]!)).toEqual([true, true, true]);
});

test("the names on the screen have the gadget's letters too", async () => {
  expect([nameIn("en", "Noël", 40), nameIn("fr", "Noël", 40), nameIn("fr", "è".repeat(21), 40), nameIn("en", "Юлия", 40)]).toEqual(["Noel", "Noël", `${"è".repeat(18)}…`, "Юлия"]);
  const g = await pairedGadget("Loïc");
  expect((await (await status(g.token, { language: "en" })).json()).name).toBe("Loic");
  expect((await (await status(g.token, { language: "fr" })).json()).name).toBe("Loïc");
});
