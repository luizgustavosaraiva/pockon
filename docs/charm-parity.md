**English** · [Português](charm-parity.pt-BR.md)

# What Agentes Charm did, and where it lives in Pockon

The owner asked on 2026-12-24 for everything Agentes Charm already had, decoupled from the code of agentes.chat and made
into a module, with the least change on their side. Their maintainers declined the module for now on 2026-12-26, so it goes by their official MCP, with
no change there (decision 123). This is the list, checked against the Charm's five pull requests
(#2366, #2367, #2368, #2439 and #2929) and against our code. The plugin is complete only when no line says "missing".

**Where** says who does it: **Pockon** (it serves any platform), **plugin** (the `agentes-chat` package) or **MCP** (what
agentes.chat already gives any app, which the package's [translator](translators.md) speaks).

| The Charm | Where | State |
|---|---|---|
| Pairing with a code, the list of devices, renaming, removing | Pockon | done |
| Looking for new firmware and offering it, the person installs | Pockon | done |
| Finding the device | Pockon | done |
| Speech into text and text into speech, with a provider of choice | Pockon | done |
| Connecting an account and allowing it | Pockon and MCP | done, with a real agentes.chat on the computer |
| Talking to any agent the person may talk to | plugin and MCP | done, same |
| Each agent's face, color, eyes, accessory and expressions | plugin | done |
| An answer speaks on the gadget only if the conversation came from it | plugin | done |
| What the agent is doing, and a run that stops | plugin and MCP | done |
| Approving or refusing, seeing all that will run | plugin and MCP | done, same |
| A proposed agent, with its face | plugin and MCP | shown on the gadget, created in the app: the MCP does not tell what the agent would be told |
| 👍 and 👎 on an answer | | left out by the owner (decision 109) |
| The sounds of agentes.chat | plugin, played by Pockon | done |
| Letting go when the conversation moves to the app | plugin and MCP | done |
| A voice for each agent | Pockon, plugin and MCP | done, with stand-ins for the voices; not on a board yet |
| Questions and choice cards, with one or several questions, by a touch or by voice | plugin and MCP | done, same |
| Votes, teams, settings, missions and events | plugin and MCP | votes and events done, not on a board yet. Teams, settings and missions are decided in the app: the MCP does not show them. So does what does not fit whole, and an event that repeats |
| "Call me on the gadget" | Pockon | by Pockon's own MCP, connected to agentes.chat: the agent notifies or asks. As the Charm did it, asked in words, the platform has no way: missing |
| The last conversation with each agent | plugin and MCP | done, same; not on a board yet |
| Getting the agent ready while the person still speaks | plugin and MCP | missing |
| Reminders that ring on the gadget | Pockon | partly: Pockon's brain has its own; an agent can't set one yet |
| A hands-free call that the agent ends | Pockon, plugin and MCP | missing |
| A recording with minutes | Pockon | done, in the core ([Recorder](recorder.md)); measured on the square board |
| A list, a choice or a card the agent puts on the screen | plugin and MCP | missing |
| Notices from a routine | plugin and MCP | missing |
| Focus, places and the morning summary | Pockon | missing |
| An app of the gadget that hands an agent what it measured (stopwatch, calories) | Pockon and plugin | missing |
| Seeing the gadget's screen from afar | Pockon | missing |

## Rules for the lines still missing

- What is not of agentes.chat never enters agentes.chat: it knows nothing of firmware, screen, sound or pairing.
- A line that their MCP does not reach stays in the app, and the gadget says so.
- The gadget never approves what it did not show whole.
- A new screen is drawn in the design system and approved by the owner before it is built.
