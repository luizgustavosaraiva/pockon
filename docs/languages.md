# Languages

**English** · [Português](languages.pt-BR.md)

Pockon starts with two languages: English (`en`) and Brazilian Portuguese (`pt-BR`). The core decides which one the
gadget shows, and everyone else follows it: the core's own screens, every plugin, and every client. Code, comments
and logs are always in English, whatever language the gadget shows. The gadget, the service and the dashboard also speak
French (`fr`), from the community.

## Dashboard

Choose **Português**, **English** or **Français** at sign-in, in the account menu, or under **My account**. Before sign-in the dashboard uses `pockon:language` in local storage, then the browser language (Portuguese for `pt`, French for `fr`, US English otherwise). An explicit sign-in choice updates the account. Otherwise the account preference applies after sign-in. Switching keeps the current page, form values, and gadget language.

Add matching keys to `en.json` and `pt-BR.json` in `service/web/src/translations/`; what another language misses is shown in English. File sizes, quotation marks and whole questions are texts too (`text.mb`, `text.quoted`, `files.delete_confirm`), because languages write and space them differently. Use `tr` for text, `rich` for inline elements, and `_one` with a numeric `n` for singular forms. Run `bun test` from `service/web` to check the catalogs and their placeholders.

## Service requests

The dashboard sends `Accept-Language`. The service chooses English, Brazilian Portuguese or French for the request, including errors, plugin descriptions, and written conversations. Clients without this header keep Portuguese. A gadget's reported or stored language takes precedence. Error codes and field names stay the same.

For background tasks a specific gadget takes precedence. A shared card uses the common language of the gadgets, or the account preference when they differ or there is no gadget. Accounts without a preference fall back to English. Migration 0033 gives existing accounts `pt-BR`. The service catalogs live in `service/server/src/translations/`.

The letters that came with French (`è`, `ë`, `î`, `ï`, `ù`, `û`, `œ`) go only to a gadget that says it shows French, as its firmware has them. An older firmware shows `?` for them, so a gadget in another language gets `e`, `i`, `u` and `oe` (`drawnIn`, in `messages.ts`).

## Who decides

- The person picks the language on the gadget, in **Settings › Language**: one row a language, each in its own words.
  It changes at once, without a restart. A gadget out of the box asks this before anything else; one that already has
  a network or an account when it gets this version goes on in Portuguese, the only language there was.
- The core keeps the choice and tells everyone (the plugins' part comes with the plugins):
  - plugin code reads it with `language()` and gets `PK_EV_LANGUAGE` when it changes;
  - the service gets it when the gadget registers and in every status (`"language": "pt-BR"`), keeps it, and gives it
    to whoever writes to the gadget (`GET /api/v1/gadgets`, the MCP tool `pockon_gadgets`);
  - the [setup page](setup-page.md) opens in it;
  - the service passes it to the client half, which asks its platform for replies in that language when the
    platform supports it.

## Translation files

The core and every plugin keep their text in one JSON file per language, with the same keys in every file:

```
translations/en.json
{
  "approval.title": "Approve?",
  "approval.yes": "Approve",
  "approval.no": "Reject",
  "agent.thinking": "{agent} is thinking",
  "error.offline": "No connection to {service}. Check the Wi-Fi in Settings."
}

translations/pt-BR.json
{
  "approval.title": "Aprovar?",
  "approval.yes": "Aprovar",
  "approval.no": "Recusar",
  "agent.thinking": "{agent} está pensando",
  "error.offline": "Sem conexão com {service}. Confira o Wi-Fi nos Ajustes."
}
```

- Keys are lowercase, with a dot between the area and the item.
- Placeholders are `{name}`, filled by the code. The same placeholders must appear in every language.
- A plugin's keys are its own: the core keeps each plugin's text apart, so two plugins can use the same key.
- When packing, the tool compiles each file into a compact table so the gadget can look keys up without parsing
  JSON.

## The core's texts

`gadget/translations/en.json`, `pt-BR.json` and `fr.json`. `python3 tools/translations.py` makes `text_ids.h` (one id a key) and
`text_table.c` from them: constant tables that stay in the flash, so a language costs no RAM and changing it is one
byte. The code asks for a text by its id:

```c
pk_text(fb, pk_t(TX_APP_TIMER), …);
pk_say(buf, sizeof buf, TX_DATE, weekday, month, PK_NUM(day));  // the number of values is checked when compiling
```

- Order, not only words: "Sat, December 20", "Sáb, 20 de dezembro" and "Samedi 20 décembre" are the same key, `date`.
- What is kept to be shown later (why a network failed, why an update did not install) is kept as the id and its values
  (`pk_note_t`), never as words: it is always in the language of who reads it now.
- `page.` keys are the setup page's (`design/web.py` puts them in it) and `sim.` ones the simulator's. The firmware
  carries neither.
- CI runs `python3 tools/translations.py --check`: a missing or empty text, other placeholders, a character the fonts
  don't have, a generated file left behind, or Portuguese written in the code fails.
- `render_ui` draws every screen in every language on both shapes.

## Rules for plugin authors

1. **Ship English and Portuguese, whole.** The packing tool refuses a plugin that is missing one of the two, or a key
   in one of them. Any other language is welcome and may be incomplete: put it in `translations/fr.json`, and in
   `store/fr.json` for the store. What it does not have is shown in English.
2. **No hard-coded visible text.** Every string a person reads comes from `text(key)`. Names (an agent's name, a
   platform's name) are data, not translations.
3. **Follow the gadget, not the phone.** The language is the one the core reports, even if the platform account is
   set to another one.
4. **Fit both languages.** Portuguese text is often 20 to 30% longer than English. Screens are checked with the
   longer one.

## Rules for clients

- What the client half sends to the gadget for people to read (notices, approval titles, failure reasons) must be in
  the gadget's language.
- When the platform can't answer in that language, the client sends what it has and the gadget shows it as is. It
  never shows a translation key or an empty screen.

## What the core does when something is missing

- A key missing in the active language: the core shows the English text, and logs the missing key with the
  plugin's id.
- A key missing in English too: the core shows a generic "Text missing" message in the active language, never the
  raw key, and logs it.

## Adding a language

English and Brazilian Portuguese are always whole: CI fails when one of them misses a text. Every other language is the
community's. A text it does not have yet is shown in English, so new work never waits for a translation, and
`python3 tools/translations.py --check` lists what is left to translate. What it does have is checked like the others:
no empty text, the same placeholders, only characters the fonts have.

Open an issue with the "New language" form first. Then, one pull request for each part:

1. **Gadget:** `gadget/translations/<code>.json`; the code at the **end** of `LANGUAGES` in `tools/translations.py` (the
   place in that list is the number a gadget saves); the letters it needs in the fonts (`design/c_export.py`); and its setup
   page in `bench/ui/main/CMakeLists.txt` and `net.c`. The Language screen shows it by itself, so `language.title`,
   `language.name` and `language.short` are always its own.
2. **Service:** `service/server/src/translations/<code>.json` and its place in `service/server/src/i18n.ts`, with the
   sentences written in the code (`git grep '"pt-BR": {' service/server/src`) and the words it listens for, in
   `service/server/src/brain/`: `EMPTY` and `secret` (`memory.ts`), `CLAIMS` (`think.ts`), `listNamed` (`notes.ts`) and
   `APPS` (`gadget.ts`). Until then a gadget in that language gets
   the service's words in English; the assistant already answers a talk in the gadget's language. Letters that its
   firmware brought to the fonts go only to a gadget that has them (`drawnIn` in `messages.ts`).
3. **Dashboard:** `service/web/src/translations/<code>.json` and its line in `languages`, in `service/web/src/lib/i18n.tsx`.
