# Contributing to Pockon

**English** · [Português](CONTRIBUTING.pt-BR.md)

Thank you for helping. Pockon runs on small devices that people carry all day, so the rules here exist for one
reason: a contribution must never make the gadget worse. Read this page once before your first pull request.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems are reported
privately, as described in [SECURITY.md](SECURITY.md), never in a public issue.

## Ways to contribute

| You want to... | Start here |
|---|---|
| Report a bug | open an issue with the bug template: board, core version, what you did, what the screen showed |
| Add support for a board | [Adding a board](docs/adding-a-board.md) |
| Connect your platform to the gadget | [Integrating a client](docs/integrating-a-client.md) and [Creating a plugin](docs/creating-a-plugin.md) |
| Add a feature for every platform | an extension ([Creating a plugin](docs/creating-a-plugin.md)); a core change only when an extension can't do it |
| Improve the documentation | edit both the English file and its `.pt-BR.md` twin in the same pull request |
| Translate | today the core supports English and Portuguese; open an issue with the "New language" form and wait for the answer before starting |
| Suggest an improvement | open an issue with the "Improvement" form, or a discussion when it is still an open idea |

For anything bigger than a bug fix, open an issue first and describe what you want to do. It saves you from
writing code that can't be merged.

## The rules

### 1. Today's performance is the floor

Nothing is merged if the screen, audio, response time, memory or battery get worse on a real board. Pull requests
that touch the core, a board or a plugin attach measurements from before and after, on the reference board
(Waveshare ESP32-S3-LCD-1.54) and on the board they change:

| Measurement | Where it comes from |
|---|---|
| Free internal RAM, and its minimum | the core's minute log on the serial port |
| Frame time | the same log |
| Boot to connected | the same log |
| Voice turn time | `bench/network`, or a real conversation |
| Binary size | `idf.py size` |

A small regression may be accepted only when the pull request explains what people gain in exchange, and a
maintainer agrees.

### 2. CI must be green

Every pull request runs the checks in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). A pull request with a
failing check isn't reviewed.

| Check | What it guarantees |
|---|---|
| `firmware` | every firmware project builds with ESP-IDF v6.1.1 |
| `rust-plugins` | the Rust plugins still build and link without undefined symbols |
| `service` | the service code compiles (TypeScript and Go prototypes today) |
| `tools` | the unit tests of the tools (the packer today) pass |
| `docs` | every link resolves, every document has its Portuguese twin, schemas and board files validate |

As the core is extracted, CI gains the simulator tests: every screen on every board and test profile, in both
languages. A core pull request must pass all of them.

### 3. The core changes only when it must

The core is shared by every platform, so it grows slowly:

- Something only one platform needs belongs in that platform's plugin.
- A feature many platforms could use belongs in an extension first. It moves into the core only after it proves
  itself and the maintainers agree.
- The core takes pull requests for hardware support, timing-critical code (audio, radio), interrupts and flash
  access, because those can't be done safely from a plugin.
- A change to the core API (`gadget/include/pockon/plugin.h`) follows [versioning](#versioning): additions at the end
  bump the minor version, anything else bumps the major version and needs an issue agreed first.

### 4. Tests come with the change

- Bug fixes come with a test that fails before the fix, when the bug can be reproduced off the device.
- New behavior comes with tests: unit tests for tools and service code, simulator tests for screens and the core.
- Hardware behavior that can't run in CI comes with an on-device checklist in the pull request: what you tested,
  on which board, and the result.

### 5. Everything shows on screen

No stuck state and no silent failure. When something goes wrong, the gadget shows what happened and how to fix it,
in both languages. Reviews check this.

### 6. English code, two-language docs

- Code, identifiers, comments, logs and commit messages are in English.
- Every visible text comes from translation files, whole in English and Portuguese ([Languages](docs/languages.md)).
- Documentation is written in English with a Portuguese twin (`file.md` and `file.pt-BR.md`), updated in the same
  pull request. If you can't write one of the two languages, say so in the pull request and a maintainer will help.

### 7. No secrets, no personal data

Never commit tokens, keys, passwords, Wi-Fi names, IP addresses of your network or anyone's personal data. Use
placeholders such as `192.0.2.1` and `example.com`.

## How to make a pull request

1. Fork the repository and create a branch from `main`.
2. Make your change, small and focused: one subject per pull request.
3. Run the checks locally (below).
4. Write commits in the [Conventional Commits](https://www.conventionalcommits.org/) style (`fix:`, `feat:`,
   `docs:`, `perf:`, `test:`, `chore:`), and sign them off for the
   [Developer Certificate of Origin](https://developercertificate.org/) with `git commit -s`.
5. Open the pull request and fill in the template, including measurements and the on-device checklist when they
   apply.
6. A maintainer reviews it. Core, board and schema changes need a maintainer's approval
   ([CODEOWNERS](.github/CODEOWNERS)). Expect questions: they are how we keep the gadget working for everyone.

## How pull requests are merged

`main` is protected. Nobody pushes to it directly, maintainers included: every change goes through a pull request.
GitHub enforces these rules, so a pull request that doesn't meet them can't be merged:

| Rule | Why |
|---|---|
| Every CI check passes: `Firmware (ESP-IDF)`, `Rust plugins (Xtensa)`, `Service prototypes (Bun, Go)`, `Tools (Python)`, `Docs and schemas`, `PR rules` | nothing that breaks a build, a test or the docs reaches `main` |
| The title follows Conventional Commits (`fix(core): ...`, `docs: ...`) | the title becomes the commit message on `main` and feeds the changelog |
| Every commit is signed off (`git commit -s`) | the Developer Certificate of Origin: you have the right to contribute the code |
| One approving review from a code owner | someone who knows that part of the gadget looked at it |
| A new push dismisses earlier approvals | what was approved is what gets merged |
| Every review conversation is resolved | no question is left behind |
| The branch is up to date with `main` | CI ran against what `main` will actually become |
| Squash merge only, linear history | one commit per pull request on `main`, easy to read and to revert |

After the merge, the branch is deleted automatically.

### Labels and lifecycle

- Every issue starts from one of the [forms](https://github.com/luizgustavosaraiva/pockon/issues/new/choose), which
  gives it its label (`bug`, `translation`, `enhancement`, `board`, `plugin`). An automatic check answers what is right and
  what is missing. Edit the issue and the answer updates; it carries `needs info` until everything is there. Then a
  maintainer reads it.
- An issue labeled `good first issue` is a good place to start. Comment on it before you begin, so two people don't
  do the same work.
- A pull request with no activity from its author for 30 days after a review request may be closed. It can be
  reopened at any time.

## Running the checks locally

```sh
# Documentation: links, Portuguese twins, schemas
python3 tools/check_docs.py

# Packer tests
python3 -m unittest discover -s bench/tools

# Firmware (after installing ESP-IDF v6.1.1 and sourcing its export.sh)
cd bench/plugin-client && idf.py build
```

Each folder's README says how to build and test what's inside it.

## Versioning

- **Core:** semver. The core API has its own version (`PK_API_MAJOR.PK_API_MINOR`), so plugins know what they can
  use.
- **Protocol:** an integer, negotiated in `hello` and `ready` ([Protocol](docs/protocol.md)).
- **Plugins:** semver, declared in each manifest ([Publishing a plugin](docs/publishing-a-plugin.md)).

## License

Pockon is under the [GNU AGPL-3.0](LICENSE), and the plugin kit under the
[Apache License 2.0](LICENSES/Apache-2.0.txt): [Licensing](LICENSING.md) says which part is which. Your contribution is
published under the license of the part it changes.

You also accept the [Contributor License Agreement](CLA.md), once. You keep the copyright of your work, and you let the
maintainer license it on other terms too, commercial ones included. On your first pull request a comment asks for it: you
answer with one sentence, and the `CLA` check turns green. Your sign-off (`git commit -s`) certifies that you have the
right to submit each commit.
