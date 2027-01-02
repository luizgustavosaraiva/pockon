// End-to-end test: the real core in the simulator against the real Pockon service (service/server) on a database made
// for the run. It pairs the gadget with the code on its screen, then finds it from the dashboard and stops it in every
// way, and checks what each side shows.
//
//   bun sim/test.ts [--board waveshare-154] [--out sim/out] [--part gadget|plugins]
//
// Without --part it does every step. The two parts share only the pairing, so they can run at the same time.
//
// Needs sim/build.sh first, and a Postgres: TEST_DATABASE_URL names the server (the database in it is replaced, as in
// the service's tests); the default is the local one in service/README.md.
import { SQL } from "bun";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Step } from "../service/server/test/fake-brain";

const here = import.meta.dir;
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const board = arg("board", "waveshare-154");
// Where a person taps for each thing: the square boards and the round one lay their screens out differently.
const boards = resolve(here, "../boards");
const files = [...new Bun.Glob("*/*/board.json").scanSync(boards)].map((f) => require(join(boards, f)));
const round: boolean = files.find((b) => b.id === board).screen.round;
const spot = (square: [number, number], onRound: [number, number]) => {
  const [x, y] = round ? onRound : square;
  return { x, y };
};
const SPOT = {
  middle: spot([120, 120], [233, 233]),
  band: spot([120, 202], [233, 303]),           // a notice over what the person is using
  left: spot([60, 197], [160, 345]),
  right: spot([176, 197], [306, 345]),
  ok: spot([120, 197], [233, 345]),
  minus: spot([60, 200], [70, 232]),
  plus: spot([180, 200], [396, 232]),
  quickWifi: spot([45, 64], [154, 103]),
  secondRow: spot([120, 137], [233, 210]),
  firstEnglish: spot([120, 137], [233, 211]),
  portuguese: spot([120, 86], [233, 163]),
  failedSwitch: spot([120, 200], [233, 295]),  // on a plugin's page: under what went wrong
  underSwitch: spot([120, 201], [233, 321]),
  lastRow: spot([120, 193], [233, 336]),       // of a list at its end
};
const only = arg("part", "");
if (!["", "gadget", "plugins"].includes(only)) throw new Error("--part is gadget or plugins");
let part = ""; // of the steps that follow; "" goes with both
const out = resolve(arg("out", join(here, "out", board, only)));
rmSync(out, { recursive: true, force: true });  // only this run's screenshots
mkdirSync(out, { recursive: true });

// Free ports picked by the system. Whoever asked binds them only later, and CI runs two of these tests at once: a file
// that only one process can make keeps the other from taking the same number.
const claims: string[] = [];
const freePort = () => {
  for (;;) {
    const s = Bun.serve({ port: 0, fetch: () => new Response() });
    const p = s.port;
    s.stop(true);
    const claim = join(tmpdir(), `pockon-sim-port-${p}`);
    try {
      closeSync(openSync(claim, "wx"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw e;
    }
    claims.push(claim);
    return p;
  }
};

// ---------------------------------------------------------------- the service, on a fresh database

const base = new URL(process.env.TEST_DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/postgres");
const dbName = `pockon_sim_${board.replaceAll("-", "_")}${only && `_${only}`}`;  // one per run: they can go at the same time
const admin = new SQL({ url: base.toString() });
await admin.unsafe(`drop database if exists ${dbName} with (force)`);
await admin.unsafe(`create database ${dbName}`);
await admin.close();
base.pathname = `/${dbName}`;

// Releases come from a fake GitHub (the service's test one): the gadget downloads its files from it.
const { fakeGithub, setRelease } = await import("../service/server/test/fake-github");
const { fake: voices, KEY: voiceKey, server: voiceServer, tone } = await import("../service/server/test/fake-voices");
const { brain, KEY: brainKey, at: brainAt } = await import("../service/server/test/fake-brain");
const image = (text: string) => new TextEncoder().encode(text.padEnd(64 * 1024, "."));

const servicePort = freePort();
const service = `http://127.0.0.1:${servicePort}`;
const children: Bun.Subprocess[] = [];
const stateDir = mkdtempSync(join(tmpdir(), "pockon-sim-"));
const cleanup = () => {
  for (const c of children) c.kill();
  rmSync(stateDir, { recursive: true, force: true });
  for (const c of claims) rmSync(c, { force: true });
};
process.on("exit", cleanup);

children.push(
  Bun.spawn(["bun", "src/index.ts"], {
    cwd: resolve(here, "../service/server"),
    env: {
      ...process.env,
      PORT: String(servicePort),
      DATABASE_URL: base.toString(),
      PUBLIC_URL: service,
      BETTER_AUTH_SECRET: "sim-test-secret-sim-test-secret-1234",
      SETUP_CODE: "sim-setup",
      NODE_ENV: "test",
      RELEASES_API: `http://127.0.0.1:${fakeGithub.port}`,
      RELEASES_EVERY_S: "1",
    },
    stdout: "ignore",
    stderr: "inherit",
  }),
);

// ---------------------------------------------------------------- helpers

let failures = 0;
const results: string[] = [];
let gadget = "";
async function step(name: string, run: () => Promise<void>) {
  if (part && only && part !== only) return;
  const t = Date.now();
  try {
    await run();
    results.push(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    failures++;
    results.push(`FAIL ${name}: ${(e as Error).message}`);
    await shot(`fail-${name.replace(/\W+/g, "-")}`).catch(() => {});
  }
  console.log(results.at(-1));
}

function expect(ok: unknown, what: string) {
  if (!ok) throw new Error(what);
}

async function until<T>(what: string, get: () => Promise<T>, ok: (v: T) => boolean, ms = 15000): Promise<T> {
  const end = Date.now() + ms;
  let last: T | undefined;
  while (Date.now() < end) {
    try {
      last = await get();
      if (ok(last)) return last;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error(`esperei ${what}; último: ${JSON.stringify(last)}`);
}

let cookie = "";
const api = async (path: string, init: { method?: string; body?: unknown } = {}) => {
  const res = await fetch(service + path, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { "content-type": "application/json", origin: service, cookie },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})), res };
};
const sim = async (path: string, body?: unknown) => {
  const res = await fetch(gadget + path, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(`simulador ${path}: ${data.error}`);
  return data;
};
const state = () => sim("/api/state");
const shot = async (name: string) => Bun.write(join(out, `${name}.png`), await (await fetch(`${gadget}/api/screen.png`)).arrayBuffer());
const card = async () => (await api("/api/devices")).body.devices[0];

// ---------------------------------------------------------------- the steps

await until("o serviço", () => fetch(`${service}/api/health`).then((r) => r.ok), Boolean, 30000);
// The plugins of the last steps, installed as tools/plugin.py does: before the gadget starts, which is when it loads them.
for (const folder of ["plugins/dice", "gadget/tests/trouble"]) {
  const tool = (...args: string[]) => {
    const r = Bun.spawnSync(["python3", resolve(here, "../tools/plugin.py"), ...args]);
    if (r.exitCode) throw new Error(`tools/plugin.py ${args[0]}: ${r.stdout}${r.stderr}`);
  };
  const file = join(stateDir, "install.pockon");
  tool("build", resolve(here, "..", folder), "--chip", "host", "-o", file);
  tool("install", "-s", stateDir, file);
  rmSync(file);
  if (folder.endsWith("trouble")) tool("install", "-s", stateDir, resolve(here, "../gadget/tests/signed.pockon"));
}
// The gadget starts once the service answers: a gadget that finds no service waits a minute before trying again.
const simPort = freePort();
gadget = `http://127.0.0.1:${simPort}`;
// As people get it: with no dashboard's address in the firmware.
const start = (folder: string, port: number) => {
  const child = Bun.spawn(["bun", join(here, "host.ts"), "--board", board, "--server", "", "--state", folder, "--port", String(port), "--new", "--headless"], {
    stdout: "ignore",
    stderr: "inherit",
  });
  children.push(child);
  return child;
};
let gadgetHost = start(stateDir, simPort);

await until("o simulador", () => state(), (s) => !!s.board, 30000);

await step("fora da caixa, o gadget pergunta o idioma antes de tudo, e muda na hora", async () => {
  await until("a tela do idioma", state, (s) => s.ready && s.cloud.view === "language");
  await shot("first-start");
  await sim("/api/swipe", { x0: SPOT.middle.x, y0: SPOT.middle.y * 1.95, x1: SPOT.middle.x, y1: SPOT.middle.y });
  expect((await state()).cloud.view === "language", "saiu da pergunta sem escolher");
  await sim("/api/tap", SPOT.firstEnglish);
  const s = await until("o fim da pergunta", state, (s) => s.cloud.view !== "language");
  expect(s.cloud.language === "en", `idioma ${s.cloud.language}`);
  expect(s.cloud.view === "wifi-add", `depois do idioma: ${s.cloud.view}`);  // the first of the two steps
  await sim("/api/open", { screen: "home" });  // for later
  await until("deixar para depois", state, (s) => s.cloud.view !== "wifi-add", 3000);
  await sim("/api/wifi", { on: true });  // a network, from the page
});

await step("cada plugin novo pede licença antes de rodar: o assinado diz por quem, e recusado vai embora", async () => {
  const asks = async (id: string) => {
    await until(`a pergunta do ${id}`, state, (s) => s.cloud.view === "plugin-ask", 5000);
    await Bun.sleep(100);
    await shot(`plugin-ask-${id}`);
  };
  for (const id of ["dice", "trouble"]) {
    await asks(id);
    await sim("/api/tap", SPOT.right);
    await Bun.sleep(100);
  }
  await asks("signed");
  const kept = await Array.fromAsync(new Bun.Glob("g*.s").scan(join(stateDir, "kv")));
  expect(kept.length === 1, `assinaturas aceitas: ${kept}`);  // the real check, with the project's public key
  await sim("/api/tap", SPOT.left);
  await Bun.sleep(200);
  const list = Bun.spawnSync(["python3", resolve(here, "../tools/plugin.py"), "list", "-s", stateDir]).stdout.toString();
  expect(!list.includes("signed") && list.includes("dice"), `ficou ${list}`);
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(100);
  await shot("home-en");
});

await step("sem painel, ele não fala com ninguém e diz o que falta", async () => {
  const s = await until("sem painel", state, (s) => s.ready && s.cloud.state === "none");
  expect(!s.cloud.host, `host ${s.cloud.host}`);
  expect(!existsSync(join(stateDir, "kv", "dev_token")), "registrou em algum lugar");
  await shot("home-no-dashboard");
  await sim("/api/open", { screen: "cloud" });
  await Bun.sleep(100);
  await shot("link-ask");
  const wrong = await fetch(`${gadget}/api/server`, { method: "POST", body: JSON.stringify({ url: "http://example.com" }) });
  expect(!wrong.ok, "aceitou http fora de casa");
  await sim("/api/server", { url: service });
});

await step("um gadget de antes continua no painel em que já estava, e um novo não ganha nenhum", async () => {
  // Without a network, so that nothing leaves this computer: the address is decided when it starts.
  const was = gadget;
  const at = async (name: string, kv: Record<string, string>) => {
    const folder = join(stateDir, name), port = freePort();
    mkdirSync(join(folder, "kv"), { recursive: true });
    for (const [k, v] of Object.entries(kv)) writeFileSync(join(folder, "kv", k), v);
    const child = start(folder, port);
    gadget = `http://127.0.0.1:${port}`;
    try {
      const s = await until(name, state, (s) => !!s.board && s.cloud.view, 30000);
      const file = join(folder, "kv", "server");
      return { host: s.cloud.host, state: s.cloud.state, saved: existsSync(file) ? readFileSync(file, "utf8") : "", token: existsSync(join(folder, "kv", "dev_token")) };
    } finally {
      gadget = was;
      child.kill();
      await child.exited;
    }
  };
  const [linked, moved, fresh] = [
    await at("before", { dev_token: "a-token" }),
    await at("moved", { dev_token: "a-token", server: "https://mine.example" }),
    await at("fresh", {}),
  ];
  expect(linked.host === "pockon.cubo.company" && linked.saved === "https://pockon.cubo.company" && linked.token && linked.state === "offline", JSON.stringify(linked));
  expect(moved.host === "mine.example" && moved.saved === "https://mine.example" && moved.token, JSON.stringify(moved));
  expect(!fresh.host && !fresh.saved && fresh.state === "none", JSON.stringify(fresh));
});

await step("com o endereço, o gadget se registra sozinho", async () => {
  await sim("/api/open", { screen: "home" });
  const s = await until("o registro", state, (s) => s.cloud.state === "unpaired" && s.ready);
  expect(s.cloud.host === `127.0.0.1:${servicePort}`, `host ${s.cloud.host}`);
  await shot("home");
});

await step("a tela Painel mostra um código", async () => {
  await sim("/api/open", { screen: "cloud" });
  const s = await until("o código", state, (s) => /^\d{6}$/.test(s.cloud.code));
  expect(s.cloud.codeLeftMin === 10, `vale ${s.cloud.codeLeftMin} min`);
  // Out of the screen and back: another code, not a screen without one.
  await sim("/api/open", { screen: "home" });
  await until("esquecer o código", state, (now) => !now.cloud.code);
  await sim("/api/open", { screen: "cloud" });
  await until("outro código", state, (now) => /^\d{6}$/.test(now.cloud.code) && now.cloud.code !== s.cloud.code);
  await Bun.sleep(100);
  await shot("cloud-code");
});

await step("o painel liga o gadget com esse código", async () => {
  const up = await api("/api/auth/sign-up/email", {
    body: { name: "Dona", email: "dona@example.com", password: "uma-senha-longa-1", setupCode: "sim-setup" },
  });
  expect(up.status === 200, `cadastro ${up.status}`);
  cookie = up.res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const { code } = (await state()).cloud;
  const paired = await api("/api/devices/pair", { body: { code, name: "Mochila" } });
  expect(paired.status === 200, `pareamento ${paired.status} ${JSON.stringify(paired.body)}`);
  await until("o gadget saber", state, (s) => s.cloud.state === "paired" && s.cloud.owner === "Dona");
  await Bun.sleep(100);
  await shot("cloud-paired");
  const d = await card();
  expect(d.online && d.battery === 76 && d.version, `card ${JSON.stringify(d)}`);
});

// The API programs use, with a key from the dashboard.
let apiKey = "";
const v1 = async (path: string, body?: unknown) => {
  const res = await fetch(`${service}/api/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

part = "gadget";
await step("o idioma muda em Ajustes, e o serviço diz aos agentes em qual escrever", async () => {
  const made = await api("/api/keys", { body: { name: "Idioma" } });
  apiKey = made.body.key;
  const language = async () => (await v1("/gadgets")).body.gadgets[0].language;
  expect((await language()) === "en", `o serviço diz ${await language()}`);
  await sim("/api/open", { screen: "settings" });
  await Bun.sleep(100);
  await shot("settings-en");
  await sim("/api/tap", SPOT.secondRow);
  await until("a tela do idioma", state, (s) => s.cloud.view === "language", 3000);
  await Bun.sleep(400);
  await shot("language-en");
  await sim("/api/tap", SPOT.portuguese);
  const s = await state();
  expect(s.cloud.language === "pt-BR" && s.cloud.view === "language", JSON.stringify(s.cloud));
  await Bun.sleep(100);
  await shot("language-pt");
  await until("o serviço saber", language, (l) => l === "pt-BR", 30000);
});

await step("encontrar: o pedido chega em menos de 2 s e o gadget toca alto", async () => {
  await sim("/api/button", { name: "BOOT" });
  const before = (await state()).played.find ?? 0;
  const t = Date.now();
  const r = await api(`/api/devices/${(await card()).id}/find`, { method: "POST" });
  expect(r.status === 200, `pedido ${r.status}`);
  await until("o toque", state, (s) => (s.played.find ?? 0) > before, 5000);
  expect(Date.now() - t < 2000, `levou ${Date.now() - t} ms`);
  await shot("find");
});

await step("um toque na tela para o som e o painel fica sabendo", async () => {
  await sim("/api/tap", SPOT.middle);
  await until("o painel", card, (d) => d.find?.endedHow === "touch", 5000);
  const s = await state();
  expect(!s.cloud.find, "o gadget ainda toca");
  const rings = s.played.find;
  await Bun.sleep(2000);
  expect((await state()).played.find === rings, "continuou tocando depois do toque");
  await shot("find-stopped");
});

await step("Parar no painel para o gadget", async () => {
  const id = (await card()).id;
  await api(`/api/devices/${id}/find`, { method: "POST" });
  await until("tocar", state, (s) => !!s.cloud.find, 5000);
  await api(`/api/devices/${id}/find`, { method: "DELETE" });
  await until("parar", state, (s) => !s.cloud.find, 5000);
  expect((await card()).find?.endedHow === "dashboard", "o painel não registrou");
});

await step("um botão para o som", async () => {
  const id = (await card()).id;
  await api(`/api/devices/${id}/find`, { method: "POST" });
  await until("tocar", state, (s) => !!s.cloud.find, 5000);
  await sim("/api/button", { name: "BOOT" });  // every board has BOOT
  await until("o painel", card, (d) => d.find?.endedHow === "button", 5000);
});

await step("sozinho, para depois de 2 minutos", async () => {
  const id = (await card()).id;
  await api(`/api/devices/${id}/find`, { method: "POST" });
  await until("tocar", state, (s) => !!s.cloud.find, 5000);
  await sim("/api/advance", { ms: 121_000 });
  await until("o painel", card, (d) => d.find?.endedHow === "timeout", 5000);
});

await step("sem Wi-Fi a tela diz por quê, e volta sozinha", async () => {
  await sim("/api/wifi", { on: false });
  await until("offline", state, (s) => s.cloud.state === "offline", 5000);
  await sim("/api/open", { screen: "cloud" });
  await Bun.sleep(100);
  await shot("cloud-offline");
  await sim("/api/wifi", { on: true });
  await until("voltar", state, (s) => s.cloud.state === "paired", 10000);
});

await step("o acesso rápido desliga o Wi-Fi do gadget, a tela diz por quê, e liga de novo", async () => {
  await sim("/api/open", { screen: "quick" });
  await Bun.sleep(100);
  await sim("/api/tap", SPOT.quickWifi);
  await until("offline", state, (s) => s.cloud.state === "offline", 5000);
  await shot("quick-wifi-off");
  await sim("/api/open", { screen: "wifi" });
  await Bun.sleep(100);
  await shot("wifi-off");
  await sim("/api/open", { screen: "quick" });
  await Bun.sleep(100);
  await sim("/api/tap", SPOT.quickWifi);
  await until("voltar", state, (s) => s.cloud.state === "paired", 10000);
  await sim("/api/open", { screen: "home" });
});

await step("sem uma chave de voz o Assistente diz o que falta e não ouve", async () => {
  await sim("/api/open", { screen: "assistant" });
  await Bun.sleep(100);
  await shot("talk-setup");
  await sim("/api/hold", { ...SPOT.middle, ms: 700 });
  expect((await state()).cloud.talk.state === "idle", "ouviu sem poder responder");
});

const say = (pcm = tone(1.5, 24000)) => fetch(`${gadget}/api/mic`, { method: "POST", body: pcm });

await step("com a chave, segurar e falar: ele ouve, responde em texto e fala a resposta", async () => {
  for (const kind of ["model", "hear", "speak"]) {
    const kept = await api(`/api/ai/accounts/${kind}/custom`, { method: "PUT", body: { key: voiceKey, baseUrl: `http://127.0.0.1:${voiceServer.port}/openai` } });
    expect(kept.status === 200, `chave ${JSON.stringify(kept.body)}`);
  }
  await api("/api/ai", { method: "PATCH", body: { think: { provider: "custom", model: "llama" } } });
  await until("o gadget saber", state, (s) => s.cloud.talks, 5000);
  await say();
  const held = sim("/api/hold", { ...SPOT.middle, ms: 1900 });
  await Bun.sleep(900);
  expect((await state()).cloud.talk.state === "listening", "não ouve com o dedo na tela");
  await shot("talk-listening");
  await held;
  const s = await until("a resposta falada", state, (s) => s.cloud.talk.state === "done", 15000);
  await shot("talk-done");
  expect(s.cloud.talk.heard === voices.heard && s.cloud.talk.reply === voices.answer, JSON.stringify(s.cloud.talk));
  expect(s.cloud.talk.said === 100 && Math.abs(s.saidMs - 1000) <= 80, `${s.saidMs} ms de voz para 1000`);
  const sent = voices.calls.findLast((c) => c.path === "/openai/audio/transcriptions")!;
  const seconds = (sent.bytes! - 44) / 32000;
  expect(seconds > 1.4 && seconds < 2.2, `chegaram ${seconds} s da fala`);  // from the hold to letting go
});

await step("deslizar para fora cancela: nada é enviado", async () => {
  const before = voices.calls.length;
  await say();
  await sim("/api/hold", { ...SPOT.middle, ms: 900, x1: SPOT.middle.x * 1.8, y1: SPOT.middle.y });
  await Bun.sleep(300);
  expect((await state()).cloud.talk.state === "idle", "não cancelou");
  expect(voices.calls.length === before, "a fala cancelada foi enviada");
});

await step("o que já foi dito é ouvido de novo sem pedir a voz a ninguém", async () => {
  voices.refuse = "busy";
  const before = voices.calls.filter((c) => /speech$/.test(c.path)).length;
  await say();
  await sim("/api/hold", { ...SPOT.middle, ms: 1200 });
  const s = await until("a resposta", state, (s) => s.cloud.talk.state === "done", 10000);
  voices.refuse = "";
  expect(s.cloud.talk.reply === voices.answer && s.cloud.talk.voice && !s.cloud.talk.why, JSON.stringify(s.cloud.talk));
  expect(voices.calls.filter((c) => /speech$/.test(c.path)).length === before, "pediu a voz de novo");
});

await step("sem crédito para a voz, a resposta fica em texto e a tela diz por quê", async () => {
  voices.answer = "São dez para as sete. Ainda dá tempo de tomar um café antes de sair de casa, se você quiser."; // outra: a voz da que já foi dita fica guardada
  voices.refuse = "busy";
  await say();
  await sim("/api/hold", { ...SPOT.middle, ms: 1200 });
  const s = await until("a resposta", state, (s) => s.cloud.talk.state === "done", 10000);
  voices.refuse = "";
  await Bun.sleep(100);
  await shot("talk-no-voice");
  expect(s.cloud.talk.reply === voices.answer && !s.cloud.talk.voice && /ocupado/.test(s.cloud.talk.why), JSON.stringify(s.cloud.talk));
});

await step("sair da tela para a voz na hora", async () => {
  voices.answer = "Uma frase comprida para falar. ".repeat(8).trim();
  await say();
  await sim("/api/hold", { ...SPOT.middle, ms: 1200 });
  await until("a voz", state, (s) => s.cloud.talk.state === "reply" && s.saidMs > 200, 10000);
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(300);
  const { saidMs } = await state();
  await Bun.sleep(500);
  expect((await state()).saidMs === saidMs && (await state()).cloud.talk.state === "idle", "continuou falando");
});

// The brain (docs/brain.md) with a model that follows a script: what it asks for is done by the core, for real.
const lastTool = () => brain.asked.filter((a) => a.path === "/own/chat/completions").at(-1)!.body.messages.filter((m: { role: string }) => m.role === "tool").at(-1)?.content as string;
const talked = (reply: string) => until("a resposta", state, (s) => s.cloud.talk.state === "done" && s.cloud.talk.reply === reply, 15000);
const speak = async (...steps: Step[]) => {
  brain.steps.push(...steps);
  await sim("/api/open", { screen: "assistant" });
  await Bun.sleep(100);
  await say();
  await sim("/api/hold", { ...SPOT.middle, ms: 1200 });
};
const running = spot([120, 181], [233, 285]);

await step("o cérebro pede um timer: o gadget inicia, mostra, confirma, e abre o app só depois da resposta", async () => {
  const kept = await api("/api/ai/accounts/model/custom", { method: "PUT", body: { key: brainKey, baseUrl: `${brainAt}/own` } });
  expect(kept.status === 200, `chave ${JSON.stringify(kept.body)}`);
  voices.heard = "Põe um timer de dez minutos";
  await speak({ use: [{ name: "gadget_clock", input: { clock: "timer", act: "start", seconds: 600 } }] }, { use: [{ name: "open_app", input: { app: "timer" } }] }, "Dez minutos, contando.");
  await until("o pedido", async () => brain.asked.length, (n) => n >= 2, 10000);
  await shot("order-timer");
  await talked("Dez minutos, contando.");
  const heard = brain.asked.at(-1)!.body.messages.filter((m: { role: string }) => m.role === "tool").map((m: { content: string }) => m.content);
  expect(heard[0] === "The timer is running, with 10 min left." && heard[1] === "It opens when your answer ends.", JSON.stringify(heard));
  await until("o app", state, (s) => s.cloud.view === "timer", 5000);
  await shot("order-open");
  voices.heard = "Para o timer e abaixa o volume";
  await speak({ use: [{ name: "gadget_clock", input: { clock: "timer", act: "stop" } }, { name: "gadget_level", input: { what: "volume", to: 40 } }] }, "Parei o timer.");
  await talked("Parei o timer.");
  expect(/40%/.test(lastTool()), lastTool());
});

const row = (n: number) => (round ? { x: 233, y: 144 + n * 88 } : { x: 120, y: 71 + n * 66 });  // of a list

await step("um trabalho longo aparece no gadget, e o resultado chega num cartão que ele lê inteiro", async () => {
  const works = Promise.withResolvers<string>(), result = `O melhor é o de terça, direto. ${"Mais um detalhe do voo. ".repeat(12)}`.trim();
  voices.heard = "Compara os voos para Lisboa";
  await speak({ use: [{ name: "start_work", input: { title: "Comparar voos", request: "Compare os voos de Recife a Lisboa." } }] }, "Já estou vendo.", () => works.promise);
  await talked("Já estou vendo.");
  await until("o trabalho na tela", state, (s) => s.cloud.works === 1, 5000);
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(300);
  await shot("work-home");
  await sim("/api/tap", running);
  await until("a tela do trabalho", state, (s) => s.cloud.view === "work", 3000);
  await shot("work");
  works.resolve(result);
  await until("o cartão", state, (s) => s.cloud.view === "message" && s.cloud.works === 0, 10000);
  await Bun.sleep(100);
  await shot("work-result");
  await Bun.sleep(600);  // a notice hears nothing for its first half second
  await sim("/api/tap", SPOT.right);
  const s = await until("a leitura", state, (s) => s.cloud.talk.state === "done", 30000);
  await shot("work-read");
  expect(s.cloud.view === "assistant" && s.cloud.talk.heard === "Comparar voos" && s.cloud.talk.voice && s.cloud.talk.said === 100, JSON.stringify(s.cloud.talk));
  expect(s.cloud.talk.reply.replace(/\s+/g, " ").trim() === result, s.cloud.talk.reply);
});

await step("Parar no gadget cancela o trabalho no serviço", async () => {
  const never = Promise.withResolvers<string>();
  await speak({ use: [{ name: "start_work", input: { title: "Resumo da semana", request: "Resuma as notícias da semana." } }] }, "Vou ver.", () => never.promise);
  await talked("Vou ver.");
  await until("o trabalho na tela", state, (s) => s.cloud.works === 1, 5000);
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(300);
  await sim("/api/tap", running);
  await until("a tela do trabalho", state, (s) => s.cloud.view === "work", 3000);
  await sim("/api/tap", SPOT.left);
  await until("sair da tela", state, (s) => s.cloud.works === 0 && s.cloud.view === "home", 3000);
  await until("o serviço", async () => (await api("/api/brain/works")).body, (b) => JSON.stringify(b).includes('"cancelled"'), 8000);  // a wait of 5 s may be out
  never.resolve("tarde demais");
  await Bun.sleep(500);
  expect((await state()).cloud.messages === 0, "chegou o resultado de um trabalho parado");
  await sim("/api/open", { screen: "home" });
});

await step("com o Assistente na tela, o resultado chega ali mesmo, e as conversas ficam ao lado", async () => {
  const works = Promise.withResolvers<string>();
  voices.heard = "Vê os meus domínios";
  await sim("/api/open", { screen: "assistant" });
  await speak({ use: [{ name: "start_work", input: { title: "Domínios", request: "Liste os domínios." } }] }, "Já vejo.", () => works.promise);
  await talked("Já vejo.");
  await until("o trabalho na tela", state, (s) => s.cloud.works === 1, 5000);
  const notices = (await state()).cloud.messages;
  works.resolve("São 14 domínios.");
  const s = await until("a resposta ali mesmo", state, (s) => s.cloud.talk.reply === "São 14 domínios." && s.cloud.talk.state === "done", 25000);
  expect(s.cloud.view === "assistant" && s.cloud.talk.heard === "Domínios" && s.cloud.messages === notices, JSON.stringify(s.cloud));
  await shot("work-in-place");
  const had = (await until("as conversas", state, (s) => s.cloud.said >= 2, 8000)).cloud.said;
  const left = { x0: SPOT.middle.x * 1.7, y0: SPOT.middle.y, x1: SPOT.middle.x * 0.4, y1: SPOT.middle.y };
  await sim("/api/swipe", left);
  await until("a lista delas", state, (s) => s.cloud.view === "talks", 3000);
  await Bun.sleep(400);
  await shot("talks");
  await sim("/api/tap", row(0));
  await until("uma delas", state, (s) => s.cloud.view === "talk", 3000);
  await shot("talk-one");
  await sim("/api/tap", SPOT.right);
  const read = await until("a leitura", state, (s) => s.cloud.talk.state === "done", 20000);
  expect(read.cloud.talk.reply === "São 14 domínios.", JSON.stringify(read.cloud.talk));
  await sim("/api/open", { screen: "home" });
  await sim("/api/open", { screen: "assistant" });
  await Bun.sleep(300);
  await sim("/api/swipe", left);
  await until("a lista outra vez", state, (s) => s.cloud.view === "talks", 3000);
  await Bun.sleep(400);
  await sim("/api/tap", row(0));
  await until("ela de novo", state, (s) => s.cloud.view === "talk", 3000);
  await sim("/api/tap", SPOT.left);
  await until("apagada", async () => JSON.stringify((await api("/api/brain/turns")).body), (t) => !t.includes("São 14 domínios."), 8000);
  await until("e no gadget", state, (s) => s.cloud.view === "talks" && s.cloud.said <= had, 5000);
  await sim("/api/open", { screen: "home" });
});

// "Meu dia" (docs/brain.md): what the person keeps with the assistant is on the gadget, and what is done there is done.
await step("a agenda, as listas e as notas aparecem no gadget, e o que se faz lá vale na conta", async () => {
  const made = await api("/api/brain/reminders", { body: { text: "Diga as notícias do dia.", title: "Notícias do dia", act: true, at: "2030-01-07T08:00", repeat: "days", days: [1, 2, 3, 4, 5], times: ["08:00"], newsOnly: true } });
  expect(made.status < 300, `rotina ${JSON.stringify(made.body)}`);
  const list = await api("/api/brain/lists", { body: { name: "Mercado" } });
  const id = (await api("/api/brain/lists")).body.lists[0].id;
  expect(list.status < 300, `lista ${JSON.stringify(list.body)}`);
  await api(`/api/brain/lists/${id}/items`, { body: { items: ["Leite", "Café"] } });
  await api("/api/brain/notes", { body: { text: "O portão novo abre com a tag azul." } });
  await until("chegar no gadget", state, (s) => `${s.cloud.day}` === "1,1,1", 8000);
  await sim("/api/open", { screen: "reminders" });
  await Bun.sleep(200);
  await shot("day");
  await sim("/api/tap", row(0));
  await until("a agenda", state, (s) => s.cloud.view === "agenda", 3000);
  await shot("day-agenda");
  await sim("/api/tap", row(0));
  await until("a rotina", state, (s) => s.cloud.view === "routine", 3000);
  await shot("day-routine");
  await sim("/api/tap", SPOT.left);
  const saved = async () => (await api("/api/brain/reminders")).body.reminders[0];
  await until("pausada na conta", saved, (r) => r.paused === true, 8000);
  await Bun.sleep(300);
  await shot("day-paused");
  await sim("/api/tap", SPOT.left);
  await until("de volta na conta", saved, (r) => !r.paused, 8000);
  await sim("/api/open", { screen: "lists" });
  await Bun.sleep(200);
  await sim("/api/tap", row(0));
  await until("a lista", state, (s) => s.cloud.view === "list", 3000);
  // Two taps in a row: both are told.
  await sim("/api/tap", row(0)), await sim("/api/tap", row(1));
  await until("os dois feitos na conta", async () => (await api("/api/brain/lists")).body.lists[0].items, (items) => items.length === 2 && items.every((i: { done: boolean }) => i.done), 10000);
  await Bun.sleep(300);
  await shot("day-list");
  await sim("/api/open", { screen: "notes" });
  await Bun.sleep(200);
  await sim("/api/tap", row(0));
  await until("a nota", state, (s) => s.cloud.view === "note", 3000);
  await shot("day-note");
  voices.answer = "Não é para responder.";
  await sim("/api/tap", SPOT.right);
  const read = await until("a leitura", state, (s) => s.cloud.talk.state === "done", 20000);
  expect(read.cloud.talk.reply === "O portão novo abre com a tag azul.", JSON.stringify(read.cloud.talk));
  await sim("/api/open", { screen: "notes" });
  await Bun.sleep(200);
  await sim("/api/tap", row(0));
  await until("a nota", state, (s) => s.cloud.view === "note", 3000);
  await sim("/api/tap", SPOT.left);
  await until("a nota apagada", async () => (await api("/api/brain/notes")).body.notes, (n) => n.length === 0, 8000);
  await until("e no gadget", state, (s) => `${s.cloud.day}` === "1,1,0", 5000);
  await sim("/api/open", { screen: "home" });
});

await step("uma rede sem internet é dita na Home, com o que fazer, e a volta também", async () => {
  await sim("/api/wifi", { on: true, internet: false });
  await until("saber que não há internet", state, (s) => s.cloud.noInternet, 45000);
  await Bun.sleep(300);
  await shot("no-internet-home");
  await sim("/api/tap", running);
  await until("o motivo", state, (s) => s.cloud.view === "no-internet", 3000);
  await shot("no-internet");
  await sim("/api/tap", SPOT.left);
  await Bun.sleep(300);
  await shot("no-internet-trying");
  await sim("/api/wifi", { on: true });
  await until("a volta", state, (s) => s.cloud.state === "paired" && !s.cloud.noInternet && s.cloud.view === "home", 20000);
  await shot("internet-back");
});

// The recorder (docs/recorder.md): a conversation becomes minutes, with and without internet, and over a restart.
const kept = async () => (await api("/api/recordings")).body.recordings as { id: string; title: string; state: string; audio: string; seconds: number }[];
const minutes = (title: string) => (brain.json = [{ has: "the minutes of a recorded conversation", answer: {
  title, summary: "A equipe falou da loja nova.", decisions: ["Lançar a loja nova na sexta, só com Pix."],
  tasks: [{ who: "Bia", what: "revisar os preços" }, { what: "avisar a equipe" }] } }]);
const recorded = (seconds: number) => until(`${seconds} s gravados`, state, (s) => s.cloud.rec.state === "live" && s.cloud.rec.seconds >= seconds, 10000);
const record = async () => {
  await sim("/api/open", { screen: "recorder" });
  await Bun.sleep(100);
  await sim("/api/tap", SPOT.ok);
  await until("gravar", state, (s) => s.cloud.rec.state === "live", 5000);
  await say(tone(4, 24000));
};
const stopRecording = async () => {
  await sim("/api/tap", SPOT.left);
  await until("a pergunta", state, (s) => s.cloud.view === "recorder-stop", 3000);
  await shot("rec-stop");
  await sim("/api/tap", SPOT.right);
  // The stand-ins write the minutes in an instant: their notice may cover the recorder before this looks.
  await until("o fim", state, (s) => s.cloud.rec.state === "idle" && ["recorder", "message"].includes(s.cloud.view), 5000);
};

await step("gravar uma conversa: a ata chega num aviso, é lida, e o áudio fica se a pessoa quiser", async () => {
  voices.heard = "Vamos lançar a loja nova na sexta.", minutes("Reunião de vendas");
  const played = (await state()).played;
  await record();
  await recorded(2);
  await shot("rec-live");
  await sim("/api/tap", SPOT.right);
  const { rec } = (await until("a pausa", state, (s) => s.cloud.rec.state === "paused", 3000)).cloud;
  await shot("rec-paused");
  await Bun.sleep(1200);
  expect((await state()).cloud.rec.seconds === rec.seconds, "contou o tempo parado");
  await sim("/api/tap", SPOT.right);
  await recorded(rec.seconds + 1);
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(100);
  await shot("rec-home");
  expect(((await state()).played.click ?? 0) === (played.click ?? 0) + 1, "um clique entrou na gravação");  // only the one that began it
  await sim("/api/tap", running);
  await stopRecording();
  await shot("rec-writing");
  // The person is still in the recorder: the notice is a band over it, and a tap on it opens it.
  await until("o aviso da ata", state, (s) => s.cloud.messages === 1, 15000);
  await Bun.sleep(700);
  expect((await state()).cloud.view === "recorder", "o aviso cobriu o gravador");
  await shot("rec-band");
  await sim("/api/tap", SPOT.band);
  await until("o aviso aberto", state, (s) => s.cloud.view === "message", 3000);
  await Bun.sleep(100);
  await shot("rec-notice");
  await sim("/api/tap", SPOT.right);
  await until("a ata", state, (s) => s.cloud.view === "recorder", 3000);
  await Bun.sleep(100);
  await shot("rec-minutes");
  await sim("/api/tap", SPOT.ok);
  const s = await until("a leitura", state, (s) => s.cloud.talk.state === "done", 20000);
  expect(s.cloud.talk.heard === "Reunião de vendas" && /loja nova/.test(s.cloud.talk.reply) && s.cloud.talk.voice, JSON.stringify(s.cloud.talk));
  const back = { x0: SPOT.middle.x * 0.5, y0: SPOT.middle.y, x1: SPOT.middle.x * 1.6, y1: SPOT.middle.y };
  await sim("/api/swipe", back);
  await until("de volta à ata", state, (s) => s.cloud.view === "recorder", 3000);
  await Bun.sleep(400);
  await sim("/api/swipe", back);
  await Bun.sleep(400);
  await shot("rec-keep");
  await sim("/api/tap", SPOT.right);
  const [one] = await until("o áudio guardado", kept, (l) => l[0]?.audio === "kept", 40000);
  expect(one!.state === "ready" && one!.seconds >= rec.seconds + 1, JSON.stringify(one));
  await sim("/api/open", { screen: "recorder" });
  await Bun.sleep(200);
  await shot("rec-start");
});

await step("sem internet a gravação espera na flash, até desligado no meio, e a ata sai quando ela volta", async () => {
  await sim("/api/wifi", { on: false });
  await until("offline", state, (s) => s.cloud.state === "offline", 5000);
  const room = (await until("espaço", state, (s) => s.cloud.rec.room > 0, 5000)).cloud.rec.room;
  await record();
  await recorded(2);
  await shot("rec-offline");
  await stopRecording();
  await Bun.sleep(300);
  await shot("rec-waiting");
  await record();
  await recorded(2);
  await sim("/api/power-off", {});
  await until("desligar", state, (s) => !s.powered, 10000);
  await sim("/api/button", { name: "BOOT" });
  const s = await until("dizer que parou", state, (s) => s.ready && s.cloud.view === "recorder" && s.cloud.rec.why, 10000);
  await Bun.sleep(100);
  await shot("rec-restarted");
  expect(s.cloud.rec.pending && s.cloud.rec.away && s.cloud.rec.room <= room, JSON.stringify(s.cloud.rec));
  expect((await kept()).length === 1, "chegou sem internet");
  minutes("Sem internet");
  await sim("/api/wifi", { on: true });
  const all = await until("as duas atas", kept, (l) => l.length === 3 && l.every((r) => r.state === "ready"), 30000);
  expect(all.slice(0, 2).every((r) => r.seconds >= 2 && r.title === "Sem internet"), JSON.stringify(all));
  await until("tudo entregue", state, (s) => !s.cloud.rec.pending, 10000);
  await until("os avisos", state, (s) => s.cloud.messages === 2, 10000);
  await sim("/api/open", { screen: "home" });
  for (let i = 0; i < 2; i++) {
    await until("um aviso", state, (s) => s.cloud.view === "message", 5000);
    await Bun.sleep(100);
    await Bun.sleep(600);  // a notice hears nothing for its first half second
    await sim("/api/tap", SPOT.left);
    await Bun.sleep(300);
  }
  await until("nenhum aviso", state, (s) => s.cloud.messages === 0, 5000);
  brain.json = [];
});

await step("uma versão nova aparece no gadget e no painel", async () => {
  setRelease("0.2.0", { [board]: { file: `pockon-${board}-0.2.0.bin`, bytes: image("PKSIM-IMAGE 0.2.0") } });
  await until("o aviso no gadget", state, (s) => s.cloud.update.state === "available" && s.cloud.update.version === "0.2.0");
  await until("o aviso no painel", card, (d) => d.update?.version === "0.2.0");
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(100);
  await shot("home-update");
  await sim("/api/open", { screen: "update" });
  await Bun.sleep(100);
  await shot("update-available");
});

await step("o painel manda atualizar: o gadget baixa, confere e reinicia na versão nova", async () => {
  await sim("/api/button", { name: "BOOT" });
  const r = await api(`/api/devices/${(await card()).id}/update`, { method: "POST" });
  expect(r.status === 200, `pedido ${r.status}`);
  await until("a 0.2.0 rodando", state, (s) => s.version === "0.2.0" && s.ready, 30000);
  await until("o painel", card, (d) => d.version === "0.2.0" && d.updating?.state === "done", 10000);
  expect((await card()).update === null, "ainda oferece atualização");
});

await step("um arquivo que não confere é recusado na tela do gadget, e nada muda", async () => {
  setRelease("0.3.0", {
    [board]: { file: `pockon-${board}-0.3.0.bin`, bytes: image("PKSIM-IMAGE 0.3.0"), served: image("PKSIM-IMAGE outro") },
  });
  await until("o aviso", state, (s) => s.cloud.update.version === "0.3.0", 10000);
  await sim("/api/open", { screen: "update" });
  await sim("/api/tap", SPOT.right);  // Tentar (the right button, design system screen 15)
  const s = await until("a falha", state, (s) => s.cloud.update.state === "failed", 20000);
  expect(s.cloud.update.why.includes("não confere"), s.cloud.update.why);
  expect(s.version === "0.2.0", `versão ${s.version}`);
  await Bun.sleep(100);
  await shot("update-failed");
  await until("o painel", card, (d) => d.updating?.state === "failed", 10000);
});

await step("uma versão que não liga volta sozinha para a anterior, e os dois lados dizem", async () => {
  setRelease("0.4.0", { [board]: { file: `pockon-${board}-0.4.0.bin`, bytes: image("PKSIM-BROKEN 0.4.0") } });
  await until("o aviso", state, (s) => s.cloud.update.version === "0.4.0", 10000);
  await api(`/api/devices/${(await card()).id}/update`, { method: "POST" });
  const s = await until("a volta", state, (s) => s.cloud.update.rolledBack === "0.4.0" && s.ready, 30000);
  expect(s.version === "0.2.0", `versão ${s.version}`);
  await sim("/api/open", { screen: "update" });
  await Bun.sleep(100);
  await shot("update-rolled-back");
  await until("o painel", card, (d) => d.updating?.state === "failed" && /não ligou/.test(d.updating.why), 10000);
  setRelease(null);
});

// Notices and approvals (docs/api.md).
await step("um aviso pela API abre na tela com som, e o OK avisa o serviço", async () => {
  await sim("/api/button", { name: "BOOT" });
  const made = await api("/api/keys", { body: { name: "Claude Code" } });
  expect(made.status === 201, `chave ${made.status}`);
  apiKey = made.body.key;
  await sim("/api/open", { screen: "home" });  // over a screen in use it would be a band
  const before = (await state()).played.notice ?? 0;
  const t = Date.now();
  const r = await v1("/notify", { title: "Testes terminaram", text: "142 passaram, nenhum falhou, em 2 min 10 s." });
  expect(r.status === 201, `aviso ${r.status} ${JSON.stringify(r.body)}`);
  await until("o aviso na tela", state, (s) => s.cloud.view === "message" && (s.played.notice ?? 0) > before, 5000);
  expect(Date.now() - t < 2000, `levou ${Date.now() - t} ms`);
  await Bun.sleep(100);
  await shot("notice");
  await Bun.sleep(600);  // a notice hears nothing for its first half second
  await sim("/api/tap", SPOT.ok);  // OK
  await until("sair da tela", state, (s) => s.cloud.view !== "message" && s.cloud.messages === 0, 5000);
});

await step("uma aprovação pela API espera o toque e devolve a escolha", async () => {
  const asking = v1("/ask", { title: "Rodar npm publish?", text: "Publica a versão 1.4.0 do pacote no registro." });
  await until("a aprovação na tela", state, (s) => s.cloud.view === "message" && (s.played.ask ?? 0) > 0, 5000);
  await Bun.sleep(100);
  await shot("approval");
  const t = Date.now();
  await Bun.sleep(600);  // a notice hears nothing for its first half second
  await sim("/api/tap", SPOT.right);  // Aprovar
  const r = await asking;
  expect(r.body.status === "answered" && r.body.choice === "Aprovar", JSON.stringify(r.body));
  expect(Date.now() - t < 3000, `a resposta levou ${Date.now() - t} ms`);
});

// As the service keeps them (docs/computer.md); that it makes them is tested with the computer (service/server/test/computer.test.ts).
await step("um comando do agente mostra o comando, o que ele faz e, com um toque, tudo", async () => {
  const db = new SQL({ url: base.toString() });
  const cards = [
    { title: "Rodar um comando?", text: "Só na pasta, sem internet.\npython relatorio.py --mes dezembro --saida Vendas.xlsx", options: ["Negar", "Permitir"], look: { how: "command", code: "python relatorio.py --mes dezembro --saida Vendas.xlsx", note: "Só na pasta, sem internet" } },
    { title: "Apagar 214 arquivos?", text: "rm -rf Relatórios\nPerigoso. Ficam 30 dias na lixeira.", options: ["Negar", "Apagar"], look: { how: "danger", code: "rm -rf Relatórios", note: "Comando perigoso\nFicam 30 dias na lixeira." } },
    { title: "Não deixei rodar", text: "Mexe fora da pasta dele. rm -rf /", options: ["Parar tudo", "Continuar"], look: { how: "blocked", code: "rm -rf /", note: "Mexe fora da pasta dele." } },
  ];
  for (const [i, c] of cards.entries())
    await db`insert into message (id, group_id, user_id, device_id, kind, source, title, body, options, look, state, expires_at, created_at)
      select ${`look-${i}`}, ${`look-${i}`}, owner_id, id, 'ask', 'Pockon', ${c.title}, ${c.text}, ${db.array(c.options, "TEXT")}, ${c.look}, 'open', now() + interval '5 minutes', now() - interval '1 minute' + ${i} * interval '1 second' from device where owner_id is not null limit 1`;
  const last = await v1("/ask", { title: "Liberar?", wait: false });  // wakes the gadget
  const answer = async (i: number) => (await db`select answer from message where id = ${`look-${i}`}`)[0].answer;
  await until("os cartões", state, (s) => s.cloud.view === "message" && s.cloud.messages === 4, 8000);
  for (const [i, name] of ["command", "danger", "blocked"].entries()) {
    await Bun.sleep(700);  // it hears nothing for its first half second
    await shot(`card-${name}`);
    if (!i) await sim("/api/tap", spot([120, 86], [233, 138])), await Bun.sleep(150), await shot("card-whole");
    await sim("/api/tap", i === 1 ? SPOT.left : SPOT.right);
    await until(`a resposta ${name}`, () => answer(i), (x) => x === (i === 1 ? 0 : 1), 5000);
  }
  await Bun.sleep(700);
  await sim("/api/tap", SPOT.left);
  await until("o último", () => v1(`/ask/${last.body.id}`), (x) => x.body.status === "answered", 5000);
  await db.close();
});

// The card the service makes when the agent ends with a file (service/server/test/computer.test.ts tests that it makes it).
await step("um arquivo pronto vai para um serviço ligado, ou mostra o endereço no painel", async () => {
  const db = new SQL({ url: base.toString() });
  const put = (id: string, options: string[]) => db`insert into message (id, group_id, user_id, device_id, kind, source, title, body, options, look, state, expires_at, created_at)
    select ${id}, ${id}, owner_id, id, 'ask', 'Pockon', 'Vendas de dezembro', 'Pronto.', ${db.array(options, "TEXT")}, ${{ how: "file", code: "pockon.exemplo.com/a/k7m2p9qxw4", note: "Planilha · 24 KB", sheet: true }}, 'open', now() + interval '1 day', now() from device where owner_id is not null limit 1`;
  // A notice wakes the gadget, and goes first: a file may wait for a day, and takes nobody's place.
  const wake = async () => {
    await v1("/notify", { title: "Acorda" });
    await until("os dois", state, (s) => s.cloud.view === "message" && s.cloud.messages === 2, 8000);
    await Bun.sleep(700), await sim("/api/tap", spot([120, 197], [233, 345]));
  };
  const answer = async (id: string) => (await db`select answer from message where id = ${id}`)[0].answer;
  await put("file-1", ["Depois", "Google Drive", "Gmail", "No painel"]), await wake();
  await until("o cartão", state, (s) => s.cloud.view === "message" && s.cloud.messages === 1, 8000);
  await Bun.sleep(700), await shot("file-ready");
  await sim("/api/tap", SPOT.right), await Bun.sleep(200), await shot("file-where");
  expect((await answer("file-1")) === null, "abrir a lista já respondeu");
  await sim("/api/tap", spot([120, 134], [233, 225]));
  await until("Gmail", () => answer("file-1"), (x) => x === 2, 5000);
  await put("file-2", ["Depois", "No painel"]), await wake();
  await until("o segundo", state, (s) => s.cloud.view === "message" && s.cloud.messages === 1, 8000);
  await Bun.sleep(700), await sim("/api/tap", SPOT.right), await Bun.sleep(200), await shot("file-link");
  await sim("/api/tap", spot([120, 197], [233, 345]));
  await until("No painel", () => answer("file-2"), (x) => x === 1, 5000);
  await db`update message set state = 'closed' where state = 'open'`;
  await db.close();
  await sim("/api/open", { screen: "home" });
});

await step("um agente pergunta com uma lista, e a resposta vai com um toque, com várias marcas ou falada", async () => {
  const row1 = spot([120, 120], [233, 194]), bar = spot([176, 208], [306, 346]);
  // `asked` inside an object: a promise returned by an async function would be waited for.
  const put = async (body: object, name: string) => {
    const r: { asked?: ReturnType<typeof v1> } = {};
    r.asked = v1("/question", { from: "Claude Code", ...body });
    await until(name, state, (s) => s.cloud.view === "message" && s.cloud.messages === 1, 8000);
    await Bun.sleep(700), await shot(name);
    return r as { asked: ReturnType<typeof v1> };
  };
  const list = await put({ question: "Qual banco de dados?", options: [{ label: "Postgres", note: "O que o servidor já usa" }, { label: "SQLite" }, { label: "MySQL" }, { label: "O que já existe" }, { label: "Decida você" }] }, "question-list");
  await sim("/api/tap", row1);
  const one = (await list.asked).body;
  expect(one.status === "answered" && one.choices[0] === "Postgres" && one.picks.length === 1 && one.said === null, JSON.stringify(one));

  const many = await put({ question: "O que testar?", many: true, part: "2 de 3", options: [{ label: "Login" }, { label: "Carrinho" }] }, "question-many");
  await sim("/api/tap", row1), await Bun.sleep(200), await sim("/api/tap", bar);
  const two = (await many.asked).body;
  expect(two.status === "answered" && two.choices.join() === "Login", JSON.stringify(two));

  const own = await put({ question: "Posso apagar o arquivo antigo?", options: [{ label: "Sim" }, { label: "Não" }] }, "question-own");
  await say(), await sim("/api/hold", { ...row1, ms: 1600 });
  await Bun.sleep(1500), await shot("question-said");
  expect((await state()).cloud.messages === 1, "foi antes de a pessoa ver");
  await sim("/api/tap", SPOT.right);
  const three = (await own.asked).body;
  expect(three.status === "answered" && three.said === voices.heard && !three.picks.length, JSON.stringify(three));
  await sim("/api/open", { screen: "home" });
});

await step("com a tela apagada, uma aprovação acende e a tela fica acesa até a resposta", async () => {
  await sim("/api/battery", { percent: 76, charging: false });
  await sim("/api/advance", { ms: 31_000 });
  await until("a tela apagada", state, (s) => s.screen === "off", 5000);
  const r = await v1("/ask", { title: "Liberar?", wait: false });
  await until("acender", state, (s) => s.screen === "on" && s.cloud.view === "message", 5000);
  await sim("/api/advance", { ms: 60_000 });
  await Bun.sleep(300);
  expect((await state()).screen === "on", "a tela apagou com a aprovação aberta");
  await Bun.sleep(600);  // a notice hears nothing for its first half second
  await sim("/api/tap", SPOT.left);  // Negar
  await until("a resposta", () => v1(`/ask/${r.body.id}`), (x) => x.body.status === "answered" && x.body.index === 0, 5000);
});

// Saving power (docs/power.md): the defaults are 30 s of screen, battery saving on, never turning off by itself.
const screenshot = async () => new Uint8Array(await (await fetch(`${gadget}/api/screen.png`)).arrayBuffer());
const darkAndDozing = async () => {
  await sim("/api/advance", { ms: 31_000 });
  return until("a tela apagada", state, (s) => s.screen === "off", 5000);
};

await step("sem uso a tela escurece e apaga; na bateria o chip cochila e o rádio fica alcançável", async () => {
  await sim("/api/battery", { percent: 76, charging: false });
  await sim("/api/button", { name: "BOOT" });
  await until("acesa", state, (s) => s.screen === "on" && s.radio === "save" && !s.doze, 5000);
  await sim("/api/advance", { ms: 23_000 });
  const dim = await until("escurecer", state, (s) => s.screen === "dim", 5000);
  expect(dim.brightness < 25, `brilho ao escurecer ${dim.brightness}`);
  await sim("/api/advance", { ms: 8_000 });
  const off = await until("apagar", state, (s) => s.screen === "off", 5000);
  expect(off.doze && off.radio === "deep" && off.brightness === 0, JSON.stringify(off));
});

await step("com a tela apagada, o primeiro toque só acende", async () => {
  await sim("/api/open", { screen: "settings" });
  await until("acesa", state, (s) => s.screen === "on", 5000);
  await Bun.sleep(100);
  const before = await screenshot();
  await darkAndDozing();
  await sim("/api/tap", SPOT.secondRow);  // on the Idioma row
  await until("acesa", state, (s) => s.screen === "on" && !s.doze, 5000);
  await Bun.sleep(100);
  expect((await state()).cloud.view === "lock", "o toque que acendeu também abriu uma tela");
  await shot("lock");
  await sim("/api/swipe", { x0: SPOT.middle.x, y0: SPOT.middle.y * 1.5, x1: SPOT.middle.x, y1: SPOT.middle.y * 0.5 });
  await Bun.sleep(400);
  expect(Buffer.from(await screenshot()).equals(Buffer.from(before)), "desbloquear não voltou para onde estava");
});

await step("com a tela apagada e o chip cochilando, encontrar chega na hora e acende a tela", async () => {
  await darkAndDozing();
  const t = Date.now();
  const id = (await card()).id;
  await api(`/api/devices/${id}/find`, { method: "POST" });
  const s = await until("acender e tocar", state, (s) => s.screen === "on" && !!s.cloud.find, 5000);
  expect(Date.now() - t < 2000, `levou ${Date.now() - t} ms`);
  expect(s.radio === "awake" && !s.doze, `rádio ${s.radio}, cochilo ${s.doze}`);
  await shot("find-from-dark");
  await api(`/api/devices/${id}/find`, { method: "DELETE" });
  await until("parar", state, (s) => !s.cloud.find, 5000);
});

await step("no cabo a tela apaga, mas o chip não cochila", async () => {
  await sim("/api/battery", { percent: 76, charging: true });
  const s = await darkAndDozing();
  expect(!s.doze && s.radio === "save", JSON.stringify(s));
});

await step("Desligamento: só na bateria, depois do tempo escolhido sem uso", async () => {
  await sim("/api/button", { name: "BOOT" });
  await sim("/api/open", { screen: "auto-off" });
  for (let i = 0; i < 4; i++) await sim("/api/tap", SPOT.minus);  // Nunca, 1 h, 30, 15, 5 min
  await Bun.sleep(100);
  await shot("auto-off");
  await sim("/api/advance", { ms: 301_000 });
  await Bun.sleep(300);
  expect((await state()).powered, "desligou no cabo");
  await sim("/api/battery", { percent: 76, charging: false });
  await sim("/api/advance", { ms: 301_000 });
  await until("desligar", state, (s) => !s.powered, 10000);
  await sim("/api/button", { name: "BOOT" });  // any button turns the simulator on (muma has no PWR to read)
  await until("ligar de novo", state, (s) => s.ready, 10000);
  await sim("/api/open", { screen: "auto-off" });
  for (let i = 0; i < 4; i++) await sim("/api/tap", SPOT.plus);  // back to Nunca
  await sim("/api/battery", { percent: 76, charging: true });
});

if (board === "waveshare-154")
  await step("sem tocar na tela: PLUS passa, BOOT abre, PWR volta; segurar abre Ajustes e o Assistente", async () => {
    const on = async (name: string) => { const s = await state(); expect(s.cloud.view === name, `tela ${s.cloud.view}, não ${name}`); };
    await sim("/api/open", { screen: "home" });
    await sim("/api/button", { name: "BOOT" });
    await on("apps");
    await sim("/api/button", { name: "PLUS" });
    await sim("/api/button", { name: "BOOT" });
    await on("recorder");
    await sim("/api/button", { name: "PLUS", ms: 800 });
    await on("settings");
    await sim("/api/button", { name: "BOOT", ms: 800 });
    await on("assistant");
    await shot("keys");
    await sim("/api/button", { name: "PWR" });
    await on("home");
  });

await step("endereço do painel: outro serviço nunca recebe o token deste, e voltar a um painel salvo não pede código", async () => {
  const token = (await Bun.file(join(stateDir, "kv", "dev_token")).text()).trim();
  expect(token.length > 10, "sem token antes da troca");
  for (const url of ["http://painel.exemplo.com", "https://painel.exemplo.com/caminho", "painel", "https://a b.com", "http://10.evil.com", "https://x.com:porta"]) {
    const refused = await sim("/api/server", { url }).then(() => false, () => true);
    expect(refused, `aceitou ${url}`);
  }
  expect((await state()).cloud.state === "paired", "um endereço recusado mudou o vínculo");
  const heard: { path: string; auth: string }[] = [];
  const other = Bun.serve({ port: 0, async fetch(req) {
    heard.push({ path: new URL(req.url).pathname, auth: (req.headers.get("authorization") ?? "") + (await req.text()) });
    return new Response("{}", { status: 500 });
  } });
  await sim("/api/server", { url: `127.0.0.1:${other.port}/` });
  // The screen says so at once, and the request that waits at the service it leaves is not waited for.
  const going = (await state()).cloud;
  expect(going.state !== "paired" && going.host.startsWith(`127.0.0.1:${other.port}`), `logo depois da troca: ${going.state} em ${going.host}`);
  await until("o outro serviço ser chamado", async () => heard.length, (n) => n > 0, 5000);
  await until("a falha na tela", state, (s) => s.cloud.state === "failed", 5000);
  await sim("/api/open", { screen: "cloud" });
  await Bun.sleep(100);
  await shot("cloud-other");
  other.stop(true);
  expect(heard[0]!.path === "/api/device/register" && heard.every((h) => !h.auth.includes(token)), "o token foi para o outro serviço");
  // Empty: no dashboard at all, for the firmware has none of its own.
  await sim("/api/server", { url: "" });
  await until("ficar sem painel", state, (s) => s.cloud.state === "none" && !s.cloud.host, 5000);
  expect(!existsSync(join(stateDir, "kv", "dev_token")) && !existsSync(join(stateDir, "kv", "server")), "guardou algo do painel anterior");
  // Kept with its own token: back in the same account, with no code. Its card is the same one.
  const before = (await card()).id;
  await sim("/api/open", { screen: "dashboards" });
  await Bun.sleep(100);
  await shot("dashboards");
  const panels = () => { const f = join(stateDir, "kv", "panels"); return existsSync(f) ? readFileSync(f, "utf8") : ""; };
  expect(panels() === `${service}\t${token}\n`, "o painel salvo não é o de antes, ou o outro serviço entrou na lista");
  await sim("/api/server", { url: service });
  await until("voltar ao painel salvo", state, (s) => s.cloud.state === "paired" && !s.cloud.code, 5000);
  expect((await card()).id === before && readFileSync(join(stateDir, "kv", "dev_token"), "utf8").trim() === token, "voltou como outro gadget");
  // Taken out of the account, it leaves the list, and the code is asked for again.
  await api(`/api/devices/${before}`, { method: "DELETE" });
  await sim("/api/open", { screen: "cloud" });
  const s = await until("um código novo", state, (s) => /^\d{6}$/.test(s.cloud.code), 15000);
  expect(s.cloud.state === "unpaired", `estado ${s.cloud.state}`);
  expect(!panels(), "o painel de onde ele saiu continua salvo");
  // Linked again, for the steps below.
  const paired = await api("/api/devices/pair", { body: { code: s.cloud.code, name: "Mochila" } });
  expect(paired.status === 200, `pareamento ${paired.status}`);
  await until("o gadget saber", state, (s) => s.cloud.state === "paired");
  await until("guardar o painel de novo", async () => panels(), (p) => p.startsWith(`${service}\t`), 5000);
});

await step("removido da conta, o gadget fica sem dono na hora", async () => {
  await sim("/api/button", { name: "BOOT" });
  await api(`/api/devices/${(await card()).id}`, { method: "DELETE" });
  await until("sem dono", state, (s) => s.cloud.state === "unpaired", 5000);
});

await step("o estado sobrevive a reiniciar (o token fica guardado)", async () => {
  const files = await Array.fromAsync(new Bun.Glob("*").scan(join(stateDir, "kv")));
  expect(files.includes("dev_token"), `arquivos ${files}`);
});

// ---------------------------------------------------------------- plugins (docs/plugins.md)

const view = async () => (await state()).cloud.view;
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

part = "plugins";
await step("um plugin instalado vira um app: abre, responde ao botão e volta", async () => {
  await sim("/api/open", { screen: "dice" });
  await Bun.sleep(100);
  await shot("plugin-dice");
  const before = await screenshot();
  await sim("/api/tap", SPOT.ok);
  await Bun.sleep(100);
  expect(!same(before, await screenshot()), "o dado não se mexeu");
  expect((await view()) === "plugin-app", `tela ${await view()}`);
});

for (const [name, spot] of [["trava", SPOT.left], ["quebra", SPOT.right]] as const)
  await step(`um plugin que ${name} reinicia o gadget, fica desligado e a tela diz por quê`, async () => {
    await sim("/api/open", { screen: "trouble" });
    await Bun.sleep(100);
    if (name === "trava") await shot("plugin-trouble");
    await sim("/api/tap", spot).catch(() => {});
    await until("a tela do plugin, depois de reiniciar", view, (v) => v === "plugin", 25000);
    await Bun.sleep(400);
    await shot(`plugin-${name}`);
    const refused = await sim("/api/open", { screen: "trouble" }).then(() => false, () => true);
    expect(refused, "o plugin desligado ainda abre");
    await sim("/api/open", { screen: "dice" });  // the other one goes on
    // On again, by the person.
    await sim("/api/open", { screen: "plugins" });
    await Bun.sleep(400);
    await sim("/api/tap", SPOT.secondRow);
    await until("a tela dele", view, (v) => v === "plugin", 3000);
    await Bun.sleep(400);
    await sim("/api/tap", SPOT.failedSwitch);
    await Bun.sleep(100);
    await sim("/api/open", { screen: "trouble" });
  });

await step("remover pede a confirmação e leva o plugin embora", async () => {
  await sim("/api/open", { screen: "plugins" });
  await Bun.sleep(400);
  await sim("/api/tap", SPOT.secondRow);
  await Bun.sleep(400);
  await sim("/api/tap", SPOT.underSwitch);  // Permissions, then Remove
  await until("as permissões", view, (v) => v === "plugin-permissions", 3000);
  await sim("/api/open", { screen: "plugins" });
  await Bun.sleep(400);
  await sim("/api/tap", SPOT.secondRow);
  await Bun.sleep(400);
  for (let i = 0; i < 3; i++) await sim("/api/swipe", { x0: SPOT.middle.x, y0: SPOT.middle.y * 1.4, x1: SPOT.middle.x, y1: SPOT.middle.y * 0.6 });
  await Bun.sleep(400);
  await sim("/api/tap", SPOT.lastRow);
  await until("a pergunta", view, (v) => v === "plugin-remove", 3000);
  await Bun.sleep(400);
  await shot("plugin-remove");
  await sim("/api/tap", SPOT.right);
  await until("a lista", view, (v) => v === "plugins", 3000);
  await Bun.sleep(400);
  await shot("plugins");
  const list = Bun.spawnSync(["python3", resolve(here, "../tools/plugin.py"), "list", "-s", stateDir]).stdout.toString();
  expect(list.startsWith("dice ") && !list.includes("trouble"), `ficou ${list}`);
});

// ---------------------------------------------------------------- plugins from the dashboard

const plugins = async () => (await api("/api/plugins")).body;
const onGadget = async () => (await plugins()).gadgets[0];
// A package for the simulator, signed by nobody: only the project has its key.
const levelFile = (version: string) => {
  const dir = mkdtempSync(join(tmpdir(), "pockon-level-"));
  const run = (...cmd: string[]) => {
    const r = Bun.spawnSync(cmd);
    if (r.exitCode) throw new Error(`${cmd[0]}: ${r.stdout}${r.stderr}`);
  };
  run("cp", "-r", `${resolve(here, "../plugins/level")}/.`, dir);
  const manifest = join(dir, "manifest.json");
  run("sed", "-i", `s/"version": "[^"]*"/"version": "${version}"/`, manifest);
  run("python3", resolve(here, "../tools/plugin.py"), "build", dir, "--chip", "host", "-o", join(dir, "level.pockon"));
  const file = Bun.file(join(dir, "level.pockon")).arrayBuffer();
  return file.finally(() => rmSync(dir, { recursive: true, force: true }));
};
const upload = async (file: ArrayBuffer) =>
  (await (await fetch(`${service}/api/plugins`, { method: "POST", headers: { origin: service, cookie }, body: file })).json()).added as string;

await step("o painel sabe quais plugins o gadget tem", async () => {
  if ((await state()).cloud.state !== "paired") {  // a step before took it out of the account
    await sim("/api/open", { screen: "cloud" });
    const { code } = (await until("o código", state, (s) => /^\d{6}$/.test(s.cloud.code))).cloud;
    expect((await api("/api/devices/pair", { body: { code } })).status === 200, "não ligou de novo");
  }
  const g = await until("a lista", onGadget, (g) => g.plugins?.list.length === 1);
  expect(g.plugins.list[0].id === "dice" && g.plugins.list[0].state === "on" && g.plugins.free > 1e6, JSON.stringify(g));
});

await step("um plugin mandado pelo painel chega pela rede, e sem assinatura o gadget pergunta", async () => {
  await sim("/api/open", { screen: "home" });
  const id = await upload(await levelFile("1.0.0"));
  const asked = await api(`/api/plugins/${id}/install`, { body: { gadgets: [(await onGadget()).id] } });
  expect(asked.status === 200, `pedido ${asked.status} ${JSON.stringify(asked.body)}`);
  await until("a pergunta", view, (v) => v === "plugin-ask", 8000);
  await Bun.sleep(400);
  await shot("dashboard-plugin-ask");
  // Nothing over the buttons: a toast would be gone 3 seconds later.
  const seen = async () => Buffer.from(await (await fetch(`${gadget}/api/screen.png`)).arrayBuffer());
  const before = await seen();
  await Bun.sleep(3000);
  expect(before.equals(await seen()), "algo cobria a pergunta");
  await until("o painel saber", onGadget, (g) => g.jobs[0]?.state === "done" && g.plugins.list.some((p: { id: string; state: string }) => p.id === "level" && p.state === "asks"));
  await sim("/api/tap", SPOT.right);
  await until("o painel saber que foi permitido", onGadget, (g) => g.plugins.list.some((p: { id: string; state: string }) => p.id === "level" && p.state === "on"), 30000);
  await sim("/api/open", { screen: "level" });
  await Bun.sleep(400);
  await shot("dashboard-plugin-level");
  expect((await view()) === "plugin-app", `tela ${await view()}`);
});

// ---------------------------------------------------------------- a plugin and its platform (docs/connecting-a-platform.md)

const { HOST, permit, platform, signed } = await import("../service/server/test/fake-platform");
const fromPlatform = async (body: unknown) => {
  const e = signed(body);
  const r = await fetch(platform.events!.url, { method: "POST", headers: { ...e.headers, "content-type": "application/json" }, body: e.body });
  return { status: r.status, body: await r.json() };
};
const posts = () => platform.seen.filter((s) => s.method === "POST").map((s) => s.body.data);

await step("Conectar: sem a conexão o plugin diz o que fazer; permitido na plataforma, ele conversa com ela", async () => {
  await sim("/api/open", { screen: "home" });
  const built = join(stateDir, "talker.pockon");
  const r = Bun.spawnSync(["python3", resolve(here, "../tools/plugin.py"), "build", resolve(here, "../gadget/tests/talker"), "--chip", "host", "-o", built]);
  expect(!r.exitCode, `${r.stdout}${r.stderr}`);
  const id = await upload(await Bun.file(built).arrayBuffer());
  await api(`/api/plugins/${id}/install`, { body: { gadgets: [(await onGadget()).id] } });
  await until("a pergunta", view, (v) => v === "plugin-ask", 8000);
  await Bun.sleep(400);
  await sim("/api/tap", SPOT.right);
  await until("o painel saber", onGadget, (g) => g.plugins.list.some((p: { id: string; state: string }) => p.id === "talker" && p.state === "on"), 30000);
  await sim("/api/open", { screen: "talker" });
  await sim("/api/tap", SPOT.ok);
  await Bun.sleep(1500);
  await shot("platform-not-connected");
  await api("/api/plugins/settings/talker", { method: "PUT", body: { server: HOST } });
  const login = await api(`/api/plugins/${id}/connect`, { method: "POST" });
  expect(login.status === 200, JSON.stringify(login.body));
  const back = await fetch(permit(login.body.url), { headers: { cookie }, redirect: "manual" });
  expect(back.headers.get("location") === "/plugins/instalados?conectado=talker", `voltou para ${back.headers.get("location")}`);
  platform.answer = () => new Response("Olá do outro lado");
  await sim("/api/tap", SPOT.ok);
  await until("o pedido na plataforma", async () => posts(), (p) => p.includes("hello"), 10000);
  await Bun.sleep(500);
  await shot("platform-answer");
});

await step("o que a plataforma manda chega ao plugin aberto, em ordem e ligeiro", async () => {
  const t = Date.now(), before = posts().length;
  expect((await fromPlatform({ data: "Pedido 4812 pago" })).body.gadgets === 1, "nenhum gadget");
  await until("o plugin responder", async () => posts().length, (n) => n > before, 8000);
  expect(Date.now() - t < 2500, `levou ${Date.now() - t} ms`);
  await Bun.sleep(300);
  await shot("platform-message");
  // The biggest, with what JSON has to escape, whole.
  await fromPlatform({ data: '"'.repeat(4096) });
  await until("a maior inteira", async () => posts().at(-1)?.got, (n) => n === 4096, 8000);
  await fromPlatform({ data: "Voltou ao normal" });
  await until("a seguinte", async () => posts().at(-1)?.got, (n) => n === 16, 8000);
});

await step("com o plugin fechado, a mensagem acorda ele, que chama a pessoa", async () => {
  await sim("/api/open", { screen: "home" });
  await Bun.sleep(1500);
  await fromPlatform({ data: "Pedido 4813 pago" });
  await until("o aviso na tela", view, (v) => v === "message", 8000);
  await until("o som dele", async () => (await state()).played["call.wav"] ?? 0, (n) => n > 0, 3000);
  await shot("platform-notice");
  await Bun.sleep(600);  // a notice hears nothing for its first half second
  await sim("/api/tap", SPOT.left);
  const gone = await api("/api/plugins/connections/talker", { method: "DELETE" });
  expect(gone.status === 200 && (await fromPlatform({ data: "x" })).status === 410, "ainda recebe");
  await sim("/api/open", { screen: "home" });
});

await step("uma versão nova entra no lugar da outra sem perguntar de novo", async () => {
  await sim("/api/open", { screen: "home" });
  const id = await upload(await levelFile("1.0.1"));
  await api(`/api/plugins/${id}/install`, { body: { gadgets: [(await onGadget()).id] } });
  await until("a versão nova", onGadget, (g) => g.plugins.list.some((p: { id: string; version: string; state: string }) => p.id === "level" && p.version === "1.0.1" && p.state === "on"), 25000);
  await Bun.sleep(300);
  await shot("dashboard-plugin-installed");
  expect((await view()) !== "plugin-ask", "perguntou de novo");
});

await step("depois de três quedas na mesma instalação o gadget desiste e diz por quê; pedida de novo, ela entra", async () => {
  await sim("/api/open", { screen: "home" });
  const id = await upload(await levelFile("1.0.2"));
  const g = await onGadget();
  const version = async (v: string) => (await onGadget()).plugins.list.some((p: { id: string; version: string }) => p.id === "level" && p.version === v);
  const gone = gadgetHost.exited;
  gadgetHost.kill();
  await gone;
  await api(`/api/plugins/${id}/install`, { body: { gadgets: [g.id] } });
  // What three restarts in the middle leave, the version before out since the first one.
  const db = new SQL({ url: base.toString() });
  const [job] = await db`select id from plugin_job where device_id = ${g.id} and plugin_id = 'level'`;
  await db.close();
  writeFileSync(join(stateDir, "kv", "job_try"), `3 1 ${job.id}`);
  gadgetHost = start(stateDir, simPort);
  await until("o simulador", state, (s) => s.cloud.state === "paired", 30000);
  const failed = await until("o painel saber que desistiu", async () => (await onGadget()).jobs[0], (j) => j?.state === "failed", 20000);
  expect(/3/.test(failed.why) && failed.why.split(". ").length >= 3, `motivo: ${failed.why}`);
  expect(!(await version("1.0.2")), "instalou assim mesmo");
  await until("o aviso", view, (v) => v === "message", 8000);
  await shot("dashboard-plugin-gave-up");
  await until("a conta das quedas acabar", async () => existsSync(join(stateDir, "kv", "job_try")), (there) => !there, 5000);
  await Bun.sleep(600);
  await sim("/api/tap", SPOT.ok);
  await api(`/api/plugins/${id}/install`, { body: { gadgets: [g.id] } });
  await until("a versão nova", () => version("1.0.2"), Boolean, 25000);
});

await step("remover pelo painel tira o plugin do gadget, e a tela diz", async () => {
  const r = await api(`/api/plugins/on/${(await onGadget()).id}/level`, { method: "DELETE" });
  expect(r.status === 200, `pedido ${r.status}`);
  await until("sair da lista", onGadget, (g) => !g.plugins.list.some((p: { id: string }) => p.id === "level") && g.jobs[0]?.state === "done", 25000);
  await shot("dashboard-plugin-removed");
  expect(await sim("/api/open", { screen: "level" }).then(() => false, () => true), "ainda abre");
});

console.log(`\n${results.length - failures} de ${results.length} passos ok · prints em ${out}`);
cleanup();
process.exit(failures ? 1 : 0);
