// The whole way, with nothing of the platform made up: the gadget in the simulator, the real Pockon service and an
// agentes.chat that is running. The person connects it, talks to an agent, hears the answer and decides on a card.
// Only the models are stand-ins: what an agent thinks and what a voice turns into words.
//
//   bun plugins/agentes-chat/tests/live.ts --platform http://localhost:3400 [--board waveshare-154] [--out <dir>]
//
// Needs sim/build.sh, the Postgres of the service's tests (TEST_DATABASE_URL), and an agentes.chat made for this (platform.ts).
import { SQL } from "bun";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { asked, browser, must, thinking, until, workspace } from "./platform";

const root = resolve(import.meta.dir, "../../..");
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const platform = arg("platform", "http://localhost:3400");
const board = arg("board", "waveshare-154");
const round = board.includes("amoled");
const out = resolve(arg("out", join(root, "plugins/agentes-chat/build/live", board)));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const at = (square: [number, number], onRound: [number, number]) => ({ x: (round ? onRound : square)[0], y: (round ? onRound : square)[1] });
const SPOT = { middle: at([120, 100], [233, 200]), yes: at([176, 205], [306, 370]), no: at([60, 205], [160, 370]), allow: at([176, 197], [306, 345]) };

const freePort = () => {
  const s = Bun.serve({ port: 0, fetch: () => new Response() }), p = s.port!;
  s.stop(true);
  return p;
};
let failed = false;
async function step(name: string, run: () => Promise<void>) {
  const t = Date.now();
  try {
    await run();
    console.log(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}: ${(e as Error).message}`);
    for (const a of asked.slice(-4)) console.log("     the model was told:", a.recent.slice(-400));
    await shot("failed").catch(() => {});
    process.exit(1);
  }
}

// ---------------------------------------------------------------- the service and the gadget

const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/postgres");
const dbName = `pockon_live_${board.replaceAll("-", "_")}`;
const admin = new SQL({ url: base.toString() });
await admin.unsafe(`drop database if exists ${dbName} with (force)`);
await admin.unsafe(`create database ${dbName}`);
await admin.close();
base.pathname = `/${dbName}`;

const { fake: voices, KEY: voiceKey, server: voiceServer, tone } = await import("../../../service/server/test/fake-voices");
const servicePort = freePort(), simPort = freePort();
const service = `http://127.0.0.1:${servicePort}`, gadget = `http://127.0.0.1:${simPort}`;
const stateDir = mkdtempSync(join(tmpdir(), "pockon-live-"));
const children: Bun.Subprocess[] = [];
process.on("exit", () => {
  for (const c of children) c.kill();
  rmSync(stateDir, { recursive: true, force: true });
});
children.push(Bun.spawn(["bun", "src/index.ts"], {
  cwd: join(root, "service/server"),
  env: { ...process.env, PORT: String(servicePort), DATABASE_URL: base.toString(), PUBLIC_URL: service, BETTER_AUTH_SECRET: "live-test-secret-live-test-secret-1234", SETUP_CODE: "live-setup", NODE_ENV: "test" },
  stdout: "ignore",
  stderr: "inherit",
}));
await until("the service", () => fetch(`${service}/api/health`).then((r) => r.ok), Boolean, 30000);
children.push(Bun.spawn(["bun", join(root, "sim/host.ts"), "--board", board, "--server", service, "--state", stateDir, "--port", String(simPort), "--headless"], { stdout: "ignore", stderr: "inherit" }));

const sim = async (path: string, body?: unknown) => {
  const res = await fetch(gadget + path, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(`simulator ${path}: ${data.error}`);
  return data;
};
const screen = async () => Buffer.from(await (await fetch(`${gadget}/api/screen.png`)).arrayBuffer()).toString("base64");
let shots = 0;
const shot = async (name: string) =>
  Bun.write(join(out, `${String(++shots).padStart(2, "0")}-${name}.png`), await (await fetch(`${gadget}/api/screen.png`)).arrayBuffer());

const owner = browser(service);
let person: ReturnType<typeof browser>;
let notConnected = "";
let org = "", pack = "", lodiId = "";
const mine = async () => (await owner("/api/plugins")).data.gadgets[0];
const onGadget = (s: string) => (g: any) => g.plugins?.list.some((p: any) => p.id === "agentes-chat" && p.state === s);

async function say(words: string) {
  voices.heard = words;
  await fetch(`${gadget}/api/mic`, { method: "POST", body: tone(1.2, 24000) });
  const held = sim("/api/hold", { ...SPOT.middle, ms: 1500 });
  await Bun.sleep(900);
  return held;
}

/** To the end of what a card says: before that it takes no yes. */
async function read() {
  for (let i = 0; i < 2; i++) await sim("/api/swipe", { x0: SPOT.middle.x, y0: SPOT.middle.y * 1.4, x1: SPOT.middle.x, y1: SPOT.middle.y * 0.4 });
  await Bun.sleep(700);
}

// ---------------------------------------------------------------- the steps

await step("agentes.chat has a person, a workspace and an agent", async () => {
  const w = await workspace(platform);
  person = w.person, org = w.org, lodiId = w.lodi;
});

await step("the gadget is in the person's Pockon account, with a voice", async () => {
  must("sign up", await owner("/api/auth/sign-up/email", { name: "Luana", email: "luana@example.com", password: "uma-senha-longa-1", setupCode: "live-setup" }));
  await until("the simulator", () => sim("/api/state"), (s) => s.ready && s.cloud.state === "unpaired", 30000);
  await sim("/api/open", { screen: "cloud" });
  const { cloud } = await until("the code", () => sim("/api/state"), (s) => /^\d{6}$/.test(s.cloud.code));
  must("pair", await owner("/api/devices/pair", { code: cloud.code, name: "Mochila" }));
  for (const kind of ["model", "hear", "speak"]) must(kind, await owner(`/api/ai/accounts/${kind}/custom`, { key: voiceKey, baseUrl: `http://127.0.0.1:${voiceServer.port}/openai` }, "PUT"));
  must("model of the Assistant", await owner("/api/ai", { think: { provider: "custom", model: "llama" } }, "PATCH"));
  await until("the gadget to know", () => sim("/api/state"), (s) => s.cloud.talks);
});

await step("the plugin goes from the dashboard to the gadget, and the person allows it there", async () => {
  const file = join(stateDir, "live.pockon");
  const r = Bun.spawnSync(["python3", join(root, "tools/plugin.py"), "build", join(root, "plugins/agentes-chat"), "--chip", "host", "-o", file]);
  if (r.exitCode) throw new Error(`${r.stdout}${r.stderr}`);
  pack = must("upload", await owner("/api/plugins", await Bun.file(file).arrayBuffer())).data.added;
  must("install", await owner(`/api/plugins/${pack}/install`, { gadgets: [(await mine()).id] }));
  await until("the question", () => sim("/api/state"), (s) => s.cloud.view === "plugin-ask");
  await Bun.sleep(400);
  await shot("allow");
  await sim("/api/tap", SPOT.allow);
  await until("the dashboard to know", mine, onGadget("on"), 30000);
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1500);
  await shot("not-connected");
  notConnected = await screen();
});

await step("Connect: agentes.chat asks the person, they allow it, and the agents come to the gadget", async () => {
  must("server", await owner("/api/plugins/settings/agentes-chat", { server: platform }, "PUT"));
  const { url } = must("connect", await owner(`/api/plugins/${pack}/connect`, undefined, "POST")).data;
  const page = await person(url);
  const req = new URL(page.location, platform).searchParams.get("req");
  if (!req) throw new Error(`no consent page: ${page.status} ${page.location}`);
  const { redirectTo } = must("consent", await person(`/api/app/authorize/${req}`, { decision: "allow", orgId: org, access: "manage" })).data;
  const back = await owner(redirectTo);
  if (back.location !== "/plugins?conectado=agentes-chat") throw new Error(`went back to ${back.location}`);
  // By itself, with no touch.
  await until("the agents on the screen", screen, (now) => now !== notConnected, 12000);
  await Bun.sleep(1200);
  await shot("connected");
});

await step("the dashboard knows who speaks, and Lodi gets a voice", async () => {
  const at = "/api/plugins/voices/agentes-chat", { speakers } = must("voices", await owner(at)).data;
  if (!speakers.some((x: any) => x.id === lodiId && x.name === "Lodi" && x.voice === null)) throw new Error(`speakers: ${JSON.stringify(speakers)}`);
  must("voice", await owner(at, { speaker: lodiId, voice: "sage" }, "PUT"));
});

await step("held and spoken to, the agent answers: the words reach agentes.chat and the answer comes back spoken", async () => {
  const people = must("agents", await person(`/api/app/organizations/${org}/agents`)).data;
  console.log("     agents:", ((people.agents ?? people) as any[]).map((a) => a.name).join(", "));
  const held = say("Como está o relatório de vendas?");
  await Bun.sleep(700);
  await shot("listening");
  await held;
  const let_go = Date.now();
  await until("the question at the model", () => asked, (l) => l.some((a) => a.words.includes("Como está o relatório")), 20000);
  console.log(`     let go to the model: ${Date.now() - let_go} ms`);
  await Bun.sleep(600);
  await shot("thinking");
  await until("the answer's voice", () => voices.calls, (l) => l.some((c) => c.path.endsWith("/audio/speech") && JSON.stringify(c.body).includes("sábado")), 25000);
  console.log(`     let go to the voice asked for: ${Date.now() - let_go} ms`);
  await Bun.sleep(700);
  await shot("answer");
  const spoken = JSON.stringify(voices.calls.filter((c) => c.path.endsWith("/audio/speech")).map((c) => c.body?.input));
  if (/\*|🎉/.test(spoken)) throw new Error(`the voice got marks: ${spoken}`);
  const voice = voices.calls.find((c) => c.path.endsWith("/audio/speech") && JSON.stringify(c.body).includes("sábado"))!.body.voice;
  if (voice !== "sage") throw new Error(`it spoke in the voice ${voice}`);
  await Bun.sleep(3000);
  await shot("after");
});

await step("an agent that Lodi has the idea of is shown on the gadget, to be created in the app", async () => {
  await say("Os clientes esperam muito, o que você acha?");
  await until("the proposal's question", () => asked, (l) => l.some((a) => a.words.includes("Os clientes esperam muito")), 20000);
  await Bun.sleep(4000);
  await shot("proposal");
  await read();
  await shot("proposal-read");
  await sim("/api/tap", at([120, 200], [233, 360])); // "Got it": it is created in the app
  await Bun.sleep(700);
  await shot("proposal-closed");
});

await step("a request for approval is approved from the gadget, and the agent goes on", async () => {
  await Bun.sleep(4000);
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1200);
  await say("O que falta para hoje?");
  await until("the request's question", () => asked, (l) => l.some((a) => a.words.includes("O que falta para hoje")));
  await Bun.sleep(3000);
  await shot("approval");
  const before = asked.length;
  await read();
  await shot("approval-read");
  await sim("/api/tap", SPOT.yes);
  await until("the agent to go on", () => asked.slice(before), (l) => l.some((a) => /^"Decided by/.test(a.words)));
  await Bun.sleep(800);
  await shot("approved");
});

/** What the agent was told after `from`, by the platform, once the person answered. */
const told = (from: number, words: string) => until(`the agent to be told "${words}"`, () => asked.slice(from), (l) => l.some((a) => a.recent.includes(words)), 20000);

await step("a question of an agent is answered on the gadget, with a button", async () => {
  await Bun.sleep(4000);
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1200);
  await say("Publica a versão nova");
  await until("the question", () => asked, (l) => l.some((a) => a.words.includes("Publica a versão")));
  await Bun.sleep(3000);
  await shot("question");
  const before = asked.length;
  await sim("/api/tap", SPOT.no); // the left one: the first of the two answers
  await told(before, "Sim");
  await Bun.sleep(800);
  await shot("question-answered");
});

await step("a card with two questions: one from the list, the other by voice, and both arrive together", async () => {
  await Bun.sleep(4000);
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1200);
  await say("Prepara o envio");
  await until("the card", () => asked, (l) => l.some((a) => a.words.includes("Prepara o envio")));
  await Bun.sleep(3000);
  await shot("card-1");
  const before = asked.length;
  await sim("/api/tap", at([120, 205], [233, 350]));
  await Bun.sleep(700);
  await shot("card-options");
  await sim("/api/tap", at([120, 145], [233, 240])); // the second one
  await Bun.sleep(1500);
  await shot("card-2");
  if (asked.length > before) throw new Error("the first answer went alone");
  await say("Volta às aulas");
  await told(before, "Volta às aulas");
  const both = asked.slice(before).find((a) => a.recent.includes("Volta às aulas"))!.recent;
  if (!both.includes("A 2.5, com Pix")) throw new Error(`the first answer is not there: ${both.slice(-300)}`);
  await Bun.sleep(800);
  await shot("card-answered");
});

await step("a question answered in the app lets the gadget go", async () => {
  await Bun.sleep(4000);
  await say("Publica a versão nova");
  const id = await until("the question in the app", async () => JSON.stringify((await person(`/api/app/organizations/${org}/notifications`)).data).match(/"questionId":"([\w-]+)"/g)?.map((m) => m.slice(14, -1)) ?? [], (l) => l.length > 0);
  let open = "";
  for (const q of id) if ((await person(`/api/app/organizations/${org}/questions/${q}`)).data.status === "open") open = q;
  if (!open) throw new Error("no open question in the app");
  await Bun.sleep(2000);
  await shot("answer-in-the-app");
  must("answer in the app", await person(`/api/app/organizations/${org}/questions/${open}/answer`, { choice: "Agora não" }));
  await Bun.sleep(11000); // it is asked for now and then; the next step fails if the question stayed
  await shot("let-go");
});

await step("an agent that thinks is stopped from the gadget, and agentes.chat stops it too", async () => {
  await Bun.sleep(2000);
  await say("Pensa com calma nisso");
  await until("the agent to think", () => thinking, Boolean);
  await Bun.sleep(1200);
  await shot("thinking-long");
  await sim("/api/tap", SPOT.middle);
  await Bun.sleep(700);
  await shot("stop");
  await sim("/api/tap", SPOT.yes);
  const spoken = voices.calls.length;
  await until("the model's call to be cut", () => thinking!.aborted, Boolean, 15000);
  await Bun.sleep(2500);
  await shot("stopped");
  if (voices.calls.slice(spoken).some((c) => c.path.endsWith("/audio/speech"))) throw new Error("the note of the stop was read aloud");
});

await step("a new look of an agent shows on the gadget by itself", async () => {
  const lodi = (await person(`/api/app/organizations/${org}/agents`)).data;
  if (JSON.stringify(((lodi.agents ?? lodi) as any[]).find((a) => a.id === lodiId).appearance ?? null).includes("#ff5a1f")) throw new Error("Lodi has the new look already");
  await Bun.sleep(4000);
  await shot("old-look");
  must("look", await person(`/api/app/organizations/${org}/agents/${lodiId}`, { appearance: { color: "#ff5a1f", eyes: "round", accessory: "crown" } }, "PATCH"));
  await Bun.sleep(25000); // it is asked for now and then
  await shot("new-look");
});

/** To the agent, from the start: what was on the screen is over. */
async function ask(words: string, name: string) {
  await Bun.sleep(3500);
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1300);
  await say(words);
  await until(`the model to hear "${words}"`, () => asked, (l) => l.some((a) => a.words.includes(words)));
  await Bun.sleep(3000);
  await shot(name);
}

await step("the last conversation opens with a tap on the agent, and is heard again", async () => {
  await ask("Como está o relatório?", "asked-again");
  await Bun.sleep(5000);
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "agentes-chat" });
  await Bun.sleep(1500);
  const before = voices.calls.filter((c) => c.path.endsWith("/audio/speech")).length;
  await sim("/api/tap", SPOT.middle);
  await Bun.sleep(1500);
  await shot("last");
  await sim("/api/tap", at([120, 205], [233, 350]));
  const spoken = await until("it to be said again", () => voices.calls.filter((c) => c.path.endsWith("/audio/speech")).slice(before), (l) => l.length > 0, 10000);
  if (!JSON.stringify(spoken).includes("sábado")) throw new Error(`it said ${JSON.stringify(spoken[0]!.body)}`);
});

/** How many there are of `what`: the ones of the runs before stay in this platform. */
const count = (what: RegExp, data: unknown) => JSON.stringify(data).match(what)?.length ?? 0;

await step("an event is marked from the gadget and is in the calendar", async () => {
  const from = new Date().toISOString(), to = new Date(Date.now() + 5 * 86400_000).toISOString();
  const marked = async () => count(/"title":"Reunião de vendas"/g, (await person(`/api/app/organizations/${org}/calendar?from=${from}&to=${to}`)).data.events), before = await marked();
  await ask("Marca a reunião", "event");
  await sim("/api/tap", SPOT.yes);
  await until("the event", marked, (n) => n === before + 1, 10000);
  await shot("event-marked");
});

await step("a vote is cast from the gadget", async () => {
  const dm = (await person(`/api/app/organizations/${org}/dms`, { agentId: lodiId })).data.channelId;
  const votes = async () => count(/"votes":\[\{[^\]]*"option":1/g, (await person(`/api/app/organizations/${org}/channels/${dm}/messages?include=cards`)).data), before = await votes();
  await ask("Onde a equipe almoça", "vote");
  await sim("/api/tap", at([120, 205], [233, 350]));
  await Bun.sleep(700);
  await shot("vote-options");
  await sim("/api/tap", at([120, 145], [233, 240]));
  await until("the vote", votes, (n) => n === before + 1, 10000);
  await Bun.sleep(500);
  await shot("voted");
  await Bun.sleep(4000);
  await shot("free-again");
});

console.log(`screens in ${out}`);
process.exit(failed ? 1 : 0);
