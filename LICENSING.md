# Licensing

**English** · [Português](LICENSING.pt-BR.md)

Pockon is open source. The gadget and the service are under the **GNU AGPL-3.0**, and what a plugin is made with is
under the **Apache License 2.0**. This page explains it; the licenses themselves are what counts.

## What is under which

| Part | License |
|---|---|
| Everything not listed below: the firmware (`gadget/`, `bench/ui/`), the simulator, the service and the dashboard (`service/`), the design, the site and the documentation | [AGPL-3.0-only](LICENSE), with the [additional permission](NOTICE) in `NOTICE` |
| The plugin kit: `gadget/include/pockon/plugin.h`, `plugin_lent.h`, `package.h`, `permissions.h`, `clip.h` and `signing_key.h`, `tools/plugin.py` and `schemas/` | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| The plugins in `plugins/`, each by the `license` of its manifest: Apache-2.0, except `plugins/agentes-chat`, AGPL-3.0-only | see each `manifest.json` |
| The plugin experiments: `bench/plugin-client`, `bench/plugin-elf`, `bench/plugin-rust` and `bench/rust` | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| The code examples inside the documentation | [Apache-2.0](LICENSES/Apache-2.0.txt) |
| Code and art that came from other projects | their own licenses, listed in [`NOTICE`](NOTICE) |

The name, the logo and the sound of Pockon are not part of any of these licenses: [Trademarks](TRADEMARKS.md).

## What you can do

| You want to... | |
|---|---|
| Use Pockon at home or in a company, on as many gadgets as you like | Yes, free |
| Host it for other people, and charge for it | Yes |
| Sell gadgets with Pockon on them | Yes: say that it is under the AGPL and where its source is |
| Charge for installing, support or training | Yes |
| Change it for yourself | Yes, and nobody has to see it |
| Give or sell a changed version, or let other people use one over the network | Yes, and you offer those people its whole source, under the AGPL |
| Make a plugin | Yes, under any license, closed ones included |
| Give out a changed version without its source | No. Ask the maintainer about other terms |

## Plugins

A plugin that reaches Pockon only by the plugin interface is a work of its own, and its author picks its license. The
same goes for what talks to the service by its API or by MCP. `NOTICE` says it in the terms of the license.

## Versions from before

Pockon was under the Apache License 2.0 until 2026-12-31, firmware 0.3.28 included. Those versions stay under it. What
was contributed under it before the change keeps its authors' copyright and that license, and is part of the AGPL
versions as the Apache License allows.

## Contributing

Whoever contributes accepts a [Contributor License Agreement](CLA.md) once. You keep the copyright of your work.
[Contributing](CONTRIBUTING.md#license) says how.
