# Security policy

**English** · [Português](SECURITY.pt-BR.md)

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue, pull request or discussion for them.

Use GitHub's private vulnerability reporting: go to the
[Security tab](https://github.com/luizgustavosaraiva/pockon/security) and choose **Report a vulnerability**, or open
a [new private advisory](https://github.com/luizgustavosaraiva/pockon/security/advisories/new) directly. Only the
maintainers can see it.

A good report says:

- what is affected (core, plugin loader, service, a board, a version or commit);
- how to reproduce it, step by step;
- what an attacker can do with it;
- a fix or a workaround, if you have one.

Never send real tokens, passwords, Wi-Fi credentials or personal data. Replace them with fake values.

## In scope

- **Core**: the firmware, its drivers, Wi-Fi, the connection to the service, safe mode and core updates.
- **Plugin loader**: reading and installing a plugin package, the manifest, capabilities, and the limits a plugin
  must stay inside.
- **Signature checks**: anything that lets an unsigned or changed plugin or core run as if it were trusted.
- **Service**: the server, the client halves, the generic API and MCP, accounts, tokens and the `SecretStore`.
- **Protocol**: the messages between the gadget and the service, pairing, and how the connection is authenticated.

Out of scope: the benchmarks in `bench/` and the prototypes in `prototypes/` (they are not production code),
problems in a third-party client platform itself, and attacks that need someone to open the gadget and rewire it.
Third-party plugins belong to their authors, but report a plugin that escapes the core's limits here: that is a
core bug.

## What to expect

- We confirm we received the report within 7 days.
- We tell you whether we accept it, and our plan, within 30 days.
- We fix it in private and publish a GitHub security advisory with the release that fixes it. We credit you,
  unless you ask us not to.
- Please give us up to 90 days before you talk about it in public. If we need more time, we will say why.

This is a small open-source project run by volunteers, so these are goals, not promises. We do not run a bug bounty.

## Supported versions

Pockon has no stable release yet. Only the latest commit on `main` gets security fixes.
