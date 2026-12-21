# Languages

**English** · [Português](languages.pt-BR.md)

Pockon starts with two languages: English (`en`) and Brazilian Portuguese (`pt-BR`). The core decides which one the
gadget shows, and everyone else follows it: the core's own screens, every plugin, and every client. Code, comments
and logs are always in English, whatever language the gadget shows.

## Who decides

- The person picks the language on the gadget (settings) or in the service's dashboard. On first boot the core uses
  the language chosen on the install page.
- The core keeps the choice and tells everyone:
  - plugin code reads it with `language()` and gets `PK_EV_LANGUAGE` when it changes;
  - the service gets it in `hello` (`"language": "pt-BR"`) and in a `prefs` message when it changes;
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

A new language is added to the core first (its own translation file and fonts with the needed characters). From
the next core version on, the packing tool requires it from new plugins. Plugins built before keep working and fall
back to English for that language, with a warning in the service's dashboard.
