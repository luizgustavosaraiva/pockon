// The whole way, with nothing of the platform made up: the gadget in the simulator, the real Pockon service and an
// agentes.chat that is running. The person connects it, talks to an agent, hears the answer and decides on a card.
// Only the models are stand-ins: what an agent thinks and what a voice turns into words.
//
//   bun plugins/agentes-chat/tests/live.ts --platform http://localhost:3400 [--board waveshare-154] [--out <dir>]
//
// Needs sim/build.sh, the Postgres of the service's tests (TEST_DATABASE_URL), and an agentes.chat made for this, with
// /api/pockon, MODEL_ENDPOINTS_PRIVATE=true, OUTBOUND_ALLOW_HOSTS=localhost and OUTBOUND_ALLOW_CIDRS=127.0.0.1. Its first
// account is made here, and a new workspace each time.
import { SQL } from "bun";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

// ---------------------------------------------------------------- the model: it says what the last words ask for

const asked: { words: string; tools: string[]; recent: string }[] = []; // `recent`: the last things it was told
let thinking: AbortSignal | undefined;
const model = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 60,
  async fetch(req) {
    if (new URL(req.url).pathname.endsWith("/models")) return Response.json({ data: [{ id: "stand-in" }] });
    const body = (await req.json()) as any;
    const last = body.messages.at(-1), words = JSON.stringify(last.content ?? "");
    const tools: string[] = (body.tools ?? []).map((t: any) => t.function.name);
    asked.push({ words, tools, recent: JSON.stringify(body.messages.slice(-4)) });
    let say = "Certo.", use: null | { name: string; input: unknown } = null;
    if (words.includes("Your proposal of")) say = "Vital já está na equipe.";
    else if (/^"Decided by/.test(words)) say = "Enviei o relatório.";
    else if (last.role === "tool") say = "Está com você.";
    else if (words.includes("Como está o relatório")) await Bun.sleep(2500), (say = "O relatório está **pronto**. As vendas subiram 12% e o melhor dia foi sábado. 🎉");
    else if (words.includes("me chame pelo gadget")) use = { name: "call_me_on_pockon", input: { on: true } };
    else if (words.includes("Pensa com calma")) {
      thinking = req.signal; // it never comes to an end by itself
      await new Promise((done) => (req.signal.addEventListener("abort", done), setTimeout(done, 40_000)));
    } else if (words.includes("Os clientes esperam muito"))
      use = { name: "propose_agent", input: { name: "Vital", handle: `vital-${tag}`, role: "Atendimento", instructions: "Responde as dúvidas dos clientes e avisa quando alguém reclama.", channels: ["general"], also_new: true, first_task: "Responde as mensagens de hoje.", why: "Os clientes esperam muito." } };
    else if (words.includes("O que falta para hoje"))
      use = { name: "request_approval", input: { summary: "Enviar o relatório?", details: `Vai para a equipe de vendas, hoje, às 9h. Pedido ${tag}.`, why: "A equipe de vendas espera o relatório de hoje e ele sai no nome da loja." } };
    else if (words.includes("Publica a versão"))
      use = { name: "ask_user", input: { question: "Publico a versão nova hoje?", choices: ["Sim", "Agora não"], why: "Os testes passaram e a loja fecha às 18h: depois disso só amanhã." } };
    else if (words.includes("Prepara o envio"))
      use = { name: "ask_choices", input: { title: "Envio", questions: [
        { question: "Qual versão vai?", options: [{ label: "A 2.4, já testada", recommended: true }, { label: "A 2.5, com Pix" }, { label: "Nenhuma" }] },
        { question: "Que nome dou à campanha?", options: [{ label: "Natal" }, { label: "Verão" }] },
      ] } };
    else if (words.includes("Marca a reunião")) {
      const day = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
      use = { name: "propose_event", input: { title: "Reunião de vendas", start: `${day}T15:00:00Z`, end: `${day}T16:00:00Z` } };
    } else if (words.includes("Onde a equipe almoça") && !asked.slice(0, -1).some((a) => a.words.includes("Onde a equipe almoça"))) use = { name: "start_poll", input: { question: "Onde almoçamos?", options: ["No centro", "Na praia", "Aqui mesmo"], closes_in_hours: 2 } };
    else if (words.includes("Aumenta o orçamento do Dev")) use = { name: "propose_settings_change", input: { changes: [{ agent: `@dev-${tag}`, budget_usd: 80 }], reason: "Você pediu." } };
    else if (tools.length === 1 && !words.includes("Dev")) use = { name: tools[0]!, input: {} }; // the check of a new endpoint
    // Few tools are at hand: the others go through one.
    if (use && !tools.includes(use.name) && tools.includes("use_tool")) use = { name: "use_tool", input: { tool: use.name, arguments: use.input } };
    const id = `chatcmpl-${asked.length}`, usage = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 };
    const calls = use && [{ index: 0, id: `call_${asked.length}`, type: "function", function: { name: use.name, arguments: JSON.stringify(use.input) } }];
    const message = use ? { role: "assistant", content: null, tool_calls: calls } : { role: "assistant", content: say };
    const finish_reason = use ? "tool_calls" : "stop";
    if (!body.stream) return Response.json({ id, object: "chat.completion", created: 1, model: "stand-in", choices: [{ index: 0, message, finish_reason }], usage });
    const chunk = (delta: unknown, end: string | null = null) => ({ id, object: "chat.completion.chunk", created: 1, model: "stand-in", choices: [{ index: 0, delta, finish_reason: end }] });
    const list = [chunk(message), { ...chunk({}, finish_reason), usage }];
    return new Response(`${list.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  },
});

// ---------------------------------------------------------------- helpers

async function until<T>(what: string, get: () => Promise<T> | T, ok: (v: T) => unknown, ms = 20000): Promise<T> {
  const end = Date.now() + ms;
  let last: T | undefined;
  while (Date.now() < end) {
    try {
      if (await ok((last = await get()))) return last;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error(`waited for ${what}; last: ${JSON.stringify(last)?.slice(0, 600)}`);
}
/** Someone's browser at `site`: it keeps the cookies. */
function browser(site: string) {
  const jar = new Map<string, string>();
  return async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const url = path.startsWith("http") ? path : site + path;
    const raw = body instanceof ArrayBuffer;
    const res = await fetch(url, { method, redirect: "manual", body: body === undefined ? undefined : raw ? body : JSON.stringify(body), headers: { origin: site, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(raw ? {} : { "content-type": "application/json" }) } });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";"), i = pair!.indexOf("=");
      jar.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch {}
    return { status: res.status, data, location: res.headers.get("location") ?? "" };
  };
}
function must<T extends { status: number; data: any }>(what: string, r: T): T {
  if (r.status >= 400) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 600)}`);
  return r;
}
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

const person = browser(platform), owner = browser(service);
const tag = Date.now().toString(36); // handles are one per server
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
  const login = { email: "live@example.com", password: "a-long-password-for-tests-1" };
  const up = await person("/api/auth/sign-up/email", { ...login, name: "Luana" });
  if (up.status !== 200) must("sign in", await person("/api/auth/sign-in/email", login));
  org = must("workspace", await person("/api/app/organizations", { name: "Loja", context: "Uma loja." })).data.organization.id;
  const key = must("model", await person(`/api/app/organizations/${org}/credentials`, { provider: "custom", label: "Stand-in", apiKey: "stand-in-key-123", endpoint: { style: "openai", baseURL: `http://127.0.0.1:${model.port}/v1`, models: [{ id: "stand-in", prices: { input: 0, output: 0 } }] } })).data;
  if (key.checks[0].check !== "ok") throw new Error(JSON.stringify(key.checks));
  const models = (await person(`/api/app/organizations/${org}/models`)).data.models as any[];
  // What a run before left there: its model is gone, and an open request holds the ones after it.
  const agents = `/api/app/organizations/${org}/agents`;
  const left = must("agents", await person(agents)).data;
  for (const a of (left.agents ?? left) as any[]) if (!a.builtin) must("archive", await person(`${agents}/${a.id}`, undefined, "DELETE"));
  const open = must("requests", await person(`/api/app/organizations/${org}/approvals?status=pending`)).data;
  for (const a of (open.approvals ?? open.items ?? open) as any[]) if (a.status === "pending") must("refuse", await person(`/api/app/organizations/${org}/approvals/${a.id}/refuse`, {}));
  const think = { model: models.find((m) => m.id.includes(key.id)).id, credentialId: key.id };
  must("agent", await person(agents, { name: "Dev", handle: `dev-${tag}`, role: "Programa", ...think, monthlyBudgetUsd: 50 }));
  // The first one is the workspace's own, which comes with it: it thinks with the same stand-in.
  const all = must("agents", await person(agents)).data, lodi = ((all.agents ?? all) as any[]).find((a) => a.name === "Lodi");
  lodiId = lodi.id;
  must("Lodi's model", await person(`${agents}/${lodi.id}`, { ...think, approvalsLevel: "always", appearance: null }, "PATCH"));
});

await step("the gadget is in the person's Pockon account, with a voice", async () => {
  must("sign up", await owner("/api/auth/sign-up/email", { name: "Luana", email: "luana@example.com", password: "uma-senha-longa-1", setupCode: "live-setup" }));
  await until("the simulator", () => sim("/api/state"), (s) => s.ready && s.cloud.state === "unpaired", 30000);
  await sim("/api/open", { screen: "cloud" });
  const { cloud } = await until("the code", () => sim("/api/state"), (s) => /^\d{6}$/.test(s.cloud.code));
  must("pair", await owner("/api/devices/pair", { code: cloud.code, name: "Mochila" }));
  for (const kind of ["model", "voice"]) must(kind, await owner(`/api/ai/accounts/${kind}/custom`, { key: voiceKey, baseUrl: `http://127.0.0.1:${voiceServer.port}/openai` }, "PUT"));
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

await step("an agent that Lodi has the idea of is created from the gadget", async () => {
  await say("Os clientes esperam muito, o que você acha?");
  await until("the proposal's question", () => asked, (l) => l.some((a) => a.words.includes("Os clientes esperam muito")), 20000);
  await Bun.sleep(4000);
  await shot("proposal");
  await read();
  await shot("proposal-read");
  await sim("/api/tap", SPOT.yes);
  await until("the new agent in agentes.chat", async () => (await person(`/api/app/organizations/${org}/agents`)).data, (d) => ((d.agents ?? d) as any[]).some((a) => a.handle === `vital-${tag}`), 15000);
  await Bun.sleep(700);
  await shot("created");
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
  const asking = await screen();
  must("answer in the app", await person(`/api/app/organizations/${org}/questions/${open}/answer`, { choice: "Agora não" }));
  await Bun.sleep(1500);
  await shot("answered-in-the-app");
  await Bun.sleep(4000);
  await shot("let-go");
  if ((await screen()) === asking) throw new Error("the gadget still asks");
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
  await Bun.sleep(2500);
  await shot("new-look-1");
  await Bun.sleep(3000);
  await shot("new-look-2");
});

await step("asked in the app to call on the gadget, the agent goes there; back in the app, it stays there", async () => {
  const { channelId: dm } = must("dm", await person(`/api/app/organizations/${org}/dms`, { agentId: lodiId })).data;
  const write = async (body: string) => must("message", await person(`/api/app/organizations/${org}/channels/${dm}/messages`, { body }));
  const spoken = () => voices.calls.filter((c) => c.path.endsWith("/audio/speech")).length;
  const seen = asked.length, before = spoken();
  await write("Vou sair, me chame pelo gadget");
  await until("the gadget to speak", spoken, (n) => n > before, 25000);
  await shot("called");
  await write("Voltei. Como está o relatório?");
  await until("the model to answer", () => asked.slice(seen), (l) => l.some((a) => a.words.includes("Voltei")), 20000);
  const then = spoken();
  await Bun.sleep(6000);
  if (spoken() > then) throw new Error("it still speaks on the gadget");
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

await step("an event is marked from the gadget and is in the calendar", async () => {
  await ask("Marca a reunião", "event");
  await sim("/api/tap", SPOT.yes);
  const from = new Date().toISOString(), to = new Date(Date.now() + 5 * 86400_000).toISOString();
  await until("the event", async () => (await person(`/api/app/organizations/${org}/calendar?from=${from}&to=${to}`)).data, (d) => JSON.stringify(d).includes("Reunião de vendas"), 10000);
  await shot("event-marked");
});

await step("a vote is cast from the gadget", async () => {
  await ask("Onde a equipe almoça", "vote");
  await sim("/api/tap", at([120, 205], [233, 350]));
  await Bun.sleep(700);
  await shot("vote-options");
  await sim("/api/tap", at([120, 145], [233, 240]));
  await until("the vote", async () => (await person(`/api/app/organizations/${org}/dms`, { agentId: lodiId })).data.channelId, async (dm) => {
    const text = JSON.stringify((await person(`/api/app/organizations/${org}/channels/${dm}/messages?include=cards`)).data);
    return /"votes":\[\{[^\]]*"option":1/.test(text);
  }, 10000);
  await Bun.sleep(500);
  await shot("voted");
});

await step("an agent's setting is changed from the gadget", async () => {
  await ask("Aumenta o orçamento do Dev", "settings");
  await sim("/api/tap", SPOT.yes);
  await until("the new budget", async () => JSON.stringify((await person(`/api/app/organizations/${org}/agents`)).data), (d) => /"monthlyBudgetUsd":"?80\b/.test(d), 10000);
  await shot("settings-changed");
});

console.log(`screens in ${out}`);
process.exit(failed ? 1 : 0);
