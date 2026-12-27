// Between agentes.chat (github.com/agenteschat/agenteschat) and this plugin: it uses the platform's own MCP, the one any
// app may connect to, and speaks to the gadget in the words of main.c. It runs sealed in Pockon's service
// (docs/translators.md). The platform does not call back, so it asks: closely while an agent answers the person, now and
// then while something waits, and not at all when no gadget has the plugin. Connections have 5,000 calls a day.
// AGPL-3.0-only, as the plugin: the colors are the platform's (packages/ui/src/agent/engine.js).
(() => {
  const TEXT = 2600, FITS = 4000, BODY = 1500; // bytes: of one text, of a whole message to the gadget, of what an approval runs
  const DAY = 86400000, MINUTE = 60000;
  const CLOSE = 5000, FAR = 30000, LOOKS = 120000, LOOKS_CLOSE = 20000, BUSY = 10 * MINUTE; // how often it asks, in ms
  const DAILY = 4000; // past these calls in a day it asks four times less

  // agent id -> { channel, at, task: the message it still answers, seen: the last message told, mine: what was said here }
  let kept = { here: {}, told: [], channels: {} };
  const open = new Map(); // what waits for the person on the gadget: id -> { kind, agent, questions, question, block }
  const turns = new Map(), keys = new Set();
  let agents = [], zone = "UTC", line = "", active = 0, calls = 0, day = 0;

  // ---------------------------------------------------------------- texts

  const bytes = (s) => {
    let n = 0;
    for (const c of s) n += c.codePointAt(0) < 0x80 ? 1 : c.codePointAt(0) < 0x800 ? 2 : c.codePointAt(0) < 0x10000 ? 3 : 4;
    return n;
  };
  const size = (v) => bytes(JSON.stringify(v));
  function cut(text, room = TEXT) {
    let n = 0, out = "";
    for (const c of text) {
      if ((n += bytes(c)) > room) return { text: out, more: true };
      out += c;
    }
    return { text };
  }
  const save = () => pockon.keep(kept);
  /** Whether this goes to the gadget now: once, also after the service starts again. */
  function first(id) {
    if (kept.told.includes(id)) return false;
    kept.told = [...kept.told, id].slice(-80);
    save();
    return true;
  }

  // ---------------------------------------------------------------- the platform's tools

  async function tool(name, args = {}) {
    const today = Math.floor(Date.now() / DAY);
    if (today !== day) day = today, calls = 0;
    calls++;
    const r = await pockon.http("/mcp", { method: "POST", json: { jsonrpc: "2.0", id: calls, method: "tools/call", params: { name, arguments: args } } });
    if (r.status >= 300) throw new Error(`${name}: ${r.status}`);
    const { result, error } = JSON.parse(r.body);
    if (error) throw new Error(`${name}: ${error.message}`);
    if (result.isError) throw new Error((result.content && result.content[0] && result.content[0].text) || name);
    return result.structuredContent;
  }
  const read = async (what, args) => tool("read_workspace", { what, ...args });
  const waiting = async () => (await read("notifications", { query: "waiting", limit: 25 })).notifications.items;

  // ---------------------------------------------------------------- how they look

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const luminance = (c) => c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  function hsl(color) {
    const [r, g, b] = rgb(color).map((v) => v / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b), l = max - d / 2;
    const h = !d ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d ? (max - l) / Math.min(l, 1 - l) : 0, l];
  }
  const back = (h, s, l) => rgb(hex([0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  })));
  /** The two ends of a color of the person's own, as the platform draws it. */
  function ends(color) {
    const [h, s, own] = hsl(color);
    let l = Math.max(0.28, Math.min(0.55, own)), low = back(h, s, l);
    while (luminance(low) > 0.28 && l > 0.2) low = back(h, s, (l -= 0.01));
    let up = Math.min(0.78, l + 0.26), top = back(h, s, up);
    const between = () => low.map((v, i) => Math.round(v + (top[i] - v) * 0.5));
    while ((luminance(top) > 0.59 || luminance(between()) > 0.405) && up > l) top = back(h, s, (up -= 0.01));
    return [hex(top), hex(low)];
  }
  function look(a) {
    const v = a.appearance || {}, color = v.color || "sky", own = /^#[0-9a-f]{6}$/i.test(color);
    const accessory = v.accessory || (!a.appearance && a.handle === "lodi" ? "headset" : "none");
    return { color, eyes: v.eyes || "round", accessory, ...(own ? { ends: ends(color.toLowerCase()) } : {}) };
  }
  function list() {
    const out = { agents: agents.map((a) => ({ id: a.id, name: cut(a.name, 60).text, role: cut(a.role || "", 60).text, look: look(a) })) };
    while (size(out) > FITS) out.agents.pop();
    return out;
  }
  let listed = 0;
  async function load() {
    const all = [];
    for (let cursor, i = 0; i < 4; i++) {
      const r = await tool("list_agents", { limit: 25, ...(cursor ? { cursor } : {}) });
      all.push(...r.agents.filter((a) => a.can_message));
      if (!(cursor = r.next_cursor)) break;
    }
    agents = all.sort((a, b) => (b.handle === "lodi") - (a.handle === "lodi") || a.name.localeCompare(b.name));
    listed = Date.now();
    const before = line;
    line = JSON.stringify(list());
    if (before && before !== line) send({ type: "agents" }, "agents");
  }

  // ---------------------------------------------------------------- what goes to the gadget

  const send = (data, key) => pockon.send(data, { key, ttl: 6 * 3600 });
  function card(id, about, data, until) {
    open.set(id, about);
    if (!first(id)) return;
    active = Date.now();
    const left = until ? Math.round((Date.parse(until) - Date.now()) / 1000) : 6 * 3600;
    pockon.send({ ...data, id, agent: about.agent }, { ttl: Math.max(60, Math.min(6 * 3600, left)) });
  }
  const inApp = (id, agent, text) => card(id, { kind: "app", agent }, { type: "open_app", ...cut(text || "", 800) });
  /** It was decided, here or there. */
  function over(id) {
    if (open.delete(id)) send({ type: "decided", id });
  }
  /** Decided on one gadget: the person's others let go of it too. */
  async function others(id, gadget) {
    for (const g of await pockon.gadgets()) if (g.id !== gadget.id) await pockon.send({ type: "decided", id }, { gadget: g.id, ttl: 6 * 3600 });
  }

  function approval(a) {
    const p = a.params || {}, asked = a.tool === "request_approval" && typeof p.details === "string";
    const said = Object.entries(p).filter(([k]) => k !== "why").map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
    const body = asked ? p.details : said, words = a.untrusted_text || "";
    // Its text is the reason, a blank line and what it would do.
    const why = asked && words.endsWith(p.details) ? words.slice(0, words.length - p.details.length).trim() : typeof p.why === "string" ? p.why : asked ? "" : words;
    const data = { type: "approval", title: a.title, detail: cut(why, 600).text, body, decide: true };
    // Nobody approves what they cannot see whole.
    if (!a.can_decide || a.read_first || a.files || bytes(a.title) > 200 || cut(why, 600).more || bytes(body) > BODY || size(data) > FITS - 100) data.decide = false, data.body = "", data.title = cut(a.title, 200).text;
    card(a.id, { kind: "approval", agent: a.agent_id }, data, a.expires_at);
  }

  function question(n, agent) {
    const { questionId, messageId } = n.source, text = n.latest.text.untrusted_text;
    const data = { type: "question", text: "", questions: [{ text, choices: n.latest.suggestions || [] }], drop: true };
    if (size(data) > FITS - 100) return inApp(messageId, agent, text);
    card(messageId, { kind: "question", agent, question: questionId, questions: data.questions }, data);
  }

  /** A choice card or a poll under a message; false when it is another kind of file. */
  async function choices(id, agent, text) {
    const { content: c } = (await read("file", { id })).file;
    if (!c || (c.kind !== "choices" && c.kind !== "poll")) return false;
    const all = c.kind === "poll" ? [{ question: c.question, options: c.options.map((label) => ({ label })) }] : c.questions;
    const questions = all.map((q) => {
      const best = q.options.findIndex((o) => o.recommended);
      return { text: q.question, choices: q.options.map((o) => o.label), ...(best >= 0 ? { suggested: best } : {}) };
    });
    const data = { type: "question", ...cut(text, 1000), questions, ...(c.kind === "poll" ? { vote: {} } : {}) };
    if ((c.kind === "poll" && c.multiple) || size(data) > FITS - 100) inApp(id, agent, text);
    else card(id, { kind: c.kind, agent, questions }, data);
    return true;
  }

  // ---------------------------------------------------------------- hours

  // How many minutes ahead of UTC the gadget is, from its clock: minutes since Sunday. Places go by quarters of an hour.
  function clockOf(clock) {
    if (!Number.isInteger(clock) || clock < 0 || clock >= 10080) return;
    const now = new Date(), utc = (now.getUTCDay() * 24 + now.getUTCHours()) * 60 + now.getUTCMinutes();
    const ahead = Math.round(((((clock - utc) % 10080) + 15120) % 10080 - 5040) / 15) * 15;
    if (Math.abs(ahead) > 840 || ahead === kept.ahead) return; // past 14 hours its clock is wrong
    kept.ahead = ahead;
    save();
  }

  // The hours are the ones of the gadget's place; the workspace's zone says when they change there with summer.
  const moment = async (iso) => {
    const at = Date.parse(iso), today = await pockon.offset(zone, Date.now()), here = kept.ahead ?? today;
    const there = at + MINUTE * (here + (await pockon.offset(zone, at)) - today), now = Date.now() + MINUTE * here;
    const d = new Date(there), two = (n) => String(n).padStart(2, "0");
    return { in: Math.floor(there / DAY) - Math.floor(now / DAY), d: d.getUTCDate(), m: d.getUTCMonth() + 1, weekday: d.getUTCDay(), time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` };
  };

  let people = null;
  async function event(p) {
    const name = async ({ type, id }) => {
      if (type === "agent") return (agents.find((a) => a.id === id) || {}).name;
      people = people || new Map((await read("members", { limit: 50 })).items.map((m) => [m.userId, m.name]));
      return people.get(id);
    };
    const guests = await Promise.all((p.participants || []).map(name));
    const place = p.meeting ? { meet: "Google Meet", teams: "Microsoft Teams" }[p.meeting.platform] || p.location : p.location || "";
    const data = { type: "event", title: p.title, start: await moment(p.start), end: await moment(p.end), with: guests.map((g) => g || "?"), place, note: p.note || "", decide: true };
    // One that repeats, or is a call in a channel, says more than fits here.
    const whole = !p.callChannelId && (!p.rule || p.rule.freq === "once") && guests.every(Boolean) && size(data) <= FITS - 100;
    if (whole) card(p.id, { kind: "event", agent: p.agentId }, data);
    else inApp(p.id, p.agentId, p.title);
  }
  const events = async () => (await read("calendar", { to: new Date(Date.now() + 60 * DAY).toISOString() })).calendar.proposals.filter((p) => p.status === "pending");

  // ---------------------------------------------------------------- an agent's turn

  // What the platform writes itself, over a card or of a stop: the gadget has its own way to tell it.
  const OF_EVENT = /^Event proposal: /, OF_AGENT = /^Proposed a new agent, /, OF_APPROVAL = /^Approval request: /;
  // A reply that was stopped ends with a line of the platform's, in the person's language: only that line goes.
  const OF_STOP = /\n*\s*_(?:Stopped by|Interrompido por) [^\n]+_\s*$/;
  const unstopped = (t) => t.replace(OF_STOP, "");
  // What it writes for the agent alone, under the agent's name: of a stop, of a mention that woke nobody, of a call.
  const OF_NOTICE = /^(?:.{1,300} stopped your task .{0,200}?(?:while you worked on it|before it started|while it waited)\. What you |@\S+ wasn't woken by your mention: |\[(?:Missed|Answered) call: )/;
  const plain = (t) => !!unstopped(t).trim() && ![OF_EVENT, OF_AGENT, OF_APPROVAL, OF_NOTICE].some((x) => x.test(t));

  /** What an agent said, with its cards before its words. Whether words went: a card alone does not tell the gadget that the agent is done. */
  async function told(agent, messages) {
    const fresh = messages.filter((m) => !kept.told.includes(m.id));
    let spoke = false;
    if (fresh.some((m) => OF_AGENT.test(m.untrusted_text)))
      for (const n of (await waiting()).filter((n) => n.kind === "change_request" && fresh.some((m) => m.id === n.source.messageId))) {
        // The platform does not tell apps what the new agent would be told, so it is created there.
        card(n.source.messageId, { kind: "proposal", agent }, { type: "proposal", name: n.source.label || "", role: "", look: look({}), why: cut(n.latest.text.untrusted_text, 600).text, instructions: "", gets: [], decide: false });
      }
    const asks = fresh.filter((m) => OF_EVENT.test(m.untrusted_text)), pending = asks.length ? (await events()).filter((p) => p.agentId === agent) : [];
    for (const m of asks) {
      // An older one of the same title may still wait: this message's was made with it, and their ids (UUIDv7) begin with the time.
      const made = (id) => parseInt(id.replace("-", "").slice(0, 12), 16), apart = (p) => Math.abs(made(p.id) - made(m.id));
      const [p] = pending.filter((p) => m.untrusted_text === `Event proposal: ${p.title}`).sort((a, b) => apart(a) - apart(b));
      if (p) await event(p);
    }
    for (const m of fresh) {
      let asked = false;
      for (const f of m.attachments || []) asked = (await choices(f.id, agent, m.untrusted_text).catch(() => false)) || asked;
      if (!first(m.id)) continue;
      const text = cut(unstopped(m.untrusted_text));
      if (asked || !plain(m.untrusted_text)) continue;
      send({ type: "reply", agent, id: m.id, ...text, ...(m.truncated ? { more: true } : {}) });
      spoke = true;
    }
    return spoke;
  }

  // Why an agent that did not start yet waits, in main.c's words.
  const held = (detail) => (/computer/.test(detail) ? "computer" : /limit/.test(detail) ? "limit" : /answering/.test(detail) ? "provider" : "");

  /** Follows the answer to what the person said last, until it is over or waits for the person. */
  async function follow(agent) {
    const h = kept.here[agent], turn = (turns.get(agent) || 0) + 1, began = Date.now();
    if (!h || !h.task) return;
    turns.set(agent, turn);
    const task = h.task, mine = () => turns.get(agent) === turn && kept.here[agent] && kept.here[agent].task === task;
    const done = (status, code = "") => {
      delete kept.here[agent].task, save();
      if (status) send({ type: "ended", agent, status, code });
    };
    let said = "", late = 0;
    while (mine()) {
      let r;
      try {
        r = await tool("wait_for_reply", { task_id: task, timeout_seconds: 10 });
        late = 0;
      } catch (e) {
        if (!mine()) return;
        if (++late > 8) return pockon.log(`wait: ${e.message}`), done("failed");
        await pockon.wait(Math.min(2000 * 2 ** late, MINUTE));
        continue;
      }
      if (!mine()) return;
      active = Math.max(active, began);
      if (r.status === "still_running") {
        const why = held(r.detail || ""), does = typeof r.activity === "string" ? r.activity : "";
        if (why && why !== said) said = why, send({ type: "ended", agent, status: "waiting", code: why });
        else if (does && does !== said) said = does, send({ type: "progress", agent, text: cut(does, 200).text }, `does ${agent}`);
        // A long work is asked about less and less.
        if (Date.now() - began > 2 * MINUTE) await pockon.wait(why || Date.now() - began > BUSY ? FAR : CLOSE);
        continue;
      }
      if (r.status === "waiting_approval") {
        if (!r.approval_id) return inApp(`${task}+`, agent, "");
        const a = await tool("read_approvals", { what: "one", approval_id: r.approval_id });
        if (a.status === "pending") return approval(a);
        await pockon.wait(1000); // decided a moment ago: it is about to go on
        continue;
      }
      if (r.status === "waiting_input") {
        const n = (await waiting()).find((n) => n.kind === "agent_question" && n.source.channelId === h.channel);
        if (n) return question(n, agent);
        if (r.reply && kept.told.includes(r.reply.id)) {
          await pockon.wait(1000); // answered a moment ago
          continue;
        }
        // Something that only the app can give: a secret, where the person is.
        return r.reply ? inApp(r.reply.id, agent, r.reply.untrusted_text) : done("waiting");
      }
      if (r.status === "done") {
        const spoke = await told(agent, [...(r.earlier || []), ...(r.reply ? [r.reply] : [])]);
        return done(spoke ? "" : "done");
      }
      if (r.detail || r.error) pockon.log(`${r.status}: ${r.detail || r.error}`);
      return done(r.status === "canceled" ? "stopped" : "failed");
    }
  }
  const again = (agent) => follow(agent).catch((e) => pockon.log(`follow: ${e.message}`));

  // ---------------------------------------------------------------- what comes by itself

  /** What waited and was decided elsewhere, and what an agent says later in a conversation that is on the gadget. */
  async function sweep() {
    const all = (await read("notifications", { limit: 25 })).notifications.items, wait = all.filter((n) => n.waiting);
    const still = new Set(wait.flatMap((n) => [n.source.messageId, n.source.approvalId]));
    const proposals = [...open.values()].some((c) => c.kind === "event") ? new Set((await events()).map((p) => p.id)) : new Set();
    for (const [id, c] of [...open]) {
      if (c.kind === "approval" || c.kind === "question" || c.kind === "proposal" ? still.has(id) : c.kind === "event" ? proposals.has(id) : true) continue;
      over(id);
      if (c.kind !== "event" && c.kind !== "proposal" && kept.here[c.agent] && kept.here[c.agent].task) again(c.agent);
    }
    for (const [agent, h] of Object.entries(kept.here)) {
      if (h.task) continue;
      const news = all.filter((n) => n.source.channelId === h.channel && !kept.told.includes(n.source.messageId || "") && Date.parse(n.updatedAt) > h.at);
      if (!news.length) continue;
      const { messages } = await tool("read_conversation", { channel_id: h.channel, limit: 15 });
      const mine = messages.map((m) => m.author.kind).lastIndexOf("person");
      // The person went on in the app: the conversation is there now.
      if (mine >= 0 && messages[mine].id !== h.mine) {
        delete kept.here[agent], save();
        continue;
      }
      for (const n of news) {
        if (n.kind === "approval" && n.source.approvalId) approval(await tool("read_approvals", { what: "one", approval_id: n.source.approvalId }));
        else if (n.kind === "agent_question" && n.source.questionId) question(n, agent);
      }
      const later = messages.slice(mine + 1).filter((m) => m.author.kind === "agent");
      const shown = new Set(news.map((n) => n.source.messageId));
      for (const m of later) if (!shown.has(m.id)) continue; else if (!open.has(m.id)) await told(agent, [m]);
      h.at = Math.max(h.at, ...news.map((n) => Date.parse(n.updatedAt))), save();
    }
  }

  async function watch() {
    for (let swept = Date.now(); ; await pockon.wait(4000)) {
      const now = Date.now(), busy = now - active < BUSY, slow = calls > DAILY ? 4 : 1;
      const looks = now - listed > slow * (busy ? LOOKS_CLOSE : LOOKS), news = now - swept > slow * (busy ? CLOSE : FAR) && (open.size || Object.keys(kept.here).length);
      if (!looks && !news) continue;
      try {
        if (!(await pockon.gadgets()).length) {
          await pockon.wait(FAR);
          continue;
        }
        if (looks) await load();
        if (news) swept = now, await sweep();
      } catch (e) {
        pockon.log(`watch: ${e.message}`);
        await pockon.wait(FAR);
      }
    }
  }

  // ---------------------------------------------------------------- what the plugin asks (main.c)

  async function channel(agent) {
    if (!kept.channels[agent]) {
      for (let cursor, i = 0; i < 6; i++) {
        const r = await tool("list_channels", { kind: "dms", ...(cursor ? { cursor } : {}) });
        for (const d of r.dms) if (d.with && d.with.kind === "agent") kept.channels[d.with.id] = d.id;
        if (kept.channels[agent] || !(cursor = r.next_cursor)) break;
      }
      save();
    }
    return kept.channels[agent];
  }
  /** The conversation is on the gadget from now on, and this is what it waits for. */
  function here(agent, at, task) {
    kept.channels[agent] = at;
    delete kept.here[agent]; // the newest goes last, and the oldest leaves
    kept.here[agent] = { channel: at, task, mine: task, at: Date.now() };
    for (const old of Object.keys(kept.here).slice(0, -40)) delete kept.here[old];
    for (const old of Object.keys(kept.channels).slice(0, -60)) delete kept.channels[old];
    active = Date.now(), save();
    again(agent);
  }
  const letters = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const ops = {
    async agents({ clock }) {
      clockOf(clock);
      if (Date.now() - listed > 3000) await load();
      return list();
    },
    async say({ agent, key, text }) {
      if (key && keys.has(key)) return {};
      // The platform knows the key too: said twice, it is one message.
      const r = await tool("send_to_agent", { agent, message: cut(text, 7900).text, wait_seconds: 0, ...(key ? { idempotency_key: `pockon-${key}`.slice(0, 64) } : {}) });
      keys.add(key);
      if (keys.size > 100) keys.delete(keys.values().next().value);
      // What it asked is answered by these words.
      for (const [id, c] of [...open]) if (c.agent === agent && c.kind === "question") over(id);
      here(agent, r.channel.id, r.task_id);
      return {};
    },
    async stop({ agent }) {
      const at = await channel(agent);
      const { tasks } = await tool("list_recent_tasks", { scope: "working" });
      if (kept.here[agent]) delete kept.here[agent].task, save();
      turns.set(agent, (turns.get(agent) || 0) + 1);
      // One that ended meanwhile is what the person wanted.
      for (const t of tasks) if (t.agent.id === agent && t.channel.id === at) await tool("agent_lifecycle", { action: "stop_run", run_id: t.run_id }).catch(() => {});
      send({ type: "ended", agent, status: "stopped" });
      return {};
    },
    async decide({ id, yes }) {
      const c = open.get(id);
      await tool("approvals", { action: yes ? "approve" : "refuse", approval_ids: [id] });
      open.delete(id);
      if (c && kept.here[c.agent]) kept.here[c.agent].at = Date.now(), again(c.agent);
      active = Date.now();
      return {};
    },
    async create({ id, yes }) {
      if (yes) throw new Error("this one is created in the app"); // the gadget did not show all of it
      await tool("agent_lifecycle", { action: "deny_proposal", message_id: id });
      open.delete(id);
      return {};
    },
    async card({ id, yes }) {
      await tool("work", { action: yes ? "event_confirm" : "event_dismiss", fields: { id } });
      open.delete(id);
      return {};
    },
    // Nobody answers it: it closes in the app too, and the agent goes on without it.
    async drop({ id }) {
      const c = open.get(id);
      if (!c || c.kind !== "question") throw new Error("the question is over");
      await tool("approvals", { action: "dismiss_question", question_id: c.question });
      open.delete(id);
      if (kept.here[c.agent]) kept.here[c.agent].at = Date.now(), again(c.agent);
      return {};
    },
    async answer({ id, answers }) {
      const c = open.get(id);
      if (!c || !c.questions) throw new Error("the question is over");
      const given = c.questions.map((q, i) => {
        const a = answers[i] || {}, own = (a.text || "").trim();
        const pick = a.pick !== undefined ? a.pick : own ? q.choices.findIndex((x) => letters(x) === letters(own)) : -1;
        return { q, pick, words: pick >= 0 ? q.choices[pick] : own };
      });
      const [one] = given;
      if (c.kind === "question") {
        try {
          await tool("approvals", { action: "answer_question", question_id: c.question, ...(one.pick >= 0 ? { choice: one.words } : { text: one.words }) });
        } catch (e) {
          if (one.pick >= 0 || !one.words) throw e;
          // Answered in the app a moment ago: what the person said here is not lost.
          return ops.say({ agent: c.agent, key: id, text: one.words });
        }
        open.delete(id);
        if (kept.here[c.agent]) kept.here[c.agent].at = Date.now(), again(c.agent);
      } else if (c.kind === "poll") {
        if (one.pick < 0) throw new Error("a vote takes one of the options");
        await tool("chat_actions", { action: "vote", block_id: id, option_ids: [one.pick] });
        open.delete(id);
      } else {
        // Picks alone answer the card; the person's own words go as a message, which the agent goes on from.
        const own = given.some((g) => g.pick < 0), words = given.map((g) => (given.length > 1 ? `${g.q.text} ${g.words}` : g.words)).join("\n");
        const about = { idempotency_key: `pockon-${id}` };
        if (own) {
          const r = await tool("send_to_agent", { agent: c.agent, message: cut(words, 7900).text, wait_seconds: 0, ...about });
          open.delete(id), here(c.agent, r.channel.id, r.task_id);
        } else {
          const r = await tool("chat_actions", { action: "answer", block_id: id, option_ids: given.map((g) => g.pick), ...about });
          open.delete(id), here(c.agent, await channel(c.agent), r.message_id);
        }
      }
      active = Date.now();
      return {};
    },
    async last({ agent, clock }) {
      clockOf(clock);
      const at = await channel(agent);
      if (!at) return {};
      const { messages } = await tool("read_conversation", { channel_id: at, limit: 20 });
      const mine = messages.map((m) => m.author.kind).lastIndexOf("person"), q = messages[mine];
      const a = messages.slice(mine + 1).reverse().find((m) => m.author.kind === "agent" && plain(m.untrusted_text));
      if (!q && !a) return {};
      return { ...(q ? { asked: cut(q.untrusted_text, 700).text } : {}), ...(a ? { ...cut(unstopped(a.untrusted_text)), ...(a.truncated ? { more: true } : {}) } : {}), at: await moment((a || q).sent_at) };
    },
  };

  pockon.plugin({
    start(state) {
      if (state && state.here) kept = { ...kept, ...state };
      read("settings").then((r) => (zone = r.settings.timezone || "UTC")).catch(() => {});
      for (const agent of Object.keys(kept.here)) if (kept.here[agent].task) again(agent);
      watch();
    },
    async ask(data, gadget) {
      const op = data && Object.prototype.hasOwnProperty.call(ops, data.op) && ops[data.op];
      if (!op) throw new Error("unknown op");
      const id = data.id, was = open.has(id), answer = await op(data);
      if (was && !open.has(id)) others(id, gadget).catch((e) => pockon.log(`others: ${e.message}`));
      return answer;
    },
    async speakers() {
      if (!agents.length) await load();
      return agents.slice(0, 64).map(({ id, name }) => ({ id, name: name.slice(0, 80) }));
    },
  });
})();
