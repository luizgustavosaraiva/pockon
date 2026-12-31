# Publishing a plugin

**English** · [Português](publishing-a-plugin.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

Once your plugin works (see [Creating a plugin](creating-a-plugin.md)), there are two ways to get it to people. Both
follow the same rules, so a gadget treats them the same.

**You sign nothing.** For the store, GitHub signs by itself after the review. To give a plugin to someone, the file is enough:
the dashboard's **Send file** takes it, and the person sees who made it and what it asks for.

Status: both are built. The store's workflow has not run yet, and no link was tried with the real GitHub.

## The rules every plugin follows

Wherever it is hosted, a plugin must:

1. Have a `manifest.json` valid against [`schemas/manifest.schema.json`](../schemas/manifest.schema.json).
2. Ship English and Portuguese, with translations valid against
   [`schemas/translations.schema.json`](../schemas/translations.schema.json) and the same keys and placeholders in
   both; other languages are optional ([Languages](languages.md)).
3. Follow the [rules for plugin code](core-api.md#rules-for-plugin-code): events only, fast returns, memory through
   the API, no hard-coded visible text.
4. Be packed in the [package format](plugin-package.md). The store's signature is not yours to make.
5. Pass the performance check: on the reference board, nothing worse than the core without the plugin (free
   internal RAM, frame time, voice turn time).
6. Declare its license (`license` in the manifest), which can be any ([Licensing](../LICENSING.md#plugins)), and where its source lives (`source`).
7. Keep code, comments and logs in English.
8. For the store: bring its own words and pictures, in `store/` ([What the store shows](plugin-package.md#what-the-store-shows)).

## Option 1: the store

The store is what every Pockon dashboard shows in **Plugins**. The source of its plugins is in `plugins/`, one folder each.

1. Open a pull request with your folder, `plugins/<id>/` ([Creating a plugin](creating-a-plugin.md)).
2. A maintainer reviews it and tries it on a real board.
3. On merge, the [Store workflow](../.github/workflows/store.yml) builds it, signs it with the project's key and puts it in the
   repository's `store` release. The key is a secret only that workflow on `main` reads, in a job apart from the build.
4. Every service reads the store every 10 minutes: the plugin shows up, and who has an older version sees **Update**.

A new version is a pull request that raises `version` in the manifest. A published version never changes: with the same
number, the workflow warns and keeps the old file. Taking the folder out takes the plugin out of the store.

Any version goes to the store, a 0.x one too: people see the number before they install.

A service of one's own reads this project's store too. `RELEASES_API` points it at another repository; what that one builds is
not signed by this project, and the person is told.

## Option 2: your own repository

No pull request and no one to wait for. Put the built `.pockon` in a release of a public GitHub repository:

```sh
gh release create v1.0.0 build/my-plugin.pockon
```

People paste `github.com/you/my-plugin` in **Plugins › Paste link**. They see where it came from, that Pockon did not review
it, and what it asks for; the gadget asks on its screen too. One release may have up to 8 plugins.

A newer release shows as **Update** within 6 hours. The link of one release (`…/releases/tag/v1.0.0`) stays on that one.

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
