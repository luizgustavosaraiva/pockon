// The translator against a real T3 Code, in the service's own box: the pairing link, the token bound to a key, the threads,
// what they ask and what they came to. T3 Code runs in a container (server.sh beside this file) with the real Claude CLI; only
// the model is a stand-in (plugins/orca/tests/model.ts), that does what the words say: RUN a command, ASK a question.
// From service/server: bun test --timeout 30000 ../../plugins/t3code/tests/translator.e2e.ts
import { afterAll, beforeAll, expect, test } from "bun:test";
import { callIt, pair, run, stop, type Work } from "../../../service/server/src/translator/run";

const BOX = process.env.T3_CONTAINER ?? "pockon-t3", AT = process.env.T3_URL ?? "http://127.0.0.1:3773";
const sh = (...a: string[]) => Bun.spawnSync(["docker", "exec", "-e", "PATH=/data/node_modules/.bin:/usr/local/bin:/usr/bin:/bin", BOX, ...a]).stdout.toString();
const json = (s: string) => JSON.parse(s.slice(s.search(/[{[]/)));
const code = () => json(sh("t3", "auth", "pairing", "create", "--json")).credential as string;
const work: Work = {
  name: "t3code", server: "https://t3.example", own: true, hosts: [], 
  code: `${await Bun.file(`${import.meta.dir}/../translator.js`).text()}
    ops["test-mode"] = async ({ id, mode }) => command(await open(), "thread.interaction-mode.set", { threadId: ids.get(id), interactionMode: mode }); // as the person does in T3 Code`,
  login: async () => ({}), kept: null, keep: async (s) => void (work.kept = s), gadgets: async () => [], siblings: async () => [], over: async () => void (ended = true), send: async (e: any) => void got.push(e),
};
let ended = false, got: any[] = [], taken = 0, made = "";
const ask = async (data: any, id = "g1") => {
  const r = await callIt("t3", "ask", data, { id });
  expect(Buffer.byteLength(JSON.stringify(r))).toBeLessThanOrEqual(4096);
  return r;
};
async function until(fits: (d: any, e: any) => boolean, ms = 20_000): Promise<any> {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(50)) while (taken < got.length) { const e = got[taken++]; if (fits(e.data, e)) return e; }
  throw new Error(`it did not come: ${JSON.stringify(got.slice(-6)).slice(0, 1500)}`);
}

beforeAll(async () => {
  const r = await pair(work, `${AT}/pair#token=${code()}`, "quadrado");
  (work.server = r.server), (work.secret = r.secret);
  run("t3", work);
}, 60_000);
afterAll(() => stop("t3"));

test("the link in its other shapes, and what is not one", async () => {
  expect((await pair({ ...work, secret: undefined }, `t3code://pair?pairingUrl=${encodeURIComponent(`${AT}/pair#token=${code()}`)}`, "g")).server).toBe(AT);
  expect((await pair({ ...work, secret: undefined }, `https://app.t3.codes/pair?host=${encodeURIComponent(AT)}#token=${code()}`, "g")).server).toBe(AT);
  const no = (typed: string, server = "https://app.t3.codes") => pair({ ...work, secret: undefined, server }, typed, "g").then(() => null, (e: any) => e);
  expect((await no("https://app.t3.codes/settings")).message).toContain("not T3 Code's pairing link");
  expect((await no(`${AT}/pair#token=WRONGWRONG12`)).say["pt-BR"]).toContain("não vale mais");
  // T3 Code gives only the code when it has no address to show: the person writes it, or the dashboard asks for it.
  const alone = await no(code());
  expect(alone.needs).toBe("address"), expect(alone.say["pt-BR"]).toContain("MCP URL");
  expect((await pair({ ...work, secret: undefined, server: AT }, code(), "g")).server).toBe(AT);
  expect(await no(code(), "http://127.0.0.1:9")).toMatchObject({ needs: "address", say: { en: expect.stringContaining("did not answer at 127.0.0.1:9") } });
});

test("T3 Code lists the gadget by its name, with two permissions and no more", async () => {
  const all = json(sh("t3", "auth", "session", "list", "--json")), mine = JSON.stringify(all.sessions ?? all);
  expect(mine).toContain("quadrado");
  const one = (all.sessions ?? all).find((s: any) => JSON.stringify(s).includes("quadrado"));
  expect(one.scopes).toEqual(["orchestration:read", "orchestration:operate"]);
});

test("a new thread, spoken: a command waits for a yes, and what it came to is told", async () => {
  const { places } = await ask({ op: "places" });
  const p = places.find((x: any) => x.title === "loja-web");
  expect(p).toMatchObject({ who: "Claude" });
  sh("sh", "-c", "rm -f /data/projetos/feito-pelo-gadget /data/projetos/loja-web/preco.txt");
  made = (await ask({ op: "new", place: p.id, text: "RUN touch /data/projetos/feito-pelo-gadget" })).work;
  const e = await until((d) => d.type === "approval" && d.work === made);
  expect(e.gadget).toBe("g1");
  expect(e.data).toMatchObject({ does: "run", body: "touch /data/projetos/feito-pelo-gadget", always: true, who: "Claude" });
  expect((await ask({ op: "waiting" })).waits).toContainEqual({ id: made, title: expect.any(String), asks: "waits" });
  expect(await ask({ op: "work", id: made })).toMatchObject({ state: "waits", card: { id: e.data.id } });
  expect(await ask({ op: "decide", id: e.data.id, yes: true })).toEqual({ ok: true });
  await until((d) => d.type === "decided" && d.id === e.data.id);
  expect((await until((d) => d.type === "done" && d.work === made)).data).toMatchObject({ mine: true, text: expect.stringContaining("Pronto") });
  expect(sh("ls", "/data/projetos")).toContain("feito-pelo-gadget");
}, 60_000);

test("no is no", async () => {
  await ask({ op: "say", id: made, text: "RUN touch /data/projetos/nunca" });
  const e = await until((d) => d.type === "approval");
  await ask({ op: "decide", id: e.data.id, yes: false });
  await until((d) => d.type === "done" && d.work === made);
  expect(sh("ls", "/data/projetos")).not.toContain("nunca");
}, 60_000);

test("a question, answered by a choice and by words", async () => {
  for (const [answer, heard] of [[{ picks: [1] }, "SQLite"], [{ text: "MySQL mesmo" }, "MySQL mesmo"]] as const) {
    await ask({ op: "say", id: made, text: "ASK Qual banco usar?" });
    const e = await until((d) => d.type === "question");
    expect(e.data.questions[0]).toMatchObject({ text: "Qual banco usar?", free: true, choices: [{ text: "PostgreSQL", note: "O de sempre" }, { text: "SQLite" }, { text: "Redis" }] });
    await ask({ op: "answer", id: e.data.id, answers: [answer] });
    expect((await until((d) => d.type === "done" && d.work === made)).data.text).toContain(heard);
  }
}, 60_000);

test("answered by someone else, the card leaves the gadget", async () => {
  await ask({ op: "say", id: made, text: "ASK E agora?" });
  const e = await until((d) => d.type === "question");
  await ask({ op: "stop", id: made });
  await until((d) => d.type === "decided" && d.id === e.data.id);
  expect(await ask({ op: "answer", id: e.data.id, work: made, answers: [{ picks: [0] }] })).toEqual({ gone: true });
}, 60_000);

test("a file it wants to write shows with what goes in it", async () => {
  await ask({ op: "say", id: made, text: "WRITE /data/projetos/loja-web/preco.txt dez reais" });
  const e = await until((d) => d.type === "approval");
  expect(e.data).toMatchObject({ does: "edit", body: "/data/projetos/loja-web/preco.txt", bare: true }); // all that T3 Code knows of it
  await ask({ op: "decide", id: e.data.id, yes: true });
  expect((await until((d) => d.type === "done" && d.work === made)).data).toMatchObject({ files: 1, plus: 1, minus: 0 });
}, 60_000);

test("a plan is read, and one tap builds it", async () => {
  await ask({ op: "test-mode", id: made, mode: "plan" });
  await ask({ op: "say", id: made, text: "PLAN Trocar o banco" });
  const e = await until((d) => d.type === "plan" && d.work === made);
  expect(e.data.text).toContain("1. Ler o que há");
  expect(await ask({ op: "work", id: made })).toMatchObject({ state: "plan", text: expect.stringContaining("Trocar o banco") });
  expect(await ask({ op: "build", id: made })).toEqual({ ok: true });
  expect((await until((d) => d.type === "done" && d.work === made)).data.text).toContain("Olá");
  expect(await ask({ op: "build", id: made })).toEqual({ gone: true });
}, 60_000);

test("one that failed says why, and goes on from there", async () => {
  await ask({ op: "say", id: made, text: "FAIL" });
  const e = await until((d) => d.type === "failed" && d.work === made, 40_000);
  expect(e.data.text.length).toBeGreaterThan(5);
  expect(await ask({ op: "work", id: made })).toMatchObject({ state: "failed" });
  expect(await ask({ op: "retry", id: made })).toEqual({ ok: true });
  await until((d) => (d.type === "done" || d.type === "failed") && d.work === made, 40_000);
}, 90_000);

test("the service starts again: the same pairing goes on, and nothing is told twice", async () => {
  const from = got.length;
  run("t3", work);
  expect((await ask({ op: "home" })).works.map((w: any) => w.id)).toContain(made);
  await Bun.sleep(1500);
  expect(got.slice(from)).toEqual([]);
  expect(ended).toBe(false);
});

test("taken away in T3 Code, the person is asked to connect again", async () => {
  const all = json(sh("t3", "auth", "session", "list", "--json"));
  for (const s of (all.sessions ?? all).filter((s: any) => JSON.stringify(s).includes("quadrado"))) sh("t3", "auth", "session", "revoke", s.sessionId ?? s.id);
  for (let i = 0; i < 100 && !ended; i++) await Bun.sleep(100);
  expect(ended).toBe(true);
}, 30_000);
