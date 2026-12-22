# Publishing a plugin

**English** · [Português](publishing-a-plugin.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

Once your plugin works (see [Creating a plugin](creating-a-plugin.md)), there are two ways to get it to people. Both
follow the same rules, so a gadget treats them the same.

**You sign nothing.** For the store, GitHub signs by itself after the review. To give a plugin to someone, the file is enough:
the dashboard's **Send file** takes it, and the person sees who made it and what it asks for.

Status: option 1 is built and starts with the first merge to `main` after the project's key is in the repository's secrets. Of
option 2, sending the file works; the rest is planned.

## The rules every plugin follows

Wherever it is hosted, a plugin must:

1. Have a `manifest.json` valid against [`schemas/manifest.schema.json`](../schemas/manifest.schema.json).
2. Ship every language the core supports, with translations valid against
   [`schemas/translations.schema.json`](../schemas/translations.schema.json) and the same keys and placeholders in
   every language ([Languages](languages.md)).
3. Follow the [rules for plugin code](core-api.md#rules-for-plugin-code): events only, fast returns, memory through
   the API, no hard-coded visible text.
4. Be packed in the [package format](plugin-package.md). The store's signature is not yours to make.
5. Pass the performance check: on the reference board, nothing worse than the core without the plugin (free
   internal RAM, frame time, voice turn time).
6. Declare its license (`license` in the manifest) and where its source lives (`source`).
7. Keep code, comments and logs in English.

## Option 1: the store

The store is what every Pockon dashboard shows in **Plugins**. The source of its plugins is in `plugins/`, one folder each.

1. Open a pull request with your folder, `plugins/<id>/` ([Creating a plugin](creating-a-plugin.md)).
2. A maintainer reviews it and tries it on a real board.
3. On merge, the [Store workflow](../.github/workflows/store.yml) builds it, signs it with the project's key and puts it in the
   repository's `store` release. The key is a secret only that workflow on `main` reads, in a job apart from the build.
4. Every service reads the store every 10 minutes: the plugin shows up, and who has an older version sees **Update**.

A new version is a pull request that raises `version` in the manifest. A published version never changes: with the same
number, the workflow warns and keeps the old file. Taking the folder out takes the plugin out of the store.

A service of one's own reads this project's store too. `RELEASES_API` points it at another repository; what that one builds is
not signed by this project, and the person is told.

## Option 2: your own servers

A platform may prefer to host its plugin itself (to release on its own schedule, for example). That works as long
as the file is the same kind of package:

- **Signed by the project:** open the same pull request as in option 1. After review, the signed package can be
  served from your servers too, and the catalog entry lists your URL as an extra source. Gadgets try the sources in
  order and accept the file from any of them, because the signature is the same.
- **Signed with your own key:** for your own gadgets or your company's. People turn on developer mode on the gadget
  and add your public key; the gadget then accepts packages signed with it and shows that developer mode is on. The
  official catalog doesn't list these packages.

Either way, the manifest, translations, code rules and package format are the same. A plugin that doesn't follow
them is refused by the gadget, wherever it came from, and the gadget says why.

## Versions and compatibility

- Use semver for `version`. Breaking changes for people (removed features, changed settings) bump the major version.
- `core_api` says which core your code needs. Keep it as low as you can, so older gadgets can still install your
  plugin.
- If you provide a capability, never change its function table in a way that breaks callers: add at the end, or
  provide a new major version next to the old one.

## Removing a plugin from the catalog

Maintainers of a plugin can ask for removal with a pull request. Maintainers of the project remove a plugin that
breaks the rules or puts people at risk, and say why in the pull request. Gadgets that already have it keep it until
people remove it, and the service warns them.
