// What a translator finds inside its box: `pockon`, and nothing else of the outside. Runs before the plugin's own code.
(() => {
  const out = globalThis.__out, waits = new Map(), streams = new Map();
  delete globalThis.__out;
  let last = 0, plugin = {};
  const tell = (m) => out(JSON.stringify(m));
  const call = (what, m) =>
    new Promise((yes, no) => {
      const id = ++last;
      waits.set(id, [yes, no]);
      tell({ ...m, what, id });
    });
  const pockon = {
    /** The plugin's side: { start(kept), ask(data, gadget), speakers(), told(data) }. */
    plugin: (p) => void (plugin = p),
    /** A request to the platform the person connected. Gives { status, body }; the login is added outside. */
    http: (path, { method = "GET", json } = {}) => call("http", { path, method, json }),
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
        tell({ what: "answer", id, error: String((e && e.message) || e) });
      }
    },
    back({ id, value, error }) {
      const w = waits.get(id);
      waits.delete(id);
      if (w) error === undefined ? w[0](value) : w[1](new Error(error));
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
