// Between Orca (https://github.com/stablyai/orca) and the plugin on the gadget: Pockon enters as one more paired phone,
// by the code that Orca shows, and speaks the same encrypted channel as its phone app. Nothing changes in Orca.
const { crypto: c, bytes, text, base64, unbase64 } = pockon;
const RELAY = "https://relay.onorca.dev";
const CAN = ["agent-session.commands-on-request.v1", "agent-session.coherent-model-catalog.v1", "agent-session.structured.v1", "agent-session.current-requests.v1",
  "agent-session.pending-send-result.v1", "agent-session.structured.hold.v1", "agent-session.structured.claude.v1", "agent-session.structured.registered-agents.v1",
  "agent-session.structured.pi-dialogs.v1", "agent-session.options.optional-model.v1", "agentSession.create.message.v1", "agent.launch.v2", "agent-session.turn-item.v1", "transport.compressed-frames.v1"];

// ------------------------------------------------------------------ bytes

const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) all.set(p, at), (at += p.length);
  return all;
};
const u32 = (n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const base64url = (b) => base64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** HSalsa20 with a nonce of zeros: how NaCl's box turns X25519's point into a key (https://cr.yp.to/highspeed/naclcrypto-20090310.pdf). */
function boxKey(point) {
  const word = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24), k = [0, 4, 8, 12, 16, 20, 24, 28].map((i) => word(point, i));
  const x = [0x61707865, k[0], k[1], k[2], k[3], 0x3320646e, 0, 0, 0, 0, 0x79622d32, k[4], k[5], k[6], k[7], 0x6b206574];
  const mix = (a, b, d, e) => {
    const turn = (to, p, q, n) => { const s = (x[p] + x[q]) | 0; x[to] ^= (s << n) | (s >>> (32 - n)); };
    turn(b, a, e, 7), turn(d, b, a, 9), turn(e, d, b, 13), turn(a, e, d, 18);
  };
  for (let i = 0; i < 10; i++) {
    mix(0, 4, 8, 12), mix(5, 9, 13, 1), mix(10, 14, 2, 6), mix(15, 3, 7, 11);
    mix(0, 1, 2, 3), mix(5, 6, 7, 4), mix(10, 11, 8, 9), mix(15, 12, 13, 14);
  }
  return join(...[0, 5, 10, 15, 6, 7, 8, 9].map((i) => new Uint8Array([x[i], x[i] >>> 8, x[i] >>> 16, x[i] >>> 24])));
}

/** The same words in the same order, whoever writes them: what Orca's fingerprints are made of. */
const canonical = (v) =>
  Array.isArray(v) ? `[${v.map((x) => canonical(x === undefined ? null : x)).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`
  : JSON.stringify(v);
const fingerprint = (method, sessionId, fields) => hex(c.sha256(bytes(canonical({ method, sessionId, fields }))));
const operation = () => `${Date.now()}-${hex(c.random(16))}`;

// ------------------------------------------------------------------ the code

/** An error with the words that the person reads. */
const sorry = (en, pt) => Object.assign(new Error(en), { say: { en, "pt-BR": pt } });
const late = () => sorry("This code is no longer valid. Generate another in Orca and paste it right away.", "Esse código não vale mais. Gere outro no Orca e cole logo aqui.");

/** What Orca's pairing code has inside. */
function offer(code) {
  let o;
  try {
    o = JSON.parse(text(unbase64(/[?&]code=([^&\s]+)/.exec(code)?.[1] ?? code.trim())));
  } catch {}
  if (o?.v !== 2 || !o.deviceToken || unbase64(o.publicKeyB64 ?? "").length !== 32) throw sorry("This is not Orca's pairing code. In Orca, open Settings, Mobile, and copy the pairing code.", "Esse não é o código de pareamento do Orca. No Orca, abra Configurações, Celular, e copie o código de pareamento.");
  if (o.scope && o.scope !== "mobile") throw sorry("This code is for another computer. Generate the one in Settings, Mobile.", "Esse código é para outro computador. Gere o de Configurações, Celular.");
  if (o.relay?.inviteExpiresAt < Date.now()) throw late();
  return o;
}

// ------------------------------------------------------------------ one connection

const TEXT = 0, BINARY = 1;

/** The encrypted channel of one socket. `on` hears "ready", "text" and "closed". */
function channel({ at, headers, first, secret, relayHostId, on }) {
  const mine = c.secret(), nonce = c.random(32), key = unbase64(secret.key), context = { protocol: "orca-mobile-e2ee", initiator: "mobile", responder: "desktop", transport: relayHostId ? "relay" : "direct", ...(relayHostId ? { relayHostId } : {}) };
  const hello = { type: "e2ee_hello", v: 2, clientPublicKeyB64: base64(c.public(mine)), clientNonceB64: base64(nonce), capabilities: { framing: [2], payloadKinds: ["text", "binary"], ciphers: ["aes-256-gcm"] }, context };
  let keys = null, out = 0, into = 0, state = first ? "relay" : "hello", over = false;
  const end = (why) => {
    if (over) return;
    (over = true), socket.close(), on("closed", why);
  };
  const head = (dir, kind, n) => join(keys.session, new Uint8Array([dir, kind]), u32(Math.floor(n / 2 ** 32)), u32(n >>> 0));
  const iv = (dir, kind, n) => join(keys.session.slice(0, 2), new Uint8Array([2, (dir << 1) | kind]), u32(Math.floor(n / 2 ** 32)), u32(n >>> 0));
  // Orca's frame is iv, tag, words; ours is words, tag.
  const seal = (words) => {
    const n = out++, i = iv(0, TEXT, n), box = c.seal(keys.out, i, bytes(words), head(0, TEXT, n));
    return base64(join(i, box.slice(-16), box.slice(0, -16)));
  };
  const open = (frame, kind) => {
    const n = into, i = iv(1, kind, n);
    if (frame.length < 28 || !same(frame.slice(0, 12), i)) return null;
    const plain = c.open(keys.into, i, join(frame.slice(28), frame.slice(12, 28)), head(1, kind, n));
    if (plain) into++;
    return plain;
  };
  function agree(r) {
    if (r?.type !== "e2ee_ready" || r.v !== 2 || r.clientNonceB64 !== hello.clientNonceB64 || r.selection?.cipher !== "aes-256-gcm" || canonical(r.context) !== canonical(context)) throw new Error("Orca answered something else");
    if (!same(unbase64(r.desktopPublicKeyB64), key)) throw new Error("another computer answered");
    const list = (l) => join(u32(l.length), ...l.map((s) => join(u32(bytes(s).length), bytes(s)))), field = (name, v) => join(u32(bytes(name).length), bytes(name), u32(v.length), v);
    const of = (side) => ["protocol", "initiator", "responder", "transport", "relayHostId"].map((k) => field(`${side}.context.${k === "relayHostId" ? "relay-host-id" : k}`, bytes(context[k] ?? "")));
    const M = "mobile-to-desktop", D = "desktop-to-mobile", theirs = unbase64(r.desktopNonceB64);
    const transcript = join(
      field("domain", bytes("orca-mobile-e2ee/v2/transcript")), field(`${M}.type`, bytes("e2ee_hello")), field(`${M}.version`, u32(2)), field(`${M}.client-public-key`, unbase64(hello.clientPublicKeyB64)), field(`${M}.client-nonce`, nonce),
      field(`${M}.capabilities.framing`, join(u32(1), u32(2))), field(`${M}.capabilities.payload-kinds`, list(["text", "binary"])), field(`${M}.capabilities.ciphers`, list(["aes-256-gcm"])), ...of(M),
      field(`${D}.type`, bytes("e2ee_ready")), field(`${D}.version`, u32(2)), field(`${D}.desktop-public-key`, key), field(`${D}.client-nonce-echo`, nonce), field(`${D}.desktop-nonce`, theirs),
      field(`${D}.selection.framing`, u32(2)), field(`${D}.selection.payload-kinds`, list(["text", "binary"])), field(`${D}.selection.cipher`, bytes("aes-256-gcm")), ...of(D),
    );
    const hash = c.sha256(transcript), all = c.hkdf(boxKey(c.shared(mine, key)), c.sha256(join(bytes("orca-mobile-e2ee/v2/salt\0"), nonce, theirs)), join(bytes("orca-mobile-e2ee/v2/session\0"), hash), 96);
    keys = { out: all.slice(0, 32), into: all.slice(32, 64), session: all.slice(64) };
    state = "auth";
    socket.send(seal(JSON.stringify({ type: "e2ee_auth", v: 2, transcriptHashB64: base64(hash), deviceToken: secret.token })));
  }
  function heard(data) {
    if (relayHostId && data[0] === "{" && data.includes('"relay-moved"')) return on("moved", JSON.parse(data).cellUrl); // the relay's own words are not sealed
    if (state === "relay") {
      const r = JSON.parse(data);
      if (r.type !== "relay-hello") return;
      if (!r.ok) throw Object.assign(new Error(`the relay said no: ${r.code ?? ""}`), { relay: r.code });
      state = "hello";
      if (r.e2eeHelloForwarded !== true) socket.send(JSON.stringify(hello));
      return;
    }
    if (state === "hello") return agree(JSON.parse(data));
    let plain = open(typeof data === "string" ? unbase64(data) : data, typeof data === "string" ? TEXT : BINARY);
    if (!plain) throw new Error("a message did not open");
    if (typeof data !== "string") {
      if (plain[0] !== 0x7a) return; // only what is text inside is for us
      plain = unpacked(plain);
      if (!plain) return;
    }
    const words = text(plain);
    if (state === "auth") {
      const r = JSON.parse(words);
      if (r.type !== "e2ee_authenticated") throw Object.assign(new Error("Orca did not take the key"), { refused: ["unauthorized", "device_revoked"].includes(r.error?.code) });
      return (state = "open"), on("ready");
    }
    on("text", words);
  }
  const socket = pockon.socket(at, {
    headers: headers?.(base64url(bytes(JSON.stringify(hello)))),
    on(name, data, code) {
      if (over) return;
      if (name === "open") return socket.send(first ?? JSON.stringify(hello));
      if (name === "closed") return (over = true), on("closed", Object.assign(new Error(data || `closed (${code})`), { code, relay: relayHostId && code }));
      try {
        heard(data);
      } catch (e) {
        end(e);
      }
    },
  });
  return { send: (words) => state === "open" && !over && (socket.send(seal(words)), true), close: () => ((over = true), socket.close()) };
}

/** What Orca packed: a head of six bytes (what, of what, how long) and one gzip. Only text matters here. */
const unpacked = (frame) => (frame[1] === 1 ? c.gunzip(frame.slice(6)) : null);

// ------------------------------------------------------------------ the requests

const PATIENCE = 20_000;

/** An open line to Orca: `ask` for one answer, `follow` for one that goes on. */
function line(how) {
  const waits = new Map(), id = () => hex(c.random(8));
  let ready, failed, over = false, watching = false;
  /** One clock for all that waits: the box gives few of them. */
  async function watch() {
    if (watching) return;
    watching = true;
    while (!over && [...waits.values()].some((w) => w.until)) {
      await pockon.wait(1000);
      for (const [n, w] of waits) if (w.until < Date.now()) waits.delete(n), w.no(new Error(`${w.method}: no answer`));
    }
    watching = false;
  }
  const opened = new Promise((yes, no) => ((ready = yes), (failed = no)));
  const wire = channel({
    ...how,
    on(name, data) {
      if (name === "ready") return ready();
      if (name === "moved") return how.moved?.(data);
      if (name === "text") return answer(JSON.parse(data));
      over = true;
      failed(data);
      for (const w of [...waits.values()]) w.no(data);
      waits.clear();
      how.closed?.(data);
    },
  });
  function answer(r) {
    const w = waits.get(r.id);
    if (!w) return;
    if (!r.ok) return waits.delete(r.id), w.no(Object.assign(new Error(r.error.message), { is: r.error.code }));
    if (w.follow) return w.follow(r.result);
    waits.delete(r.id), w.yes(r.result);
  }
  const self = {
    opened,
    ask(method, params, patience = PATIENCE) {
      const n = id();
      return new Promise((yes, no) => {
        if (over || !wire.send(JSON.stringify({ id: n, method, ...(params === undefined ? {} : { params }) }))) return no(new Error("no line to Orca"));
        waits.set(n, { yes, no, method, until: Date.now() + patience });
        watch();
      });
    },
    follow(method, params, on, no = () => {}) {
      const n = id();
      waits.set(n, { follow: on, no });
      wire.send(JSON.stringify({ id: n, method, ...(params === undefined ? {} : { params }) }));
    },
    close: () => ((over = true), wire.close()),
  };
  return self;
}

/** Through Orca's relay, that takes a phone to a computer behind any network. */
const byRelay = (relay, secret, credential, more) =>
  line({
    ...more, secret, relayHostId: relay.host, at: `${relay.cell}/v1/connect/${relay.host}`,
    first: JSON.stringify({ type: "relay-auth", v: 1, mode: "connect", credential }),
    headers: (hello) => ({ authorization: `Bearer ${credential}`, "x-orca-e2ee-hello": hello }),
  });

// ------------------------------------------------------------------ pairing

async function pair(code) {
  const o = offer(code), secret = { token: o.deviceToken, key: o.publicKeyB64 };
  // Without the relay it is only an address in the person's own network, that the service may not reach.
  const near = () => sorry("This code only works on the computer's own network. In Orca, choose Orca Relay, sign in and generate another.", "Esse código só funciona na rede do computador. No Orca, escolha Orca Relay, entre na conta e gere outro.");
  let l;
  if (o.relay) l = byRelay({ cell: o.relay.cellUrl, host: o.relay.relayHostId }, secret, o.relay.inviteToken);
  else {
    const at = /^(wss?):\/\/([^/?#]+)(\/[^?#]*)?/.exec(o.endpoint ?? "");
    if (!at) throw near();
    await pockon.server(`${at[1] === "wss" ? "https" : "http"}://${at[2]}`).catch((e) => {
      pockon.log(e.message);
      throw near();
    });
    secret.path = at[3] ?? "/";
    l = line({ secret, at: secret.path });
  }
  try {
    await l.opened.catch((e) => {
      pockon.log(`pairing: ${e.message}`);
      if (e.refused || Number(e.relay) === 4401) throw late();
      if (Number(e.relay) === 4404) throw sorry("Orca did not answer. Leave it open on the computer, generate another code and try again.", "O Orca não respondeu. Deixe ele aberto no computador, gere outro código e tente de novo.");
      throw o.relay ? e : near();
    });
    await l.ask("runtime.clientCapabilities.update", { clientCapabilities: CAN });
    if (o.relay) {
      const token = base64url(c.random(32)), reqId = `install-${base64url(c.random(16))}`;
      await l.ask("pairing.provisionRelay", { reqId, newResumeTokenHash: base64url(c.sha256(bytes(token))) });
      const { relay } = await l.ask("pairing.getEndpoints", { installReqId: reqId });
      secret.relay = { director: relay?.directorUrl ?? o.relay.directorUrl, cell: relay?.cellUrl ?? o.relay.cellUrl, host: o.relay.relayHostId, token };
    }
    return secret;
  } finally {
    l.close();
  }
}

// ------------------------------------------------------------------ the line that stays

const TEXT_MAX = 2600, FITS = 4000, DAY = 86_400_000;
const LONG = 60_000, NEAR = 120_000; // a work this long is worth telling; and how long what waits stays quiet while they are at the computer
let secret, now = null, seen = Promise.resolve(), cell = "", tries = 0;
let kept = { mine: {}, told: [], seq: 0, epoch: "" }; // mine: the conversations whose last words came from a gadget: id -> { gadget, at }

const size = (s) => bytes(s).length;
function cut(s, room = TEXT_MAX) {
  s = String(s ?? "").trim();
  const b = bytes(s);
  if (b.length <= room) return { text: s };
  let end = room;
  while ((b[end] & 0xc0) === 0x80) end--;
  return { text: text(b.slice(0, end)), more: true };
}
const short = (s, room) => cut(String(s ?? "").replace(/\s+/g, " "), room).text;
const save = () => pockon.keep(kept);
/** Once, also after the service starts again. */
function first(what) {
  if (kept.told.includes(what)) return false;
  kept.told = [...kept.told, what].slice(-80);
  save();
  return true;
}

function dial() {
  const more = { closed: fell };
  if (!secret.relay) return line({ ...more, secret, at: secret.path });
  const r = { ...secret.relay, cell: cell || secret.relay.cell };
  return byRelay(r, secret, r.token, { ...more, moved: (to) => ((cell = to), l.close(), fell(new Error("moved"))) });
}
let l;
async function connect() {
  const mine = (l = dial());
  try {
    await mine.opened;
    await mine.ask("runtime.clientCapabilities.update", { clientCapabilities: CAN });
    if (secret.relay) mine.ask("pairing.getEndpoints", { resumeConfirmReqId: `resume-${base64url(c.random(16))}` }).then(({ relay }) => relay && (cell = relay.cellUrl), () => {});
    await begin(mine);
    (now = mine), (tries = 0);
    beat(mine);
  } catch (e) {
    mine.close(), fell(e, mine);
  }
}
let again = false;
async function fell(e, which = l) {
  if (which !== l || again) return;
  now = null;
  if (e?.refused) return pockon.over();
  again = true;
  if (e?.message !== "moved") pockon.log(`the line fell: ${e?.message}`);
  // The relay's own reasons: too many tries wait; a computer that changed its door is looked up.
  const wait = e?.relay === 4429 ? 120_000 : e?.message === "moved" ? 100 : Math.min(1000 * 2 ** tries++, 60_000) + Math.floor(c.random(1)[0] * 4);
  await pockon.wait(wait);
  if (secret.relay && e?.message !== "moved") await door().catch((x) => pockon.log(`director: ${x.message}`));
  again = false;
  connect();
}
/** Which of the relay's servers has the computer now. */
async function door() {
  const r = await pockon.http(`${secret.relay.director}/v1/resolve`, { method: "POST", json: { v: 1, relayHostId: secret.relay.host, resumeToken: secret.relay.token } });
  if (r.status === 200) cell = JSON.parse(r.body).cellUrl ?? cell;
}
/** A line may die without a word: it is asked now and then. */
async function beat(which) {
  for (;;) {
    await pockon.wait(180_000);
    if (which !== now) return;
    try {
      await which.ask("notifications.getMissedSince", { lastSeenSeq: kept.seq, epoch: kept.epoch });
    } catch (e) {
      return which === now && (which.close(), fell(e, which));
    }
  }
}
/** For what the person does: it waits a little for a line that comes back. */
async function open() {
  for (let i = 0; i < 24 && !now; i++) await pockon.wait(250);
  if (!now) throw new Error("away");
  return now;
}

// ------------------------------------------------------------------ what is there

const chats = new Map(), cards = new Map(); // conversation -> its status as Orca tells it; card -> { id: of its conversation, item }
const trees = new Map(); // project -> a place of it to work in, for the ones without git
let places = [], bots = [], works = [], looked = 0, looking = null;

const NAMES = { claude: "Claude", codex: "Codex", opencode: "OpenCode", gemini: "Gemini", cursor: "Cursor", copilot: "Copilot", amp: "Amp", pi: "Pi", grok: "Grok", droid: "Droid", kimi: "Kimi", kiro: "Kiro", goose: "Goose", antigravity: "Antigravity" };
const named = (a) => NAMES[a] ?? String(a ?? "").slice(0, 1).toUpperCase() + String(a ?? "").slice(1, 24);
const STATE = { working: "works", blocked: "waits", waiting: "waits", done: "done" };

/** Everything that Orca's own list has, at most once a second. */
function look(on, fresh) {
  if (looking) return looking;
  if (!fresh && Date.now() - looked < 1000) return Promise.resolve();
  looking = (async () => {
    const [ps, b] = await Promise.all([on.ask("worktree.ps", {}), on.ask("bots.list").catch(() => ({ bots: [] }))]);
    const all = [], homes = new Map();
    for (const w of ps.worktrees ?? []) {
      if (w.isArchived) continue;
      if (w.isMainWorktree || !trees.has(w.repoId)) trees.set(w.repoId, w.worktreeId);
      for (const a of w.agents ?? []) {
        if (a.parentPaneKey) continue; // the helpers of an agent are its own business
        const main = w.isMainWorktree || w.workspaceKind !== "git", id = a.orcaSessionId ?? a.paneKey;
        const it = {
          id, chat: !!a.orcaSessionId, pane: a.paneKey, title: short(w.bot ? a.conversationName || w.displayName : (main && a.conversationName) || w.displayName || w.repo, 90), place: short(w.repo, 60), who: a.agentType,
          state: chats.get(id)?.status === "attention" ? "waits" : a.interrupted ? "stopped" : STATE[a.state] ?? "done", at: a.stateStartedAt || a.updatedAt, said: a.lastAssistantMessage || "", asked: a.prompt || "", bot: w.bot ? w.worktreeId : undefined,
        };
        if (w.bot && w.botHome && (!homes.has(w.worktreeId) || it.id === (b.bots ?? []).find((x) => `folder:${x.folderWorkspaceId}` === w.worktreeId)?.chatSessionId)) homes.set(w.worktreeId, it);
        all.push(it);
      }
    }
    works = all;
    bots = (b.bots ?? []).filter((x) => !x.paused).map((x) => {
      const home = `folder:${x.folderWorkspaceId}`, h = homes.get(home);
      return { id: x.id, home, name: short(x.name, 60), face: /^mascot:(\w{1,4})$/.exec(x.avatar ?? "")?.[1] ?? "", color: x.avatarColor || "", session: x.chatSessionId ?? h?.id, state: all.some((w) => w.bot === home && w.state === "waits") ? "waits" : h?.state ?? "done" };
    });
    looked = Date.now();
  })().finally(() => (looking = null));
  return looking;
}
const RANK = { waits: 0, works: 1, done: 2, stopped: 2 };
const list = () => works.filter((w) => !w.bot && (w.state === "waits" || w.state === "works" || Date.now() - w.at < DAY)).sort((a, b) => RANK[a.state] - RANK[b.state] || b.at - a.at);
const about = (id) => works.find((w) => w.id === id);
const ago = (at) => Math.max(0, Math.round((Date.now() - at) / 1000));
const botOf = (w) => w?.bot && bots.find((b) => b.home === w.bot);
/** How a conversation is named on the gadget. */
function head(id) {
  const w = about(id), b = botOf(w);
  return { work: id, title: b ? b.name : w?.title ?? "Orca", who: named(w?.who), ...(b ? { bot: b.id } : {}) };
}

// ------------------------------------------------------------------ what waits for the person

async function pending(on, id) {
  const ask = (version, cursor) => on.ask("agentSession.currentRequests", { sessionId: id, version, ...(cursor ? { cursor } : {}) });
  let version = `${hex(c.random(4))}-0000-4000-8000-${hex(c.random(6))}`;
  for (let i = 0; i < 4; i++) {
    let r = await ask(version), all = r.json;
    if (r.restart) { version = r.marker.version; continue; }
    while (r.nextCursor && !r.restart) (r = await ask(version, r.nextCursor)), (all += r.json);
    if (!r.restart) return JSON.parse(all || "[]");
    version = r.marker.version;
  }
  throw new Error("the requests keep changing");
}

/** What a tool wants to do, in the words that matter: its command, its file, or all it was given. */
function wants(b) {
  let input = {};
  try {
    input = JSON.parse(b.detail ?? "{}") ?? {};
  } catch {
    return { does: "tool", body: b.detail ?? "" };
  }
  const tool = b.toolName || b.displayName || "";
  if (typeof input.command === "string") return { does: "run", body: input.command };
  if (Array.isArray(input.command)) return { does: "run", body: input.command.join(" ") };
  const file = input.file_path ?? input.path ?? input.notebook_path;
  if (typeof file === "string" && /edit|write|patch|create/i.test(tool)) return { does: "edit", body: [file, input.new_string ?? input.content ?? ""].filter(Boolean).join("\n\n") };
  if (typeof input.url === "string") return { does: "open", body: input.url };
  return { does: "tool", tool: short(b.displayName || tool || b.title, 60), body: Object.entries(input).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n") || b.description || "" };
}
const option = (b, intent) => b.options.find((o) => o.intent === intent);

/** The card of one request, or one that sends the person to Orca when the gadget can't show all of it. */
function card(id, item) {
  const b = item.body, base = { id: item.itemId.slice(-64), ...head(id) };
  const orca = (why) => ({ ...base, type: "elsewhere", text: cut(why, 600).text });
  let made;
  if (b.kind === "approval") {
    if (b.subject || !option(b, "allow_once") || !option(b, "reject_once")) made = orca(b.title);
    else {
      const w = wants(b);
      // What is accepted has to be read whole first.
      made = size(w.body) > TEXT_MAX ? orca(b.title) : { ...base, type: "approval", ...w, ...(b.description ? { why: short(b.description, 300) } : {}) };
    }
  } else if (b.kind === "question") {
    const all = b.questions?.length ? b.questions : [{ id: b.freeTextQuestionId ?? "", question: b.question, options: b.options, multiSelect: false, freeTextQuestionId: b.freeTextQuestionId }];
    made = { ...base, type: "question", questions: all.map((q) => ({ text: q.question, choices: q.options.map((o) => short(o.label, 200)), ...(q.multiSelect ? { many: true } : {}), ...(q.freeTextQuestionId ? { free: true } : {}) })) };
    if (all.some((q) => !q.id || (!q.options.length && !q.freeTextQuestionId) || q.options.length > 8)) made = orca(all[0].question);
  } else return null;
  return size(JSON.stringify(made)) > FITS ? orca(b.title ?? b.question) : made;
}

/** The requests of a conversation as they stand: new ones become cards, and those that are over leave the gadget. */
async function requests(on, id, tell) {
  const items = await pending(on, id), out = [];
  for (const [key, k] of cards) if (k.id === id && !items.some((i) => i.itemId === k.item.itemId && i.revision === k.item.revision)) cards.delete(key), pockon.send({ type: "decided", id: key }, { ttl: 6 * 3600 });
  for (const item of items) {
    const made = card(id, item);
    if (!made) continue;
    cards.set(made.id, { id, item }), out.push(made);
  }
  if (tell) for (const made of out) if (first(`${made.id} ${items.find((i) => i.itemId.endsWith(made.id)).revision}`)) to(id, made);
  return out;
}
/** To the gadget the person speaks from in this conversation, or to all of them. */
const to = (id, data, ttl = 6 * 3600) => pockon.send(data, { ttl, ...(kept.mine[id] ? { gadget: kept.mine[id].gadget } : {}) });

// ------------------------------------------------------------------ what Orca tells

async function begin(on) {
  on.follow("agentSession.subscribeStatus", null, (e) => heard(on, e).catch((x) => pockon.log(`status: ${x.message}`)));
  on.follow("notifications.subscribe", {}, (e) => (e.type === "notification" || e.type === "ready") && noticed(on, e).catch((x) => pockon.log(`notice: ${x.message}`)));
  await look(on, true);
}

async function heard(on, e) {
  for (const s of e.type === "snapshot" ? e.sessions : e.type === "status" ? [e.session] : []) {
    const was = chats.get(s.sessionId);
    chats.set(s.sessionId, s);
    const mine = kept.mine[s.sessionId];
    // They went on in Orca itself: they are at the computer, and the conversation is there now.
    if (mine && s.personSentAt > mine.at + 15_000) delete kept.mine[s.sessionId], save();
    if (s.status === "attention") {
      if (was?.status !== "attention" || was.updatedAt !== s.updatedAt) await look(on), await requests(on, s.sessionId, !!kept.mine[s.sessionId]);
    } else if (was?.status === "attention" || [...cards.values()].some((k) => k.id === s.sessionId)) await requests(on, s.sessionId, false);
    if (s.status === "idle" && kept.mine[s.sessionId] && s.turnOutcome && s.statusStartedAt >= kept.mine[s.sessionId].at - 2000) await finished(on, s.sessionId, s.statusStartedAt, s.turnOutcome);
    else if (s.status === "working" && kept.mine[s.sessionId]) does(s);
  }
  for (const id of e.type === "removed" ? e.sessionIds : []) chats.delete(id);
}

const pace = new Map();
/** What it does now, for the gadget that waits for it; not each step, since a battery pays for them. */
function does(s) {
  const p = pace.get(s.sessionId) ?? { at: 0 }, tool = s.toolName ? short(named(s.toolName), 60) : "";
  if (!tool || p.tool === tool || Date.now() - p.at < 2000) return;
  pace.set(s.sessionId, { at: Date.now(), tool });
  pockon.send({ type: "progress", ...head(s.sessionId), text: tool }, { key: `does ${s.sessionId}`, ttl: 60, gadget: kept.mine[s.sessionId].gadget });
}

/** A turn is over: what it came to, once. */
async function finished(on, id, at, outcome) {
  if (!first(`done ${id} ${at}`)) return;
  pace.delete(id);
  await pockon.wait(400); // its last words come right after
  await look(on, true);
  const w = about(id);
  to(id, { type: "done", ...head(id), mine: !!kept.mine[id], ok: outcome === "success", took: ago(chats.get(id)?.personSentAt ?? at), ...cut(w?.said) });
}

/** Orca chose what is worth telling a phone. Here it also has to be worth a sound on the desk. */
async function noticed(on, e) {
  if (e.type === "ready") {
    const from = e.epoch === kept.epoch ? kept.seq : null;
    if (from === null) return (kept.epoch = e.epoch), (kept.seq = 0), save();
    const { notifications } = await on.ask("notifications.getMissedSince", { lastSeenSeq: from, epoch: kept.epoch });
    for (const n of (notifications ?? []).slice(-5)) if (n.type === "notification") await noticed(on, n);
    return;
  }
  if (e.notificationSeq > kept.seq) (kept.seq = e.notificationSeq), save();
  const id = e.structuredOrigin?.sessionId ?? /^structured-agent-session-([0-9a-f-]{36}):/.exec(e.paneKey ?? "")?.[1] ?? e.paneKey;
  if (e.source !== "agent-task-complete" || !id) return;
  await look(on, true);
  if (e.agentState === "done") {
    const started = chats.get(id)?.personSentAt ?? 0;
    if (kept.mine[id]) return; // the status brings it, with all its words
    // At the computer, or done at once: they saw it there.
    if (e.desktopAway === false || (started && e.emittedAt - started < LONG)) return;
    return finished(on, id, chats.get(id)?.statusStartedAt ?? e.emittedAt, chats.get(id)?.turnOutcome ?? "success");
  }
  if (e.desktopAway === false && !kept.mine[id]) await pockon.wait(NEAR); // they are there: it calls only if they leave it waiting
  if (now !== on && now) on = now;
  await look(on, true);
  if (about(id)?.state !== "waits") return;
  if (about(id).chat) return void (await requests(on, id, true));
  // An agent in a terminal: Orca lets nobody decide for it from here.
  if (first(`${e.notificationId}`)) to(id, { type: "elsewhere", id: hex(c.sha256(bytes(e.notificationId))).slice(0, 32), ...head(id), text: cut(e.body, 600).text });
}

// ------------------------------------------------------------------ what the gadget asks

const mutate = (on, method, as, session, fields, patience) =>
  on.ask(method, { envelope: { sessionId: session, clientOperationId: operation(), expectedRuntimeFence: null, payloadFingerprint: fingerprint(as, session, fields) }, ...fields }, patience).then((r) => {
    if (r?.ok === false) throw new Error(r.refusal?.code ?? r.code ?? "refused");
    return r;
  });
function speaksFrom(id, gadget) {
  kept.mine[id] = { gadget: gadget.id, at: Date.now() };
  const all = Object.entries(kept.mine).sort((a, b) => b[1].at - a[1].at).slice(0, 40);
  (kept.mine = Object.fromEntries(all)), save();
}
const row = (w) => ({ id: w.id, title: w.title, who: named(w.who), state: w.state, for: ago(w.at) });
function fit(out, key) {
  while (size(JSON.stringify(out)) > FITS) out[key].pop();
  return out;
}

const ops = {
  async home() {
    await look(await open());
    return fit({ works: list().slice(0, 16).map(row), bots: bots.slice(0, 16).map(({ id, name, face, color, state }) => ({ id, name, face, color, state })) }, "works");
  },
  async work({ id, bot }) {
    const on = await open();
    await look(on, !!bot);
    if (bot) id = bots.find((b) => b.id === bot)?.session;
    const w = about(id);
    if (!w) return { gone: true };
    const waiting = w.chat && w.state === "waits" ? await requests(on, id, false) : [];
    return { ...row(w), ...head(id), chat: w.chat, ...cut(w.said || w.asked, 1800), ...(waiting.length ? { card: size(JSON.stringify(waiting[0])) < 1900 ? waiting[0] : { type: "elsewhere", id: waiting[0].id, ...head(id), text: "" } } : {}) };
  },
  /** What waits for them now, the oldest first. */
  async waiting() {
    const on = await open();
    await look(on, true);
    const out = [];
    for (const w of works.filter((w) => w.state === "waits").sort((a, b) => a.at - b.at).slice(0, 8)) {
      const [k] = w.chat ? await requests(on, w.id, false).catch(() => []) : [];
      out.push({ id: w.id, title: head(w.id).title, asks: k?.type === "question" ? "question" : k?.type === "approval" ? k.does : "other" });
    }
    return { waits: out };
  },
  async card({ id }) {
    const on = await open();
    await look(on, true);
    const w = about(id);
    if (w?.state !== "waits") return { gone: true };
    if (!w.chat) return { type: "elsewhere", id: "terminal", ...head(id), text: cut(w.said, 600).text };
    const [k] = await requests(on, id, false);
    return k ?? { gone: true };
  },
  async say({ id, bot, text: said }, gadget) {
    const on = await open(), words = String(said ?? "").trim();
    if (!words) throw new Error("nothing was said");
    let session = id;
    if (bot) session = (await on.ask("bots.chat.open", { botId: bot })).sessionId;
    speaksFrom(session, gadget);
    await mutate(on, "agentSession.send", "agentSession.send", session, { body: { kind: "message", role: "user", blocks: [{ type: "text", text: words }] }, delivery: "queue-if-active" });
    return { work: session };
  },
  async stop({ id, bot }) {
    if (bot) id = bots.find((b) => b.id === bot)?.session;
    await mutate(await open(), "agentSession.cancel", "agentSession.cancel", id, {});
    return { ok: true };
  },
  async decide({ id, work, yes }, gadget) {
    const on = await open(), k = await asked(on, id, work);
    if (!k || k.item.body.kind !== "approval") return { gone: true };
    const o = option(k.item.body, yes === true ? "allow_once" : "reject_once");
    speaksFrom(k.id, gadget);
    await mutate(on, "agentSession.respondToApproval", "agentSession.respondTo:approval", k.id, { itemId: k.item.itemId, expectedRevision: k.item.revision, optionId: o.id });
    return over(id);
  },
  async answer({ id, work, answers }, gadget) {
    const on = await open(), k = await asked(on, id, work), b = k?.item.body;
    if (b?.kind !== "question") return { gone: true };
    const all = b.questions?.length ? b.questions : [{ id: b.freeTextQuestionId, options: b.options }];
    const out = all.map((q, i) => ({ questionId: q.id, optionIds: (answers[i]?.picks ?? []).map((n) => q.options[n].id), ...(answers[i]?.text ? { other: String(answers[i].text) } : {}) }));
    speaksFrom(k.id, gadget);
    await mutate(on, "agentSession.respondToQuestion", "agentSession.respondTo:question", k.id, { itemId: k.item.itemId, expectedRevision: k.item.revision, answers: out });
    return over(id);
  },
  async places() {
    const on = await open(), [{ repos }, s] = await Promise.all([on.ask("repo.list"), on.ask("settings.get").catch(() => ({}))]);
    await look(on);
    const usual = (s.settings ?? s).defaultTuiAgent, last = [...works].filter((w) => !w.bot).sort((a, b) => b.at - a.at);
    places = repos.map((r) => ({ id: r.id, title: short(r.displayName, 60), git: r.kind === "git", who: last.find((w) => w.place === r.displayName)?.who ?? (usual && usual !== "blank" ? usual : last[0]?.who ?? "claude") }));
    return fit({ places: places.slice(0, 16).map(({ id, title, who }) => ({ id, title, who: named(who) })) }, "places");
  },
  async new({ place, text: said }, gadget) {
    const on = await open(), p = places.find((x) => x.id === place), words = String(said ?? "").trim();
    if (!p || !words) throw new Error("no such place");
    // Its branch is named after what was asked, as a person would.
    const name = words.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-[^-]*$/, (m, at) => (at > 12 ? "" : m)) || "gadget";
    const target = p.git ? { kind: "create-worktree", create: { repo: `id:${p.id}`, name, nameWasGenerated: true } } : { kind: "existing", worktree: `id:${trees.get(p.id)}` };
    const from = Date.now(), what = { agent: p.who, target, prompt: { text: words, delivery: "submit" }, presentation: "background" };
    // A conversation, where what it asks can be answered from here; an agent that has none works in its terminal.
    const r = await on.ask("agent.launch", { ...what, surface: "chat" }, 60_000).catch((e) => {
      if (e.is !== "agent_launch_surface_unavailable" && !/surface_unavailable/.test(e.message)) throw e;
      return on.ask("agent.launch", what, 60_000);
    });
    const id = r.outcome?.sessionId;
    if (id) speaksFrom(id, gadget), (kept.mine[id].at = from), save();
    await look(on, true);
    return { work: id ?? "", title: about(id)?.title ?? name };
  },
};
/** The request of a card, also of one shown before the service started again. */
async function asked(on, id, work) {
  if (!cards.has(id) && work) await requests(on, work, false).catch(() => {});
  return cards.get(id);
}
/** Decided here: the person's other gadgets let go of it too. */
function over(id) {
  cards.delete(id);
  pockon.send({ type: "decided", id }, { ttl: 6 * 3600 });
  return { ok: true };
}

pockon.plugin({
  pair,
  start(state, given) {
    if (state?.mine) kept = { ...kept, ...state };
    secret = given;
    connect();
  },
  async ask(data, gadget) {
    const op = data && Object.prototype.hasOwnProperty.call(ops, data.op) && ops[data.op];
    if (!op) throw new Error("unknown op");
    try {
      return await op(data, gadget);
    } catch (e) {
      if (e.message === "away" || e.message === "no line to Orca") return { away: true };
      throw e;
    }
  },
  async speakers() {
    await look(await open());
    return bots.slice(0, 64).map(({ id, name }) => ({ id, name }));
  },
});
