// Between Tucano (github.com/eduwxyz/tucano) and this plugin: it speaks to Tucano as its own phone app does (a stream of
// events and calls beside it), and to the gadget in the words of main.c. It runs sealed in Pockon's service
// (docs/translators.md). Tucano 0.9.1.
(() => {
  const COLORS = { sky: "#3b9eea", indigo: "#5b6cf0", violet: "#8b5cf6", rose: "#e5557a", amber: "#e3a008", green: "#22a35a", teal: "#14a3a3", graphite: "#5d6470" };
  const TEXT = 2600, FITS = 4000; // bytes: of one text, and of a whole message to the gadget
  const OVER = { done: 1, stopped: 1, limit_reached: 1, failed: 1, interrupted: 1, paused: 1 };

  const agents = new Map(), routines = new Map(), approvals = new Map();
  const asked = new Map(); // the questions on the gadget: message id -> message
  const cards = new Map(); // the proposals on the gadget: card id -> { message: its id, open: (message) => whether it still waits }
  const settling = new Map(); // the replies that ended with proposals a moment ago: message id -> message
  const services = new Map(), skills = new Map(); // id -> name
  const told = new Set(), keys = new Set(); // what was already sent, and the plugin's requests already done
  const shown = new Map(); // message id -> the words that went with its question, not to be said again
  const mine = new Map(); // conversation -> what the person just said there on the gadget: { from, text, id: of its message once it came }
  const recent = new Map(); // the last replies and questions, wherever they were: message id -> message
  const wrote = new Map(), unread = new Map(); // conversation -> when the person last wrote there in the app, and what they have not seen
  const places = new Map(); // agent -> their one conversation with the person. Tuca has several: Tucano says which, each time
  const convs = new Map(), people = new Map(), lasts = new Map(); // conversation id -> it; person id -> name; conversation id -> { by, text, at }, what was said last
  const jobs = new Map(), open = new Map(), titles = new Map(); // what each reply came to; the ones that wait for the person; what each request is about
  let kept = { here: {}, on: {}, away: {}, at: 0, told: [] }; // here: the conversations whose last words came from a gadget; on: which one; away: from a gadget with a connection of its own
  let line = "", calls = new Map(), last = 0, ready = null, me = "", zone = "UTC";

  // ---------------------------------------------------------------- texts

  const bytes = (s) => {
    let n = 0;
    for (const c of s) n += c.codePointAt(0) < 0x80 ? 1 : c.codePointAt(0) < 0x800 ? 2 : c.codePointAt(0) < 0x10000 ? 3 : 4;
    return n;
  };
  function cut(text, room = TEXT) {
    let n = 0, out = "";
    for (const c of text) {
      if ((n += bytes(c)) > room) return { text: out, more: true };
      out += c;
    }
    return { text };
  }
  const some = (set, v) => {
    if (set.has(v)) return false;
    set.add(v);
    if (set.size > 300) set.delete(set.values().next().value);
    return true;
  };

  /** Whether what waits for the person goes to the gadget now: once, also after the service starts again. */
  function first(v) {
    if (kept.told.includes(v)) return false;
    kept.told = [...kept.told, v].slice(-60);
    pockon.keep(kept);
    return true;
  }

  // ---------------------------------------------------------------- the line to Tucano

  const wait = (ms) => pockon.wait(ms);
  function rpc(method, params = {}) {
    const id = ++last, at = line;
    return new Promise((yes, no) => {
      if (!at) return no(new Error("no line"));
      calls.set(id, { yes, no });
      pockon.http(`/rpc?c=${encodeURIComponent(at)}`, { method: "POST", json: { id, method, params } }).then(
        (r) => r.status >= 300 && (calls.delete(id), no(new Error(`${method}: ${r.status}`))),
        (e) => (calls.delete(id), no(e)),
      );
    });
  }
  /** For what the person did, that may come while the line comes back. */
  async function live(method, params) {
    for (let i = 0; i < 40 && !ready; i++) await wait(250);
    await ready;
    return rpc(method, params);
  }

  function connect(tries) {
    let since = Date.now();
    pockon.stream("/events", (name, data) => {
      if (name === "hello") {
        line = data;
        ready = begin();
        ready.catch((e) => pockon.log(`start: ${e.message}`));
      } else if (name === "closed") {
        line = "", ready = null;
        for (const c of calls.values()) c.no(new Error("the line fell"));
        calls.clear();
        const again = Date.now() - since > 60000 ? 0 : tries + 1;
        wait(Math.min(1000 * 2 ** again, 60000)).then(() => connect(again));
      } else if (name === "message") {
        const m = JSON.parse(data);
        if (m.event) return on(m.event);
        if (m.notify) return void notified(m.notify);
        const c = calls.get(m.id);
        calls.delete(m.id);
        if (c) m.error ? c.no(new Error(m.error)) : c.yes(m.result);
      }
    });
  }

  async function begin() {
    const s = await rpc("snapshot");
    me = s.you, zone = (s.settings && s.settings.timeZone) || s.zone || "UTC";
    for (const m of [convs, people, lasts, jobs, open, titles]) m.clear();
    for (const c of s.conversations || []) convs.set(c.id, c);
    for (const p of s.people || []) people.set(p.id, p.name);
    for (const m of [...s.messages].sort((a, b) => a.at - b.at)) note(m);
    places.clear(), agents.clear(), routines.clear(), approvals.clear(), services.clear(), skills.clear();
    unread.clear();
    for (const c of s.conversations || []) unread.set(c.id, c.unread || 0);
    for (const c of s.connectors || []) services.set(c.id, c.name);
    for (const k of s.skills || []) skills.set(k.id, k.name);
    for (const a of s.agents) agents.set(a.id, slim(a));
    for (const r of s.routines) routines.set(r.id, r);
    for (const a of s.approvals) if (a.state === "pending") approvals.set(a.id, a);
    if (!kept.at) remember(Date.now()); // connected just now: nothing from before is news
    // What was over while the line was down.
    for (const m of [...s.messages].sort((a, b) => a.at - b.at)) if (m.run && ((m.run.endedAt || m.at) > kept.at || waits(m))) message(m);
    for (const a of approvals.values()) approval(a);
    for (const r of routines.values()) {
      const m = tellsMe(r) && s.messages.find((m) => m.id === r.lastMessageId);
      if (m && m.run && !m.run.noNews && m.run.endedAt > kept.at) message(m, true);
    }
  }

  // ---------------------------------------------------------------- who they are

  function seed(text) {
    let h = 2166136261;
    for (const c of unescape(encodeURIComponent(text))) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
  }
  // An outline as Tucano writes it when somebody saves the agent: lines with both numbers, two places after the point. The
  // package's drawings go by this text, and one that was never saved may have it in another form.
  const TAKES = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7, Z: 0 };
  function outline(path) {
    let x = 0, y = 0, x0 = 0, y0 = 0, out = "";
    for (const [, c, rest] of path.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
      const n = (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number), takes = TAKES[c];
      if (takes === undefined || (takes ? !n.length || n.length % takes : n.length)) return path;
      if (c === "Z") { out += "Z", x = x0, y = y0; continue; }
      for (let i = 0; i < n.length; i += takes) {
        let to = n.slice(i, i + takes), as = c === "M" && i ? "L" : c;
        if (c === "H") to = [to[0], y], as = "L";
        if (c === "V") to = [x, to[0]], as = "L";
        [x, y] = to.slice(-2);
        if (as === "M") x0 = x, y0 = y;
        out += as + to.map((v) => String(Math.round(v * 100) / 100 || 0)).join(" ");
      }
    }
    return out || path;
  }
  function look(a) {
    const color = a.customColor || COLORS[a.color] || COLORS.sky, v = a.avatar;
    if (a.kind === "tuca") return { finish: "tuca", color: "#FF8C24" };
    if (a.picture || !v || (!a.avatarFinish && v.id === "tucano-face")) return { finish: "plain", color };
    const finish = a.avatarFinish === "felt" ? "plush" : a.avatarFinish === "glass" ? "glass" : "flat", e = v.eyes;
    return { finish, color, id: String(v.id).slice(0, 30), of: seed(outline(v.body.path)), eyes: [e.x, e.y, e.spacing, e.scale] };
  }
  const slim = (a) => ({
    id: a.id, name: a.name, role: a.role || "", gone: !!(a.archived || a.deleted), tuca: a.kind === "tuca", look: look(a), path: (a.avatar && a.avatar.body.path) || "",
  });
  const present = () => [...agents.values()].filter((a) => !a.gone).sort((a, b) => b.tuca - a.tuca);
  function list() {
    const all = present();
    const agent = ({ id, name, role, look }) => ({ id, name: cut(name, 60).text, role: cut(role, 60).text, look });
    let out = { agents: all.map(agent) };
    while (bytes(JSON.stringify(out)) > FITS) out.agents.pop();
    return out;
  }

  // ---------------------------------------------------------------- what goes to the gadget

  const send = (data, key) => pockon.send(data, { key, ttl: 6 * 3600 });
  /** To the gadget where the person said the last words of this conversation. */
  const sendIn = (conversation, data, ttl = 6 * 3600) => pockon.send(data, { ttl, ...(kept.on[conversation] ? { gadget: kept.on[conversation] } : {}) });
  function remember(at) {
    if (at > kept.at) kept.at = at;
    pockon.keep(kept);
  }
  const waits = (m) => m.run && (m.run.status === "waiting_input" || m.run.stepsOpen === true) && !m.run.cancelled;

  function questions(m) {
    const r = m.run, all = r.questions && r.questions.length ? r.questions : r.question ? [{ question: r.question, kind: "text" }] : [];
    return all.map((q) => {
      const o = { text: q.question, choices: q.kind === "text" ? [] : (q.options || []).map((x) => x.label) };
      const best = (q.options || []).findIndex((x) => x.recommended);
      if (q.kind === "multiple") o.many = true;
      if (best >= 0 && !q.nextSteps) o.suggested = best;
      return o;
    });
  }

  /** Decided on one gadget: the person's others let go of it too. */
  async function others(id, gadget) {
    for (const g of await pockon.gadgets()) if (g.id !== gadget.id) await pockon.send({ type: "decided", id }, { gadget: g.id, ttl: 6 * 3600 });
  }

  const head = (s) => (s || "").trim().slice(0, 2000);
  /** Whether this message of the person is the one they said on the gadget. The next one there is of the app. */
  function ours(m) {
    const e = mine.get(m.conversationId);
    if (!e || e.id) return !!e && e.id === m.id;
    if (Date.now() - e.from > 15000 || m.at < e.from - 5000 || (e.text && head(e.text) !== head(m.text))) return false;
    e.id = m.id;
    return true;
  }

  /** The card of what it asks: from here on the gadget may answer it. */
  function question(m) {
    const all = questions(m), id = m.id, agent = m.author.id;
    if (!all.length) return null;
    asked.set(id, m);
    shown.set(id, m.text || "");
    if (shown.size > 60) shown.delete(shown.keys().next().value);
    const card = { type: "question", id, agent, ...cut(m.text || "", 1200), questions: all, drop: true };
    if (bytes(JSON.stringify(card)) > FITS) card.text = "", card.more = true;
    return bytes(JSON.stringify(card)) > FITS ? { type: "open_app", id, agent, text: cut(all[0].text, 600).text } : card;
  }

  /** `called`: Tucano calls the person to it, so it goes to the gadget even when the talk is not there. */
  function message(m, called = false) {
    if (m.author.kind === "person" && m.author.id === me) {
      if (ours(m)) return;
      wrote.set(m.conversationId, Math.max(m.at, wrote.get(m.conversationId) || 0));
      // The person went on in the app: the conversation is there now.
      if (kept.here[m.conversationId] && m.at > kept.at) delete kept.here[m.conversationId], pockon.keep(kept);
      if (kept.away[m.conversationId]) delete kept.away[m.conversationId], pockon.keep(kept);
      return;
    }
    const r = m.run;
    if (r && r.status === "working") told.delete(`e ${m.id}`); // tried again, or gone on with: what it comes to is news
    const doer = does.get(m.conversationId);
    if (doer && doer.m.id === m.id) doer.m = m; // what waits to be told is told only while it still works
    if (asked.has(m.id) && !waits(m)) asked.delete(m.id), send({ type: "decided", id: m.id });
    for (const [id, c] of cards) if (c.message === m.id && !c.open(m)) cards.delete(id), send({ type: "decided", id });
    if (!r || m.author.kind !== "agent") return;
    if (waits(m) || OVER[r.status]) {
      recent.delete(m.id), recent.set(m.id, m);
      if (recent.size > 30) recent.delete(recent.keys().next().value);
    }
    if (!kept.here[m.conversationId] && !called) return;
    const agent = m.author.id, id = m.id;
    if (waits(m)) {
      const card = question(m);
      return card && first(id) ? sendIn(m.conversationId, card) : undefined;
    }
    if (r.status === "working") return doing(m);
    if (!OVER[r.status]) return;
    if (settling.has(id)) return void settling.set(id, m);
    if (told.has(`e ${id}`)) return;
    if (r.status !== "done" || !waiting(m)) return over(m);
    // Tucano says that Tuca is done, and only then puts in what he may change by himself: what still waits after it is for the person.
    settling.set(id, m);
    wait(SETTLES).then(() => {
      const last = settling.get(id);
      settling.delete(id), over(last);
    });
  }

  // What it does now, in Tucano's own words ("Reading the page"), as its app shows. Not each change: a gadget's battery pays for it.
  const PACE = 1500, does = new Map(); // conversation -> { m: the last of its message, said, at, soon }
  const THINKS = ["Pensou", "Pensando", "Pausou", "Thought", "Thinking", "Paused"];
  const idle = (x) => x.work === "think" || THINKS.includes(x.label);
  function doing(m) {
    const at = m.conversationId;
    if (kept.here[at] === CHANNEL && (m.run.depth || 0) > 1) return; // the agents among themselves
    const d = does.get(at) || { said: "", at: 0, seen: 0, soon: false };
    if (d.m && d.m.id !== m.id) d.said = "", d.seen = 0;
    d.m = m;
    does.delete(at), does.set(at, d);
    if (does.size > 60) does.delete(does.keys().next().value);
    if (d.soon) return;
    d.soon = true;
    wait(Math.max(50, d.at + PACE - Date.now())).then(async () => {
      const g = (await pockon.gadgets()).find((g) => g.id === kept.on[at]), now = d.m, work = (now.run.steps || []).filter((x) => !idle(x));
      // One that was quick is still told, once.
      const step = work.filter((x) => x.status === "running").pop() || (work.length > d.seen && work[work.length - 1]);
      d.soon = false;
      if (now.run.status !== "working" || !kept.here[at]) return;
      d.seen = work.length;
      // Nothing to say of it: the gadget says that it thinks.
      const text = step ? cut(oneLine(step.label), 200).text : (now.text || "").trim() ? (WORDS[g && g.language] || WORDS.en).writes : "";
      if (text === d.said) return;
      d.said = text, d.at = Date.now();
      pockon.send({ type: "progress", agent: now.author.id, text }, { key: `does ${now.author.id}`, ttl: 60, ...(kept.on[at] ? { gadget: kept.on[at] } : {}) });
    }).catch((e) => ((d.soon = false), pockon.log(`doing: ${e.message}`)));
  }

  function over(m) {
    const r = m.run, agent = m.author.id, id = m.id, tell = (data) => sendIn(m.conversationId, data);
    if (!some(told, `e ${id}`)) return;
    remember(r.endedAt || m.at);
    if (kept.here[m.conversationId] === CHANNEL && (r.depth || 0) > 1) return; // the agents among themselves
    if (r.noNews) return tell({ type: "ended", agent, status: "done" });
    if (r.status === "done") {
      proposals(m);
      for (const x of r.routineIds || []) routine(routines.get(x), agent, m.conversationId);
      if (shown.get(id) === (m.text || "")) return; // its words went with the question; the answer to it is another message
      if ((m.text || "").trim()) return tell({ type: "reply", id, agent, talk: m.conversationId, ...cut(m.text) });
      return tell({ type: "ended", agent, status: "done" });
    }
    if (r.status === "failed") return tell({ type: "ended", id, agent, status: "failed", code: "", why: cut(r.error || "", 300).text });
    if (r.status === "limit_reached") return tell({ type: "ended", id, agent, status: "waiting", code: "limit" });
    if ((m.text || "").trim() && r.status === "paused") tell({ type: "reply", id, agent, talk: m.conversationId, ...cut(m.text) });
    tell({ type: "ended", ...(r.status === "stopped" ? {} : { id }), agent, status: r.status });
  }

  // ---------------------------------------------------------------- what an agent proposes

  const SETTLES = 1200, MOST = 4; // ms; and how many cards of one reply go to the gadget
  const draft = (m) => (m.run && m.run.agentDraft && !m.run.agentDraft.state ? m.run.agentDraft : null);
  const proposed = (m) => (m.run && (m.run.proposals || (m.run.proposal ? [m.run.proposal] : []))) || [];
  const waiting = (m) => !!draft(m) || proposed(m).some((p) => !p.state);

  const EFFORTS = ["low", "medium", "high", "xhigh"], MODELS = { sonnet: "Sonnet", opus: "Opus", fable: "Fable", haiku: "Haiku" };
  const level = (v) => ({ is: v === "read" || v === "read_write" ? v : "none" });
  const words = (v) => (v ? String(v) : { is: "none" }), onOff = (v) => ({ is: v ? "on" : "off" });
  const thousands = (n) => (n >= 1e6 && n % 1e5 === 0 ? `${n / 1e6}M` : n >= 1000 && n % 1000 === 0 ? `${n / 1000}k` : String(n));
  // How each change to an agent is told. One that is not here is decided in the app.
  const FIELDS = {
    name: ["name", words], role: ["role", words], instructions: ["instructions", words], handle: ["handle", (v) => (v ? `@${v}` : { is: "none" })],
    color: ["color", (v) => (COLORS[v] ? { is: v } : words(v))], modelId: ["model", (v) => words(MODELS[v] || v)], fallbackModelId: ["reserve", (v) => words(MODELS[v] || v)],
    effort: ["effort", (v) => (EFFORTS.includes(v) ? { is: v } : words(v))], limit: ["limit", (v) => (typeof v === "number" ? thousands(v) : { is: "none" })],
    web: ["web", (v) => onOff(v !== false)], computer: ["computer", onOff], browser: ["browser", onOff],
  };
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  /** The card of a change to an agent that exists, or null when the gadget cannot show all of it. */
  function change(p) {
    const a = agents.get(p.agentId), before = p.before || {}, changes = [];
    if (!a) return null;
    const row = (field, from, to, about = "") => same(from, to) || changes.push({ who: a.name, field, about, from, to });
    for (const [key, to] of Object.entries(p.changes || {})) {
      if (key === "grants") {
        const was = before.grants || {};
        for (const id of new Set([...Object.keys(was), ...Object.keys(to)])) row("permissions", level(was[id]), level(to[id]), services.get(id) || id);
      } else if (FIELDS[key]) row(FIELDS[key][0], FIELDS[key][1](before[key]), FIELDS[key][1](to));
      else return null;
    }
    for (const x of p.skills || []) row("skill", onOff(!x.on), onOff(x.on), skills.get(x.skillId) || x.skillId);
    // main.c keeps up to 400 bytes of a value and 80 of what it is about.
    const fits = changes.every((c) => bytes(c.about) < 80 && [c.from, c.to].every((v) => typeof v !== "string" || bytes(v) < 400));
    return changes.length && fits ? { type: "settings", changes } : null;
  }
  const fresh = (color) => ({ finish: "plain", color: COLORS[color] || COLORS.sky });
  function team(p) {
    const gets = new Set(p.channel ? [`#${p.channel.name}`] : []);
    for (const a of p.agents) for (const id of Object.keys(a.grants || {})) gets.add(services.get(id) || id);
    return { type: "team", agents: p.agents.map((a) => ({ name: a.name, does: a.role, look: fresh(a.color) })), gets: [...gets] };
  }

  // One card for each thing the person decides. What does not fit whole on the gadget is decided in the app, on one card for all of it.
  function proposals(m) {
    for (const p of (m.run.proposals || [m.run.proposal]))
      if (p && p.kind === "routine" && p.state === "applied" && p.auto) routine(routines.get(p.appliedId), m.author.id, m.conversationId);
    for (const card of cardsOf(m)) sendIn(m.conversationId, card);
  }
  function cardsOf(m) {
    const agent = m.author.id, d = draft(m), all = proposed(m), mine = [], app = [], out = [];
    const put = (id, card, open) => (cards.set(id, { message: m.id, open }), out.push({ ...card, id, agent }));
    if (d) {
      const card = { type: "proposal", name: d.name, role: d.role, look: fresh(d.color), why: d.reason || "", instructions: d.instructions, decide: true };
      card.gets = Object.entries(d.grants || {}).map(([id, level]) => ({ name: services.get(id) || id, level }));
      if (bytes(JSON.stringify(card)) > FITS - 100) Object.assign(card, { gets: [], instructions: cut(d.instructions, 1200).text, decide: false });
      put(m.id, card, draft);
    }
    all.forEach((p, i) => {
      if (p.state) return;
      const card = p.kind === "team" ? team(p) : p.kind === "agent" ? change(p) : null;
      if (card && bytes(JSON.stringify(card)) <= FITS - 100) mine.push([i, { ...card, decide: true }]);
      else app.push(i);
    });
    if (mine.length > MOST) app.push(...mine.splice(0).map(([i]) => i));
    for (const [i, card] of mine) put(`${m.id}:${i}`, card, (now) => !(proposed(now)[i] || { state: "gone" }).state);
    const why = app.map((i) => all[i].reason).filter(Boolean).join("\n");
    if (app.length) put(`${m.id}:+`, { type: "open_app", text: cut(why, 800).text }, (now) => app.some((i) => proposed(now)[i] && !proposed(now)[i].state));
    return out;
  }

  function approval(a, called = false) {
    if (a.state !== "pending") {
      if (approvals.delete(a.id)) send({ type: "decided", id: a.id });
      return;
    }
    approvals.set(a.id, a);
    if ((!kept.here[a.conversationId] && !called) || !first(a.id)) return;
    sendIn(a.conversationId, approvalCard(a), Math.max(60, Math.min(6 * 3600, Math.round((a.expiresAt - Date.now()) / 1000) || 3600)));
  }
  const toolName = (a) => a.tool.replace(/[_-]+/g, " ");
  function approvalCard(a) {
    const said = Object.entries(a.args || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
    const body = [a.why, a.checked, ...said].filter(Boolean).join("\n");
    const card = { type: "approval", id: a.id, agent: a.agentId, title: toolName(a), detail: a.account ? `${a.connectorName}, ${a.account}` : a.connectorName, body, decide: true };
    if (a.highRisk) card.risk = true;
    if (bytes(JSON.stringify(card)) > FITS || bytes(body) > TEXT) card.decide = false, card.body = "";
    return card;
  }

  // ---------------------------------------------------------------- what Tucano tells a phone

  const tellsMe = (r) => (r.scope === "channel" ? (r.watchers || []).includes(me) : !r.owner || r.owner === me);

  // They wrote it in the app a moment ago and saw what came: they are there, and the gadget keeps quiet, as the app's own
  // page does. Later, the page may only have been left open: they may have gone.
  const AWAY = 120000;
  const there = (at) => Date.now() - (wrote.get(at) || 0) < AWAY && unread.get(at) === 0;

  /** Tucano chose the person and the moment, as for its phone app. What the gadget can show whole, or answer, goes as that. */
  async function notified(n) {
    await wait(SETTLES + 300); // its message comes on the same line, and may still change
    const at = n.conversationId;
    if (at && there(at)) {
      if (n.kind !== "approval" && n.kind !== "question") return;
      while (there(at)) await wait(5000); // what waits for them calls, once they seem gone
      const still = n.kind === "approval" ? [...approvals.values()].some((a) => a.conversationId === at) : [...recent.values()].some((m) => m.conversationId === at && waits(m));
      if (!still) return;
    }
    const works = [...routines.values()].some((r) => r.conversationId === at && (n.title || "").endsWith(` · ${r.name}`));
    // Tucano calls each of the person's devices; what they asked on another gadget is told there. A routine that came by
    // itself is told on all of them.
    const away = at && ["done", "failed", "question", "approval"].includes(n.kind) && kept.away[at];
    if (away && (!works || away === RUN)) {
      if (works && n.kind !== "question" && n.kind !== "approval") kept.away[at] = 1, pockon.keep(kept);
      return;
    }
    if (at && n.kind === "approval") {
      const all = [...approvals.values()].filter((a) => a.conversationId === at);
      if (all.length) return all.forEach((a) => approval(a, true));
    }
    if (at && (works || n.kind === "done" || n.kind === "question")) {
      const m = recent.get(n.messageId) || [...recent.values()].reverse().find((m) => m.conversationId === at && (n.kind === "question" ? waits(m) : OVER[m.run.status]));
      if (m && !(m.run.status === "done" && m.run.noNews)) return message(m, true);
    }
    if (n.title || n.body) sendIn(at, { type: "news", title: cut(n.title || "Tucano", 90).text, ...cut(n.body || "", 480) });
  }

  // ---------------------------------------------------------------- routines

  const WORDS = {
    en: { days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], every: "Every day", work: "Monday to Friday", once: "Once", month: (d) => `Every month, day ${d}`, at: "at", and: "and",
      week: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], today: "Today", tomorrow: "Tomorrow", yesterday: "Yesterday", date: (d, m) => `${m}/${d}`,
      ago: (n) => (n < 1 ? "just now" : n < 60 ? `${n} min ago` : `${Math.floor(n / 60)} h ago`), you: "You", trigger: "When something happens", off: "Off", last: "Last time", good: "it worked", bad: "it failed", never: "Has not run yet",
      writes: "Writing the answer", waits: "Waiting for you", decide: "To decide", none: "Nothing now", talks: "Talks", news: (n) => `${n} with news`, noNews: "Nothing new", routines: "Routines", next: "Next:", noRoutines: "None is on",
      done: "Today", works: (n) => (n === 1 ? "1 job done" : `${n} jobs done`), noWorks: "Nothing yet", approve: "Approve", question: "Question", proposal: "Proposal", create: (n) => `Create ${n}?`, team: (n) => `Create ${n} agents?`,
      change: (n) => `Change ${n}?`, idea: "An idea", failed: "It failed", paused: "It stopped for you to say if it goes on.", limit: "The AI plan reached its limit.", cut: "It was cut in the middle.", wrong: "Something went wrong.", empty: "Nothing said yet." },
    "pt-BR": { days: ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"], every: "Todo dia", work: "De segunda a sexta", once: "Uma vez", month: (d) => `Todo mês, dia ${d}`, at: "às", and: "e",
      week: ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"], today: "Hoje", tomorrow: "Amanhã", yesterday: "Ontem", date: (d, m) => `Dia ${d}/${m}`,
      ago: (n) => (n < 1 ? "agora" : n < 60 ? `há ${n} min` : `há ${Math.floor(n / 60)} h`), you: "Você", trigger: "Quando algo acontece", off: "Desligada", last: "Última vez", good: "deu certo", bad: "falhou", never: "Ainda não rodou",
      writes: "Escrevendo a resposta", waits: "Esperam você", decide: "Para decidir", none: "Nada agora", talks: "Conversas", news: (n) => `${n} com novidade`, noNews: "Nada novo", routines: "Rotinas", next: "Próxima:", noRoutines: "Nenhuma ligada",
      done: "Hoje", works: (n) => (n === 1 ? "1 trabalho pronto" : `${n} trabalhos prontos`), noWorks: "Nada ainda", approve: "Aprovar", question: "Pergunta", proposal: "Proposta", create: (n) => `Criar ${n}?`, team: (n) => `Criar ${n} agentes?`,
      change: (n) => `Mudar ${n}?`, idea: "Uma ideia", failed: "Falhou", paused: "Parou para você dizer se continua.", limit: "O limite do plano acabou.", cut: "Foi interrompido no meio.", wrong: "Algo deu errado.", empty: "Nada dito ainda." },
  };
  function when(s, w) {
    const times = s.times && s.times.length ? s.times : [s.time], days = [...s.days].sort();
    const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} ${w.and} ${a[a.length - 1]}` : a[0] || "");
    const which = s.once ? w.once : s.monthDay ? w.month(s.monthDay) : days.length === 7 ? w.every : days.join() === "1,2,3,4,5" ? w.work : list(days.map((d) => w.days[d]));
    return `${which}, ${w.at} ${list(times)}`;
  }
  const DAY = 86400000;
  // How many minutes ahead of UTC the gadget is, from its clock: minutes since Sunday. Places go by quarters of an hour.
  function aheadOf(clock) {
    if (!Number.isInteger(clock) || clock < 0 || clock >= 10080) return null;
    const now = new Date(), utc = (now.getUTCDay() * 24 + now.getUTCHours()) * 60 + now.getUTCMinutes();
    const ahead = Math.round(((((clock - utc) % 10080) + 15120) % 10080 - 5040) / 15) * 15;
    return Math.abs(ahead) <= 840 ? ahead : null;  // else its clock is wrong
  }
  // The hour of the schedule is the person's, and `nextAt` is the world's: the difference is where the person is.
  function next(r) {
    const times = r.schedule.times && r.schedule.times.length ? r.schedule.times : [r.schedule.time], of = r.nextAt % DAY;
    const far = times.map((t) => (((Number(t.slice(0, 2)) * 60 + Number(t.slice(3))) * 60000 - of + 1.5 * DAY) % DAY) - DAY / 2);
    // With several hours, the one that gives a whole quarter of an hour, as every place in the world has.
    const zone = far.find((z) => Math.abs(z) % 900000 < 60000) || far[0];
    const there = new Date(r.nextAt + zone), days = Math.floor((r.nextAt + zone) / DAY) - Math.floor((Date.now() + zone) / DAY);
    const two = (n) => String(n).padStart(2, "0");
    return { in: days, d: there.getUTCDate(), m: there.getUTCMonth() + 1, weekday: there.getUTCDay(), time: `${two(there.getUTCHours())}:${two(there.getUTCMinutes())}` };
  }
  async function routine(r, agent, conversation) {
    if (!r || !r.enabled || r.trigger || !r.nextAt || !some(told, `r ${r.id} ${r.nextAt}`)) return;
    const on = kept.on[conversation];
    for (const g of (await pockon.gadgets()).filter((g) => !on || g.id === on))
      pockon.send({ type: "routine", id: r.id, agent, title: cut(r.name, 200).text, when: when(r.schedule, WORDS[g.language] || WORDS.en), next: next(r), decide: true }, { gadget: g.id });
  }

  // ---------------------------------------------------------------- what happens there

  function on(e) {
    if (e.type === "message") note(e.message), message(e.message);
    else if (e.type === "messages_removed") for (const id of e.ids) jobs.delete(id), open.delete(id);
    else if (e.type === "conversation") unread.set(e.conversation.id, e.conversation.unread || 0), convs.set(e.conversation.id, e.conversation);
    else if (e.type === "conversation_removed") places.clear(), convs.delete(e.id);
    else if (e.type === "people") for (const p of e.people) people.set(p.id, p.name);
    else if (e.type === "approval") approval(e.approval);
    else if (e.type === "connector") services.set(e.connector.id, e.connector.name);
    else if (e.type === "skill") skills.set(e.skill.id, e.skill.name);
    else if (e.type === "routine") routines.set(e.routine.id, e.routine);
    else if (e.type === "routine_removed") routines.delete(e.id) && send({ type: "decided", id: e.id });
    else if (e.type === "agent" || e.type === "agent_removed") {
      const id = e.type === "agent" ? e.agent.id : e.id, before = agents.get(id), after = e.type === "agent" ? slim(e.agent) : null;
      after ? agents.set(id, after) : agents.delete(id);
      if (JSON.stringify(before) !== JSON.stringify(after || undefined)) send({ type: "agents" }, "agents");
    }
  }

  // ---------------------------------------------------------------- what the plugin asks (main.c)

  const place = async (agent) => {
    const a = agents.get(agent);
    if (!a) throw new Error("no such agent");
    if (a.tuca) return (await live("ensureTuca", {})).conversationId;
    if (!places.has(agent)) places.set(agent, await live("openDm", { agentId: agent }));
    return places.get(agent);
  };
  const RUN = 2; // in `kept.away`: a routine or a job that was started there; 1: words
  /** On another gadget of the person's, with a connection of its own: its answer is told there, not here. */
  function elsewhere({ me: who, conversation, text }) {
    if (me && who !== me) return;
    mine.set(conversation, { from: Date.now(), text });
    delete kept.here[conversation], delete kept.on[conversation], delete kept.away[conversation];
    kept.away[conversation] = text === NOT_SAID ? RUN : 1;
    for (const old of Object.keys(kept.away).slice(0, -60)) delete kept.away[old];
    pockon.keep(kept);
  }
  function here(conversation, agent, gadget, text) {
    mine.set(conversation, { from: Date.now(), text });
    if (pockon.tell) pockon.tell({ me, conversation, text: text && head(text) }); // a service from before 0.3.1 has none
    delete kept.away[conversation];
    delete kept.here[conversation]; // the newest goes last, and the oldest leaves
    kept.here[conversation] = agent, kept.on[conversation] = gadget.id;
    for (const old of Object.keys(kept.here).slice(0, -60)) delete kept.here[old];
    for (const old of Object.keys(kept.on)) if (!kept.here[old]) delete kept.on[old];
    remember(Date.now());
  }

  // ---------------------------------------------------------------- the menu: what waits, the talks, the routines, today

  const CHANNEL = "#", NOT_SAID = "\0"; // in `kept.here`, for a place of several agents; and words that no message of the person has
  const oneLine = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const saidAt = (m) => (m.run && m.run.endedAt) || m.at;
  const whoIn = (c) => (c && c.kind === "dm" ? c.name : "");
  const byOf = (a, w) => (a.id === me ? w.you : a.kind === "agent" ? (agents.get(a.id) || {}).name || "" : people.get(a.id) || "");
  function nameOf(c, w) {
    if (!c) return "";
    if (c.kind === "dm") return c.title || (agents.get(c.name) || {}).name || "";
    if (c.pair) return people.get(((c.people || []).find((p) => p.id !== me) || {}).id) || w.talks;
    return c.label || c.name;
  }
  const wordsOf = async (gadget) => WORDS[((await pockon.gadgets()).find((g) => g.id === gadget.id) || {}).language] || WORDS.en;
  /** ms from UTC to the hours of the gadget's place. */
  const offset = async (clock) => 60000 * (aheadOf(clock) ?? (await pockon.offset(zone, Date.now())));
  const daysTo = (at, ahead) => Math.floor((at + ahead) / DAY) - Math.floor((Date.now() + ahead) / DAY);
  /** "Hoje, às 18:00", "Segunda, às 09:00"; `only`: the day alone. */
  function day(at, ahead, w, only) {
    const d = new Date(at + ahead), n = daysTo(at, ahead), two = (v) => String(v).padStart(2, "0");
    const which = n === 0 ? w.today : n === 1 ? w.tomorrow : n === -1 ? w.yesterday : n > 1 && n < 7 ? w.week[d.getUTCDay()] : w.date(d.getUTCDate(), d.getUTCMonth() + 1);
    return only ? which : `${which}, ${w.at} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
  }
  const worked = (r) => (r.steps || []).some((x) => x.status !== "running" && !idle(x));

  /** Every message, also of what the gadget has nothing to do with: only what the menu shows of it stays. */
  function note(m) {
    const r = m.run, by = m.author.kind, id = m.id, put = (to, v, most) => { to.delete(id), to.set(id, v); if (to.size > most) to.delete(to.keys().next().value); };
    if (by === "person" && m.title) put(titles, cut(m.title, 90).text, 200);
    if (by === "routine" && m.routine) put(titles, cut(m.routine.name, 90).text, 200);
    const was = lasts.get(m.conversationId);
    if (!m.threadId && (by === "person" || by === "agent") && (m.text || "").trim() && !(r && r.status === "working") && !(was && was.at > saidAt(m)))
      lasts.set(m.conversationId, { by: m.author, text: cut(oneLine(m.text), 120).text, at: saidAt(m) });
    if (!r || by !== "agent") return;
    if (waits(m) || (r.status === "done" && waiting(m))) put(open, m, 40);
    else open.delete(id);
    if (!OVER[r.status]) return void jobs.delete(id);
    put(jobs, {
      agent: m.author.id, at: m.conversationId, when: saidAt(m), status: r.status, why: cut(oneLine(r.error), 300).text, goes: r.status === "paused" || (r.status !== "limit_reached" && worked(r)),
      of: r.replyTo, text: cut(oneLine((m.text || "").replace(/[#*_`>|]+/g, " ")), 90).text, mine: !r.noNews && (r.depth || 0) <= 1 && (!r.by || r.by === me),
    }, 300);
  }

  function waitsFor(w) {
    const out = [];
    for (const a of approvals.values()) out.push({ id: a.id, agent: a.agentId, title: toolName(a), note: w.approve, tone: "yellow" });
    for (const m of open.values()) {
      const agent = m.author.id, tone = "yellow";
      if (waits(m)) { const q = questions(m)[0]; if (q) out.push({ id: m.id, agent, title: q.text, note: w.question, tone }); continue; }
      const d = draft(m), all = proposed(m);
      for (const c of cardsOf(m)) {
        const p = all[Number(c.id.split(":")[1])] || {};
        out.push({ id: c.id, agent, title: d && c.id === m.id ? w.create(d.name) : p.kind === "team" ? w.team(p.agents.length) : p.kind === "agent" && agents.get(p.agentId) ? w.change(agents.get(p.agentId).name) : w.idea, note: w.proposal, tone });
      }
    }
    return out;
  }
  const today = (ahead) => [...jobs.entries()].filter(([, j]) => j.mine && j.status !== "stopped" && daysTo(j.when, ahead) === 0 && (j.status !== "done" || j.text)).sort((a, b) => b[1].when - a[1].when);
  // The ones that are on by when they run next, and then the ones that are off, the newest first.
  const turnOf = (r) => (r.enabled ? r.nextAt || 8e15 : 9e15 - (r.createdAt || 0) / 1e6);
  const onFirst = () => [...routines.values()].filter(tellsMe).sort((a, b) => turnOf(a) - turnOf(b));
  const lists = {
    menu(w, ahead) {
      const n = waitsFor(w).length, news = [...convs.values()].filter((c) => !c.archived && c.unread).length, next = onFirst()[0], done = today(ahead).filter(([, j]) => j.status === "done").length;
      return [
        { id: "waits", mark: "waits", title: w.waits, note: n ? w.decide : w.none, ...(n ? { end: n } : {}) },
        { id: "talks", mark: "talks", title: w.talks, note: news ? w.news(news) : w.noNews },
        { id: "routines", mark: "routines", title: w.routines, note: next && next.enabled && next.nextAt ? `${w.next} ${day(next.nextAt, ahead, w).toLowerCase()}` : w.noRoutines },
        { id: "today", mark: "today", title: w.done, note: done ? w.works(done) : w.noWorks },
      ];
    },
    waits: waitsFor,
    talks: (w) =>
      [...convs.values()].filter((c) => !c.archived && (c.kind === "channel" || (agents.get(c.name) && !agents.get(c.name).gone && lasts.has(c.id))))
        .sort((a, b) => (lasts.get(b.id) || { at: 0 }).at - (lasts.get(a.id) || { at: 0 }).at)
        .map((c) => {
          const l = lasts.get(c.id), by = l && byOf(l.by, w), room = c.kind === "channel" && !c.pair;
          return { id: c.id, ...(whoIn(c) ? { agent: c.name } : { mark: "talks" }), title: room ? `# ${nameOf(c, w)}` : nameOf(c, w), note: l ? (by ? `${by}: ${l.text}` : l.text) : w.empty, ...(c.unread ? { end: c.unread } : {}) };
        }),
    routines: (w, ahead) =>
      onFirst().map((r, i) => ({
        id: r.id, agent: r.agentId, title: r.name, note: !r.enabled ? w.off : r.trigger || !r.nextAt ? w.trigger : day(r.nextAt, ahead, w), ...(!r.enabled ? { tone: "dim" } : !i ? { tone: "orange" } : {}),
      })),
    today: (w, ahead) =>
      today(ahead).map(([id, j]) => {
        const who = (agents.get(j.agent) || {}).name || "", ok = j.status === "done";
        return { id: ok ? j.at : id, agent: j.agent, title: ok ? titles.get(j.of) || j.text : w.failed, note: `${who}, ${w.ago(Math.floor((Date.now() - j.when) / 60000))}`, ...(ok ? {} : { tone: "red" }) };
      }),
  };

  const ops = {
    async agents() {
      if (!ready) await live("snapshot");
      await ready;
      return list();
    },
    async say({ agent, talk, key, text }, gadget) {
      if (key && !some(keys, key)) return {};
      try {
        const conversationId = talk || (await place(agent));
        if (talk) agent = whoIn(convs.get(talk)) || CHANNEL;
        here(conversationId, agent, gadget, text);
        await live("sendMessage", { conversationId, text });
      } catch (e) {
        keys.delete(key), places.delete(agent); // it may be said again
        throw e;
      }
      return {};
    },
    async stop({ agent }, gadget) {
      const s = await live("snapshot"), at = s.messages.filter((m) => m.author.id === agent && kept.here[m.conversationId] && m.run && !OVER[m.run.status]);
      // The engine may take a while to let go: for the person it is over now.
      for (const m of at) some(told, `e ${m.id}`), await live("stopRun", { messageId: m.id });
      pockon.send({ type: "ended", agent, status: "stopped" }, { gadget: gadget.id, ttl: 6 * 3600 });
      return {};
    },
    async decide({ id, yes }) {
      await live("decideApproval", { id, decision: yes ? "approved" : "refused" });
      return {};
    },
    async create({ id, yes }) {
      if (yes) await live("createFromDraft", { messageId: id });
      else await live("settleDraft", { messageId: id });
      return {};
    },
    // A change or a team that an agent proposed. Or a routine that is already on: yes is "fine", no turns it off.
    async card({ id, yes }) {
      const at = /^(.+):(\d+)$/.exec(id), r = routines.get(id);
      if (at && !r) {
        await live(yes ? "applyProposal" : "dismissProposal", { messageId: at[1], index: Number(at[2]) });
        return {};
      }
      if (!yes && r) await live("saveRoutine", { routine: { ...r, enabled: false } });
      return {};
    },
    async answer({ id, answers }, gadget) {
      const m = asked.get(id), kinds = m ? questionsOf(m) : [];
      if (!m) throw new Error("the question is over");
      here(m.conversationId, m.author.id, gadget);
      for (let index = 0; index < answers.length; index++) {
        const a = answers[index], text = kinds[index] === "text";
        const answer = a.text !== undefined ? (text ? { text: a.text } : { chosen: [], other: a.text }) : { chosen: a.picks || [a.pick] };
        await live("answerDecision", { messageId: id, index, answer });
      }
      asked.delete(id);
      await live("submitDecisions", { messageId: id });
      return {};
    },
    // Nobody answers it: it closes in the app too, and does not wake the agent.
    async drop({ id }) {
      await live("cancelQuestion", { messageId: id });
      asked.delete(id);
      return {};
    },
    async last({ agent, clock }) {
      const conversationId = await place(agent);
      const { messages } = await live("olderMessages", { conversationId, before: Date.now() + 60000 });
      const all = messages.filter((m) => m.conversationId === conversationId).sort((a, b) => a.at - b.at);
      const mineAt = all.map((m) => m.author.kind).lastIndexOf("person"), q = all[mineAt];
      const a = all.slice(mineAt + 1).reverse().find((m) => m.author.kind === "agent" && (m.text || "").trim());
      if (!q && !a) return {};
      const ahead = 60000 * (aheadOf(clock) ?? (await pockon.offset(zone, (a || q).at))), at = new Date((a || q).at + ahead);
      const two = (n) => String(n).padStart(2, "0");
      return {
        ...(q ? { asked: cut(q.text, 700).text } : {}),
        ...(a ? cut(a.text) : {}),
        at: { in: Math.floor(at / DAY) - Math.floor((Date.now() + ahead) / DAY), d: at.getUTCDate(), m: at.getUTCMonth() + 1, weekday: at.getUTCDay(), time: `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}` },
      };
    },
    async list({ of, clock }, gadget) {
      if (!ready) await live("snapshot");
      await ready;
      const w = await wordsOf(gadget), rows = lists[of] ? lists[of](w, await offset(clock)) : [];
      const out = { rows: rows.slice(0, 24).map((r) => ({ ...r, title: cut(oneLine(r.title), 90).text, note: cut(oneLine(r.note), 90).text })) };
      while (bytes(JSON.stringify(out)) > FITS) out.rows.pop();
      return out;
    },
    /** What waits for the person, as the card it would have come as. */
    async open({ id }) {
      const a = approvals.get(id), m = open.get(id) || open.get(id.split(":")[0]);
      const card = a ? approvalCard(a) : m && (waits(m) ? question(m) : cardsOf(m).find((c) => c.id === id));
      if (!card) throw new Error("it is over");
      first(id);
      return card;
    },
    /** The last things said there, from the oldest. */
    async talk({ id }, gadget) {
      const w = await wordsOf(gadget), c = convs.get(id), { messages } = await live("olderMessages", { conversationId: id, before: Date.now() + 60000 });
      const said = messages.filter((m) => m.conversationId === id && (m.text || "").trim() && (m.author.kind === "person" || m.author.kind === "agent")).sort((a, b) => saidAt(a) - saidAt(b));
      const out = { title: nameOf(c, w), agent: whoIn(c), lines: [] };
      for (const m of said.slice(-12).reverse()) {
        const line = { by: byOf(m.author, w), ...(m.author.id === me ? { me: true } : {}), ...cut(m.text, out.lines.length ? 700 : 1500) };
        out.lines.unshift(line);
        if (bytes(JSON.stringify(out)) > FITS) { out.lines.shift(); break; }
      }
      live("markRead", { conversationId: id }).catch(() => {});
      return out;
    },
    async routine({ id, clock }, gadget) {
      const r = routines.get(id), w = await wordsOf(gadget), ahead = await offset(clock);
      if (!r) throw new Error("the routine is gone");
      const job = jobs.get(r.lastMessageId), came = job ? `, ${job.status === "done" ? w.good : w.bad}` : "";
      return { agent: r.agentId, title: cut(r.name, 200).text, when: r.trigger ? w.trigger : when(r.schedule, w), was: r.lastAt ? `${w.last}: ${day(r.lastAt, ahead, w, true).toLowerCase()}${came}` : w.never, on: !!r.enabled };
    },
    async turn({ id, on }) {
      const r = routines.get(id);
      if (!r) throw new Error("the routine is gone");
      routines.set(id, await live("saveRoutine", { routine: { ...r, enabled: !!on } }) || { ...r, enabled: !!on });
      return {};
    },
    async run({ id }, gadget) {
      const r = routines.get(id);
      if (!r) throw new Error("the routine is gone");
      here(r.conversationId, whoIn(convs.get(r.conversationId)) || CHANNEL, gadget, NOT_SAID); // what it comes to is told where it was asked
      await live("runRoutine", { id });
      return {};
    },
    /** A job that stopped. */
    async stopped({ id }, gadget) {
      const j = jobs.get(id), w = await wordsOf(gadget);
      if (!j) throw new Error("it is gone");
      return { agent: j.agent, why: j.status === "limit_reached" ? w.limit : j.status === "paused" ? w.paused : j.status === "interrupted" ? w.cut : j.why || w.wrong };
    },
    async go({ id }, gadget) {
      const j = jobs.get(id);
      if (!j) throw new Error("it is gone");
      here(j.at, whoIn(convs.get(j.at)) || CHANNEL, gadget, NOT_SAID);
      await live(j.goes ? "continueRun" : "retryRun", { messageId: id });
      return {};
    },
    async face({ agent }) {
      const a = agents.get(agent);
      // The gadget draws a plain face when the outline is more than it takes.
      return { path: a && bytes(a.path) < FITS - 50 ? a.path : "" };
    },
  };
  const questionsOf = (m) => (m.run.questions && m.run.questions.length ? m.run.questions.map((q) => q.kind) : ["text"]);

  pockon.plugin({
    start(state) {
      if (state && state.here) kept = { told: [], on: {}, away: {}, ...state };
      connect(0);
    },
    async ask(data, gadget) {
      const op = data && Object.prototype.hasOwnProperty.call(ops, data.op) && ops[data.op];
      if (!op) throw new Error("unknown op");
      const id = data.id, was = asked.has(id), answer = await op(data, gadget);
      if (was && !asked.has(id)) others(id, gadget).catch((e) => pockon.log(`others: ${e.message}`));
      return answer;
    },
    told: elsewhere,
    async speakers() {
      await ready;
      return present().slice(0, 64).map(({ id, name }) => ({ id, name: name.slice(0, 80) }));
    },
  });
})();
