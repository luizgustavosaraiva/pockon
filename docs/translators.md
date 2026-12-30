# Translators

**English** · [Português](translators.pt-BR.md)

For a platform that has a way in for apps already, and nothing made for Pockon. Its plugin brings a file, `translator.js`,
that turns what the platform says into what the plugin draws, and back. It runs in Pockon's service, sealed. The person
installs the plugin, gives the address of their platform and connects: there is nothing else to install, and the platform
changes nothing.

A platform that speaks the plugin's words itself needs none: see [Connecting a platform](connecting-a-platform.md).

## An example

```js
pockon.plugin({
  start() {
    pockon.stream("/events", (name, data) => {
      if (name === "order") pockon.send({ title: JSON.parse(data).title });
    });
  },
  async ask({ order }) {
    const r = await pockon.http(`/orders/${order}`);
    return { state: JSON.parse(r.body).state };
  },
});
```

## What it has

It is plain JavaScript (no modules, no Node, no browser), up to 128 KB, with `pockon` and nothing else:

| Call | What it does |
|---|---|
| `pockon.plugin({ start, ask, speakers, told, pair })` | What the service calls. `start(kept)` when it begins; `ask(data, gadget)` when the plugin on the gadget calls `ask`, and what it returns is the answer (4096 bytes at most, in 15 seconds). `gadget` has its `id`: tell the person's other ones what was decided on it. `speakers()` for [who speaks](connecting-a-platform.md#who-speaks) |
| `pockon.http(path, { method, json, form, headers })` | A request to the platform, with a body in JSON or as a form. `headers` may have `authorization`, `dpop` and any `x-`: for the login that [a pairing](#a-pairing) gave, and then a 401 is only an answer. Gives `{ status, body }`, the body as text. 16 at once. `path` may be a whole address that [the package names](#a-pairing), and that one never gets the login |
| `pockon.stream(path, on)` | Server-sent events: `on(name, data)` for each one, and `on("closed")` at the end. It does not come back by itself. 4 at once |
| `pockon.socket(path, { headers, on })` | A WebSocket: `on("open")`, `on("message", data)`, with text or a `Uint8Array`, and `on("closed", why, code)` once. Gives `send(data)` and `close()`. `headers` may have `authorization` and any `x-`. It does not come back by itself. 4 at once |
| `pockon.crypto` | For a platform that encrypts end to end: `random(n)`, `secret()` and `public(secret)` for X25519 keys, `shared(secret, theirs)`, `signer()`, `verifier(key)` and `sign(key, data)` for ES256 on P-256 keys (32 bytes; the public half is x and y), `sha256(b)`, `hkdf(key, salt, info, n)` with SHA-256, `seal(key, iv, data, aad)` and `open(...)` for AES-256-GCM with the tag at the end (`open` gives null when it was changed), `gunzip(b)` |
| `pockon.bytes(text)`, `text(bytes)`, `base64(bytes)`, `unbase64(text)` | Between text and bytes |
| `pockon.send(data, { gadget, key, ttl })` | A message for the plugin, up to 4096 bytes, with the rules of [an event](connecting-a-platform.md#events). They arrive in the order they were sent |
| `pockon.gadgets()` | The person's gadgets with the plugin on: `[{ id, name, language }]` |
| `pockon.tell(data)` | Up to 16 KB for `told(data)` of the person's other connections of this plugin, on the same server: gadgets with a connection each. What was asked on one is then not told on the other |
| `pockon.keep(state)` | Up to 16 KB that `start` gets back when the service starts again |
| `pockon.wait(ms)`, `pockon.offset(zone, at)`, `pockon.log(text)` | A wait; the minutes a time zone is ahead of UTC; a line in the service's log |

## The box

- It runs in QuickJS inside WebAssembly, in a thread apart. It reaches no file, no secret, no other plugin and no network:
  only the calls above, which the service makes for it.
- Requests go only to the server the person connected and to the addresses the package names. A redirect is refused.
- **The login never goes in.** The service adds it to each request. The one exception is what [a pairing](#a-pairing) gave.
- 32 MB of memory and half a second a turn. One that goes past them is closed, and starts again later each time.
- A newer version of the plugin brings its translator with it. One without a signature never takes the place of a signed one.

## The login

With OAuth, as in [Connecting a platform](connecting-a-platform.md); `path` is not used. Or by a code that the platform
shows and the person types, in `connect.code`:

```json
"connect": {
  "server": "http://192.168.1.10:7337",
  "own_server": true,
  "code": {
    "path": "/pair",
    "send": { "code": "{code}", "name": "{gadget}" },
    "key": "key",
    "header": "cookie",
    "value": "session={key}"
  }
}
```

The service sends `send` by `POST` to `path`, with the code in the place of `{code}`, and keeps, encrypted, the field `key`
of the answer. It goes in `header` (`authorization`, `cookie` or `x-api-key`) as `value` says. The person may type the code
or paste a link with `?code=` in it. The text `connect_help` of the translations says where the platform shows it. In place of a value, `{gadget}` gives the name to show there: "Pockon", with the gadget's own name when the connection is for one gadget. A person may connect each gadget to an account of its own: each connection runs a translator of its own, and `pockon.gadgets()` and `pockon.send` see only its gadgets.

A 401 ends the connection, and the person is asked to connect again.

## A pairing

For a platform that encrypts end to end, whose code carries keys: only the translator can make the connection. In place of `code`:

```json
"connect": { "server": "https://relay.example.com", "pair": { "hosts": ["https://*.relay.example.com"] } }
```

`hosts` are the platform's other addresses, at most 4; `*.` stands for any name under one. The service calls `pair(code, name, server)`
with what the person pasted, up to 4096 letters, and it has 45 seconds. What it returns, up to 8 KB, is kept encrypted, goes to
`start(kept, secret)` and nowhere else. With `own_server`, `pockon.server(address)` inside `pair` says which server the code named; `server` is the one the person wrote, or the package's.
What `pair` throws goes to the log. For the person to read why, the error carries `say`, by language, up to 300 letters; with
`needs: "address"` the dashboard also opens the address field:

```js
throw Object.assign(new Error("no address"), { say: { en: "Write the address too.", "pt-BR": "Escreva também o endereço." }, needs: "address" });
```

When the platform no longer takes it, `pockon.over()` ends the connection and the person is asked to connect again.

## What the service must reach

The address has to answer to the service. One at `pockon.cubo.company` does not reach a platform that is only on the
person's computer; a service of the person's own, in the same network, does.
