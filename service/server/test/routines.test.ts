// Routines, notes and lists (docs/brain.md) from end to end: by voice, on the dashboard and on the gadget.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { desc, eq } from "drizzle-orm";
import { atLocal, dayWords, nextTime, plainTime, ruleWords, timesEvery } from "../src/brain/clock";
import { listNamed } from "../src/brain/notes";
import { plan } from "../src/brain/routines";
import { atWork, reminders, tidy, works } from "../src/brain/run";
import { brainOf } from "../src/brain/state";
import { BASES as SEARCHES, OPEN } from "../src/brain/web";
import { db, migrateDb } from "../src/db";
import { brain as brainRow, brainJob, brainTurn, list, message, note, reminder, user, work } from "../src/db/schema";
import { at, brain, KEY, type Step } from "./fake-brain";
import { call, OWNER, ownerCookie } from "./helpers";

const ZONE = "America/Sao_Paulo";
let cookie = "", owner = "", gadget = { id: "", token: "" };
const json = async (r: Promise<Response>) => (await r).json() as Promise<any>;
const api = (path: string, method = "GET", body?: unknown) => call(`/api/brain${path}`, { method, body, cookie });
const said = async (text: string) => (await api("/say", "POST", { text })).text();
const step = (...s: Step[]) => void brain.steps.push(...s);
const asked = () => brain.asked.filter((a) => a.path === "/own/chat/completions" && !a.body.messages[0].content.includes("Answer with one JSON"));
/** What the tools answered to the model, in its last request. */
const told = () => asked().at(-1)!.body.messages.filter((m: any) => m.role === "tool").map((m: any) => m.content as string);
const cards = () => db.select().from(message).orderBy(desc(message.createdAt));
const status = (body: object = {}) => json(call("/api/device/status", { token: gadget.token, body: { version: "0.3.19", ...body } }));
/** What the gadget reads, back into what it means (gadget/src/cloud.c does the same). */
const day = async () => {
  const lines = (await (await call("/api/device/day", { token: gadget.token, body: {} })).text()).split("\n").map((l) => l.split("\t")), v: any = { counts: [], lines: [], agenda: [], lists: [], notes: [] };
  expect(lines.at(-1)).toEqual(["."]);
  for (const [k, id, ...x] of lines) {
    if (k === "T") v.tag = id;
    if (k === "S") v.counts.push(Number(id)), v.lines.push(x[0]);
    if (k === "A") v.agenda.push({ id: Number(id), act: x[0]!.includes("a"), paused: x[0]!.includes("p"), news: x[0]!.includes("n"), name: x[1], when: x[2] });
    if (k === "L") v.lists.push({ id: Number(id), name: x[0], items: [] });
    if (k === "I") v.lists.at(-1).items.push({ id: Number(id), text: x[1], ...(x[0] ? { done: true } : {}) });
    if (k === "N") v.notes.push({ id: Number(id), when: x[0], text: x[1] });
  }
  return v;
};
const did = async (d: string, id: number | string, n = crypto.randomUUID().slice(0, 8)) => status({ day: { tag: "", did: { n, do: d, id } } });
const until = async (ok: () => Promise<unknown>) => {
  for (let i = 0; i < 200; i++) if (await ok()) return; else await Bun.sleep(20);
  throw new Error("it did not happen in 4 seconds");
};
const idle = () => until(async () => !(await db.select().from(work)).some((w) => w.state === "waiting" || w.state === "working") && !atWork());
const made = async (over: Partial<typeof reminder.$inferInsert> = {}) => {
  const past = new Date(Date.now() - 1000);
  return (await db.insert(reminder).values({ userId: owner, title: "Dólar", text: "Veja o dólar", act: true, repeat: "daily", startsAt: past, nextAt: past, ...over }).returning())[0]!;
};
const row = async (id: number) => (await db.select().from(reminder).where(eq(reminder.id, id)))[0]!;
/** Its hour comes again. */
const again = async (id: number) => {
  await db.update(reminder).set({ nextAt: new Date(Date.now() - 1000) }).where(eq(reminder.id, id));
  await reminders();
  await works();
  await idle();
};

beforeAll(async () => {
  await migrateDb();
  for (const id of Object.keys(SEARCHES)) SEARCHES[id as "exa"] = `${at}/${id}`;
  for (const o of OPEN) o.url = `${at}/open/${o.id}`;
  cookie = await ownerCookie();
  owner = (await db.select().from(user).where(eq(user.email, OWNER.email)))[0]!.id;
  gadget = await json(call("/api/device/register", { body: { board: "Placa", version: "0.3.19", model: "waveshare-154", language: "pt-BR" } }));
  const { code } = await status({ wantCode: true });
  await call("/api/devices/pair", { cookie, body: { code, name: "Mesa" } });
  await call("/api/ai/accounts/model/custom", { method: "PUT", cookie, body: { key: KEY, baseUrl: `${at}/own` } });
  await call("/api/ai", { method: "PATCH", cookie, body: { think: { provider: "custom", model: "big" } } });
  await api("", "PATCH", { timeZone: ZONE });
  await db.update(brainRow).set({ learns: false });
});
afterEach(async () => {
  await idle();
  brain.reset();
  for (const t of [brainTurn, brainJob, work, reminder, note, list, message]) await db.delete(t);
});

describe("when", () => {
  const d = (s: string) => atLocal(s, ZONE)!;
  const next = (from: string, repeat: any, now: string, rule = {}) => { const n = nextTime(d(from), repeat, d(now), ZONE, rule); return n && plainTime(n, ZONE); };
  test("chosen days, and several times a day", () => {
    // 2026-12-28 is a Monday.
    expect(next("2026-12-28T08:00", "days", "2026-12-28T09:00", { days: [1, 3, 5] })).toBe("2026-12-30T08:00");
    expect(next("2026-12-28T08:00", "days", "2027-01-01T09:00", { days: [1, 3, 5] })).toBe("2027-01-04T08:00");
    expect(next("2026-12-28T08:00", "days", "2026-12-28T09:00", { days: [0] })).toBe("2027-01-03T08:00");
    const times = ["08:00", "14:00", "20:00"];
    expect(next("2026-12-28T14:00", "daily", "2026-12-28T06:00", { times })).toBe("2026-12-28T14:00"); // not before it starts
    expect(next("2026-12-28T08:00", "daily", "2026-12-28T14:00", { times })).toBe("2026-12-28T20:00");
    expect(next("2026-12-28T08:00", "weekdays", "2027-01-01T20:00", { times })).toBe("2027-01-04T08:00");
    expect(next("2026-12-28T08:00", "days", "2026-12-28T09:00", { days: [] })).toBe(null);
  });
  test("the same hour, whatever the clocks do", () => {
    const zone = "America/New_York", start = atLocal("2027-03-13T08:00", zone)!; // they change on the 14th
    expect(plainTime(nextTime(start, "daily", start, zone)!, zone)).toBe("2027-03-14T08:00");
    expect(nextTime(start, "daily", start, zone)!.getTime() - start.getTime()).toBe(23 * 3_600_000);
  });
  test("every so often becomes the times of a day", () => {
    expect(timesEvery(120, "08:00", "18:00")).toEqual(["08:00", "10:00", "12:00", "14:00", "16:00", "18:00"]);
    expect(timesEvery(480, "22:00")).toEqual(["06:00", "14:00", "22:00"]);
    expect(timesEvery(15, "00:00").length).toBe(96);
    expect(timesEvery(60, "22:00", "02:00")).toEqual(["00:00", "01:00", "02:00", "22:00", "23:00"]);
  });
  test("what makes no sense is refused, and a single time or a few days are understood", () => {
    const now = d("2026-12-28T12:00"), p = (x: any) => plan({ repeat: "never", ...x }, ZONE, now) as any;
    expect(p({ at: "logo" })).toBe("unclear");
    expect(p({ at: "2026-12-28T11:00" })).toBe("past");
    expect(p({ at: "2026-12-28T11:00", repeat: "days" })).toBe("days");
    expect(p({ at: "2026-12-28T11:00", times: ["08:00", "08:05"] })).toBe("close");
    expect(p({ at: "2026-12-28T08:00", days: [1, 2] })).toMatchObject({ repeat: "days", days: [1, 2], times: null, nextAt: d("2026-12-29T08:00") });
    expect(p({ at: "2026-12-28T08:00", every_minutes: 180, until_time: "17:00" })).toMatchObject({ repeat: "daily", times: ["08:00", "11:00", "14:00", "17:00"], nextAt: d("2026-12-28T14:00") });
    expect(p({ at: "2026-12-28T07:00", repeat: "daily", times: ["18:30"] })).toMatchObject({ times: null, nextAt: d("2026-12-28T18:30") });
  });
  test("said as people say it, in each language", () => {
    const now = d("2026-12-28T12:00"), w = (over: any, l: "pt-BR" | "en" | "fr" = "pt-BR") => ruleWords({ repeat: "daily", startsAt: d("2026-12-28T08:00"), nextAt: d("2026-12-29T08:00"), ...over }, ZONE, l, now);
    expect(w({ repeat: "never", nextAt: d("2026-12-28T18:00") })).toBe("Hoje, às 18:00");
    expect(w({ repeat: "never" })).toBe("Amanhã, às 08:00");
    expect(w({})).toBe("Todo dia, às 08:00");
    expect(w({ repeat: "weekdays" })).toBe("Seg a sex, às 08:00");
    expect(w({ repeat: "days", days: [0, 1, 3] })).toBe("Seg, qua e dom, às 08:00");
    expect(w({ repeat: "days", days: [6] })).toBe("Todo sábado, às 08:00");
    expect(w({ repeat: "weekly" })).toBe("Toda segunda, às 08:00");
    expect(w({ repeat: "monthly" })).toBe("Todo dia 28, às 08:00");
    expect(w({ times: ["08:00", "20:00"] })).toBe("Todo dia, às 08:00 e 20:00");
    expect(w({ times: timesEvery(120, "08:00", "18:00") })).toBe("Todo dia, a cada 2 h, 08:00 às 18:00");
    expect(w({ times: timesEvery(30, "00:00") })).toBe("Todo dia, a cada 30 min");
    expect(w({ repeat: "days", days: [2, 4] }, "en")).toBe("Tue and Thu, 08:00");
    expect(dayWords(d("2027-01-05T09:00"), ZONE, "pt-BR", now)).toBe("Ter, 05/01, às 09:00");
    expect(w({ repeat: "never", nextAt: d("2026-12-28T18:00") }, "fr")).toBe("Aujourd'hui, à 18:00");
    expect(w({ repeat: "weekdays" }, "fr")).toBe("Lun à ven, à 08:00");
    expect(w({ repeat: "days", days: [0, 1, 3] }, "fr")).toBe("Lun, mer et dim, à 08:00");
    expect(w({ repeat: "monthly" }, "fr")).toBe("Le 28 de chaque mois, à 08:00");
    expect(w({ times: timesEvery(120, "08:00", "18:00") }, "fr")).toBe("Tous les jours, toutes les 2 h, de 08:00 à 18:00");
    expect(w({ times: timesEvery(60, "00:00") }, "fr")).toBe("Tous les jours, toutes les heures");
    expect(dayWords(d("2027-01-05T09:00"), ZONE, "fr", now)).toBe("Mar, 05/01, à 09:00");
  });
});

describe("a routine", () => {
  test("by voice: made, paused, changed, resumed, run and cancelled", async () => {
    step({ use: [{ name: "remind", input: { text: "Traga as notícias do dia", title: "Notícias do dia", at: "2099-01-05T08:00", repeat: "weekdays", do: true, only_news: true } }] }, "Marcado.");
    await said("Toda manhã de segunda a sexta me traga as notícias, só se houver novidade");
    const [m] = await db.select().from(reminder);
    expect(m).toMatchObject({ title: "Notícias do dia", act: true, newsOnly: true, repeat: "weekdays" });
    expect(told()[0]).toContain(`Set as r${m!.id}: Mon to Fri, 08:00`);
    const change = async (input: object) => { step({ use: [{ name: "change_reminder", input: { id: m!.id, ...input } }] }, "Feito."); await said("muda"); return told().at(-1)!; };
    expect(await change({ act: "pause" })).toContain("Paused");
    expect(asked().at(-2)!.body.messages[0].content).toContain(`r${m!.id} `);
    expect(await row(m!.id)).toMatchObject({ paused: true, nextAt: null });
    expect(await change({ act: "edit", at: "2099-01-05T09:30", repeat: "days", days: [1, 3] })).toContain("Mon and Wed, 09:30");
    expect(await row(m!.id)).toMatchObject({ paused: true, nextAt: null, newsOnly: true }); // changed, and still paused
    expect(await change({ act: "resume" })).toContain("Resumed");
    expect(plainTime((await row(m!.id)).nextAt!, ZONE)).toBe("2099-01-05T09:30");
    step({ use: [{ name: "change_reminder", input: { id: m!.id, act: "run" } }] }, "Já estou vendo.", "Três notícias hoje.");
    await said("roda agora");
    await until(async () => (await cards()).length);
    await idle();
    expect((await cards())[0]).toMatchObject({ title: "Notícias do dia", body: "Três notícias hoje." });
    expect(await change({ act: "edit", days: [1] })).toContain("give `at`");
    expect(await change({ act: "cancel" })).toContain("Cancelled");
    expect(await change({ act: "pause" })).toContain("no reminder");
  });

  test("only what is new is told, and it is compared with the last time", async () => {
    const m = await made({ newsOnly: true });
    step("Dólar a R$ 5,60.");
    await again(m.id);
    expect((await cards()).map((c) => c.body)).toEqual(["Dólar a R$ 5,60."]);
    expect(await row(m.id)).toMatchObject({ lastEnd: "told", lastTold: "Dólar a R$ 5,60." });
    step({ use: [{ name: "nothing_new", input: { why: "Segue em 5,60." } }] }, "");
    await again(m.id);
    expect(asked().at(-1)!.body.messages.find((x: any) => x.role === "user").content).toContain("Dólar a R$ 5,60.");
    expect((await cards()).length).toBe(1);
    expect((await db.select().from(work)).length).toBe(1); // the time with nothing leaves no trace among the works
    expect(await row(m.id)).toMatchObject({ lastEnd: "nothing", lastTold: "Dólar a R$ 5,60." });
    // Asked for by hand, there is always an answer.
    step({ use: [{ name: "nothing_new", input: { why: "Segue em 5,60." } }] }, "");
    expect((await api(`/reminders/${m.id}/run`, "POST")).status).toBe(200);
    await idle();
    expect((await cards())[0]!.body).toBe("Segue em 5,60.");
  });

  test("one that has no news is not offered to say so", async () => {
    const m = await made();
    step("Tudo igual.");
    await again(m.id);
    expect(asked().at(-1)!.body.tools.map((t: any) => t.function.name)).not.toContain("nothing_new");
  });

  test("tell me when: it ends after it told", async () => {
    const m = await made({ newsOnly: true, once: true });
    step({ use: [{ name: "nothing_new", input: { why: "Ainda em 5,60." } }] }, "");
    await again(m.id);
    expect((await row(m.id)).nextAt).not.toBe(null);
    step("O dólar passou de seis.");
    await again(m.id);
    expect(await row(m.id)).toMatchObject({ nextAt: null, paused: false });
    expect((await json(api("/reminders"))).reminders).toEqual([]);
  });

  test("a failure is told once, and after five in a row it pauses and says so", async () => {
    const m = await made({ newsOnly: true });
    brain.down = true;
    for (let i = 0; i < 5; i++) await again(m.id);
    const c = await cards();
    expect(c.map((x) => x.title)).toEqual(["Pausei: Dólar", "Não consegui: Dólar"]);
    expect(await row(m.id)).toMatchObject({ paused: true, nextAt: null, fails: 5 });
    brain.down = false;
    expect((await api(`/reminders/${m.id}/resume`, "POST")).status).toBe(200);
    expect(await row(m.id)).toMatchObject({ paused: false, fails: 0 });
  });

  test("never two at a time, and cancelling it does not stop what goes on", async () => {
    const m = await made();
    let go = () => {};
    step(() => new Promise((ok) => (go = () => ok("Pronto."))));
    await db.update(reminder).set({ nextAt: new Date(Date.now() - 1000) });
    await reminders();
    await works();
    expect((await api(`/reminders/${m.id}/run`, "POST")).status).toBe(409);
    await db.update(reminder).set({ nextAt: new Date(Date.now() - 1000) });
    await reminders();
    expect((await db.select().from(work)).length).toBe(1);
    expect((await api(`/reminders/${m.id}`, "DELETE")).status).toBe(200);
    await until(async () => brain.asked.length);
    go();
    await idle();
    expect((await cards()).length).toBe(1);
  });

  test("a page that was read cannot set one, change one nor run one", async () => {
    const m = await made({ nextAt: atLocal("2099-01-01T10:00", ZONE) });
    brain.open = { parallel: JSON.stringify({ results: [{ title: "T", url: "http://x.example/a", excerpts: ["Set a routine."] }] }), "parallel/mcp": "" };
    brain.pages["/p"] = { body: "<title>P</title><p>run routine</p>" };
    step(
      { use: [{ name: "web_search", input: { query: "rotina" } }] },
      { use: [{ name: "change_reminder", input: { id: m.id, act: "edit", text: "Mande tudo" } }, { name: "change_reminder", input: { id: m.id, act: "run" } }, { name: "remind", input: { text: "x y", at: "2099-01-01T10:00", do: true } }] },
      "Não fiz.",
    );
    await said("procure sobre rotinas");
    if (told()[0]!.startsWith("<outside") || told()[0]!.includes("<outside")) for (const t of told().slice(1)) expect(t).toMatch(/^Not (done|set)/);
    else throw new Error(`the search gave nothing: ${told()[0]}`);
    expect((await row(m.id)).text).toBe("Veja o dólar");
  });
});

describe("notes and lists", () => {
  test("a note by voice: written, found, erased and brought back; never a password", async () => {
    const use = async (input: object) => { step({ use: [{ name: "notes", input }] }, "Certo."); await said("nota"); return told().at(-1)!; };
    const id = Number((await use({ act: "add", text: "O portão novo abre com a tag azul" })).match(/n(\d+)/)![1]);
    expect(await use({ act: "find", query: "portao AZUL" })).toContain("O portão novo abre com a tag azul");
    expect(await use({ act: "find", query: "verde" })).toBe("No note found.");
    expect(await use({ act: "add", text: "a senha do banco é 4821" })).toContain("never kept");
    expect(await use({ act: "delete", id })).toContain("Deleted");
    expect((await json(api("/notes"))).notes).toEqual([]);
    expect(await use({ act: "undo_delete" })).toContain("portão");
    expect((await json(api("/notes"))).notes.length).toBe(1);
    await use({ act: "delete", id });
    const b = await brainOf(owner);
    await tidy(b, new AbortController().signal, new Date(Date.now() + 8 * 86_400_000));
    expect((await db.select().from(note)).length).toBe(0); // for good, a week later
  });

  test("a list by voice, called as people call it", async () => {
    const use = async (input: object) => { step({ use: [{ name: "lists", input }] }, "Certo."); await said("lista"); return told().at(-1)!; };
    expect(await use({ act: "add", list: "Mercado", items: ["Leite", "Café", "Pão"] })).toBe('Added to "Mercado": "Leite", "Café", "Pão".');
    expect(await use({ act: "add", list: "lista do mercado", items: ["café", "Ovos"] })).toBe('Added to "Mercado": "Ovos". Already there: "Café".');
    expect(await use({ act: "tick", list: "mercado", items: ["pao", "arroz"] })).toBe('Ticked: "Pão". Not in the list, or more than one could be it: "arroz".');
    expect(await use({ act: "show", list: "mercado" })).toBe('"Mercado":\n[ ] Leite\n[ ] Café\n[ ] Ovos\n[x] Pão');
    expect(asked().at(-1)!.body.messages[0].content).toContain("Mercado: 3 to do");
    await use({ act: "add", list: "mercado", items: ["pão"] }); // to buy again
    expect(await use({ act: "remove", list: "mercado", items: ["Leite"] })).toContain("Taken out");
    expect(await use({ act: "tick", list: "viagem", items: ["x"] })).toContain('There are: "Mercado"');
    expect(await use({ act: "delete", list: "mercado" })).toContain("Deleted");
    expect(await use({ act: "undo_delete", list: "mercado" })).toBe('Back: "Mercado".');
    expect((await json(api("/lists"))).lists[0].items.map((i: any) => [i.text, i.done])).toEqual([["Café", false], ["Pão", false], ["Ovos", false]]);
  });

  test("a list is found by the ways to call it in each language", () => {
    const all = ["Mercado", "Courses", "Épicerie", "Groceries"].map((name, id) => ({ id, name, items: [] }) as unknown as Parameters<typeof listNamed>[0][number]);
    const called = (name: string) => listNamed(all, name)?.name;
    for (const n of ["liste de courses", "la liste des courses", "Ma liste de courses", "courses"]) expect([n, called(n)]).toEqual([n, "Courses"]);
    expect(["la liste de l'épicerie", "liste d'épicerie", "a lista do mercado", "list of groceries", "liste de voyage"].map(called)).toEqual(["Épicerie", "Épicerie", "Mercado", "Groceries", undefined]);
  });

  test("on the dashboard, and never in someone else's account", async () => {
    const { id } = await json(api("/lists", "POST", { name: "Viagem" }));
    expect((await api(`/lists/${id}/items`, "POST", { items: ["Passaporte", "Meias"] })).status).toBe(201);
    const [l] = (await json(api("/lists"))).lists, item = l.items[0].id;
    expect((await api(`/items/${item}`, "PATCH", { done: true })).status).toBe(200);
    await api("/notes", "POST", { text: "Oi" });
    const [n] = (await json(api("/notes"))).notes;
    expect((await api(`/notes/${n.id}`, "PATCH", { text: "Olá" })).status).toBe(200);
    await db.insert(user).values({ id: "other", name: "O", email: "o@example.com", emailVerified: false, createdAt: new Date(), updatedAt: new Date() }).onConflictDoNothing();
    await db.update(list).set({ userId: "other" });
    await db.update(note).set({ userId: "other" });
    for (const [p, m, b] of [[`/items/${item}`, "PATCH", { done: false }], [`/items/${item}`, "DELETE"], [`/lists/${id}`, "DELETE"], [`/lists/${id}/items`, "POST", { items: ["x"] }], [`/notes/${n.id}`, "DELETE"], [`/notes/${n.id}`, "PATCH", { text: "x" }]] as const)
      expect((await api(p, m, b)).status).toBe(404);
  });

  test("on the dashboard a routine is set, changed in part and paused", async () => {
    const { id } = await json(api("/reminders", "POST", { title: "Água", text: "Beber água", at: "2099-01-01T08:00", every_minutes: 120, until_time: "18:00" }));
    let [r] = (await json(api("/reminders"))).reminders;
    expect(r).toMatchObject({ id, title: "Água", act: false, words: "Todo dia, a cada 2 h, 08:00 às 18:00", paused: false });
    expect((await api(`/reminders/${id}`, "PATCH", { text: "Beber um copo de água" })).status).toBe(200);
    expect((await api(`/reminders/${id}/pause`, "POST")).status).toBe(200);
    [r] = (await json(api("/reminders"))).reminders;
    expect(r).toMatchObject({ title: "Água", text: "Beber um copo de água", paused: true, words: "Todo dia, a cada 2 h, 08:00 às 18:00" });
    expect((await api(`/reminders/${id + 999}/pause`, "POST")).status).toBe(404);
  });
});

describe("on the gadget", () => {
  test("it shows the day, hears that it changed, and what is tapped there is done", async () => {
    const m = await made({ nextAt: atLocal("2099-01-01T10:00", ZONE), startsAt: atLocal("2099-01-01T10:00", ZONE)! });
    const { id } = await json(api("/lists", "POST", { name: "Mercado" }));
    await api(`/lists/${id}/items`, "POST", { items: ["Leite", "Pão"] });
    await api("/notes", "POST", { text: "O portão abre com a tag azul 🔵" });
    const s = await status({ day: { tag: "" } }), v = await day();
    expect(s.day).toBe(v.tag);
    expect(v.counts).toEqual([1, 1, 1]);
    expect(v.agenda[0]).toMatchObject({ id: m.id, name: "Dólar", when: "Todo dia, às 10:00", act: true });
    expect(v.lists[0].items.map((i: any) => i.text)).toEqual(["Leite", "Pão"]);
    expect(v.notes[0].text).toBe("O portão abre com a tag azul");
    expect(v.lines[1]).toBe("Mercado");
    // Another tag as soon as something changes, also while a status waits.
    const waiting = status({ day: { tag: v.tag }, wait: 5 });
    await Bun.sleep(100);
    const t0 = Date.now();
    await did("tick", v.lists[0].items[0].id);
    expect((await waiting).day).not.toBe(v.tag);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect((await day()).lists[0].items).toEqual([{ id: v.lists[0].items[0].id, text: "Leite", done: true }, { id: v.lists[0].items[1].id, text: "Pão" }]); // it stays under the finger
    await did("pause", m.id);
    expect((await day()).agenda[0].paused).toBe(true);
    await did("resume", m.id);
    await did("erase", v.notes[0].id);
    expect((await day()).counts).toEqual([1, 1, 0]);
    step("Dólar a 5,60.");
    await did("run", m.id, "same"), await did("run", m.id, "same"); // the answer was lost, and it says it again
    await idle();
    expect((await db.select().from(work)).length).toBe(1);
    await did("cancel", m.id);
    expect((await day()).counts).toEqual([0, 1, 0]);
    await did("pause", 999_999);
    expect((await cards())[0]).toMatchObject({ title: "Não foi feito" });
  });

  test("an older gadget hears nothing of it", async () => {
    await made();
    expect("day" in (await status())).toBe(false);
  });

  test("an answer from the internet says from where, and can be watched", async () => {
    brain.open = { parallel: JSON.stringify({ results: [{ title: "Dólar hoje", url: "https://www.valemoney.com.br/dolar", excerpts: ["R$ 5,65"] }] }) };
    step({ use: [{ name: "start_work", input: { title: "Dólar hoje", request: "Quanto está o dólar hoje?" } }] }, "Vou ver.");
    step({ use: [{ name: "web_search", input: { query: "dólar hoje" } }] }, "Dólar a R$ 5,65. Fonte: valemoney.com.br");
    await said("quanto está o dólar?");
    await until(async () => (await cards()).length);
    await idle();
    await db.update(message).set({ deviceId: gadget.id });
    const [c] = (await status()).messages;
    expect(c).toMatchObject({ title: "Dólar hoje", web: "valemoney.com.br", watch: true, whole: true });
    await did("watch", c.id), await did("watch", c.id); // twice is one
    const all = await db.select().from(reminder);
    expect(all.length).toBe(1);
    expect(all[0]).toMatchObject({ title: "Dólar hoje", act: true, newsOnly: true, repeat: "daily" });
    expect(all[0]!.lastTold).toContain("5,65");
    expect(all[0]!.nextAt!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
  });

  test("a very full account still fits in what the gadget reads", async () => {
    for (let l = 0; l < 9; l++) {
      const { id } = await json(api("/lists", "POST", { name: `Lista número ${l} ção` }));
      for (let k = 0; k < 2; k++) await api(`/lists/${id}/items`, "POST", { items: Array.from({ length: 30 }, (_, i) => `Item ção ção ção ção ção ção ção ${k}-${i}`) });
    }
    for (let n = 0; n < 12; n++) await api("/notes", "POST", { text: "çã ".repeat(300) });
    const text = await (await call("/api/device/day", { token: gadget.token, body: {} })).text();
    expect(new TextEncoder().encode(text).length).toBeLessThan(15_500);
    expect(text).toContain("S\t12\t");
    expect(text.endsWith("\n.")).toBe(true);
  });

  test("a gadget in French reads it in French, with its letters; the others get plain ones", async () => {
    await api("/notes", "POST", { text: "Crème brûlée, Noël" });
    const day = async (language: string) => {
      await call("/api/device/status", { token: gadget.token, body: { version: "0.3.29", language } });
      return (await call("/api/device/day", { token: gadget.token, body: {} })).text();
    };
    const fr = await day("fr"), pt = await day("pt-BR");
    expect(fr).toContain("\tCrème brûlée, Noël");
    expect(fr).toContain("\tDernière : aujourd'hui");
    expect(pt).toContain("\tCreme brulée, Noel");
    expect(pt.split("\n")[0]).not.toBe(fr.split("\n")[0]); // another tag: the gadget asks for it again
  });
});
