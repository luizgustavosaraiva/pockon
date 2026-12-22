# Read this first

For anyone, person or coding agent, who picks up work on Pockon.

1. [Where we are](docs/status.md): what is done, what is next and what waits for the owner's word.
2. [The plugin model](docs/plugin-model.md): the rule that every feature is checked against.
3. [Decisions](docs/decisions.md) and [Roadmap](docs/roadmap.md).
4. The page of the part you will touch: the list is in the [README](README.md).

## The rule that decides most questions

**Pockon is the operating system; everything of a platform lives in its plugin.** Before writing code, ask: "would this
line exist if that platform did not?" If not, it goes in the plugin's package. Never in the firmware (`gadget/`,
`bench/ui/`), nor in the service (`service/`), nor in the dashboard. agentes.chat is only the first example.

## Before starting an item

- Read what was already decided and what already exists about it. Write the scope in one paragraph and check it against
  the plugin model.
- New screens are drawn in the design system first and approved by the owner, then built.

## After each step

- Update [Where we are](docs/status.md) in the same commit, in both languages. A decision gets a number in
  [Decisions](docs/decisions.md).
- Say what was not tested. Never write that something is done because a stand-in passed.
