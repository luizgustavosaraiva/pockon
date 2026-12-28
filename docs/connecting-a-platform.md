# Connecting a platform

**English** · [Português](connecting-a-platform.pt-BR.md)

How a platform (a chat, an ERP, a monitoring system) talks to its plugin on the gadget. For whoever writes the plugin and
the platform's side. The idea behind it is in [The plugin model](plugin-model.md#messages-who-translates).

The platform needs two things, both open standards with libraries in every language:

1. **A login that gives access to an app:** [OAuth 2.1](https://oauth.net/2.1/) with PKCE, a discovery document
   ([RFC 8414](https://www.rfc-editor.org/rfc/rfc8414)) and clients that register themselves
   ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)). The same that an MCP server with login has.
2. **One address** that takes three requests, and sends events signed as [Standard Webhooks](https://www.standardwebhooks.com).

Nothing of the platform goes into Pockon's service: it passes the bytes on and never reads them.

## In the plugin's manifest

```json
{
  "permissions": ["messages:send", "messages:receive"],
  "connect": {
    "server": "https://chat.example.com",
    "path": "/api/pockon",
    "scopes": ["pockon"],
    "own_server": true
  }
}
```

| Field | Meaning |
|---|---|
| `server` | The platform's address, with nothing after it. Plain `http` only for one in the person's own network |
| `path` | Where, on that server, it takes Pockon's requests |
| `scopes` | What the login asks for. Add `offline_access` when the platform needs it to give a refresh token |
| `own_server` | The person may choose a server of their own, in the plugin's settings |
| `hosted` | Where the platform keeps a server for each person, like `https://{name}.example.com`. The person writes only their name and the dashboard opens it. Goes with `own_server` |

## What the person does

In the dashboard, under **Plugins**, the plugin shows **Conectar** (Connect). The platform's own page opens, the person signs in
and permits, and comes back. **Desconectar** (Disconnect) ends it. One connection serves all the person's gadgets.

**The settings** (the gear beside the plugin) have the server and the account. With `own_server`, the person types there the
address of theirs, before or after connecting, and it stays through new versions of the plugin; **Usar o padrão** (Use the
default) goes back to the package's `server`. Changing it does not break what works: the plugin goes on with the server it is
connected to until the person connects to the new one, and the dashboard says so.

## The platform's address

Every request brings `Authorization: Bearer <token>`, which says who the person is.

| Request | When | Body |
|---|---|---|
| `PUT <path>` | connected, or connected again | `{"plugin", "events": {"url", "secret"}}`; `events` is `null` for a plugin without `messages:receive` |
| `POST <path>` | the plugin called `ask` | `{"gadget": {"id", "name", "language"}, "data"}` |
| `DELETE <path>` | the person disconnected | none |
| `GET <path>` | the person opened the plugin's settings | none; see [Who speaks](#who-speaks) |

- **PUT:** keep `url` and `secret`, in the place of the ones before, and answer any 2xx. With another answer the connection
  is not made, and the one before goes on.
- **POST:** `data` is what the plugin sent (up to 2048 bytes), as JSON when it is JSON and as text otherwise. The body of a
  2xx answer goes to the plugin as it is, up to 4096 bytes. It has 15 seconds.
- **DELETE:** forget the address. The token is revoked too, when the login has a place for it.
- **401** means that the token is over: Pockon renews it once and tries again. When it can't, the plugin and the dashboard ask the
  person to connect again.

## Who speaks

Optional, for a platform where more than one speaks, such as several agents. Answer the `GET` with who they are, up to 64:

```json
{ "speakers": [{ "id": "bia", "name": "Bia" }, { "id": "lodi", "name": "Lodi" }] }
```

The plugin's settings then have **Voices**: the person picks one for each, among those of the account that speaks, and may
hear it there. The plugin says the words with `say_as(text, "bia")`. An `id` has up to 40 of `a-z A-Z 0-9 _ -`. Who has no
voice picked speaks in the usual one. The choice belongs to the provider of the voice: with another one, the usual voice
speaks until the person picks again. Any other answer, or a 404, means that nobody is to be told apart.

## Events

To send something, `POST` it to the `url` received, signed with the `secret`. With the library:

```ts
import { Webhook } from "standardwebhooks";

const id = `msg_${crypto.randomUUID()}`, at = new Date();
const body = JSON.stringify({ data: { title: "Order 4812 paid" } });
await fetch(url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "webhook-id": id,
    "webhook-timestamp": String(Math.floor(at.getTime() / 1000)),
    "webhook-signature": new Webhook(secret).sign(id, at, body),
  },
  body,
});
```

| Field | Meaning |
|---|---|
| `data` | What the plugin gets, in `PK_EV_MESSAGE`: any JSON, or a text. Up to 4096 bytes |
| `gadget` | Only this gadget. Without it, all the person's gadgets that have the plugin on |
| `key` | An event that still waits, with the same key, is replaced by this one: for a state, where only the last counts |
| `ttl` | Seconds that it is worth keeping for a gadget that is off: 3600 without it, up to 86400 |

| Answer | Meaning |
|---|---|
| `202 {"gadgets": 2}` | Kept for that many gadgets. 0: none has the plugin on now |
| `400`, `413` | The body is wrong or too big, with the reason |
| `401` | The signature or the time does not match |
| `410` | This connection is over: stop sending |
| `429` | More than 120 in a minute: wait what `Retry-After` says |

An event sent again with the same `webhook-id` is not delivered twice. A gadget gets one event at a time, in order, and up to 32
wait for it: past that the oldest leaves. A gadget that is on and connected gets it in about a second, also with the plugin
closed ([the plugin wakes up for it](core-api.md#the-shape-of-a-plugin)).

## In the plugin

`ask` sends, `PK_EV_ANSWER` brings the answer and `PK_EV_MESSAGE` an event: see [Core API](core-api.md#talking-to-the-service). When it is
not connected, or the platform does not answer, the reason comes ready to show, in the person's language.

A whole example, small: [the test plugin](../gadget/tests/talker), and [a stand-in for a platform](../service/server/test/fake-platform.ts)
with its login.

## What is kept

The service keeps the person's tokens and the events' secret, encrypted, and each event until the gadget takes it or its time is
over. What passes is not logged.
