# Webhooks: any system that already sends something

**English** · [Português](webhooks.pt-BR.md)

Many systems can post to an address when something happens: a shop, a monitor, a backup, a form. A webhook of Pockon is
such an address. It takes what the system already sends, and the person picks in the dashboard what goes on the
[notice](notices.md). Nobody writes code, and Pockon knows nothing of the system that sends.

To write the call yourself, or to ask for an approval, use the [API](api.md).

## Making one

1. In the dashboard, **API › Webhooks › Novo webhook**: its name, shown above each notice, and the gadgets it reaches.
2. Paste the address in the other system, where it asks for a webhook URL, and have it send a test.
3. What came shows by itself, field by field. Tap the ones that go in the title and in the text, and write around them.
4. If it is too much, turn on **Avisar só às vezes**: it tells only when one field has a value, such as `error.level` is
   `critical`. Capital letters make no difference.
5. **Testar no gadget** sends it as it is on the screen; **Salvar** makes it count.

Until it is saved nothing reaches the gadget: what comes waits in the dashboard, and the list says that the notice is
missing.

## What it takes

`POST` to the address, with no key: JSON, a form (also one with JSON inside a field) or plain text, which comes as the
field `text`. A field's name is its path: `{"error": {"title": "…"}, "tags": ["a"]}` gives `error.title` and `tags.0`.
The names are the ones of the system that sends; Pockon shows them as they come.

| Answer | When |
|---|---|
| `201 {"status": "sent"}` | the notice went to the gadgets |
| `202 {"status": "skipped"}` | the field did not have the value |
| `202 {"status": "kept"}` | the notice was not made yet |
| `400` | nothing inside |
| `404` | no webhook at this address |
| `409` | no gadget to tell |
| `413` | over 256 KB |
| `429` | more than 60 requests, or 20 notices, in a minute |

A title goes up to 60 characters and a text up to 280; what is longer is cut with "…". A field that did not come leaves
its place empty, and a title left empty becomes the webhook's name.

## Safety

- **The secret is in the address.** Who has it can send notices, and nothing else: it reads nothing of the account. If
  it leaks, delete the webhook and make another. It is kept encrypted, and it is never in **Registros**.
- **Only the last thing that came is kept**, for the person to pick from, up to 300 characters of each field.
- Signatures that some systems add are not checked.
- Every request is in **Registros** for 30 days, without what was in it, also the ones that did not tell.
