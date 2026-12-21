# MCP: agents that reach the gadget

**English** · [Português](mcp.pt-BR.md)

An agent that speaks MCP (Claude Code, Gemini CLI, Codex and others) sends notices to a person's Pockon and asks for
their approval, with the same keys, rules and messages as the [API](api.md).

## Connecting

Make a key in the dashboard, **Integrações › Nova chave da API**, one per agent. The dialog that shows it has the
command ready for each one:

```sh
claude mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp \
  --header "Authorization: Bearer $POCKON_KEY"

gemini mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp \
  --header "Authorization: Bearer $POCKON_KEY"
```

Any other client: a server of type HTTP at `<your service>/mcp`, with the header `Authorization: Bearer pk_…`.

## Tools

| Tool | What it does |
|---|---|
| `pockon_gadgets` | the account's gadgets, whether each is online, and the language to write in |
| `pockon_notify` | a notice: `title`, `text`, `urgent`, `gadget` |
| `pockon_ask` | an approval with one or two buttons; waits for the tap |
| `pockon_ask_result` | goes on waiting for an approval that came back as `pending` |
| `pockon_cancel` | takes an approval off the gadget |

`pockon_ask` waits up to 45 seconds and then answers `pending` with the id, because many clients drop a call after 60.
Every answer that is not a tap (`pending`, `timeout`, `cancelled`) says "not approved".

## Claude Code's permissions on the gadget

With this in `~/.claude/settings.json`, what Claude Code would ask in the terminal shows on the gadget, with **Negar**
and **Permitir**:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "http",
            "url": "https://pockon.cubo.company/api/v1/hooks/claude-code",
            "timeout": 130,
            "headers": { "Authorization": "Bearer $POCKON_KEY" },
            "allowedEnvVars": ["POCKON_KEY"]
          }
        ]
      }
    ]
  }
}
```

- No tap in 2 minutes, no gadget, or the service down: nothing is decided, and Claude Code asks on the computer.
- The gadget shows exactly what will run. What does not fit whole (over 280 characters), or has characters its fonts
  lack, only sends a notice to decide on the computer: nobody allows what they could not read.
- Claude Code's own rules still hold: what a deny rule refuses, the gadget cannot allow.

Tested with Claude Code 2.1.354: a command allowed on the gadget ran, and one denied did not.

## Security

- **One key per agent**, shown once; only its hash is stored. Deleting it stops the agent at once.
- **A key does only what it was made for:** a system that only informs gets a key without approvals, and the approval
  tools do not even appear to it.
- **Limits:** 20 messages a minute and 5 approvals waiting, per key. An agent in a loop does not flood the gadget.
- **Only the gadget answers.** No tool or route approves for the person; an agent cannot approve itself.
- Requests from web pages of other sites (another `Origin`) are refused.
- A gadget shows who asks: the key's name, which an agent cannot change through MCP.

Next: signing in through the browser (OAuth) instead of pasting a key, which is what claude.ai's connectors need.
