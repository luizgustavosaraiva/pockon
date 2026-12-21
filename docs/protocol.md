# Protocol between the gadget and the service

**English** · [Português](protocol.pt-BR.md)

Pockon keeps the Agentes Charm protocol (WebSocket, JSON for control, Opus for audio) and adds four things: a
negotiated version, the gadget's language, one channel per client, and plugin installs. This document lists what
exists today and how each message is split between the core and the clients.

Status: draft of protocol version 2. Version 1 is the one in Charm 0.27.x (`core/link.c`).

## General rules

- **One WebSocket connection** per gadget, with TLS when the service has a public certificate. Without one (a home
  network), the gadget stores the certificate's fingerprint when pairing and only accepts that server.
- **Text messages** are JSON objects with a `type`. Whoever receives one ignores types and fields it doesn't know:
  that is what lets the core, the service and plugins evolve at different times.
- **Binary messages** carry what is heavy or frequent: audio, recording chunks, files and binary plugin data. In
  version 2 every binary frame starts with a channel byte (below).
- **Version:** `hello` says which versions the gadget speaks and `ready` says which one was chosen. If the service
  speaks none of them, it sends `error` with the reason and the gadget shows on screen what to update.
- **Language:** text meant for people (notices, approval titles, failure reasons) is always in the gadget's
  language. See [Languages](languages.md).

## Opening

```
gadget  → { "type": "hello", "proto": 2, "core": "0.1.0", "api": "0.2", "chip": "esp32s3",
            "board": "waveshare-154", "language": "pt-BR",
            "plugins": [{ "id": "agentes-chat", "version": "0.1.0" }, { "id": "band", "version": "1.0.0" }],
            "capabilities": ["voice.talk@1", "notice.show@1", "band.heart_rate@1"],
            "active": "agentes-chat", "free_flash_kb": 5120 }
service → { "type": "ready", "proto": 2, "tz": "America/Sao_Paulo", "listen": ["opus"],
            "clients": [{ "id": "agentes-chat", "ch": 1, "online": true }] }
```

`clients[].ch` is that client's binary channel number on this connection. The gadget sends `capabilities` so the
client half knows what the gadget can do before asking for it.

## Binary channels (version 2)

| First byte | Content | Direction |
|---|---|---|
| `0x01` | the person's speech, one 40 ms Opus packet (or 16 kHz PCM16 without `opus` in `listen`) | gadget → service |
| `0x02` | the reply's speech, streamed | service → gadget |
| `0x03` | a chunk of a recording, or of speech stored while offline | gadget → service |
| `0x04` | a chunk of a file (plugin package, core update) | service → gadget |
| `0x10` to `0x1F` | binary data of the client on channel `ch` | both |

## Core messages

These stay in the core, with today's names. Some gain `client` and `target`, because the target of a turn now
comes from the active bridge.

| Group | Messages (version 1) | In version 2 |
|---|---|---|
| Session | `hello`, `ready`, `error`, `status`, `stats`, `prefs`, `screen` | same, plus `proto`, `language`, `plugins`, `capabilities`, `clients` |
| Voice | `talk.start`, `talk.begin`, `talk.end`, `talk.cancel`, `talk.interrupt`, `heard`, `reply`, `reply.end`, `failed`, `last`, `sent` | `talk.start` carries `client` and `target`; `reply`, `failed` and `last` carry `client` |
| Calls | `call.start`, `call.ready`, `call.end` | `call.start` carries `client` and `target` |
| Notices | `notice`, `notice.seen` | `notice` carries `client`, so the core can show notices from inactive clients |
| Reminders | `reminder`, `reminder.answer` | same |
| Recording | `rec.state`, `rec.done`, `sent` with `rec` and `seq` | same |
| Agent screens | `view`, `view.close`, `view.done` | same; also used by the generic API and MCP client |
| Notes | `note` | carries `client` |
| Core updates | `offer`, `update`, `update.status` | same |
| Find the gadget | `find`, `find.stop`, `find.status` | same |
| Usage events | `event` | same |

## Messages that move to the client

These belong to agentes.chat and leave the core: they travel on the client's channel and are read by its bridge.

| Version 1 | What it is | In version 2 |
|---|---|---|
| `agents` | the list of agents, with name and look | `client` / `agents` |
| `agent` | the agent is thinking or typing | `client` / `agent.state` |
| `work` | the agent is working on a task | `client` / `work` |
| `decision`, `decided`, `decide` | approval request, decision and answer | `client` / `approval.*` |
| `select` | the person picked an agent | `client` / `select` |

The client channel envelope in JSON:

```
{ "type": "client", "client": "agentes-chat", "data": { "type": "approval.request", ... } }
```

The core doesn't read `data`: it hands it to that client's bridge as `PK_EV_MESSAGE`. If the client isn't active,
the service sends nothing on its channel; whatever must arrive anyway goes as a core `notice`.

## Installing plugins

```
service → { "type": "plugin.offer", "id": "tucano", "version": "0.2.0", "chip": "esp32s3",
            "size": 412000, "sha256": "…", "sources": ["https://…/ours", "https://…/platform"] }
gadget  → { "type": "plugin.get", "id": "tucano", "version": "0.2.0" }
gadget  → { "type": "plugin.status", "id": "tucano",
            "state": "receiving" | "verifying" | "installed" | "committed" | "failed",
            "reason": "missing capability band.heart_rate@1" }
```

- The gadget downloads from `sources` in order, over HTTPS, or receives it on channel `0x04` when it can't reach any.
- The signature is checked wherever the file came from. If anything fails, the previous version keeps running and
  the screen says why. `reason` is in English for the service's logs; the gadget shows its own translated text.
- Installing from the install page (USB) writes the same package directly.

## Open items in this draft

- Measure on the gadget the cost of parsing control JSON (the bench already parses it in the core with cJSON).
- Define the `approval.*` messages together with the client interface ([Integrating a client](integrating-a-client.md)).
- Decide whether version 2 stays compatible with the Charm lab server or only with the Pockon service.
