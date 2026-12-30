// The Pockon simulator: runs the real core (sim/build/libpksim.so, from sim/build.sh) and plays the board's part.
//
//   bun sim/host.ts [--board waveshare-154] [--server http://127.0.0.1:3000] [--state DIR] [--port 3399] [--new] [--headless]
//
// - The network is real: the gadget registers with the Pockon service given and pairs like a board does.
// - The screen, touch and buttons are on a local page (http://127.0.0.1:<port>/): the mouse is the finger.
// - Sounds play on the page, made by the same core code as on the board.
// - What a board keeps in flash goes to files in the state folder, so pairing and settings survive a restart.
// - With --new and an empty state folder it is out of the box: no Wi-Fi saved, and the language still to be picked.
// - An HTTP API on the same port lets tests drive the gadget (sim/README.md).
//
// The board's screen size, shape and buttons come from boards/*/board.json, the files the firmware's boards share.
import { dlopen, FFIType } from "bun:ffi";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";

const here = import.meta.dir;

// A restart (after an update) is a new process, as on the board: this one only watches the gadget's process and
// starts it again when it asks (exit code 75).
const RESTART = 75;
if (!process.env.PKSIM_CHILD) {
  let child: Bun.Subprocess;
  const run = () => {
    child = Bun.spawn([process.execPath, ...process.argv.slice(1)], {
      env: { ...process.env, PKSIM_CHILD: "1" },
      stdio: ["inherit", "inherit", "inherit"],
      onExit(_p, code) {
        if (code === RESTART) run();
        else process.exit(code ?? 1);
      },
    });
  };
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (child.kill(sig), process.exit(0)));
  run();
  await new Promise(() => {});
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1]! : fallback;
}

// ---------------------------------------------------------------- the board

type Board = {
  id: string;
  title: string;
  screen: {
    width_px: number;
    height_px: number;
    round: boolean;
    px_per_mm: number;
    touch: unknown;
  };
  buttons: { name: string; gpio: number | null }[];
};

export function boards(): Board[] {
  const root = resolve(here, "../boards");
  const found: Board[] = [];
  for (const maker of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()))
    for (const model of readdirSync(join(root, maker.name), { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const file = join(root, maker.name, model.name, "board.json");
      if (existsSync(file)) found.push(JSON.parse(readFileSync(file, "utf8")));
    }
  return found;
}

// What each button does in the core, as on the bench: PWR goes back and, held, turns the gadget off. On a board that
// has PLUS, PLUS and BOOT move through the screens (pk_ui_key); on the others BOOT goes home.
// A button the board does not wire to the chip (the muma's PWR cuts the power in hardware) is not shown.
const ROLES: Record<string, { label: string; role: "home" | "back" | "boot" | "plus" }> = {
  PLUS: { label: "PLUS", role: "plus" },
  BOOT: { label: "BOOT", role: "home" },
  PWR: { label: "PWR", role: "back" },
};

const boardId = arg("board", "waveshare-154");
const board = boards().find((b) => b.id === boardId);
if (!board) {
  console.error(`Placa "${boardId}" não existe. Placas: ${boards().map((b) => b.id).join(", ")}`);
  process.exit(2);
}
// The core draws at the panel's own resolution, laid out for its density and shape.
const W = board.screen.width_px;
const H = board.screen.height_px;
const buttons = board.buttons.filter((b) => b.gpio !== null && ROLES[b.name]).map((b) => ({ name: b.name, ...ROLES[b.name]! }));
if (buttons.some((b) => b.role === "plus")) buttons.find((b) => b.name === "BOOT")!.role = "boot";
function press(b: (typeof buttons)[number], down: boolean) {
  if (b.role === "plus" || b.role === "boot") sim.pksim_key(b.role === "boot" ? 1 : 0, down ? 1 : 0);
  else if (down) sim.pksim_button(b.role === "home" ? 1 : 0);
}

const port = Number(arg("port", "3399"));
const server = arg("server", "http://127.0.0.1:3000").replace(/\/+$/, "");
const stateDir = resolve(arg("state", join(homedir(), ".pockon-sim", board.id)));
const headless = process.argv.includes("--headless");

// ---------------------------------------------------------------- the core

const libPath = join(here, "build/libpksim.so");
if (!existsSync(libPath)) {
  console.error("Compile antes: sim/build.sh");
  process.exit(2);
}
const { symbols: sim } = dlopen(libPath, {
  pksim_start: { args: [FFIType.cstring, FFIType.cstring, FFIType.cstring, FFIType.cstring, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  pksim_new: { args: [], returns: FFIType.void },
  pksim_restart_asked: { args: [], returns: FFIType.i32 },
  pksim_version: { args: [], returns: FFIType.cstring },
  pksim_frame: { args: [FFIType.ptr], returns: FFIType.i32 },
  pksim_touch: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.void },
  pksim_button: { args: [FFIType.i32], returns: FFIType.void },
  pksim_key: { args: [FFIType.i32, FFIType.i32], returns: FFIType.void },
  pksim_server: { args: [FFIType.cstring], returns: FFIType.cstring },
  pksim_power_off: { args: [], returns: FFIType.void },
  pksim_open: { args: [FFIType.cstring], returns: FFIType.i32 },
  pksim_wifi: { args: [FFIType.i32], returns: FFIType.void },
  pksim_battery: { args: [FFIType.i32, FFIType.i32], returns: FFIType.void },
  pksim_advance: { args: [FFIType.i32], returns: FFIType.void },
  pksim_brightness: { args: [], returns: FFIType.i32 },
  pksim_screen: { args: [], returns: FFIType.i32 },
  pksim_doze: { args: [], returns: FFIType.i32 },
  pksim_radio: { args: [], returns: FFIType.i32 },
  pksim_volume: { args: [], returns: FFIType.i32 },
  pksim_powered: { args: [], returns: FFIType.i32 },
  pksim_ready: { args: [], returns: FFIType.i32 },
  pksim_sound: { args: [], returns: FFIType.i32 },
  pksim_sound_loud: { args: [FFIType.i32], returns: FFIType.i32 },
  pksim_sound_file: { args: [FFIType.i32], returns: FFIType.cstring },
  pksim_sound_pcm: { args: [FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  pksim_mic_on: { args: [], returns: FFIType.i32 },
  pksim_mic: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.void },
  pksim_voice: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  pksim_cloud: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
});

const cstr = (s: string) => Buffer.from(`${s}\0`, "utf8");
mkdirSync(stateDir, { recursive: true });
const outOfTheBox = process.argv.includes("--new") && !existsSync(join(stateDir, "kv", "set.lang"));
if (outOfTheBox) sim.pksim_new();
if (sim.pksim_start(cstr(stateDir), cstr(server), cstr(board.title), cstr(board.id), W, H, Math.round(board.screen.px_per_mm * 100), board.screen.round ? 1 : 0) !== 0) {
  console.error("O núcleo não iniciou (sem memória?).");
  process.exit(1);
}

const frame = new Uint16Array(W * H);
const cloudBuf = Buffer.alloc(16384);
const RATE = 24000;
const pcm = new Int16Array(RATE * 2);
const SOUND_NAMES = ["click", "tick", "done", "alarm", "find", "notice", "ask"];
const played: Record<string, number> = {};
// Talking (docs/voice.md): 24 kHz both ways. The page's microphone or a test gives what the gadget hears; what it says
// plays on the page and is kept, the last answer only, for tests.
const TALK_RATE = 24000;
let toSay: Int16Array = new Int16Array(); // from POST /api/mic, given as fast as the core listens
let said: Uint8Array[] = [];
const saidMs = () => Math.round((said.reduce((n, b) => n + b.length, 0) / 2 / TALK_RATE) * 1000);
const voiceBuf = new Int16Array(TALK_RATE);
let micOn = false;

function cloud() {
  const n = sim.pksim_cloud(cloudBuf, cloudBuf.length);
  return JSON.parse(cloudBuf.subarray(0, n).toString("utf8"));
}

// ---------------------------------------------------------------- the page and the tests' API

type Client = { send(data: string | Uint8Array): void };
const clients = new Set<Client>();
const broadcast = (data: string | Uint8Array) => clients.forEach((c) => c.send(data));

function png(): Uint8Array {
  // RGB565 to an 8-bit RGB PNG.
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = frame[y * W + x]!;
      const o = y * (W * 3 + 1) + 1 + x * 3;
      raw[o] = ((c >> 11) * 255) / 31;
      raw[o + 1] = (((c >> 5) & 63) * 255) / 63;
      raw[o + 2] = ((c & 31) * 255) / 31;
    }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(Bun.hash.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let battery = 76;
let charging = false;
let wifi = !outOfTheBox;

// A tap as a finger does it: down for a few frames, then up.
async function tap(x: number, y: number) {
  sim.pksim_touch(1, x, y);
  await sleep(60);
  sim.pksim_touch(0, x, y);
  await sleep(40);
}

const page = readFileSync(join(here, "page.html"), "utf8");
const json = (data: unknown, status = 200) => Response.json(data, { status });

const http = Bun.serve<undefined>({
  port,
  hostname: "127.0.0.1",
  idleTimeout: 255,  // Bun's most: a test may spend more than the default 10 s with the service between two calls here
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/api/mic") {
      toSay = new Int16Array(await req.arrayBuffer()); // 16-bit mono, 24 kHz: heard from the next talk on
      return json(state());
    }
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    switch (`${req.method} ${url.pathname}`) {
      case "GET /":
        return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
      case "GET /ws":
        return srv.upgrade(req) ? undefined : new Response("WebSocket only", { status: 400 });
      case "GET /api/state":
        return json(state());
      case "GET /api/screen.png":
        return new Response(png(), { headers: { "content-type": "image/png", "cache-control": "no-store" } });
      case "GET /api/voice.pcm":
        return new Response(Buffer.concat(said));
      case "POST /api/hold": // a finger held at x, y, then moved to x1, y1 when given, for ms
        sim.pksim_touch(1, body.x, body.y);
        await sleep(Math.min(Number(body.ms) || 500, 70000));
        if (body.x1 !== undefined) sim.pksim_touch(1, body.x1, body.y1), await sleep(200);
        sim.pksim_touch(0, body.x, body.y);
        await sleep(40);
        return json(state());
      case "POST /api/tap":
        await tap(body.x, body.y);
        return json(state());
      case "POST /api/swipe": {
        // From (x0, y0) to (x1, y1) in 6 steps, as a finger moves.
        for (let i = 0; i <= 6; i++) {
          sim.pksim_touch(1, body.x0 + ((body.x1 - body.x0) * i) / 6, body.y0 + ((body.y1 - body.y0) * i) / 6);
          await sleep(20);
        }
        sim.pksim_touch(0, body.x1, body.y1);
        await sleep(40);
        return json(state());
      }
      case "POST /api/button": {
        const b = buttons.find((x) => x.name === body.name);
        if (!b) return json({ error: `Esta placa não tem o botão ${body.name}.` }, 400);
        press(b, true);
        await sleep(Math.min(Number(body.ms) || 40, 5000));
        press(b, false);
        await sleep(40);
        return json(state());
      }
      case "POST /api/server": {
        const why = String(sim.pksim_server(cstr(String(body.url ?? ""))));
        return why ? json({ error: why }, 400) : json(state());
      }
      case "POST /api/power-off":
        sim.pksim_power_off();
        return json(state());
      case "POST /api/open":
        if (!sim.pksim_ready()) return json({ error: "O gadget ainda está ligando ou está desligado." }, 409);
        if (!sim.pksim_open(cstr(String(body.screen)))) return json({ error: `Não há tela "${body.screen}".` }, 400);
        await sleep(40);
        return json(state());
      case "POST /api/wifi":
        wifi = !!body.on;
        sim.pksim_wifi(wifi ? (body.internet === false ? 2 : 1) : 0);
        return json(state());
      case "POST /api/battery":
        battery = Math.max(0, Math.min(100, Math.round(body.percent ?? battery)));
        charging = body.charging ?? charging;
        sim.pksim_battery(battery, charging ? 1 : 0);
        return json(state());
      case "POST /api/advance":
        sim.pksim_advance(Math.round(body.ms));
        await sleep(40);
        return json(state());
    }
    return json({ error: "Esse caminho não existe." }, 404);
  },
  websocket: {
    open(ws) {
      clients.add(ws);
      ws.send(JSON.stringify({ t: "hello", board: { id: board.id, title: board.title, w: W, h: H, round: board.screen.round, pxPerMm: board.screen.px_per_mm, touch: !!board.screen.touch }, buttons, server }));
      ws.send(JSON.stringify({ t: "state", ...state() }));
      ws.send(new Uint8Array(frame.buffer.slice(0)));
    },
    close(ws) {
      clients.delete(ws);
    },
    message(_ws, msg) {
      if (typeof msg !== "string") { // the page's microphone
        const b = new Int16Array(new Uint8Array(msg).buffer);
        if (b.length) sim.pksim_mic(b, b.length);
        return;
      }
      const m = JSON.parse(String(msg));
      if (m.t === "touch") sim.pksim_touch(m.down ? 1 : 0, Math.round(m.x), Math.round(m.y));
      else if (m.t === "button") {
        const b = buttons.find((x) => x.name === m.name);
        if (b) press(b, m.down !== false);
      } else if (m.t === "power-off") sim.pksim_power_off();
      else if (m.t === "wifi") (wifi = !!m.on), sim.pksim_wifi(wifi ? 1 : 0);
      else if (m.t === "battery") {
        battery = m.percent ?? battery;
        charging = m.charging ?? charging;
        sim.pksim_battery(battery, charging ? 1 : 0);
      }
    },
  },
});

function state() {
  return {
    board: board!.id,
    version: String(sim.pksim_version()),
    powered: !!sim.pksim_powered(),
    ready: !!sim.pksim_ready(),
    brightness: sim.pksim_brightness(),
    // docs/power.md: the screen ("on", "dim", "off"), whether the chip may doze, and the radio's saving.
    screen: ["on", "dim", "off"][sim.pksim_screen()],
    doze: !!sim.pksim_doze(),
    radio: ["awake", "save", "deep"][sim.pksim_radio()],
    volume: sim.pksim_volume(),
    wifi,
    battery,
    charging,
    cloud: cloud(),
    played,
    saidMs: saidMs(),
  };
}

// ---------------------------------------------------------------- the loop: 60 frames a second, like the panel

let lastState = "";
setInterval(() => {
  if (sim.pksim_restart_asked()) {
    http.stop(true);
    process.exit(RESTART);
  }
  if (sim.pksim_frame(frame)) broadcast(new Uint8Array(frame.buffer.slice(0)));
  for (let s = sim.pksim_sound(); s >= 0; s = sim.pksim_sound()) {
    const name = String(sim.pksim_sound_file(s)) || (SOUND_NAMES[s] ?? String(s));
    played[name] = (played[name] ?? 0) + 1;
    const n = sim.pksim_sound_pcm(s, pcm, pcm.length, RATE);
    const loud = !!sim.pksim_sound_loud(s);
    broadcast(JSON.stringify({ t: "sound", name, rate: RATE, volume: loud ? 100 : sim.pksim_volume(), pcm: Buffer.from(pcm.buffer, 0, n * 2).toString("base64") }));
  }
  const listening = !!sim.pksim_mic_on();
  if (listening !== micOn) {
    if ((micOn = listening)) said = [];
    else toSay = new Int16Array();
    broadcast(JSON.stringify({ t: "mic", on: micOn && !toSay.length, rate: TALK_RATE }));
  }
  if (micOn && toSay.length) {
    const part = toSay.slice(0, (TALK_RATE * 16) / 1000 + 8);
    sim.pksim_mic(part, part.length), (toSay = toSay.slice(part.length));
  }
  for (let n; (n = sim.pksim_voice(voiceBuf, voiceBuf.length)); ) {
    const b = new Uint8Array(voiceBuf.buffer.slice(0, n * 2));
    said.push(b);
    broadcast(JSON.stringify({ t: "voice", rate: TALK_RATE, volume: sim.pksim_volume(), pcm: Buffer.from(b).toString("base64") }));
  }
  const now = JSON.stringify(state());
  if (now !== lastState) (lastState = now), broadcast(`{"t":"state",${now.slice(1)}`);
}, 16);

console.log(`Pockon simulado: ${board.title}, servidor ${server}, estado em ${stateDir}`);
console.log(headless ? `API em http://127.0.0.1:${http.port}/api/state` : `Abra http://127.0.0.1:${http.port}/`);
