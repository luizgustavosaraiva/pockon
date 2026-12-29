# The brain

**English** · [Português](brain.pt-BR.md)

Pockon's own agent: who answers in the Assistant. Decisions 81 to 95. **Its four stages are built, in the
service, the dashboard and the gadget**, and tested against stand-ins: no real key was used yet.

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
| Lasting conversation | Kept in the database, shared by the gadgets and the dashboard, and still there after a restart. Older parts become a summary | 1, built |
| Memory | Facts, preferences, rules, decisions, lessons and ways of doing things. A newer one takes the place of the older, which stays in the history | 1, built |
| Learning | After a talk it looks for what is worth keeping; what repeats becomes an instruction or a skill | 1, built |
| The dashboard's **Cérebro** (Brain) | Conversation, memory, skills, agenda, scorecard and settings: all of it to see, correct and erase | 1, built |
| Cards | It sends a notice, or asks the person to choose, on the cards that exist today ([API](api.md)) | 2, built |
| Reminders and routines | "Remind me at five", or something to do at that time: "Monday to Friday at eight, the news", "every two hours", "only tell me if it changes" ([below](#routines-lists-and-notes)) | 2, built |
| Lists and notes | "Add milk to the shopping list", "note that the doorman has the key" ([below](#routines-lists-and-notes)) | 5, built |
| Long works | It says so at once and works with nobody waiting; the result arrives on a card | 2, built |
| The internet, to read | A search, with no key needed, and public pages | 2, built |
| The gadget | Timer, volume, brightness, opening an app; the work on the screen, with a button to stop it; notices without sound | 3, built |
| Tools from outside | The owner connects MCP servers, and anything that changes something outside asks for a yes on a card | 4, built |

## Setting it up

In the dashboard's **IA** (AI). Only the first is needed to write to it, and the first two to talk on a gadget:

| Account | What for | Providers | Without it |
|---|---|---|---|
| Model | thinks. A fast model can do the quick tasks, and another the long works | [the 14 of the talk](voice.md#turning-it-on) | nothing answers |
| Voice | hears and speaks | [the same](voice.md#turning-it-on) | only writing, in the dashboard |
| Decision | judges, in a fraction of a second | OpenCode Go, TypeSafe, OpenRouter, Cloudflare, Gemini, OpenAI, a server of yours | see below |
| Search | finds things on the internet | Brave, Tavily, Exa, Firecrawl, your own SearXNG | the open searches answer, with no key |

- **Searching with no key.** Parallel, Firecrawl and Exa each keep an MCP server that anyone may use, with a limit they do not
  publish. They are asked in this order, until one answers; one that refuses is left alone for 10 minutes. Only the words of the
  search go to them. An account of yours is asked first, and if it fails they answer and the assistant tells you. With **your own
  SearXNG**, the words never go anywhere else, not even when it fails.
- **Cloudflare** also asks for the account's number.
- **A decision server of yours** speaks TypeSafe's System One format, at the exact address you type.
- **SearXNG** has to accept programs: add `json` to `search.formats` in its `settings.yml`.

**What the decision account changes.** With it, a simple question goes to the fast model, only the memories that help enter
the answer, and a new memory is compared by meaning with those already there. Without it, the fast model checks the answers and a
**fixed rule** compares memories: same kind and subject with 80% of the same words, and the same numbers, is the same; other
words, a newer one. On our 18 cases the rule was right in 13 and replaced the wrong memory in 3, such as a son's allergy in the
place of a daughter's. What was replaced stays in the history, and what is learned behind never replaces what the person said. A decision
never gives permission for anything.

## One answer, step by step

1. What enters: the instructions, the rules and preferences, what is pinned, the memories and the skills that have to do with
   the words, the conversation of the last hour and the summary of the rest. Each part has a fixed size.
2. With a decision account, up to 600 ms to pick the model and leave out memories that do not help. Later than that, it goes on without.
3. The model answers and uses its tools, up to 5 rounds in a talk and 16 in a work. When a tool takes long, it says "one moment".
4. **Honesty.** If it says that it kept, set or sent something and no tool did, the answer is checked, and put right.
5. The turn is kept with what it used, how long it took and which memories helped. The dashboard shows it under each answer.

On this computer, with a stand-in for the model, 10,000 memories and 10,000 turns: 28 ms added to an answer. The rest is the provider.

## How the memory works

- **Where it came from.** Each memory keeps the person's own words and the day. What came from a page is never taken as the
  person's: it waits for a "that's right" in the dashboard, or goes away after 14 days without use.
- **Finding it.** Postgres's own word search, in plain letters and with the other words the model knows for it. Search by meaning
  needs another kind of key, so it comes later, and only if it is missed.
- **Contradictions.** "Now I live in Recife" replaces "lives in Natal"; the old one stays in the history. When it is not sure, or
  learned it by itself, both stay and the dashboard asks which one holds.
- **What fades.** What it found out by itself loses weight without use and is archived after 30 days. What the person said never fades.
- **Never kept:** passwords, keys and card numbers, whoever asks.
- **Forgetting by voice** takes it out of use at once and erases it for good 7 days later, since a voice can be heard wrong.
  **Erasing in the dashboard** is at once: the history, the words it came from and the summary that may tell it go too.

## How it learns

Two minutes after the last words, up to 20 times a day, the fast model reads the talk and proposes. **The code decides:** each thing
has to point to the words it came from. And what repeats changes place:

| What | When | Becomes |
|---|---|---|
| A preference said again in another talk | the dashboard asks | an instruction, if the person says yes |
| A way of doing something that worked | 3 points, in more than one talk (each time counts 1, a good answer 2), none corrected | a skill |
| A learned skill nobody used for 30 days | by itself | archived; one tap brings it back |

A locked skill, or one the person wrote, is never changed by it. Every change to a skill can be undone.

## Speaking first

It may set reminders of its own from what it heard, and they show in the agenda. Only the **sound** has a limit: 3 of its own
notices a day, none from 22h to 8h. Past that they arrive in silence. What the person asked for always sounds. The summary of the day
starts off. All of it is in **Ajustes** (Settings). Firmware up to 0.3.4 does not know silent cards: it sounds on every one.

### Taking things to their end

It knows what it has (its tools, the connected services, its skills, its memory, the internet) and looks there before saying that it
cannot. What was asked goes to its last step: asked for an e-mail to someone, it writes it, checks it and calls the mail service, whose
card shows the whole text and asks for the yes. When a next step that nobody asked for clearly follows, it offers it (decision 139):

- **In a talk**, in one short question, and it waits. No answer is not a yes.
- **After a work**, on a second card with exactly what it would do. Only a tap on **Do it** starts it; the card waits 10 minutes, and its
  sound counts as one of its own. What was not taken is not offered again for 7 days.
- One at a time, and none when nothing follows. **Settings** turns its own ideas off. The summary of the day also looks at the connected
  services that only read, and may offer one step.

## Routines, lists and notes

Everything is made by speaking or in the dashboard, and shows in both and on the gadget, in the app **My day**.

- **When:** once, every day, Monday to Friday, on chosen days, every week or every month, at one or more times a day, or every so
  many minutes (15 at least) between two hours. Up to 20 routines and 100 reminders.
- **A reminder says, a routine does.** What a routine has to do is done like a long work, with the same tools, and the result arrives
  on a card. With **only what is new** it compares with what it told last, and stays silent when nothing changed.
- **Paused, run now, changed or erased,** by voice, on the dashboard's API or on the gadget. One that fails five times in a row pauses
  itself and says why.
- **"Tell me"**, on an answer that came from the internet, asks the same every day at that hour, and speaks only when the answer is another.
- **Lists** hold up to 100 items each, 20 lists; **notes** up to 500, of 1000 letters. What is erased can come back for 7 days.

The gadget gets the nearest 12 of the agenda, 8 lists with 24 items each and the newest 10 notes; the dashboard's service has them all.
A tap there shows at once and is told to the service at once, even while the gadget waits for news.

## On the gadget

- **It does what is asked:** "a ten-minute timer", "volume at thirty", "open the stopwatch". The gadget does it, shows it and tells the
  service, and only then does the model say that it is done. With no word from the gadget in 6 seconds, it says that it could not confirm.
  The same request is never done twice. An app opens when the answer ends; a touch before that gives it up.
- **A long work shows** on Home and in the Assistant of the gadget that asked for it, never on the others. A tap opens it: what it is
  doing, the last two steps it finished, and **Parar** (Stop). It leaves the screen at once, and the service hears of it at once.
- **Each step says what it is**, while it talks and while it works: "Looking for the domains", and under it the service, "Cloudflare". The
  model writes that sentence together with the call, and it is never sent to the service that is called. Without one, the gadget shows a
  sentence of ours for the kind of tool.
- **The result** arrives on a card with **Ouvir** (Listen): the gadget reads it whole, up to about 1200 letters, and the rest is in the
  dashboard's **Cérebro** (Brain). Holding the screen afterwards goes on with the conversation. With the Assistant on the screen there is no
  card: the answer comes right there and is read, five seconds after another one that has just ended.
- **The last ten talks** are one drag to the left of the Assistant, question and answer. A tap opens one, to hear or to erase. The gadget
  gets about 600 letters of each answer; the whole is read by voice and is in the dashboard.
- **A silent card** neither sounds nor lights the screen: it is there when the person looks. One that asks for a choice always sounds.

A gadget says what it can do, so older firmware is never asked for something it does not know ([Voice](voice.md#how-it-works)).

## What it reads outside

Only public pages, over http or https: an address inside the house, or beside the server, is refused, also after a redirect and by the
address the name really has. What is read is marked for the model as someone else's words.

## Services

Mail, calendar, tasks, notes: any service with an MCP server on the internet. In **Cérebro › Serviços** (Services) the owner types
a name or pastes an address. If the service has a login, its own page opens and the person permits it there; if not, it asks for a key.

**The ready ones.** The page lists 18 services that connect with one button, such as Notion, Linear, Todoist and Stripe. It is only a list of
addresses (`service/web/src/lib/ready-services.ts`): the service talks to them as to any other. One enters only after Pockon reached its login
page with no client registered by hand. Gmail, Google Calendar, Drive and Slack want an app registered in Pockon's name, so for now they are
reached through Zapier or Composio. Dropbox and Figma announce that anyone may register, but accept only partners.

**Who gets the words.** The name is looked for in the [public MCP registry](https://registry.modelcontextprotocol.io), where anyone can
publish with any name. So the list shows who published each one, and the seal goes only to a site that has the name looked for.

**What it may do alone.** Each action has one of three rules, changed in the dashboard at any time:

| Rule | What happens | Starts here |
|---|---|---|
| Sem pedir (Without asking) | it just does it | what only reads: the service says it, or the decision model, when there is one |
| Pede o seu sim (Asks for your yes) | a card shows exactly what will be sent, and nothing goes without a yes | everything else, also when nobody can say |
| Não usa (Not used) | the model does not even know of it | |

- **The yes is for that request, as it is written.** What was approved is what goes, and it is never sent twice, not even when the service
  restarts in the middle: then it says that it may or may not have been done. No answer in 4 minutes is a no.
- **The gadget stays free while it waits.** The card is on the gadget and in the dashboard, and the first answer counts. What does not fit on the
  small screen says so, and is whole in the dashboard.
- **When the service changes an action** that was free, it goes back to asking.
- **An address nobody gave.** After reading something from outside, a free action that would take an address the person never mentioned asks
  first: a page or an e-mail could be trying to send their data somewhere.
- **What a service answers** is marked for the model as someone else's words, as a page is.
- **Many actions:** with more than 20, the model looks for the ones it needs, so an answer does not get slower.
- **Keys and logins** are kept encrypted, and go only to the service they belong to. Disconnecting erases them.

**Limits.** Up to 200 actions in a service. The older MCP transport (HTTP+SSE, before March 2025) and servers that run as a program on a
computer are not supported. A service at home works only when Pockon's service can reach it, at the exact address typed. Logging in
needs the dashboard's public address (`PUBLIC_URL`) to be https, except on `localhost`.

**Tried for real, without an account:** DeepWiki and Microsoft Learn connected and listed their actions; Notion and Linear led to their login page.
DeepWiki does not say that its actions only read, so they start asking. **Not tried:** a login to the end, and a real action.

## Knowing whether it learns

- **The scorecard** (Placar): how many answers had to be corrected, with and without memories, week by week. It reads what is already
  recorded and asks no model, so it costs nothing. The comparison shows only with 10 answers of each kind.
- **The cases**, for whoever changes the brain: 84 of them, in Portuguese and English, against real models with your own key.

  ```sh
  cd service/server
  EVAL_MODEL=anthropic:claude-haiku-5-5 EVAL_MODEL_KEY=... bun run eval:brain
  ```

  Add `EVAL_DECIDE=typesafe:jev-1.16.0` and `EVAL_DECIDE_KEY` for the decision model. **They were not run with a real key yet.**

## What was decided, and why

Questions put to the project's owner on 2026-12-23, one at a time, after studying agentes.chat. Brasília time.

| Time | The question | The options | The choice | The reason |
|---|---|---|---|---|
| 11:09 | What does it decide alone? | Only what is internal · that and what can be undone · nearly everything | The second (#82) | Asking for everything is tiring; acting alone where there is no way back is dangerous. It is agentes.chat's default too |
| 11:09 | And when it takes long? | Wait on the screen · say so and work behind · ask first | The second (#83) | A search takes minutes, and the gadget cannot be stuck in it |
| 11:11 | May it speak first? | Never · with a reason and a limit · very active | The second, "with the caveat that it is always proactive" (#84) | The gadget makes sound next to the person: the limit is on the sound, never on the initiative |
| 11:12 | And without a decision account? | Required · optional with a fallback · turn those parts off | The second, as a self-hosted agentes.chat does (#85) | Whoever installs it may have one key. In the test they published, with 46 cases, the ordinary model made 8 harmful changes to the memory and the decision model none: so it does not judge the memory |
| 11:14 | How to know that it learns? | Only a command · the command and a scorecard · also a button to try models | The second, and repetition becomes a lesson or a skill (#86, #87) | The scorecard costs nothing: it reads what is already recorded |
| 11:16 | What does it reach outside? | Nothing · the internet, to read · everything | The second (#88) | Without the internet it cannot answer "will it rain tomorrow?"; touching the person's accounts asks for more care |

With the last answer came a request: **all of it is set in the dashboard**, with the keys and the fields it needs.

## Where the ideas come from

The behaviour was studied in agentes.chat, which has done this for a while: memories with their source, a new one in the place
of the old, and no result claimed that no tool gave. Its code is AGPL-3.0 and Pockon is Apache-2.0, so **no code is
copied**: only the ideas, written again for one person and one agent.
