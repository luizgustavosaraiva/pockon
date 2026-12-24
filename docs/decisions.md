# Decisions

**English** · [Português](decisions.pt-BR.md)

What was decided, when and why. Newer decisions replace older ones on the same subject; the older ones stay here
crossed out in the history at the bottom, so the reasoning isn't lost.

## Current decisions

| # | Subject | Decision | Date |
|---|---|---|---|
| 1 | Name | Pockon. "Pockit" collided with a pocket computer and a fintech. pockon.com and pockon.io had no registration in whois; nothing was bought. | 2026-12-20 |
| 2 | Audience | People who use the gadget with the platform they already have. Platforms are welcome, not the focus. | 2026-12-19 |
| 3 | Getting a gadget | Buy a ready board (Waveshare, Spotpear) and install it alone from the website, over USB. | 2026-12-19 |
| 4 | Pieces and names | Core, Board, Client (the external platform), Plugin (one package), Bridge, Extension, Capability, Assets, Translations, Service. See [Concepts](concepts.md). | 2026-12-20 |
| 5 | Builds | One core per board and one plugin per client, kept apart. Never one build per board × client. | 2026-12-20 |
| 6 | Plugin package | One file per client, like a game mod: manifest, bridge, extensions, assets, translations, signature. The core puts each part in its place. A plugin can also be extensions only. | 2026-12-20 |
| 7 | How plugin code runs | Native ELF loaded into PSRAM by Espressif's ELF loader, from a package kept apart from the firmware. Tested on the gadget: 6.4 ms to load, no internal RAM. | 2026-12-20 |
| 8 | Extending the core | Extensions add named capabilities without changing the core. A pull request to the core only for hardware, strict timing, interrupts or flash; we decide together whether it belongs there. | 2026-12-20 |
| 9 | Plugin size | No fixed limit: the board's free flash is the limit. Slowness caused by a plugin is its author's choice. | 2026-12-20 |
| 10 | Plugin languages | C or Rust, the author's choice. Official plugins in C. The cost per event is 5.8 µs in C and 6.1 µs in Rust. | 2026-12-20 |
| 11 | What a plugin can change | Everything, respecting the core: safe mode and updates can't be replaced. | 2026-12-19 |
| 12 | Many clients | Many installed, one active; two at once only if the hardware can take it. | 2026-12-19 |
| 13 | Common capabilities | Recording with minutes, reminders, timers, focus, places, the morning summary stay in the core. A bridge can replace their screens. | 2026-12-19 |
| 14 | Gadget languages | The core picks the language, starting with English and Portuguese. Translation files per language; plugins and clients must follow the core's language. See [Languages](languages.md). | 2026-12-20 |
| 15 | Code language | Code is 100% English: identifiers, comments, file names, logs. | 2026-12-20 |
| 16 | Documentation | Written in English, with a Portuguese version next to each file (`README.md` and `README.pt-BR.md`). | 2026-12-20 |
| 17 | Service language | TypeScript on Bun, with the Hono framework to organize routes, login and validation. Plain Bun held 10,000 simulated gadgets with no failures, 82 MB and 32% of one core; Hono adds about 30% CPU and 40 MB with the same latency. | 2026-12-20 |
| 18 | Database | Postgres only. | 2026-12-19 |
| 19 | Where the service runs | Self-hosted first; a managed server of ours later. | 2026-12-19 |
| 20 | Reaching the service | HTTPS with any free domain; home networks (certificate fingerprint) and third-party tunnels are allowed. | 2026-12-19 |
| 21 | Protocol | Today's protocol, with a version; heavy data in binary frames. | 2026-12-19 |
| 23 | Which clients | Only open platforms. agentes.chat first, then the generic API and MCP, then tucano.sh, then OpenBot if its license allows. | 2026-12-19 |
| 24 | agentes.chat client | Works with the official agentes.chat as it is; whatever is missing becomes a small pull request. | 2026-12-19 |
| 25 | Choosing a client | On the install page together with the core, or later on the gadget over Wi-Fi. The package comes from our repository or from the platform, each one a backup for the other. | 2026-12-19 |
| 26 | Voice on the managed server | The person's own speech keys; the server is free. | 2026-12-19 |
| 27 | Response time | Our part (local network, service, plugin) adds under 10 ms. What comes from external APIs (speech, the agent, voice) is outside our control. | 2026-12-20 |
| 28 | Transition | The Agentes Charm lab only gets bug fixes; the open pull requests stay open; today's Charms move to Pockon over USB when it's ready. | 2026-12-19 |
| 29 | Plugin area | A filesystem in the flash outside the two core slots: one folder per plugin, no fixed size per plugin, the previous version kept until the new one is committed. To be measured on the gadget before it is final. | 2026-12-20 |
| 30 | License | Apache-2.0: anyone can use, change and ship Pockon, products included, with an explicit patent grant. The same license as ESP-IDF. The goal is a reference gadget any system can integrate with. | 2026-12-20 |
| 31 | Repository | `luizgustavosaraiva/pockon` on GitHub, the maintainer's personal account. | 2026-12-20 |
| 32 | Contribution rules | Today's performance is the floor (measurements before and after), CI must be green, core changes only when an extension can't do it, tests with every change, English code with two-language docs, Conventional Commits with DCO sign-off. See [CONTRIBUTING.md](../CONTRIBUTING.md). | 2026-12-20 |
| 33 | Boards | One folder per maker and model under `boards/`, with pinout, schematic links, specs and a machine-readable `board.json`. | 2026-12-20 |
| 34 | Service and dashboard | One container from `service/`: Hono on Bun serves the API and the dashboard. The dashboard is React with Vite, Tailwind CSS and shadcn/ui, themed from the design system (colors, Pockon Pixel titles, pixel corners). Login with better-auth; database with Drizzle ORM on Postgres. The landing page is a separate static site (`site/`) later. Same model as Keyhall, with Bun and Postgres. | 2026-12-21 |
| 35 | Who logs in | E-mail and password. The first account is the owner's; after it, no more sign-ups. Inviting others later. | 2026-12-21 |
| 36 | Addresses | `pockon.cubo.company` on VPS3 (Dokploy) for now; later `app.pockon.io` for the app and `pockon.io` for the landing page. | 2026-12-21 |
| 37 | Versions | The latest release of every tool and library (Bun, Hono, Vite, Tailwind, shadcn, React…), kept current. | 2026-12-21 |
| 38 | Firmware updates | The service keeps no firmware: a tag makes a GitHub Release (one file per board and a manifest with SHA-256), the service reads the latest every 10 minutes and tells gadgets, which download from GitHub. Nothing installs by itself: from the gadget or the dashboard. A new version runs on trial and goes back by itself if it does not start. See [Updates](updates.md). | 2026-12-21 |
| 39 | Saving power | The Charm's rules in the core, applied by each board: the screen dims and turns off after 30 s (a setting), the first touch or button only lights it, the chip dozes on the battery with the screen off while the service still reaches it, and anything that arrives lights the screen. Turning off by itself starts at never. See [Saving power](power.md). | 2026-12-21 |
| 40 | Debug and release builds | A build on a computer is debug: the USB console drives the gadget (screenshots, open, tap, drag, the buttons, the screen's name). The releases are built with `POCKON_BUILD=release` and leave it out (6.9 KB of RAM and 5 KB of code back on the Waveshare). No switch on the gadget: a release becomes debug only by flashing a build by cable, so a cable alone never drives someone's gadget ([debug](debug.md)). |
| 41 | Every screen at its own resolution, black is off | The core draws each board's screen at its own resolution and places its parts from the screen's size, shape and density, like a responsive site (240 × 240, a round 466 × 466, a wide and short one): no board shows another's picture scaled. Backgrounds are pure black: on an AMOLED that pixel is off and spends nothing, on an LCD it is the backlight's dark grey. The rules: [Responsive](design-system.md#responsive). | 2026-12-21 |
| 42 | Edge gestures and quick access | As on a phone, on every board: up from the bottom edge goes to the apps, down from the top edge opens the quick access (Wi-Fi, sound, saving, brightness, volume, settings). No gesture closes an approval or a ringing timer. Sound off leaves the timer, the pomodoro and finding the gadget. See [Screens](design-system.md#screens). | 2026-12-21 |
| 43 | Screens move in depth | The screen left shrinks and darkens to the back while the other follows the finger, on every board: it shows where one came from, and black on black needs no line. The screen is drawn on the second core, apart from Wi-Fi and TLS, whose handshakes froze it for 1.4 s. | 2026-12-21 |
| 44 | MCP with a key per agent | Claude Code, Gemini CLI and others connect to `/mcp` with a key from the dashboard, which says whether it may ask for approvals and is limited in what it sends. Claude Code's own permissions reach the gadget by its HTTP hook, with nothing to install. Only a tap approves; what the gadget cannot show whole is decided on the computer. See [MCP](mcp.md). | 2026-12-21 |
| 45 | A lock, endless apps and buttons alone | The screen lights on a lock, so a pocket presses nothing. The round screen's apps go on in every direction, as on a watch. A board with PLUS, BOOT and PWR works without touch, so one without a touch screen can come later; a button does only what is highlighted. See the [design system](design-system.md). | 2026-12-21 |
| 46 | Agents log in through the browser | An agent opens the browser and the person taps "Permitir": no key is copied. Better Auth's MCP plugin does the protocol (OAuth). The permission is read on every request, so disconnecting works at once. Keys stay for what has no browser. See [MCP](mcp.md). | 2026-12-21 |
| 47 | English and Portuguese on the gadget | Picked in **Ajustes › Idioma** and at the first start, before anything else; it changes at once. The texts are constant tables in flash made from `gadget/translations/`, and CI fails on a missing one. The service knows each gadget's language and tells agents to write in it. See [Languages](languages.md). | 2026-12-21 |
| 48 | A typed Wi-Fi network is saved without a test | A network typed on the setup page is kept even when it is not in range: a phone's own hotspot is off while that phone sets the gadget up. One picked from the list still has to connect. See [Setup page](setup-page.md). | 2026-12-21 |
| 49 | Each agent reaches the gadgets picked for it | One, some or all, picked on the "Permitir" screen or when a key is made, and changed any time in the dashboard. The service enforces it. "All" takes in the gadgets added later. Workspaces with several people are an idea for [later](roadmap.md). See [MCP](mcp.md). | 2026-12-21 |
| 50 | The person picks how the apps are shown | **Ajustes › Apps**: endless (the honeycomb), grid (two columns that scroll down) or list. No style has pages to count, so any number of apps fits. Endless is the default on a round screen and the grid on a square one. A plugin is one app, and what it brings is inside it. See [Screens](design-system.md#screens). | 2026-12-21 |
| 51 | The person can pick the Wi-Fi in use | A saved network has **Connect**: the gadget goes to it now, even from another that works, and tries it first from then on. For leaving a public network for one's own hotspot. If it does not work the screen says why and the gadget goes on to the other saved ones, so it is not left offline. See [Setup page](setup-page.md). | 2026-12-21 |
| 52 | Hold to talk, on our own service | The voice goes to the Pockon service, not to a client's. It hears, answers and speaks with the owner's keys: Gemini, OpenAI, ElevenLabs or a server of one's own, each part with the one picked. The answer comes in writing and spoken in the same request. See [Voice](voice.md). | 2026-12-21 |
| 53 | Voice is Opus at 24 kHz and 24 kbit/s | Compared with AAC, MP3, Speex and ADPCM: nothing else came close in the same 2.5 KB a second. The Charm's loss came from 16 kHz, not from the codec. In fixed point on the gadget. See [Voice](voice.md#the-codec). | 2026-12-21 |
| 54 | How plugins are loaded | A plugin's package stays in a flash area of its own and is read there; only its code goes to the external memory, by Espressif's ELF loader, when the gadget turns on. No file system, no index, no internal RAM. See [Plugins](plugins.md). | 2026-12-22 |
| 55 | A plugin sees only what the core lends | One header and a short list of C functions; the tool refuses anything else. Its code runs in a task of its own: one that freezes or breaks is turned off, and the screen says so. Signature not checked yet, so for now only by USB. See [Plugins](plugins.md#when-it-goes-wrong). | 2026-12-22 |
| 57 | The gadget only asks about its own conversations | An approval opens on the gadget only when the conversation began there, and only when it fits whole on the screen. The gadget is a place to talk, not a mirror. | 2026-12-22 |
| 58 | A plugin talks to the service through the core | `ask` lends the voice's connection: no extra task or internal RAM, and the plugin never sees a token. See [Core API](core-api.md#talking-to-the-service). | 2026-12-22 |
| 59 | One firmware, one service, no platform inside | Everything of a platform (code, screens, looks, login, how its messages translate) lives in its plugin's package. The firmware, the service and the dashboard have only what is general. What several plugins need may enter the core as a function for all. Replaces 22 and 56. See [The plugin model](plugin-model.md). | 2026-12-22 |
| 60 | Permissions like on Android | The manifest lists what a plugin wants to use, and the person accepts it when installing. The core does not lend, and the service does not deliver, what was not accepted. See [Permissions](plugin-model.md#permissions). | 2026-12-22 |
| 61 | An icon, and a whole interface | A plugin has its own icon among the apps. Opening it enters its interface, which takes the whole gadget. Settings can make it the Home screen. | 2026-12-22 |
| 62 | The service passes messages on | It knows which plugin each gadget has and delivers in the format that plugin declared: straight from the platform, or through a map in the package. It never runs code from a package. | 2026-12-22 |
| 63 | Installing from the dashboard | A file or one from a library of known packages, by Wi-Fi. A platform may have its own button that leads there. | 2026-12-22 |
| 64 | Memory within sight | Settings › Memory shows what is in use and free, and what each plugin takes. One that does not fit is refused, with how much is missing. | 2026-12-22 |
| 65 | agentes.chat: one small pull request | It sends the conversation's events outside and takes the decisions back, after a permission screen, in the place of the Charm's five pull requests. The plugin does what the Charm does. Makes 24 more precise. | 2026-12-22 |
| 66 | Permissions by area and action | As in AWS or Cloudflare: `motion:read`, `home:replace`, `settings:add`. One list, read by the core and the tool. The gadget itself asks, before the first run and again when a new version wants more. Makes 60 more precise. See [Permissions](plugin-package.md#permissions). | 2026-12-22 |
| 67 | The free memory is the only limit | No fixed number of plugins: one may take the whole area. The room is checked when installing, and a refusal says how much is missing. | 2026-12-22 |
| 68 | Signed packages | ECDSA P-256, checked on the gadget with the project's public key. One without a signature runs only after a red warning, so one's own plugins need no key. See [Signature](plugin-package.md#signature). | 2026-12-22 |
| 69 | A plugin is in the memory only while in use | The package stays in the flash, and its texts, images and sounds are read there. The code goes to the external RAM when the plugin opens and leaves when it closes; the one used as Home and those with `background:run` stay. | 2026-12-22 |
| 70 | Accepting in the dashboard | For a plugin signed by the project, the yes in the dashboard counts on the gadget too. One without a signature is asked about on the gadget as well, so that getting into an account is not enough to run code on it. See [Installing](plugins.md#installing-from-the-dashboard). | 2026-12-22 |
| 71 | The dashboard's menu | A menu at the side that folds: Devices, Plugins (the store), Agents, AI (decision 79); and for developers MCP, API (keys and documentation) and Records. My account at its foot. Each screen has an address. | 2026-12-22 |
| 72 | Records of calls | Every call with a key or an agent's login is recorded: who, what, how it went, how long. Never what was written in it. 30 days, at most 5,000. | 2026-12-22 |
| 73 | Connecting a platform | From the dashboard: **Connect**, the platform opens, the person allows. The permission screen is part of the platform's module. Simple systems use the API. | 2026-12-22 |
| 74 | The store comes from GitHub | A plugin merged into `plugins/` is built, signed and published by GitHub, and every dashboard finds it within 10 minutes, with updates. Who makes a plugin signs nothing. | 2026-12-22 |
| 75 | A plugin nobody reviewed | Shown with who made it and "Not reviewed by Pockon", with no red. The permissions are always shown, and the gadget still asks. No list of trusted authors' keys. Changes the look of #68. | 2026-12-22 |
| 76 | Installing by a link | The address of a GitHub repository whose release has a `.pockon` is enough; its newer releases show as updates, never installed alone. | 2026-12-22 |
| 77 | A pocket is not a finger | On the dark screen only a tap lights it, as the finger leaves; a contact that stays or slides does nothing. A finger at rest stops counting as use after 10 s. The gadget keeps what it did for each 5% of the battery. See [Saving power](power.md#where-the-battery-goes). | 2026-12-22 |
| 78 | How the dashboard changes screens | [React Router](https://reactrouter.com) for the addresses and [TanStack Query](https://tanstack.com/query) for the data, which stays above the screens: read once when the person comes in, shown at once on every visit, refreshed behind. A screen never opens empty. No home-made router or fetching in effects. | 2026-12-23 |
| 79 | Two kinds of AI account | The dashboard's **Voz** becomes **IA**. A **model** account thinks (Anthropic, OpenAI, Gemini, DeepSeek, OpenCode, OpenCode Go, Command Code and others); a **voice** account hears and speaks (ElevenLabs, Gemini, OpenAI). Each has its own key, never shared between the two. Keys saved before stay: the one that answered becomes a model account too. See [Voice](voice.md#turning-it-on). | 2026-12-23 |
| 80 | How a platform connects to its plugin | Only open standards: OAuth 2.1 (discovery, a client that registers itself, PKCE) for the person's permission, and [Standard Webhooks](https://www.standardwebhooks.com) for signed events. The package says only where the platform is; the service passes the bytes on. One event at a time, taken before the next. See [Connecting a platform](connecting-a-platform.md). | 2026-12-23 |
| 81 | Pockon has its own brain | One agent for each account, the same on all its gadgets, with a conversation and a memory they share. It lives in Pockon's service and thinks with the owner's model account. agentes.chat becomes an optional plugin, after it. Ideas studied there are written again: its AGPL code is not copied. See [The brain](brain.md). | 2026-12-23 |
| 82 | What the brain decides alone | What is internal and what can be undone (a reminder, a timer, the volume): it does it and says so. What leaves Pockon or cannot be undone (sending, paying, erasing) asks for the person's yes on a card. A decision model never gives permission. See [The brain](brain.md#what-was-decided-and-why). | 2026-12-23 11:09 |
| 83 | A request that takes long | It says so at once and works behind; the gadget stays free. The work shows, and can be cancelled, and the result comes as a card on the gadget it was asked on (off: on the account's others). | 2026-12-23 11:09 |
| 84 | Initiative | Always proactive. The limit holds back only the sound: after 3 notices of its own in a day, or from 22:00 to 8:00, the card comes silently. What the person asked for does not count. The day's summary starts off. All of it is set in the dashboard. | 2026-12-23 11:11 |
| 85 | The decision account | A third kind of AI account, optional, with several providers (OpenCode Go, TypeSafe, OpenRouter, Cloudflare, Gemini, OpenAI or a server of one's own). Without it, a small model of the owner's answers the ordinary judgments, and those that need a real probability become a rule in code. Completes #79. | 2026-12-23 11:12 |
| 86 | Knowing whether it learns | Evals run by a command, with real keys, before the brain changes; in CI, with fixed answers. In the dashboard, a scorecard made of what is already recorded, with no model call. | 2026-12-23 11:14 |
| 87 | What repeats becomes a lesson or a skill | A repeated preference becomes a proposal for the instructions; a way that worked, with 3 points of use on 2 days or conversations, becomes a skill. What came from outside or went wrong never does. The person sees, edits, locks and undoes it. | 2026-12-23 11:14 |
| 88 | What it reaches outside | Searching and reading public pages from the start, with a fourth kind of account, **search**. Calendar, mail and other services come in the next stage, through MCP and with an approval card. | 2026-12-23 11:16 |
| 89 | What the brain asks of the gadget | Orders go with the gadget's status, not with the talk, and the gadget tells how it went before the model says that it is done. Each has a number and is done once. A gadget says what it can do; older firmware is not asked. | 2026-12-23 |
| 90 | Works on the screen | A work shows only on the gadget that asked for it, with a button to stop it. Its result arrives on a card that the gadget can read aloud, whole: the card points to the work, so erasing one erases what the other reads. | 2026-12-23 |
| 91 | A silent card | It neither sounds nor lights the screen, and waits to be seen. One that asks for a choice always sounds. | 2026-12-23 |
| 92 | What a service may do alone | What the service itself says only reads is free; everything else asks for a yes on a card, also when it does not say. The person changes the rule of each action, and one that the service changed goes back to asking. | 2026-12-23 |
| 93 | A yes is for one exact request | The card shows what will be sent and only that is sent, once. After a restart in the middle it says that it does not know, instead of trying again. The answer is given on the gadget or in the dashboard, and the first counts. | 2026-12-23 |
| 94 | An address nobody gave asks first | After something from outside was read, a free action that takes an address the person never mentioned asks. A page or an e-mail cannot make it send data somewhere. | 2026-12-23 |
| 95 | Finding services by name | The search uses the public MCP registry and shows who published each one. The seal is only for the site that has the name looked for, since anyone can publish with any name. | 2026-12-23 |
| 96 | Each model's effort | The owner picks how hard each model thinks, among the levels it has. The levels are never written in the code: they come from the provider's list or, when it does not tell, from the open catalogue models.dev. | 2026-12-23 |
| 97 | OpenAI through its Responses API | OpenAI's newer models use tools and effort together only there. The GPTs of OpenCode and Command Code go the same way. Nothing is kept there. | 2026-12-23 |
| 98 | Groq hears, and who hears is picked from a list | The owner has a key there. It only hears: its voices do not speak Portuguese. In the talk, Pockon's words are yellow and the person's stay in the grey plate. | 2026-12-23 |
| 99 | A plugin may draw its own pixels: `image` and `pixels`, API 0.6 | Its art was limited to coloured squares and text. The function is general and the core knows nothing of what is drawn. The agents of agentes.chat are a port of the platform's own drawing, never drawn anew, and stay in its package under its licence (AGPL-3.0). | 2026-12-23 |
| 100 | A plugin hears and speaks through the core | Holding its screen gives the plugin the words, never the sound, and only the core opens the microphone. The service only turns voice into words and words into voice: no brain runs. Two permissions, `talk:answer` and `voice:play`. | 2026-12-23 |
| 101 | A plugin's screen may open by itself, when the person is free | An agent's answer or question must not wait to be found. It never covers an alarm, an approval, a talk or something being set up: then it is a notice. With `notices:show`. | 2026-12-23 |
| 102 | The sixteen screens of the agentes.chat plugin are approved, drawn live on the gadget | Approved by the owner as the first visual version, with the same animations as the film. They are drawn 25 times a second by the plugin, not played. | 2026-12-23 |
| 103 | Everything Agentes Charm did, decoupled and as a module | Asked by the owner. What is general goes to Pockon, the rest to the plugin, and agentes.chat gets only a small module, so that its pull requests can be accepted. It is tried on an instance of its own: the official code plus the module. [The list](charm-parity.md). | 2026-12-24 |
| 104 | A plugin's settings live in the dashboard, behind a gear | Asked by the owner: agentes.chat can be any server, and the plugin has to know which. The page is the same for every plugin and knows no platform; what there is to set comes from the package. The gadget needs none of it. | 2026-12-24 |

## Later

- **Video** (`display.video`, H.264 as in the Muse gadget): not now. When someone needs it, it comes as a pull
  request to the core.

## Open

- Buying the domains.

## History

- 2026-12-19: ~~Name: Pockit~~. Replaced by Pockon (#1) after the conflict search.
- 2026-12-19: ~~Service language decided by a load test between TypeScript and Go~~. The test was done; TypeScript
  was chosen (#17).
- 2026-12-19: ~~Plugin code runs directly from flash, linked at a fixed address~~. ELF in PSRAM measured the same
  speed with no fixed-address linking (#7).
- 2026-12-19: ~~Official plugins in C, with a Rust test plugin~~. Rust was measured and either language is accepted
  (#10).
- 2026-12-22: ~~Clients live in our repository, one folder each (#22)~~. The package is separate and may live anywhere (#59).
- 2026-12-22: ~~agentes.chat enters by its MCP server, with its code in our service and nothing changed upstream (#56)~~.
  It coupled the service to one platform and gave no live events (#59, #65).
