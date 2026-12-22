# Integrating a client

**English** · [Português](integrating-a-client.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

A client is a platform that wants to use the gadget: agentes.chat, tucano.sh, OpenBot. This guide is for whoever
writes that integration. A client has two halves that live in one folder of the repository: the **plugin** that runs
on the gadget, and the **client half** that runs in the service and talks to the platform's API. Terms are defined
in [Concepts](concepts.md).

> Plugins already run on the gadget ([Plugins](plugins.md)); the part that talks to the service, below, does not exist
> yet. The agentes.chat plugin comes first and settles it.

Status: draft. The service is TypeScript (Bun); the interface below is the contract to implement.

## Before you start

- The platform must be open: when something is missing, it must be possible to open a pull request on it.
- If your agent only needs to notify, ask for approval, ask a question or show a screen, you don't need a client:
  use the [generic API and MCP](#generic-client-api-and-mcp).

## Step by step

1. **Create the folder** `clients/<id>/` (layout below). `<id>` is lowercase with dashes and is the same in the
   manifest, the client half and the package name.
2. **Write the client half** in `service/`, implementing `PockonClient`: connect the person's account, list agents,
   send what the person says, bring back replies, notices and approvals.
3. **Write the bridge** in `plugin/bridge/`, in C or Rust, against [`plugin.h`](../gadget/include/pockon/plugin.h):
   the screens and behavior of your platform on the gadget. Follow the [Core API](core-api.md) rules.
4. **Add extensions** in `plugin/extensions/` only if you need a capability the core doesn't have.
5. **Add assets** (images, animations, short H.264 videos, sounds) in `plugin/assets/`.
6. **Write translations** in `plugin/translations/en.json` and `pt-BR.json`, with the same keys
   ([Languages](languages.md)).
7. **Fill in the manifest** (`plugin/manifest.json`): what the plugin provides and requires
   ([Plugin package](plugin-package.md)).
8. **Pack** with `pockon pack plugin/`, which builds the code, checks the translations and writes `<id>.pockon`.
9. **Test** in the simulator for every board and test profile, then on a real gadget in developer mode. The plugin
   must pass the same performance test as the core: nothing worse than the reference firmware.
10. **Open a pull request.** Once merged, the package is signed with the project key and offered to gadgets. The
    platform can also serve the same signed file from its own servers.

## Client folder

```
clients/agentes-chat/
├── client.json        id, name, version, minimum core API, what the platform supports
├── service/           the client half (implements PockonClient)
├── plugin/
│   ├── manifest.json
│   ├── bridge/
│   ├── extensions/
│   ├── assets/
│   └── translations/
└── README.md          how to connect the platform account and what works
```

## What the service offers the client half

```ts
interface ClientContext {
  account: { id: string; language: "en" | "pt-BR"; timezone: string }
  secrets: SecretStore          // platform tokens, encrypted with a key kept outside the database
  store: KeyValue               // the client's state per account
  http: typeof fetch            // with timeouts and logging
  log: Logger
  schedule(at: Date, job: string, data: unknown): Promise<void>   // survives restarts
  toBridge(gadgetId: string, message: unknown | Uint8Array): Promise<boolean>  // the client's channel
  notice(gadgetId: string, n: { from: string; title: string; text: string; urgent?: boolean }): Promise<void>
}
```

`account.language` is the gadget's language. Everything the client half sends for people to read must be in it.

## What the client half implements

```ts
interface PockonClient {
  id: string                    // "agentes-chat"
  supports: {
    agents: boolean             // lists agents with name and avatar
    voiceReplies: boolean       // replies can be spoken
    streaming: boolean          // replies arrive in pieces
    approvals: boolean          // the platform asks for approvals with options
    notices: boolean            // the platform sends notices without being asked
  }

  // The person's account on the platform
  connect(ctx: ClientContext, input: ConnectInput): Promise<void>      // pasted token, OAuth, invite
  disconnect(ctx: ClientContext): Promise<void>

  // What the gadget shows and asks
  agents(ctx: ClientContext): Promise<Agent[]>
  say(ctx: ClientContext, u: Utterance): Promise<void>                 // the person's speech or text to a target
  decide(ctx: ClientContext, d: { approvalId: string; optionId: string }): Promise<void>

  // What comes from the platform
  start(ctx: ClientContext, sink: ClientSink): Promise<() => void>     // webhook, stream or polling
  webhook?(ctx: ClientContext, req: Request): Promise<Response>        // signed input from the platform

  // Messages the bridge sends on the client's channel
  fromBridge?(ctx: ClientContext, gadgetId: string, message: unknown | Uint8Array): Promise<void>
}

interface Agent { id: string; name: string; avatarUrl?: string; look?: unknown }   // look: what the bridge understands
interface Utterance { gadgetId: string; target: string; text: string; via: "pockon"; replyAs: "voice" | "text" }

interface ClientSink {
  reply(r: { gadgetId?: string; target: string; text: string; done: boolean }): void   // in pieces when streaming
  state(s: { target: string; state: "idle" | "thinking" | "typing" | "working"; title?: string }): void
  approval(a: { id: string; target: string; title: string; detail?: string;
                options: { id: string; label: string; tone?: "yes" | "no" | "neutral" }[] }): void
  resolved(r: { id: string; optionId?: string; by: "pockon" | "platform"; text?: string }): void
  notice(n: { target: string; title: string; text: string; urgent?: boolean }): void
  failed(f: { target: string; title: string; text: string }): void    // the reason, in the platform's words
}
```

The service turns what arrives in the `ClientSink` into core messages (speech, notices) and client-channel
messages (approvals, state) for the bridge active on each gadget.

## The agentes.chat client

It only uses what the official agentes.chat offers today:

| Needs | How on the official agentes.chat | Status |
|---|---|---|
| connect the account | an integration app with an `agi_` token | to check |
| list agents | the integration app's API | to check |
| talk to an agent | post as the app in a conversation | to check; shows as the app, not the person |
| receive replies | the app's signed webhook | to check |
| gadget tools for the agent | the Pockon `/mcp` registered as a connector | to check |
| decide approvals | doesn't exist today | small device-interface PR |

## Generic client: API and MCP

For any agent, script or automation, without anyone writing a client. The token is per account (`pk_…`), created
in the dashboard. Notify and ask work now: see [API](api.md). Text sent here is shown as is, so send it in the gadget's language (`GET /api/v1/gadgets` returns
it).

| Action | API (`/api/v1`) | MCP tool |
|---|---|---|
| notify | `POST /notify` `{title, text, urgent?}` | `pockon_notify` |
| ask for approval | `POST /ask` `{title, detail?, options[], timeoutSec?}` → waits for the choice | `pockon_ask` |
| ask a question by voice | `POST /question` `{text}` → the transcribed answer | `pockon_question` |
| show a screen | `POST /views` `{kind: list, card, steps, timers, ...}` | `pockon_show` |
| create a reminder | `POST /reminders` `{text, at?, place?}` | `pockon_reminder` |

`/ask` waits for the answer (up to `timeoutSec`) or returns an id to check later; the answer is the option tapped
or `timeout`.

Example with Claude Code: with the Pockon MCP enabled, the agent calls `pockon_notify` when it finishes or gets
stuck, and a permission hook calls `POST /ask` with the command and the options, waits for the tap on the gadget,
and returns allow or deny.

## Rules for accepting a client

1. The platform is open enough to accept pull requests when something is missing.
2. `supports` only declares what really works; the bridge doesn't show the rest.
3. Tokens only in `SecretStore`, never in logs.
4. The plugin ships every language the core supports.
5. The plugin passes the same performance test as the core (nothing worse than the reference firmware).
6. Code, comments and logs in English.
