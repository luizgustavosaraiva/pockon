# The brain

**English** · [Português](brain.pt-BR.md)

Pockon's own agent: who answers in the Assistant. Decision 81. **Planned: nothing here is built yet**, except the talk
itself ([Voice](voice.md)).

## The rules

1. **One agent for each account, on all its gadgets.** What is said on one is known on the others: the same
   conversation and the same memory. A gadget is where it talks from, not who it is.
2. **It lives in Pockon's service** and thinks with the owner's model account. No other platform is needed.
3. **It is general.** Other platforms, agentes.chat included, come as plugins and stay optional.
4. **A channel, not a mirror.** What was asked on a gadget is answered there. A reminder or a notice reaches the gadgets
   of the account, as the notices of today do.
5. **Everything shows.** The person sees what it remembers, what it is doing and why something failed, and can erase it.

## What it does

| Part | What it is | Stage |
|---|---|---|
| Lasting conversation | Kept in the database, shared by the gadgets, and still there after a restart. Older parts become a summary | 1 |
| Memory | Facts, preferences and rules it keeps when asked, or when the person says something that lasts. A newer one takes the place of the older, which stays in the history | 1 |
| Memory in the dashboard | A page to read, correct, erase and switch off | 1 |
| Cards | It sends a notice, or asks for a yes or no, on the cards that exist today ([API](api.md)) | 2 |
| Reminders | "Remind me at five": it arrives as a notice, repeats when asked, and can be listed and cancelled by voice | 2 |
| The gadget | Timer, volume, brightness, opening an app: what the person could do by hand | 3 |
| Work that takes longer | "I am looking it up" on the screen while it works; the answer arrives as a card if the person left | 3 |
| Tools from outside | The owner connects MCP servers, and anything that changes something outside asks for a yes on a card | 4 |

## How the memory works

- **Where it came from.** Each memory keeps the person's own words and the day. What came from outside, such as a page or a
  tool, is never kept as a rule of the person.
- **What enters an answer.** Always the rules and preferences; of the rest, only what has to do with what was said. The
  person is waiting to hear, so the text has a fixed limit.
- **Finding it.** Postgres's own word search, in both languages. Search by meaning needs another kind of key, so it comes later,
  and only if it is missed.
- **Contradictions.** "Now I live in Recife" replaces "lives in Natal"; both days stay in the history.
- **Honesty.** It only says that it saved, reminded or sent something when the tool answered that it did.
- **Erasing is erasing.** What the person takes out leaves the database, the history and the summary.

## Where the ideas come from

The behaviour was studied in agentes.chat, which has done this for a while: memories with their source, a new one in the place
of the old, and no result claimed that no tool gave. Its code is AGPL-3.0 and Pockon is Apache-2.0, so **no code is
copied**: only the ideas, written again for one person and one agent.
