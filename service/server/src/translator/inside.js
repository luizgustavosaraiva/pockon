// What a translator finds inside its box: `pockon`, and nothing else of the outside. Runs before the plugin's own code.
(() => {
  const out = globalThis.__out, tool = globalThis.__tool, sockets = new Map(), waits = new Map(), streams = new Map();
  delete globalThis.__out;
  delete globalThis.__tool;
  let last = 0, plugin = {};
  const tell = (m) => out(JSON.stringify(m));
  const call = (what, m) =>
    new Promise((yes, no) => {
      const id = ++last;
      waits.set(id, [yes, no]);
      tell({ ...m, what, id });
    });
  // Bytes go out and come in as Uint8Array; what is not text or a number goes as its own buffer.
  const raw = (v) => (v instanceof Uint8Array ? (v.byteLength === v.buffer.byteLength ? v.buffer : v.slice().buffer) : v);
  const use = (name) => (...a) => {
    const r = tool(name, ...a.map(raw));
    return r instanceof ArrayBuffer ? new Uint8Array(r) : r;
  };
  // A text crosses as C's do, and stops at a zero: what has one inside goes in pieces.
  const cut = use("text"), whole = use("bytes");
  const bytes = (s) => {
    const parts = String(s).split("\0").map((p) => whole(p)), all = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, -1));
    let at = 0;
    for (const p of parts) all.set(p, at), (at += p.length + 1);
    return all;
  };
  const text = (b) => {
    const parts = [];
    for (let at = 0, end; at <= b.length; at = end + 1) (end = b.indexOf(0, at)) < 0 && (end = b.length), parts.push(cut(b.slice(at, end)));
    return parts.join("\0");
  };
  const base64 = use("base64"), unbase64 = use("unbase64");
  const pockon = {
    /** The plugin's side: { start(kept, secret), ask(data, gadget), speakers(), told(data), pair(code, name, server) }. */
    plugin: (p) => void (plugin = p),
    /** A request to the platform the person connected. Gives { status, body }; the login is added outside, unless `headers` brings one. */
    http: (path, { method = "GET", json, form, headers } = {}) => call("http", { path, method, json, form, headers }),
    /** A WebSocket with the platform: on("open"), on("message", text or bytes) and, once, on("closed", why, code). */
    socket: (at, { headers, on }) => {
      const id = ++last;
      sockets.set(id, on);
      tell({ what: "socket", id, at, headers });
      return {
        send: (data) => sockets.has(id) && tell(typeof data === "string" ? { what: "say", id, text: data } : { what: "say", id, base64: base64(data) }),
        close: () => sockets.delete(id) && tell({ what: "unsocket", id }),
      };
    },
    /** While pairing: the person's own server, as their code says. */
    server: (address) => call("server", { address }),
    /** The platform no longer takes what pairing gave: the person has to connect again. */
    over: () => tell({ what: "over" }),
    text, bytes, base64, unbase64,
    crypto: Object.freeze(Object.fromEntries(["random", "secret", "public", "shared", "signer", "verifier", "sign", "sha256", "hkdf", "seal", "open", "gunzip"].map((n) => [n, use(n)]))),
    /** Server-sent events: on(name, data) for each one, and on("closed") when it ends. */
    stream: (path, on) => {
      const id = ++last;
      streams.set(id, on);
      tell({ what: "stream", id, path });
      return () => streams.delete(id) && tell({ what: "unstream", id });
    },
    /** A message for the plugin on the person's gadgets. */
    send: (data, { gadget, key, ttl } = {}) => tell({ what: "send", data, gadget, key, ttl }),
    /** The person's gadgets with the plugin on: [{ id, name, language }]. */
    gadgets: () => call("gadgets", {}),
    /** For told() of the person's other connections of this plugin, on the same server. */
    tell: (data) => tell({ what: "tell", data }),
    /** How many minutes ahead of UTC a time zone ("America/Sao_Paulo") is at an instant. */
    offset: (zone, at) => call("offset", { zone, at }),
    wait: (ms) => call("wait", { ms }),
    /** A small state that start() gets back when the service starts again. */
    keep: (state) => tell({ what: "keep", state }),
    log: (text) => tell({ what: "log", text: String(text) }),
  };
  Object.defineProperty(globalThis, "pockon", { value: Object.freeze(pockon) });
  const act = {
    async call({ id, name, args }) {
      try {
        tell({ what: "answer", id, value: plugin[name] ? await plugin[name](...args) : null });
      } catch (e) {
        tell({ what: "answer", id, error: String((e && e.message) || e), say: e && e.say, needs: e && e.needs });
      }
    },
    back({ id, value, error }) {
      const w = waits.get(id);
      waits.delete(id);
      if (w) error === undefined ? w[0](value) : w[1](new Error(error));
    },
    heard({ id, name, text: said, base64: b, code }) {
      const on = sockets.get(id);
      if (name === "closed") sockets.delete(id);
      if (on) on(name, b === undefined ? said : unbase64(b), code);
    },
    event({ id, name, data }) {
      const on = streams.get(id);
      if (name === "closed") streams.delete(id);
      if (on) on(name, data);
    },
  };
  return (text) => {
    const m = JSON.parse(text);
    act[m.what](m);
  };
})();
