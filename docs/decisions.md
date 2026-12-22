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
| 22 | Where clients live | In our repository, one folder per client. | 2026-12-19 |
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
| 44 | MCP with a key per agent | Claude Code, Gemini CLI and others connect to `/mcp` with a key from the dashboard, which says whether it may ask for approvals and is limited in what it sends. Claude Code's own permissions reach the gadget by its HTTP hook, with nothing to install. Only a tap approves; what the gadget cannot show whole is decided on the computer. OAuth comes next. See [MCP](mcp.md). | 2026-12-21 |
| 45 | A lock, endless apps and buttons alone | The screen lights on a lock, so a pocket presses nothing. The round screen's apps go on in every direction, as on a watch. A board with PLUS, BOOT and PWR works without touch, so one without a touch screen can come later; a button does only what is highlighted. See the [design system](design-system.md). | 2026-12-21 |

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
