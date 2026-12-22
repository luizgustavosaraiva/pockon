import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { follow, followAll, plain, TIMES, whole } from "../src/clients/agent";
import { app } from "../src/app";
import { client, db, migrateDb } from "../src/db";
import { agentesChatTask } from "../src/db/schema";
import { BASES } from "../src/voice/providers";
import { allow, chat, chatServer } from "./fake-agentes";
import { fake, KEY, server } from "./fake-voices";
import { call, ORIGIN, ownerCookie } from "./helpers";
import { spoken, talkAs } from "./talking";

const address = `http://127.0.0.1:${chatServer.port}`;
let cookie = "", gadget = { id: "", token: "" };
const api = async (path = "", method = "GET", body?: unknown) => {
  const r = await call(`/api/agentes-chat${path}`, { method, body, cookie });
  return { status: r.status, body: (await r.json()) as any };
};
const back = async (url: string, as = cookie) => (await call(url.replace(ORIGIN, ""), { cookie: as })).headers.get("location");
const connect = async () => back(allow((await api("/connect", "POST", { address })).body.url));
const status = async (more: object = {}) => (await call("/api/device/status", { token: gadget.token, body: { version: "0.3.3", ...more } })).json() as any;

/** Waits for a message on the gadget, takes it away and gives it. */
async function shown(kind: string, choice?: number) {
  for (const until = Date.now() + 4000; Date.now() < until; await Bun.sleep(20)) {
    const m = (await status()).messages.find((m: any) => m.kind === kind);
    if (!m) continue;
    await status(kind === "ask" ? (choice === undefined ? {} : { answers: [{ id: m.id, choice }] }) : { seen: [m.id] });
    return m;
  }
  throw new Error(`no ${kind} came`);
}
const tasks = async () => (await db.select().from(agentesChatTask)).length;
async function none() {
  for (const until = Date.now() + 4000; (await tasks()) && Date.now() < until; ) await Bun.sleep(20);
  return tasks();
}

beforeAll(async () => {
  await migrateDb();
  Object.assign(BASES, { gemini: `http://127.0.0.1:${server.port}/gemini` });
  Object.assign(TIMES, { talk: 300, wait: 0.05, beat: 40, seldom: 40 });
  cookie = await ownerCookie();
  gadget = (await (await call("/api/device/register", { body: { board: "Placa", version: "0.3.3", model: "waveshare-154", language: "pt-BR" } })).json()) as typeof gadget;
  const { code } = await status({ wantCode: true });
  await call("/api/devices/pair", { cookie, body: { code, name: "Mesa" } });
  await call("/api/voice/keys/gemini", { method: "PUT", cookie, body: { key: KEY } });
});

// The other files use the same account, and nothing says which file runs first.
afterAll(async () => {
  await api("", "DELETE");
  await call("/api/voice/keys/gemini", { method: "DELETE", cookie });
});

const usual = structuredClone({ next: chat.next, approval: chat.approval, scope: chat.scope, down: false });
afterEach(() => {
  Object.assign(chat, structuredClone(usual), { sent: [], decided: [], tasks: {} });
});

describe("the login", () => {
  test("only for the account's person, and only to an agentes.chat", async () => {
    expect((await call("/api/agentes-chat")).status).toBe(401);
    expect((await api()).body).toEqual({ connected: false });
    const wrong = await api("/connect", "POST", { address: `http://127.0.0.1:${server.port}` });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toContain("Não há um agentes.chat");
    expect((await api("/connect", "POST", { address: "ftp://x" })).status).toBe(400);
  });

  test("a login that this person did not start is not kept", async () => {
    const url = allow((await api("/connect", "POST", { address })).body.url);
    expect(await back(url, "")).toBe("/?agentes-chat=login");
    expect(await back(url.replace(/state=[^&]+/, "state=other"))).toBe("/?agentes-chat=expired");
    expect(await back(url.replace(/iss=[^&]+/, "iss=https%3A%2F%2Felsewhere.example"))).toBe("/?agentes-chat=expired");
    expect(await back("/api/agentes-chat/callback?error=access_denied")).toBe("/?agentes-chat=denied");
    expect((await api()).body.connected).toBe(false);
  });

  test("allowed there, it is kept encrypted and lists who can be talked to", async () => {
    expect(await connect()).toBe("/?agentes-chat=ok");
    const v = (await api()).body;
    expect(v).toMatchObject({ connected: true, address, decides: true, ended: false, agent: null });
    expect(v.agents.map((a: any) => a.name)).toEqual(["Lodi", "Caio"]);
    const kept = JSON.stringify(await client`select * from agentes_chat`);
    expect(kept).not.toContain(chat.access);
    expect(kept).not.toContain(chat.refresh);
  });

  test("an old access is renewed once, even by calls at the same time", async () => {
    chat.access = "aga_gone", (chat.renewals = 0);
    const all = await Promise.all([api(), api(), api()]);
    expect(all.every((r) => r.body.agents.length === 2)).toBe(true);
    expect(chat.renewals).toBe(1);
  });

  test("picking an agent: one that exists and can be talked to", async () => {
    expect((await api("", "PATCH", { agent: "mudo" })).status).toBe(404);
    expect((await api("", "PATCH", { agent: "lodi" })).body.agent).toEqual({ id: "lodi", name: "Lodi" });
  });
});

describe("talking", () => {
  test("the agent hears the person's words and its answer is spoken", async () => {
    const r = await talkAs(gadget.token, await spoken());
    expect(chat.sent).toHaveLength(1);
    expect(chat.sent[0]).toMatchObject({ agent: "lodi", message: fake.heard });
    expect(r.text.t!.join(" ")).toBe("Tudo certo. O deploy terminou.");
    expect(r.kinds.endsWith("e")).toBe(true);
    expect(r.seconds).toBeGreaterThan(0.4);
    expect(await tasks()).toBe(0);
  });

  test("no answering provider is needed", async () => {
    await call("/api/voice", { method: "PATCH", cookie, body: { think: null } });
    expect((await status()).voice).toBe(true);
    await api("", "PATCH", { agent: null });
    expect((await status()).voice).toBe(false);
    await api("", "PATCH", { agent: "lodi" });
  });

  test("a slow one: the talk says so, stays alive, and the answer comes as a notice", async () => {
    chat.next = { status: "still_running" };
    const r = await talkAs(gadget.token, await spoken());
    expect(r.kinds).toContain("w");
    expect(r.text.t![0]).toContain("Lodi ainda está trabalhando");
    chat.tasks.t1 = { status: "done", reply: { untrusted_text: `Pronto. ${"Mais uma frase aqui. ".repeat(30)}` } };
    const m = await shown("notice");
    expect(m).toMatchObject({ from: "Lodi", title: "Lodi respondeu." });
    expect(m.text).toEndWith("O resto está no agentes.chat.");
    expect(m.text.length).toBeLessThanOrEqual(280);
    expect(await none()).toBe(0);
  });

  test("one that failed says so", async () => {
    chat.next = { status: "failed" };
    const r = await talkAs(gadget.token, await spoken());
    expect(r.kinds.endsWith("f")).toBe(true);
    expect(r.text.f![0]).toContain("Lodi não conseguiu");
  });

  test("agentes.chat out of reach", async () => {
    chat.down = true;
    expect((await talkAs(gadget.token, await spoken())).text.f![0]).toContain("não respondeu");
  });
});

describe("the gadget's plugin", () => {
  const ask = async (text: string, id = "agentes-chat") => {
    const r = await app.fetch(new Request(`${ORIGIN}/api/device/plugin/${id}`, { method: "POST", headers: { authorization: `Bearer ${gadget.token}` }, body: text }));
    return r.ok ? r.text() : r.status;
  };

  test("who answers, and changing it", async () => {
    expect(await ask("list")).toBe("ok\t0\n1\tlodi\tLodi\tBraço direito\n0\tcaio\tCaio\t");
    expect(await ask("pick\tcaio")).toBe("ok\t0\n1\tcaio\tCaio\t\n0\tlodi\tLodi\tBraço direito");
    expect(await ask("pick\tmudo")).toStartWith("ok\t0\n1\tcaio"); // may not be talked to: nothing changes
    expect(await ask("pick\t")).toStartWith("ok\t0\n0\tlodi");
    expect(await ask("pick\tlodi")).toStartWith("ok\t0\n1\tlodi");
  });

  test("agentes.chat out of reach, a plugin nobody knows, one too long", async () => {
    chat.down = true;
    expect(await ask("list")).toBe("error\tO agentes.chat não respondeu. Tente de novo.");
    expect(await ask("list", "constructor")).toBe(404);
    expect(await ask("x".repeat(1025))).toBe(413);
  });
});

describe("approvals", () => {
  const waiting = { status: "waiting_approval", approval_id: "ap1" };

  test("approved on the gadget, it goes on and the answer comes", async () => {
    chat.next = waiting;
    const r = await talkAs(gadget.token, await spoken());
    expect(r.text.t![0]).toBe("Lodi precisa da sua aprovação.");
    const ask = await shown("ask", 1);
    expect(ask).toMatchObject({ from: "Lodi", title: "Publicar o site", text: "Sobe a versão 2 em produção.", options: ["Negar", "Aprovar"] });
    expect((await shown("notice")).text).toBe("Publicado.");
    expect(chat.decided).toMatchObject([{ action: "approve", approval_ids: ["ap1"] }]);
    expect(await none()).toBe(0);
  });

  test("denied", async () => {
    chat.next = waiting;
    await talkAs(gadget.token, await spoken());
    await shown("ask", 0);
    await shown("notice");
    expect(chat.decided).toMatchObject([{ action: "refuse" }]);
  });

  test("decided in agentes.chat: it leaves the gadget", async () => {
    chat.next = waiting;
    await talkAs(gadget.token, await spoken());
    await shown("ask");
    chat.approval.status = "approved";
    chat.tasks.t1 = { status: "done", reply: { untrusted_text: "Feito por lá." } };
    expect((await shown("notice")).text).toBe("Feito por lá.");
    expect((await status()).messages).toEqual([]);
    expect(chat.decided).toEqual([]);
  });

  test("one that does not fit whole is never allowed from the gadget", async () => {
    chat.next = waiting;
    chat.approval.untrusted_text = "x ".repeat(200);
    await talkAs(gadget.token, await spoken());
    expect((await shown("notice")).text).toContain("Não cabe inteiro");
    chat.tasks.t1 = { status: "canceled" };
    await shown("notice");
    expect(chat.decided).toEqual([]);
  });

  test("a login without that permission only says where to decide", async () => {
    chat.scope = "read write";
    await connect();
    expect((await api()).body).toMatchObject({ decides: false, agent: { id: "lodi" } }); // the same agent goes on
    chat.next = { status: "waiting_approval" };
    await talkAs(gadget.token, await spoken());
    expect((await shown("notice")).text).toBe("Decida no agentes.chat.");
    await Bun.sleep(200);
    expect((await status()).messages).toEqual([]); // said once
    chat.tasks.t1 = { status: "done", reply: { untrusted_text: "Ok." } };
    await shown("notice");
  });

  test("what the gadget would show", () => {
    expect(whole({ untrusted_text: "Apaga\n\n  logs/*.txt", params: { alvo: "logs/*.txt", total: 3 } })).toBe("Apaga\nlogs/*.txt\ntotal: 3");
    expect(whole({ untrusted_text: "Envia 🎉", params: {} })).toBeNull(); // a sign the screen cannot draw
    expect(whole({ untrusted_text: "", params: {} })).toBeNull();
  });
});

test("the service restarted meanwhile: the answer still comes", async () => {
  chat.tasks.old = { status: "done", reply: { untrusted_text: "Demorou, mas foi." } };
  const [u] = await client`select user_id from agentes_chat`;
  await db.insert(agentesChatTask).values({ id: "old", userId: u!.user_id, deviceId: gadget.id, agentName: "Lodi" });
  await followAll();
  expect((await shown("notice")).text).toBe("Demorou, mas foi.");
  expect(await none()).toBe(0);
});

test("words without their formatting", () => {
  expect(plain("## Oi\n\n- **um** [dois](https://x.y)\n- `três`\n```js\nx\n```\n| a | b |\n|---|---|\n| 1 | 2 |")).toBe("Oi\num dois\ntrês\na b\n1 2");
  expect(plain("snake_case fica, 2 * 3 também")).toBe("snake_case fica, 2 * 3 também");
});

test("the login taken away there: the gadget and the dashboard say to connect again", async () => {
  chat.access = "aga_gone", (chat.refresh = "agf_gone");
  expect((await talkAs(gadget.token, await spoken())).text.f![0]).toContain("Conecte de novo");
  expect((await api()).body).toMatchObject({ connected: true, ended: true, agents: [] });
});

test("disconnecting ends it there too, and what was being followed", async () => {
  await connect();
  const last = chat.refresh;
  expect((await api("", "DELETE")).body).toEqual({ connected: false });
  expect(chat.revoked).toContain(last);
  expect((await api()).body).toEqual({ connected: false });
});
