# MCP: agents that reach the gadget

**English** · [Português](mcp.pt-BR.md)

An agent that speaks MCP (Claude Code, Claude, Gemini CLI, Codex and others) sends notices to a person's Pockon and
asks for their approval, with the same rules and messages as the [API](api.md).

## Connecting

The agent opens the browser, the person logs in to the dashboard and taps **Permitir**. No key is copied. The
commands for each agent are in the dashboard, **Integrações › Conectar um agente**:

```sh
claude mcp add --scope user --transport http pockon https://pockon.cubo.company/mcp
claude mcp login pockon

codex mcp add pockon --url https://pockon.cubo.company/mcp
```

On claude.ai and in the Claude app: **Settings › Connectors › Add custom connector**, with the address
`https://pockon.cubo.company/mcp`. Any other client: a server of type HTTP at `<your service>/mcp`.

The **Permitir** screen shows the agent's name, what it may do (approvals can be unticked) and where the answer goes.
There the person picks **which gadgets the agent reaches**: one, some, or **Todos**, which also takes in the gadgets
added later. The dashboard lists the connected agents with their gadgets and last use, changes the gadgets of any of
them from its next message on, and disconnects it.

### With a key instead

For what has no browser, a key from **Integrações › Nova chave** goes in the header `Authorization: Bearer pk_…`. It is
also the only way on a Pockon served over plain `http` at home: the browser login needs `https`, or the same computer.

## Tools

| Tool | What it does |
|---|---|
| `pockon_gadgets` | the gadgets the agent reaches, whether each is online, and the language to write in |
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

- **Nobody gets in without the owner's "Permitir".** An agent may introduce itself, which gives it nothing. What nobody
  allowed within a day is erased.
- **Disconnecting works at once:** the permission is read on every request, not only when a token ends.
- **Only the gadgets picked.** The others do not exist to the agent: it neither lists them nor sends to them. The same goes
  for a key, whose gadgets are picked when it is made. A gadget taken off the account leaves these lists; added again, it
  is picked again.
- **A login is only for the MCP server:** its tokens do not open the dashboard or the API, and renew by themselves.
- **One key per agent**, for those that use keys: shown once, only its hash is stored. Deleting it stops the agent at once.
- **A key does only what it was made for:** a system that only informs gets a key without approvals, and the approval
  tools do not even appear to it.
- **Limits:** 20 messages a minute and 5 approvals waiting, per key. An agent in a loop does not flood the gadget.
- **Only the gadget answers.** No tool or route approves for the person; an agent cannot approve itself.
- Requests from web pages of other sites (another `Origin`) are refused.
- A gadget shows who asks: the key's name, or the name the agent gave when it was allowed. That one is its own word,
  so the **Permitir** screen also shows where the answer goes, which it cannot fake.

Tested with Claude Code 2.1.354 and Codex. The protocol is [Better Auth](https://www.better-auth.com)'s MCP plugin; what is
Pockon's is in `service/server/src/oauth.ts`.
