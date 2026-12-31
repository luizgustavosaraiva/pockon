# Pockon

**English** · [Português](README.pt-BR.md)

<p align="center"><img src="assets/brand/png/banner.png" width="800" alt="Pockon: an open pocket gadget for AI agents"></p>

[![CI](https://github.com/luizgustavosaraiva/pockon/actions/workflows/ci.yml/badge.svg)](https://github.com/luizgustavosaraiva/pockon/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSING.md)
[![GitHub stars](https://img.shields.io/github/stars/luizgustavosaraiva/pockon?style=flat&logo=github)](https://github.com/luizgustavosaraiva/pockon/stargazers)
[![ESP-IDF v6.1.1](https://img.shields.io/badge/ESP--IDF-v6.1.1-e7352c.svg)](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32s3/)
[![Chip: ESP32-S3](https://img.shields.io/badge/chip-ESP32--S3-informational.svg)](boards/README.md)
[![Plugins: C | Rust](https://img.shields.io/badge/plugins-C%20%7C%20Rust-orange.svg)](docs/creating-a-plugin.md)
[![Languages: en | pt-BR](https://img.shields.io/badge/languages-en%20%7C%20pt--BR-green.svg)](docs/languages.md)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**[pockon.com](https://pockon.com)**: see it, choose a board and install from the browser.

Pockon is an open pocket gadget for AI agents that works with any platform. One firmware runs the
gadget, and a single plugin file connects it to the platform you already use: agentes.chat, tucano.sh, OpenBot,
or your own agent through a generic API and MCP. Like a mod for a game: you drop one package in, and the gadget gains
that platform's screens, look and features.

Status: early. The documentation below is the contract, under review. The core is being extracted from the
[Agentes Charm](https://github.com/luizgustavosaraiva/agentes-charm) firmware, which already runs on the supported
boards; the plugin loader, package format and service were measured on real hardware (see
[Benchmarks](docs/benchmarks.md)).

## The pieces

| Name | What it is |
|---|---|
| **Core** | The gadget's firmware: drivers, Wi-Fi, the connection to the service, voice, audio, screen rendering, language, safe mode. One build per board. |
| **Board** | The description of one piece of hardware (pins, screen, buttons, sensors). The core is built once per board. |
| **Client** | An external platform that wants to use the gadget: agentes.chat, OpenBot, tucano.sh. |
| **Plugin** | One package file that the core installs, kept apart from the firmware. A client ships one plugin. |
| **Bridge** | The part of a plugin that connects the gadget to its client. A client's plugin always has one. |
| **Extension** | The part of a plugin that adds a feature the core doesn't have yet (for example, reading a fitness band). A plugin can carry any number of them, and a plugin can be extensions only. |
| **Capability** | The name of one feature, like `display.video` or `band.heart_rate`. The core and extensions *provide* capabilities; a plugin's manifest says which ones it *provides* and which ones it *requires*. |
| **Assets** | The media inside a plugin: images, animations, short H.264 videos, sounds. |
| **Translations** | The plugin's text in every language the core supports (today English and Portuguese). |
| **Service** | The server the person runs (self-hosted first). It sits between the gadget and the clients. |

```
               gadget                                     service                    clients
 ┌─────────────────────────────────┐            ┌──────────────────────┐
 │ plugin  agentes-chat.pockon     │            │ client half:         │       ┌──────────────┐
 │  ├ bridge ─────────────────────────────┐     │  agentes-chat  ──────────────▶ agentes.chat │
 │  ├ extensions                   │      │     │  tucano        ──────────────▶ tucano.sh    │
 │  ├ assets, translations         │      │     │  api + mcp     ◀──────────────  any agent   │
 │  └ manifest                     │      │     │                      │       └──────────────┘
 ├─────────────────────────────────┤      │     │                      │
 │ core  (one build per board)     │◀─────┴────▶│ WebSocket: JSON for  │
 │  drivers, voice, screen, i18n,  │  one conn. │ control, binary for  │
 │  capabilities, plugin loader    │            │ audio and files      │
 └─────────────────────────────────┘            └──────────────────────┘
```

With 4 boards and 4 clients you build 4 firmwares and 4 plugins, never 16 combinations.

## Rules everyone follows

- **Today's performance is the floor.** Nothing ships if the screen, audio, response time or battery get worse,
  measured on the device.
- **Everything shows on screen.** No stuck state and no silent beep: the gadget always says what happened and how
  to fix it, including when a plugin fails.
- **The gadget can never be locked out.** Safe mode and core updates stay reachable whatever a plugin does.
- **Two languages from day one.** The core picks the language (English or Portuguese). Every plugin ships its text
  in both, and every client sends text in the gadget's language.
- **Code is 100% English.** Identifiers, comments, file names and logs.

## Documentation

### Start here

| You are... | Read |
|---|---|
| Going to use a Pockon | **[Getting started](docs/getting-started.md)**: flash the board, start your dashboard, install a plugin |
| [Self-hosting](docs/self-hosting.md) | Your own Pockon on Dokploy, Coolify, Portainer or any server |
| Curious about the project | this page, then [Concepts](docs/concepts.md) |
| A platform that wants its own plugin | [Creating a plugin](docs/creating-a-plugin.md), [Integrating a client](docs/integrating-a-client.md), [Publishing a plugin](docs/publishing-a-plugin.md) |
| Bringing a new board | [Boards](boards/README.md), [Adding a board](docs/adding-a-board.md) |
| Contributing code or docs | [Contributing](CONTRIBUTING.md), [Maintainers](MAINTAINERS.md) |
| Making art, screens or a plugin store page | [Brand](docs/brand.md), [Design system](docs/design-system.md) |

### Reference

| Document | What it covers |
|---|---|
| [Where we are](docs/status.md) | What is done, what is next and what waits for a decision. Read it first |
| [What Agentes Charm did](docs/charm-parity.md) | Each thing it did, where it lives in Pockon, and what is still missing |
| [The plugin model](docs/plugin-model.md) | What a plugin is for, permissions, who translates messages, and what never enters the core |
| [Concepts](docs/concepts.md) | Every piece in depth, how they fit, and the lifecycle of a plugin from install to update |
| [Plugins](docs/plugins.md) | What a plugin is on the gadget today, installing one, how it is loaded and what happens when it breaks |
| [Plugin package](docs/plugin-package.md) | The package file, the manifest, capabilities, translations and how the core installs it |
| [Connecting a platform](docs/connecting-a-platform.md) | How a platform and its plugin talk: the login, the requests and the signed events |
| [Translators](docs/translators.md) | For a platform with nothing made for Pockon: the plugin brings what translates, sealed in the service |
| [Core API](docs/core-api.md) | What the core offers to bridges and extensions, and the rules their code must follow |
| [Languages](docs/languages.md) | How the core, plugins and clients handle English and Portuguese |
| [Protocol](docs/protocol.md) | The messages between the gadget and the service |
| [Integrating a client](docs/integrating-a-client.md) | Step by step for a platform that wants its own plugin, plus the generic API and MCP |
| [Design system](docs/design-system.md) | Colors, the pixel font, icons, components and the reference screens, and how they are generated |
| [The site's 3D](docs/site-3d.md) | How the gadgets that turn on pockon.com are modeled, rendered and put together |
| [Setup page](docs/setup-page.md) | Wi-Fi by QR code, the page the gadget serves, and the fields plugins add |
| [Service and dashboard](docs/service.md) | The server and dashboard: login, how they carry the design system, running, testing and deploying |
| [Saving power](docs/power.md) | Screen time, dozing while reachable, the radio, turning off by itself |
| [Memory](docs/memory.md) | What goes in the fast RAM and what does not, the checks, and how to measure it |
| [Debug and release builds](docs/debug.md) | Driving a gadget over USB (screenshots, taps, drags, buttons), and what releases leave out |
| [API: notices and approvals](docs/api.md) | Sending notices and approvals from any system, with a key from the dashboard |
| [Webhooks](docs/webhooks.md) | Turning what any system already sends into a notice, with no code |
| [MCP](docs/mcp.md) | Claude Code, Gemini CLI and other agents: notices, approvals and permissions on the gadget |
| [Updates over the internet](docs/updates.md) | Releases from a tag, how a gadget downloads, checks and goes back by itself |
| [Voice](docs/voice.md) | Hold to talk: the providers, the codec and its measurements, and how a talk travels |
| [Recorder](docs/recorder.md) | A conversation becomes minutes: on the gadget, without internet, and in the dashboard |
| [Notices](docs/notices.md) | One queue for everything that calls the person, and how a plugin uses it |
| [The brain](docs/brain.md) | Pockon's own agent: one for all your gadgets, with memory, cards and reminders |
| [The agent's computer](docs/computer.md) | Where it keeps files and runs commands, and what stops it |
| [AI plans](docs/ai-plans.md) | The Assistant thinking with the Claude or ChatGPT plan you already pay |
| [Roadmap](docs/roadmap.md) | What comes next: core screens, Wi-Fi by QR, updates over the internet, AI limits |
| [Decisions](docs/decisions.md) | What was decided, when and why |
| [Benchmarks](docs/benchmarks.md) | Measurements on the real gadget and on the service that back the decisions |
| [Schemas](schemas/) | JSON Schemas for plugin manifests, translation files and board files |
| [Example plugin](plugins/dice) | A die: a whole plugin in one C file, to copy from |

The C header for plugin code is [`gadget/include/pockon/plugin.h`](gadget/include/pockon/plugin.h).

## Repository layout

```
boards/       one folder per maker and model: pinout, schematic, specs (board.json)
docs/         the documentation, in English with a Portuguese twin for each file
plugins/      plugins, and the sample to copy from
gadget/       the C API for plugin code (the core itself moves here from the Agentes Charm firmware)
schemas/      JSON Schemas that every manifest, translation file and board file must follow
bench/        measurements on the real gadget (plugin loading, C vs Rust, network)
prototypes/   service prototypes used to choose the service language
tools/        repository tools (documentation checks)
```

## Contributing

Contributions are welcome: new boards, plugins for open platforms, fixes and documentation. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first; it explains the rules that keep the gadget fast for everyone. Please follow
the [Code of Conduct](CODE_OF_CONDUCT.md), and report security problems as described in [SECURITY.md](SECURITY.md).

## Contributors

Everyone who helps is listed here: code, docs, boards, tests, design, ideas. A maintainer adds you by commenting
`@all-contributors please add @your-user for code` on your pull request or issue. Who maintains what is in
[MAINTAINERS.md](MAINTAINERS.md).

<!-- ALL-CONTRIBUTORS-LIST:START - Do not remove or modify this section -->
<!-- prettier-ignore-start -->
<!-- markdownlint-disable -->
<table>
  <tbody>
    <tr>
      <td align="center" valign="top" width="14.28%"><a href="https://github.com/luizgustavosaraiva"><img src="https://avatars.githubusercontent.com/luizgustavosaraiva?s=80" width="80px;" alt="Luiz Gustavo Saraiva"/><br /><sub><b>Luiz Gustavo Saraiva</b></sub></a><br />💻 📖 🎨 🔌 🚧 📆</td>
    </tr>
  </tbody>
</table>
<!-- markdownlint-restore -->
<!-- prettier-ignore-end -->
<!-- ALL-CONTRIBUTORS-LIST:END -->

## License

[GNU AGPL-3.0](LICENSE): use it, host it and sell it, and who gives or hosts a changed version for others offers them its
source. The plugin kit is under the [Apache License 2.0](LICENSES/Apache-2.0.txt), and a plugin may have any license.
[Licensing](LICENSING.md) says it all in a table. The name and the logo have [rules of their own](TRADEMARKS.md).
