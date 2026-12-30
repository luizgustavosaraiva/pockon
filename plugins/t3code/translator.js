// Between T3 Code (https://github.com/pingdotgg/t3code) and the plugin on the gadget: Pockon enters as one more paired
// device, by the link or the code that T3 Code makes, and may only see the threads and work in them. Nothing changes in T3 Code.
const { crypto: c, bytes, text, base64 } = pockon;
const EXCHANGE = "urn:ietf:params:oauth:grant-type:token-exchange", ACCESS = "urn:ietf:params:oauth:token-type:access_token", LINK = "urn:t3:params:oauth:token-type:environment-bootstrap";
const SCOPE = "orchestration:read orchestration:operate", PROTOCOL = 2;

const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const base64url = (b) => base64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unbase64 = (s) => pockon.unbase64(s);
const uuid = () => {
  const h = hex(c.random(16));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
};

// ------------------------------------------------------------------ the login: a token that only works with this key (RFC 9449)

function proof(secret, method, path, token) {
  const key = unbase64(secret.key), xy = c.verifier(key);
  const part = (o) => base64url(bytes(JSON.stringify(o)));
  const said = `${part({ typ: "dpop+jwt", alg: "ES256", jwk: { kty: "EC", crv: "P-256", x: base64url(xy.slice(0, 32)), y: base64url(xy.slice(32)) } })}.${part({
    htm: method, htu: secret.at + path, jti: uuid(), iat: Math.floor(Date.now() / 1000), ...(token ? { ath: base64url(c.sha256(bytes(token))) } : {}) })}`;
  return `${said}.${base64url(c.sign(key, bytes(said)))}`;
}

async function call(secret, path, { form, token } = {}) {
  const r = await pockon.http(path, { method: "POST", form, headers: { dpop: proof(secret, "POST", path, token), ...(token ? { authorization: `DPoP ${token}` } : {}) } });
  let body = {};
  try {
    body = JSON.parse(r.body);
  } catch {}
  if (r.status === 200) return body;
  const e = new Error(`${path} answered ${r.status}${body.reason ? `: ${body.credentialFailureReason ?? body.dpopFailureReason ?? body.reason}` : ""}`);
  // Taken away in T3 Code, or unused for 30 days. A clock that is wrong is another thing, and passes.
  e.status = r.status;
  e.refused = r.status === 401 && !body.dpopFailureReason && (!!body.credentialFailureReason || body.reason === "invalid_credential");
  throw e;
}
const exchange = (secret, subject, kind, more = {}) => call(secret, "/oauth/token", { form: { grant_type: EXCHANGE, subject_token: subject, subject_token_type: kind, requested_token_type: ACCESS, ...more } });

/** An error with the words that the person reads; `needs: "address"` has the dashboard ask for it. */
const sorry = (en, pt, needs) => Object.assign(new Error(en), { say: { en, "pt-BR": pt }, needs });
const SITE = "https://app.t3.codes"; // T3 Code's page, the same for all: no computer answers there

/** The three shapes of the link: the server's own page, the app's, and the one of T3 Code's site with the server inside.
 *  With no address to show, T3 Code gives only the code: then `server` is the address that the person wrote. */
function offer(code, server) {
  let s = String(code).trim();
  if (/^[A-Za-z0-9_-]{8,128}$/.test(s)) {
    if (server && server !== SITE) return { at: server, token: s };
    throw sorry("The code came alone. Write your T3 Code's address too: it is the MCP URL, in Sharing & access, with T3 Connect on.", "O código veio sozinho. Escreva também o endereço do seu T3 Code: é o MCP URL, em Sharing & access, com o T3 Connect ligado.", "address");
  }
  const inApp = /[?&]pairingUrl=([^&#]+)/.exec(s);
  if (inApp) s = decodeURIComponent(inApp[1]);
  const m = /^(https?):\/\/([^/?#]+)[^?#]*(\?[^#]*)?(#.*)?$/.exec(s);
  const of = (name) => decodeURIComponent(new RegExp(`[?&#]${name}=([^&#]+)`).exec(`${m?.[3] ?? ""}&${(m?.[4] ?? "").slice(1)}`)?.[1] ?? "");
  const token = of("token"), host = of("host");
  if (!m || !token) throw sorry("This is not T3 Code's pairing link or code. In Sharing & access, tap Create link and copy it.", "Esse não é o link nem o código de pareamento do T3 Code. Em Sharing & access, aperte Create link e copie.");
  return { at: host ? (/^https?:\/\//.test(host) ? host : `https://${host}`).replace(/\/+$/, "") : `${m[1]}://${m[2]}`, token };
}

async function pair(code, name, server) {
  const o = offer(code, server), away = () => sorry(`T3 Code did not answer at ${o.at.replace(/^https?:\/\//, "")}. Leave it open with T3 Connect on, and check the address.`, `O T3 Code não respondeu em ${o.at.replace(/^https?:\/\//, "")}. Deixe ele aberto com o T3 Connect ligado e confira o endereço.`, "address");
  const at = await pockon.server(o.at).catch(() => {
    throw away();
  });
  const secret = { key: base64(c.signer()), at };
  const r = await exchange(secret, o.token, LINK, { scope: SCOPE, client_label: String(name || "Pockon").slice(0, 60), client_device_type: "bot" }).catch((e) => {
    pockon.log(`pairing: ${e.message}`);
    throw e.refused ? sorry("This code is no longer valid. Create another in T3 Code and paste it right away.", "Esse código não vale mais. Crie outro no T3 Code e cole logo aqui.") : e.status === 400 || e.status === 401 ? e : away();
  });
  if (r.token_type !== "DPoP") throw sorry("This T3 Code is too old. Update it and try again.", "Esse T3 Code é antigo demais. Atualize e tente de novo.");
  return { ...secret, token: r.access_token };
}

// ------------------------------------------------------------------ the line that stays: Effect's RPC, as JSON

function line(secret, ticket, closed) {
  const waits = new Map();
  let n = 0, over = false, opened, not;
  const ready = new Promise((yes, no) => ((opened = yes), (not = no)));
  const end = (why) => {
    if (over) return;
    over = true;
    const e = new Error(why || "closed");
    not(e);
    for (const w of waits.values()) w.no(e);
    waits.clear(), closed(e);
  };
  const wire = pockon.socket(`/ws?orchestrationProtocol=${PROTOCOL}&wsTicket=${encodeURIComponent(ticket)}`, { headers: { dpop: proof(secret, "GET", "/ws", ticket) }, on(name, data, code) {
    if (name === "open") return opened();
    if (name === "closed") return end(`${data || "closed"} (${code})`);
    const all = JSON.parse(data);
    for (const m of Array.isArray(all) ? all : [all]) {
      const w = waits.get(m.requestId);
      if (m._tag === "Pong") waits.get("ping")?.yes();
      else if (m._tag === "Defect") pockon.log(`T3 Code did not take a message: ${JSON.stringify(m.defect).slice(0, 200)}`);
      if (!w) continue;
      if (m._tag === "Chunk") {
        for (const v of m.values) w.on?.(v);
        wire.send(JSON.stringify({ _tag: "Ack", requestId: m.requestId }));
      } else if (m._tag === "Exit") {
        waits.delete(m.requestId);
        if (m.exit._tag === "Success") w.yes(m.exit.value);
        else {
          const why = m.exit.cause?.find?.((x) => x.error)?.error ?? {};
          w.no(Object.assign(new Error(why.detail || why.message || why._tag || "refused"), { is: why.code ?? why._tag }));
        }
      }
    }
  } });
  const send = (tag, payload, w) => {
    if (over) return w.no(new Error("no line to T3 Code"));
    const id = String(++n);
    waits.set(id, w);
    wire.send(JSON.stringify({ _tag: "Request", id, tag, payload, headers: [] }));
    return id;
  };
  return {
    ready,
    ask: (tag, payload) => new Promise((yes, no) => send(`${/^server/.test(tag) ? "" : "orchestration."}${tag}`, payload, { yes, no })),
    follow(tag, payload, on, no = () => {}) {
      const id = send(`orchestration.${tag}`, payload, { on, yes: no, no });
      return () => waits.delete(id) && !over && wire.send(JSON.stringify({ _tag: "Interrupt", requestId: id }));
    },
    ping: () => new Promise((yes, no) => (waits.set("ping", { yes, no }), wire.send(JSON.stringify({ _tag: "Ping" })), pockon.wait(10_000).then(() => no(new Error("silent"))))).finally(() => waits.delete("ping")),
    close: () => ((over = true), wire.close()),
  };
}

const TEXT_MAX = 2600, FITS = 4000, DAY = 86_400_000;
const LONG = 60_000, LEFT = 30_000, NEAR = 60_000; // a work this long is worth telling, when nobody opened it so long after; and how long what waits stays quiet
let secret, now = null, l = null, tries = 0, again = false;
let kept = { mine: {}, told: [] }; // mine: the threads whose last words came from a gadget: id -> { gadget, at }

async function connect() {
  let mine;
  try {
    // The token of the pairing renews for as long as it is used once in 30 days, with its key.
    const { access_token: token } = await exchange(secret, secret.token, ACCESS);
    const { ticket } = await call(secret, "/api/auth/websocket-ticket/rpc", { token });
    mine = l = line(secret, ticket, (e) => fell(e, mine));
    await mine.ready;
    await begin(mine);
    (now = mine), (tries = 0);
    beat(mine);
  } catch (e) {
    mine?.close(), fell(e, mine);
  }
}
async function fell(e, which) {
  if (which !== l && which) return;
  if (again) return;
  now = null;
  if (e?.refused) return pockon.over();
  again = true;
  if (tries < 3) pockon.log(`the line fell: ${e?.message}`);
  await pockon.wait(Math.min(1000 * 2 ** tries++, 60_000) + c.random(1)[0] * 4);
  again = false;
  connect();
}
async function beat(which) {
  for (;;) {
    await pockon.wait(120_000);
    if (which !== now) return;
    try {
      await which.ping();
    } catch (e) {
      return which === now && (which.close(), fell(e, which));
    }
  }
}
async function open() {
  for (let i = 0; i < 24 && !now; i++) await pockon.wait(250);
  if (!now) throw new Error("away");
  return now;
}

// ------------------------------------------------------------------ words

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
const NAMES = { claudeAgent: "Claude", codex: "Codex", opencode: "OpenCode", cursor: "Cursor", copilot: "Copilot", pi: "Pi", kiro: "Kiro", fx: "FX", muse: "Muse", gemini: "Gemini" };
const named = (a) => NAMES[a] ?? short(String(a ?? "").slice(0, 1).toUpperCase() + String(a ?? "").slice(1), 24);

// ------------------------------------------------------------------ what is there

const threads = new Map(), projects = new Map(), cards = new Map(), ids = new Map(); // T3 Code's id of a thread is long: on the gadget it has a short one
const key = (id) => {
  const k = hex(c.sha256(bytes(id))).slice(0, 16);
  ids.set(k, id);
  return k;
};
const at = (s) => (s ? Date.parse(s) : 0);
const ago = (t) => Math.max(0, Math.round((Date.now() - t) / 1000));
const child = (t) => t.lineage?.relationshipToParent === "subagent" || (!!t.lineage?.parentThreadId && !t.forkedFrom);
/** A helper's request is of the thread that the person knows. */
const root = (t) => threads.get(t.lineage?.rootThreadId) ?? t;
const RUNS = ["preparing", "queued", "starting", "running", "waiting"];

/** Its state, with the same rules and in the same order as T3 Code's own list. */
function state(t) {
  if (t.pendingRuntimeRequest) return t.pendingRuntimeRequest.kind === "user_input" ? "asks" : "waits";
  if (RUNS.includes(t.status)) return "works";
  if (t.status === "failed") return "failed";
  if (t.interactionMode === "plan" && t.hasActionableProposedPlan) return "plan";
  return t.status === "completed" || t.status === "idle" ? "done" : "stopped";
}
const since = (t) => at(t.pendingRuntimeRequest?.createdAt) || (RUNS.includes(t.status) ? at(t.latestRunStartedAt ?? t.latestRunRequestedAt) : at(t.latestRunCompletedAt)) || at(t.updatedAt);
const head = (t) => ({ work: key(root(t).id), title: short(root(t).title, 90), who: named(t.modelSelection?.instanceId ?? t.providerInstanceId) });
const place = (t) => short(projects.get(t.projectId)?.title, 60);
const RANK = { waits: 0, asks: 0, plan: 1, works: 2, failed: 3, done: 4, stopped: 4 };
const URGENT = (s) => s === "waits" || s === "asks";
const row = (t) => ({ id: key(t.id), title: short(t.title, 90), place: place(t), who: named(t.modelSelection?.instanceId), state: state(t), for: ago(since(t)) });
function list() {
  const all = [...threads.values()].filter((t) => {
    if (t.archivedAt || t.deletedAt) return false;
    const s = state(t);
    if (URGENT(s)) return true;
    if (child(t) || (at(t.snoozedUntil) > Date.now())) return false;
    if (s === "works") return true;
    return t.settledOverride !== "settled" && !t.settledAt && Date.now() - since(t) < DAY;
  });
  return all.sort((a, b) => RANK[state(a)] - RANK[state(b)] || since(b) - since(a));
}
const find = (id) => threads.get(ids.get(id));
/** A thread with what was said in it, as T3 Code's own page loads it. */
const whole = (on, t) => on.ask("getThreadProjection", { threadId: t.id });
const answerOf = (p, run) => p.turnItems.findLast((i) => i.type === "assistant_message" && (!run || i.runId === run) && i.text)?.text;
/** What changed in the files, when the last run left it counted. */
function changed(p, run) {
  const k = p.turnItems.findLast((i) => i.type === "checkpoint" && i.runId === run), f = k?.files ?? [];
  const sum = k?.filesTotal ?? { count: f.length, additions: f.reduce((n, x) => n + x.additions, 0), deletions: f.reduce((n, x) => n + x.deletions, 0) };
  return sum.count ? { files: sum.count, plus: sum.additions, minus: sum.deletions } : {};
}

// ------------------------------------------------------------------ what waits for the person

/** What it wants to do: all of it, since what is accepted has to be read whole first. */
function wants(p, r, item) {
  const step = p.turnItems.findLast((i) => i.type !== "approval_request" && i.nativeItemRef?.nativeId && i.nativeItemRef.nativeId === r.nativeRequestRef?.nativeId);
  if (r.kind === "command") return { does: "run", body: step?.type === "command_execution" ? step.input : item?.prompt };
  if (r.kind === "file-read") return { does: "read", body: item?.prompt };
  if (r.kind === "file-change") {
    const files = step?.type === "file_change" ? (step.changes?.length ? step.changes : [step]) : [];
    const each = files.map((f) => [f.path ?? f.fileName, f.diffStr ?? f.diff ?? f.newStr ?? ""].filter(Boolean).join("\n\n"));
    const seen = files.some((f) => f.diffStr ?? f.diff ?? f.newStr);
    // Of some agents T3 Code itself only knows the name of the file at this moment: the screen says so.
    return { does: "edit", body: each.join("\n\n") || item?.prompt, ...(seen ? {} : { bare: true }) };
  }
  return { does: "tool", body: item?.prompt };
}
function card(p, t, r) {
  const base = { id: hex(c.sha256(bytes(r.id))).slice(0, 32), ...head(t) };
  const there = (why) => ({ ...base, type: "elsewhere", text: cut(why, 600).text });
  const live = r.responseCapability.type;
  let made;
  if (r.kind === "user_input") {
    const item = p.turnItems.findLast((i) => i.type === "user_input_request" && i.requestId === r.id), all = item?.questions ?? [];
    if (!all.length || live === "not_resumable" || all.some((q) => q.options.length > 8 || (!q.options.length && q.allowCustomAnswer === false))) return there(all[0]?.question);
    made = { ...base, type: "question", questions: all.map((q) => ({ text: q.question, choices: q.options.map((o) => ({ text: short(o.label, 200), ...(o.description ? { note: short(o.description, 120) } : {}) })),
      ...(q.multiSelect ? { many: true, ...(q.minSelections > 1 ? { least: q.minSelections } : {}) } : {}), ...(q.allowCustomAnswer !== false ? { free: true } : {}) })) };
    // The notes are a help: without them, before it has to be answered elsewhere.
    if (size(JSON.stringify(made)) > FITS) made.questions.forEach((q) => q.choices.forEach((o) => delete o.note));
    return size(JSON.stringify(made)) > FITS ? there(all[0].question) : { ...made, asks: r };
  }
  if (r.kind === "auth_refresh" || r.kind === "dynamic_tool_call") return null;
  const item = p.turnItems.findLast((i) => i.type === "approval_request" && i.requestId === r.id), w = wants(p, r, item);
  const may = item?.options?.map((o) => o.decision) ?? ["accept", "acceptForSession", "decline"];
  // A choice with a warning, or hooks of a repository, is read where all of it shows.
  if (live !== "live" || !w.body || item?.pushHooks || item?.options?.some((o) => o.decision === "accept" && o.warning) || !may.includes("accept") || !may.includes("decline") || size(w.body) > TEXT_MAX) return there(item?.prompt ?? w.body);
  made = { ...base, type: "approval", ...w, ...(item?.reason ? { why: short(item.reason, 300) } : {}), ...(may.includes("acceptForSession") ? { always: true } : {}) };
  return size(JSON.stringify(made)) > FITS ? there(w.body) : { ...made, asks: r };
}
const plain = ({ asks, ...k }) => k;

/** The requests of a thread as they stand, as cards. */
async function requests(on, t) {
  const out = [], bare = (p) => p.runtimeRequests.some((r) => r.status === "pending" && !p.turnItems.some((i) => i.requestId === r.id));
  let p = await whole(on, t);
  // The request may come a moment before its words.
  for (let i = 0; i < 6 && bare(p); i++) await pockon.wait(300), (p = await whole(on, t));
  for (const r of p.runtimeRequests) {
    if (r.status !== "pending") continue;
    const k = card(p, t, r);
    if (k) cards.set(k.id, { t: t.id, r, questions: p.turnItems.findLast((i) => i.type === "user_input_request" && i.requestId === r.id)?.questions }), out.push(plain(k));
  }
  return out;
}
/** To the gadget the person speaks from in this thread, or to all of them. */
const mineOf = (t) => kept.mine[key(root(t).id)];
const to = (t, data, ttl = 6 * 3600) => pockon.send(data, { ttl, ...(mineOf(t) ? { gadget: mineOf(t).gadget } : {}) });
function over(id) {
  if (cards.delete(id)) pockon.send({ type: "decided", id }, { ttl: 6 * 3600 });
  return { ok: true };
}

// ------------------------------------------------------------------ what T3 Code tells

function begin(on) {
  let begun = false; // the first picture is of everything; the ones after bring only what changed in projects
  return new Promise((yes, no) =>
    on.follow("subscribeShell", {}, (e) => {
      if (e.kind === "snapshot") {
        const before = new Map(threads);
        if (!begun) threads.clear(), projects.clear();
        begun = true;
        for (const p of e.snapshot.projects) projects.set(p.id, p);
        for (const t of e.snapshot.threads) threads.set(t.id, t), key(t.id);
        yes();
        // What happened while the line was down.
        for (const t of e.snapshot.threads) heard(on, before.get(t.id), t);
      } else if (e.kind === "project.updated") projects.set(e.project.id, e.project);
      else if (e.kind === "project.removed") projects.delete(e.projectId);
      else if (e.kind === "thread.removed" || e.location === "archive") {
        const id = e.threadId ?? e.thread.id;
        threads.delete(id);
        for (const [k, v] of cards) if (v.t === id) over(k);
      } else if (e.kind === "thread.updated" || e.kind === "thread.patched") {
        const was = threads.get(e.threadId ?? e.thread.id), t = e.thread ?? (was && { ...was, ...e.patch });
        if (!t) return;
        threads.set(t.id, t), key(t.id);
        heard(on, was, t);
      }
    }, no));
}

function heard(on, was, t) {
  const oops = (e) => pockon.log(`${e.message}`), r = t.pendingRuntimeRequest;
  if (was?.pendingRuntimeRequest && was.pendingRuntimeRequest.id !== r?.id) for (const [k, v] of cards) if (v.r.id === was.pendingRuntimeRequest.id) over(k);
  const mine = mineOf(t);
  // They went on in T3 Code itself: they are at the computer, and the thread is there now.
  if (mine && !child(t) && at(t.latestUserAuthoredMessageAt) > mine.at + 15_000) delete kept.mine[key(t.id)], save();
  if (r && was?.pendingRuntimeRequest?.id !== r.id) waiting(on, t, r).catch(oops);
  if (child(t)) return;
  if (mineOf(t) && RUNS.includes(t.status)) watch(on, t);
  if (t.latestRunId && t.latestRunCompletedAt && !RUNS.includes(t.status) && (was ? RUNS.includes(was.status) || was.latestRunId !== t.latestRunId : !!mineOf(t))) finished(on, t).catch(oops);
}

async function waiting(on, t, r) {
  const still = () => threads.get(t.id)?.pendingRuntimeRequest?.id === r.id;
  // Not asked from here: it waits for them to see it there, and calls when they did not.
  while (!mineOf(t) && Date.now() - at(r.createdAt) < NEAR) {
    await pockon.wait(5000);
    if (!still()) return;
  }
  if (!still() || (!mineOf(t) && at(root(threads.get(t.id)).lastVisitedAt) > at(r.createdAt))) return;
  for (const k of await requests(now ?? on, t)) if (first(k.id)) to(t, k);
}

async function finished(on, t) {
  const run = t.latestRunId, mine = !!mineOf(t), done = at(t.latestRunCompletedAt), mark = `done ${key(run)}`;
  unwatch(t.id);
  if (t.status === "interrupted" || t.status === "cancelled" || t.latestRunQuiet || kept.told.includes(mark)) return;
  if (!mine) {
    if (Date.now() - done > DAY / 4 || done - at(t.latestRunRequestedAt) < LONG) return;
    await pockon.wait(LEFT);
    t = threads.get(t.id);
    if (t?.latestRunId !== run || at(t.lastVisitedAt) >= done) return; // seen there, or it went on
  }
  if (mine && done < mineOf(t).at - 2000) return; // of before they spoke
  let p = await whole(now ?? on, t);
  // The files are counted a moment after the last word.
  for (let i = 0; i < 4 && p.turnItems.some((x) => x.type === "file_change" && x.runId === run) && !p.turnItems.some((x) => x.type === "checkpoint" && x.runId === run); i++) await pockon.wait(700), (p = await whole(now ?? on, t));
  if (!first(mark)) return;
  const base = { ...head(t), mine, took: Math.max(0, Math.round((done - at(t.latestRunRequestedAt)) / 1000)) };
  if (state(t) === "failed") return to(t, { type: "failed", ...base, ...trouble(t) });
  const plan = state(t) === "plan" && planOf(p);
  if (plan) return to(t, { type: "plan", ...base, ...cut(plan.markdown) });
  to(t, { type: "done", ...base, ...cut(answerOf(p, run)), ...changed(p, run) });
}
const trouble = (t) => ({ ...(t.lastErrorClass === "usage_limit" ? { limit: true } : {}), ...(at(t.usageLimitResetAt) > Date.now() ? { back: Math.round((at(t.usageLimitResetAt) - Date.now()) / 1000) } : {}), ...cut(t.lastError, 600) });
const planOf = (p) => p.plans.findLast((x) => x.kind === "proposed_plan" && x.status === "active");

/** What it does now, for the gadget that waits for it; not each step, since a battery pays for them. */
const watched = new Map();
function watch(on, t) {
  if (watched.get(t.id)?.on === on) return;
  unwatch(t.id);
  const w = { on, at: 0, last: "" };
  watched.set(t.id, w);
  w.stop = on.follow("subscribeThread", { threadId: t.id, acceptBoundedSnapshot: true, acceptCompactItemBodies: true }, (e) => {
    const i = e.kind === "event" && e.event.type === "turn-item.updated" && (e.event.payload?.turnItem ?? e.event.payload ?? e.event.turnItem);
    if (!i || i.status !== "running" || !mineOf(t)) return;
    const does = i.type === "command_execution" ? { does: "run", text: i.input } : i.type === "file_change" ? { does: "edit", text: i.fileName } : i.type === "web_search" ? { does: "search", text: "" } : i.type === "dynamic_tool" && !/^(AskUserQuestion|ExitPlanMode)$/.test(i.toolName) ? { does: "tool", text: i.toolName } : null;
    if (!does || w.last === i.id || Date.now() - w.at < 2000) return;
    (w.last = i.id), (w.at = Date.now());
    pockon.send({ type: "progress", ...head(t), does: does.does, text: short(does.text, 80) }, { key: `does ${key(t.id)}`, ttl: 60, gadget: mineOf(t).gadget });
  });
}
function unwatch(id) {
  watched.get(id)?.stop?.();
  watched.delete(id);
}

// ------------------------------------------------------------------ what the gadget asks

const command = (on, type, fields) => on.ask("dispatchCommand", { type, commandId: `command:pockon:${uuid()}`, ...fields });
function speaksFrom(t, gadget, from = Date.now()) {
  kept.mine[key(root(t).id)] = { gadget: gadget.id, at: from };
  kept.mine = Object.fromEntries(Object.entries(kept.mine).sort((a, b) => b[1].at - a[1].at).slice(0, 40));
  save();
}
const say = (on, t, words, more = {}) => {
  const mode = RUNS.includes(t.status) ? { type: "queue_after_active" } : { type: "start_immediately" };
  return command(on, "message.dispatch", { createdBy: "user", creationSource: "mobile", threadId: t.id, messageId: `message:pockon:${uuid()}`, text: words, attachments: [], dispatchMode: mode, ...more });
};
function fit(out, k) {
  while (size(JSON.stringify(out)) > FITS) out[k].pop();
  return out;
}
/** The request of a card, also of one shown before the service started again. */
async function asked(on, id, work) {
  if (!cards.has(id)) for (const t of [...threads.values()].filter((t) => t.pendingRuntimeRequest && (!work || key(root(t).id) === work))) await requests(on, t).catch(() => {});
  return cards.get(id);
}
/** T3 Code may have taken the answer from someone else a moment before. */
const respond = (on, k, fields) => command(on, "runtime-request.respond", { threadId: k.t, requestId: k.r.id, ...fields });
let places = [];

const ops = {
  async home() {
    await open();
    return fit({ works: list().slice(0, 24).map(row) }, "works");
  },
  async work({ id }) {
    const on = await open(), t = find(id);
    if (!t) return { gone: true };
    const asks = [...threads.values()].find((x) => x.pendingRuntimeRequest && root(x).id === t.id), p = await whole(on, t), s = asks ? state(asks) : state(t), plan = s === "plan" && planOf(p);
    const [k] = asks ? await requests(on, asks) : [];
    const step = p.turnItems.findLast((i) => i.status === "running" && i.type === "command_execution");
    const out = { ...row(t), state: s, ...(s === "failed" ? trouble(t) : cut(plan ? plan.markdown : answerOf(p) || p.turnItems.findLast((i) => i.type === "user_message")?.text, k ? 1200 : TEXT_MAX)),
      ...(s === "works" && step ? { now: short(step.input, 80) } : {}), ...(s === "done" ? changed(p, t.latestRunId) : {}) };
    return k ? { ...out, card: size(JSON.stringify(k)) + size(JSON.stringify(out)) < FITS ? k : { type: "elsewhere", id: k.id, ...head(t), text: "", big: true } } : out;
  },
  /** What waits for them now, the oldest first. */
  async waiting() {
    await open();
    const all = [...threads.values()].filter((t) => URGENT(state(t)) || (state(t) === "plan" && !child(t) && Date.now() - since(t) < DAY)).sort((a, b) => since(a) - since(b));
    return fit({ waits: all.slice(0, 12).map((t) => ({ id: head(t).work, title: head(t).title, asks: state(t) })) }, "waits");
  },
  async card({ id }) {
    const on = await open(), t = [...threads.values()].find((x) => x.pendingRuntimeRequest && key(root(x).id) === id);
    return (t && (await requests(on, t))[0]) || { gone: true };
  },
  async say({ id, text: said }, gadget) {
    const on = await open(), words = String(said ?? "").trim(), t = find(id);
    if (!words) throw new Error("nothing was said");
    if (!t) return { gone: true };
    speaksFrom(t, gadget);
    await say(on, t, words);
    return { work: id };
  },
  async stop({ id }) {
    const on = await open(), t = find(id);
    if (!t?.activeRunId) return { ok: true };
    await command(on, "run.interrupt", { threadId: t.id, runId: t.activeRunId });
    return { ok: true };
  },
  async decide({ id, work, yes, always }, gadget) {
    const on = await open(), k = await asked(on, id, work);
    if (!k || k.r.kind === "user_input") return { gone: true };
    speaksFrom(threads.get(k.t), gadget);
    await respond(on, k, { decision: yes !== true ? "decline" : always === true ? "acceptForSession" : "accept" });
    return over(id);
  },
  async answer({ id, work, answers }, gadget) {
    const on = await open(), k = await asked(on, id, work);
    if (!k?.questions) return { gone: true };
    const out = {};
    k.questions.forEach((q, i) => {
      const a = answers[i] ?? {}, picks = (a.picks ?? []).map((n) => q.options[n].value ?? q.options[n].label), own = String(a.text ?? "").trim();
      if (q.multiSelect) out[q.id] = own ? [...picks, own] : picks;
      else out[q.id] = own || picks[0];
      if (out[q.id] === undefined) throw new Error("a question has no answer");
    });
    speaksFrom(threads.get(k.t), gadget);
    await respond(on, k, { answers: out });
    return over(id);
  },
  /** The plan as it is: the same words that T3 Code's own button sends. */
  async build({ id }, gadget) {
    const on = await open(), t = find(id), plan = t && planOf(await whole(on, t));
    if (!plan) return { gone: true };
    speaksFrom(t, gadget);
    await command(on, "thread.interaction-mode.set", { threadId: t.id, interactionMode: "default" });
    await say(on, t, `PLEASE IMPLEMENT THIS PLAN:\n${plan.markdown.trim()}`, { sourcePlanRef: { threadId: t.id, planId: plan.id } });
    return { ok: true };
  },
  /** One that failed goes on from where it was. */
  async retry({ id }, gadget) {
    const on = await open(), t = find(id);
    if (t?.status !== "failed") return { gone: true };
    speaksFrom(t, gadget);
    // T3 Code resumes the run itself only after a limit; the others go on with a message, as its own page does.
    await say(on, t, "Continue where you left off.", t.lastErrorClass === "usage_limit" ? { manualContinuationOfRunId: t.latestRunId } : {});
    return { ok: true };
  },
  async places() {
    await open();
    const last = [...threads.values()].filter((t) => !child(t) && t.modelSelection).sort((a, b) => at(b.updatedAt) - at(a.updatedAt));
    const usual = last[0]?.modelSelection;
    places = [...projects.values()].filter((p) => !p.archivedAt).map((p) => {
      const t = last.find((x) => x.projectId === p.id);
      return { id: key(p.id), project: p, model: p.defaultModelSelection ?? t?.modelSelection ?? usual, mode: t?.runtimeMode ?? "approval-required", at: at(t?.updatedAt) };
    }).filter((p) => p.model).sort((a, b) => b.at - a.at);
    return fit({ places: places.slice(0, 16).map((p) => ({ id: p.id, title: short(p.project.title, 60), who: named(p.model.instanceId) })), ...(projects.size && !places.length ? { first: true } : {}) }, "places");
  },
  async new({ place: id, text: said }, gadget) {
    const on = await open(), words = String(said ?? "").trim();
    if (!places.length) await ops.places();
    const p = places.find((x) => x.id === id);
    if (!p || !words) throw new Error("no such place");
    const from = Date.now(), threadId = `thread:pockon:${uuid()}`;
    kept.mine[key(threadId)] = { gadget: gadget.id, at: from }, save(); // before its first news
    await on.ask("launchThread", { commandId: `command:pockon:${uuid()}`, creationSource: "mobile", threadId, projectId: p.project.id, title: short(words, 60), generateTitle: true, modelSelection: p.model, runtimeMode: p.mode, interactionMode: "default",
      workspaceStrategy: { type: p.project.defaultThreadEnvMode === "worktree" ? "worktree" : "root" }, initialMessage: { text: words, attachments: [] } });
    return { work: key(threadId), title: short(words, 60) };
  },
};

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
      if (e.message === "away" || e.message === "no line to T3 Code") return { away: true };
      throw e;
    }
  },
});
