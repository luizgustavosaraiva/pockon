# Languages

**English** · [Português](languages.pt-BR.md)

Pockon starts with two languages: English (`en`) and Brazilian Portuguese (`pt-BR`). The core decides which one the
gadget shows, and everyone else follows it: the core's own screens, every plugin, and every client. Code, comments
and logs are always in English, whatever language the gadget shows.

## Dashboard

Choose **Português** or **English** at sign-in, in the account menu, or under **My account**. Before sign-in the dashboard uses `pockon:language` in local storage, then the browser language (Portuguese for `pt`, US English otherwise). An explicit sign-in choice updates the account. Otherwise the account preference applies after sign-in. Switching keeps the current page, form values, and gadget language.

Add matching keys to both JSON files in `service/web/src/translations/`. Use `tr` for text, `rich` for inline elements, and `_one` with a numeric `n` for singular forms. Run `bun test` from `service/web` to check both catalogs and their placeholders.

## Service requests

The dashboard sends `Accept-Language`. The service chooses English or Brazilian Portuguese for the request, including errors, plugin descriptions, and written conversations. Clients without this header keep Portuguese. A gadget's reported or stored language takes precedence. Error codes and field names stay the same.

For background tasks a specific gadget takes precedence. A shared card uses the common language of the gadgets, or the account preference when they differ or there is no gadget. Accounts without a preference fall back to English. Migration 0033 gives existing accounts `pt-BR`. The service catalogs live in `service/server/src/translations/`.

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

`gadget/translations/en.json` and `pt-BR.json`. `python3 tools/translations.py` makes `text_ids.h` (one id a key) and
`text_table.c` from them: constant tables that stay in the flash, so a language costs no RAM and changing it is one
byte. The code asks for a text by its id:

```c
pk_text(fb, pk_t(TX_APP_TIMER), …);
pk_say(buf, sizeof buf, TX_DATE, weekday, month, PK_NUM(day));  // the number of values is checked when compiling
```

- Order, not only words: "Sat, December 20" and "Sáb, 20 de dezembro" are the same key, `date`.
- What is kept to be shown later (why a network failed, why an update did not install) is kept as the id and its values
  (`pk_note_t`), never as words: it is always in the language of who reads it now.
- `page.` keys are the setup page's (`design/web.py` puts them in it) and `sim.` ones the simulator's. The firmware
  carries neither.
- CI runs `python3 tools/translations.py --check`: a missing or empty text, other placeholders, a character the fonts
  don't have, a generated file left behind, or Portuguese written in the code fails.
- `render_ui` draws every screen in every language on both shapes.

## Rules for plugin authors

1. **Ship every language the core supports.** The packing tool refuses a plugin that is missing a language or a
   key in one of them, or that has different placeholders between languages. The core checks again on install.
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

A new language is added to the core first: its translation file, its name at the **end** of `LANGUAGES` in
`tools/translations.py` (the place in that list is the number a gadget saves), the characters it needs in the fonts
(`design/c_export.py`), its code in the service (`Language` in `service/server/src/devices.ts`), and the Language screen,
which was drawn for two. From
the next core version on, the packing tool requires it from new plugins. Plugins built before keep working and fall
back to English for that language, with a warning in the service's dashboard.
