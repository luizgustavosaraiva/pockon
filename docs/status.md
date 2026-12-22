# Where we are

**English** · [Português](status.pt-BR.md)

Read this first when coming back to the project, and update it in the same commit as the work. Last update: 2026-12-22.

## Now

- **Released:** firmware 0.3.2, for the square and the round board.
- **Waiting to be merged**, in this order: #3 into #2, #2 into #1, #1 into `main`. They bring the voice, plugins loaded by
  the firmware and a first connection to agentes.chat. Production then runs the migrations 0009 and 0010.
- **Current work:** making the code follow the [plugin model](plugin-model.md), before writing the real agentes.chat plugin.

## Where the code still differs from the model

| Today | The model |
|---|---|
| The service has agentes.chat inside: `service/server/src/clients/`, two tables, sentences in `voice/words.ts` | Nothing of a platform in the service |
| The dashboard has an agentes.chat card (`agentes-chat.tsx`) | One general Plugins screen |
| `ask` reaches only plugins written into `devices.ts` | A channel that any installed plugin can use |
| A plugin is one app; it cannot be Home nor answer hold to talk | `home` and `assistant` permissions |
| No permissions in the manifest | Declared, shown and enforced |
| Installed only by USB | From the dashboard, by Wi-Fi, with a library |
| Every enabled plugin is in the memory from the start, at most 8 | Loaded when opened |
| No memory screen | Settings › Memory |
| No motion sensor offered to plugins | `motion` |

The firmware itself has no code of a platform.

## Next, in order

1. **Plugin base, all general:** permissions, the message channel, Home and Assistant, loading when opened, installing from
   the dashboard, Settings › Memory. The proof is a small plugin that has nothing to do with agentes.chat.
2. **Take agentes.chat out** of the service and the dashboard.
3. **The event module on agentes.chat's side**, tried first on the owner's test server.
4. **The agentes.chat plugin:** the Charm's interface, until it does what the Charm does.
5. **General functions the Charm had:** reminders, hands-free call, recording with minutes.
6. **The pull request to agentes.chat**, after the owner tries it on the gadget.

After that: development channel, signed packages and images, AI limits, Bluetooth, Alarm, notices with a voice.

## Waiting for the owner

- The go-ahead for step 1, after confirming that the plugin model says what they mean.
- The new screens (permissions, Plugins in the dashboard, Memory), when they are drawn.
- The plugin screens already drawn (21 to 21e).
- Releasing firmware 0.3.3.

## Never tested yet

Real voice keys (Gemini, OpenAI, ElevenLabs), a real agentes.chat account, and a talk with an agent on the round board.
