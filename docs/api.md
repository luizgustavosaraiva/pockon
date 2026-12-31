# API: notices and approvals

**English** · [Português](api.pt-BR.md)

Any system can send a notice to a person's Pockon or ask them to approve something, and get the answer back: an
agent (Claude Code, Codex), a script, an ERP ("a new client closed", "an invoice arrived at the warehouse"). The
notice opens on the gadget at once, lit and with a sound, even with the screen off and the chip dozing. For
agents that speak MCP, and for Claude Code's permissions, see [MCP](mcp.md).

## A key

In the dashboard, **API › Nova chave**. The key's name is shown above each notice on the gadget
("Claude Code", "ERP"), so make one per system. It is shown once; the dashboard keeps only its start and when it was
last used. Deleting it stops whatever uses it at once. A key can be made without
approvals, for a system that only informs. Each key sends up to 20 messages a minute and has up to 5 approvals waiting.

Every request sends it: `Authorization: Bearer pk_…`.

## Calls

Base address: your service, e.g. `https://pockon.cubo.company/api/v1`.

| Call | Body | Answer |
|---|---|---|
| `GET /gadgets` | | `{gadgets: [{id, name, online, language}]}` |
| `POST /notify` | `{title, text?, urgent?, from?, gadget?}` | `201 {id, gadgets}` |
| `POST /ask` | `{title, text?, options?, timeoutSec?, from?, gadget?, wait?}` | the result, below |
| `POST /question` | `{question, options?, many?, say?, part?, timeoutSec?, from?, gadget?, wait?}` | the result, below |
| `GET /ask/:id?wait=<s>` | | the result, waiting up to `wait` seconds (240 at most) for it |
| `DELETE /ask/:id` | | `{id, cancelled}`: the approval leaves the gadgets |

- `title` up to 60 characters; `text` up to 280 (it scrolls on the gadget); `from` up to 24, instead of the key's name.
- `gadget`: a gadget's id or name. Without it, every gadget of the account gets it; for an approval, the first answer
  on any of them counts and the others close.
- `urgent`: the notice rings three times.
- `options`: one or two buttons, up to 12 characters each; `["Negar", "Aprovar"]` by default. The answer gives the
  option's text and its index.
- `timeoutSec`: 10 to 600, 120 by default. Without an answer by then the approval leaves the gadget.
- `wait`: `false` answers at once with `pending`; by default the request waits for the answer (up to 240 s; past that
  it answers `pending` and `GET /ask/:id?wait=…` goes on waiting).

Result of an approval:

```json
{ "id": "…", "status": "answered", "choice": "Aprovar", "index": 1, "gadget": { "id": "…", "name": "Mesa" } }
```

`status` is `answered`, `timeout`, `cancelled` or `pending`.

A question (`POST /question`) has `question` up to 280 characters and up to 8 `options`, each `{label, note?}` with up to 60 and 90.
`many` lets several be picked, `say: false` takes away the person's own words, and `part` ("2 de 3") says which of several
it is: the next of a series shows at once, in silence. `GET` and `DELETE /ask/:id` are for it too. `409` with `OLD_GADGET`
when no gadget has firmware 0.3.26. An answer is not an approval:

```json
{ "id": "…", "status": "answered", "picks": [0], "choices": ["Postgres"], "said": null, "gadget": { "id": "…", "name": "Mesa" } }
```

Text is shown as sent, in the gadget's language (`GET /gadgets` gives it). Characters the gadget's fonts don't have
are brought to them: typographic quotes and dashes become plain ones, `€` becomes `EUR`, `²` becomes `2`,
other accents go (`ñ` → `n`), emoji are dropped.
Seven letters, small and capital, came with French: `è ë î ï ù û œ`. They stay on a gadget in French and are plain on the
others (`è` → `e`, `œ` → `oe`); the rest, such as `é`, `à` and `ç`, shows on all of them. A gadget keeps 511 bytes of `text`,
where a letter with an accent takes two: what does not fit ends in `…`.

Errors come with a sentence saying what to fix: `401` without a valid key, `400` with the field that is wrong, `404`
for a gadget that is not in the account, `403` for a key that may not do it, `429` past its limits, `409` when the account has no gadget.

## Examples

```sh
curl -X POST https://pockon.cubo.company/api/v1/notify \
  -H "Authorization: Bearer $POCKON_KEY" -H "Content-Type: application/json" \
  -d '{"title": "Nota de entrada", "text": "Chegou a NF 4812 da Distribuidora Sul no depósito."}'

curl -X POST https://pockon.cubo.company/api/v1/ask \
  -H "Authorization: Bearer $POCKON_KEY" -H "Content-Type: application/json" \
  -d '{"title": "Liberar o pedido 4812?", "options": ["Recusar", "Liberar"], "timeoutSec": 300}'
```

## On the gadget

The design system's screens 10 (notice) and 11 (approval). A notice closes with OK, the X, the back button or a swipe,
and the service learns it was seen. An approval stays until an option is tapped or it ends elsewhere (answered on
another gadget, timed out, cancelled), and keeps the screen lit meanwhile. With several open, they come one after the
other, oldest first. While an approval is open the gadget asks the service every 2 seconds, so the tap reaches the
caller within that; otherwise the gadget's request waits at the service and a new notice arrives at once.
