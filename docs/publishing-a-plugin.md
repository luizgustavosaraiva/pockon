# Publishing a plugin

**English** · [Português](publishing-a-plugin.pt-BR.md)

> The rules are in [The plugin model](plugin-model.md). Where this page differs, that one is right.

Once your plugin works (see [Creating a plugin](creating-a-plugin.md)), there are two ways to get it to people. Both
follow the same rules, so a gadget treats them the same.

Status: nothing of this page exists yet. Today a plugin is shared as a folder and installed by USB
([Plugins](plugins.md)). The catalog and signing service are being built. The rules below are the contract they will enforce.

## The rules every plugin follows

Wherever it is hosted, a plugin must:

1. Have a `manifest.json` valid against [`schemas/manifest.schema.json`](../schemas/manifest.schema.json).
2. Ship every language the core supports, with translations valid against
   [`schemas/translations.schema.json`](../schemas/translations.schema.json) and the same keys and placeholders in
   every language ([Languages](languages.md)).
3. Follow the [rules for plugin code](core-api.md#rules-for-plugin-code): events only, fast returns, memory through
   the API, no hard-coded visible text.
4. Be packed in the [package format](plugin-package.md) and signed.
5. Pass the performance check: on the reference board, nothing worse than the core without the plugin (free
   internal RAM, frame time, voice turn time).
6. Declare its license (`license` in the manifest) and where its source lives (`source`).
7. Keep code, comments and logs in English.

## Option 1: the official catalog (this repository)

The catalog is the list of plugins a gadget and the service offer to people. It lives in this repository as
`plugins/catalog.json`, one entry per plugin.

1. Open a pull request that adds your entry:
   ```json
   {
     "id": "hello-bridge",
     "name": "Hello",
     "maintainers": ["your-github-user"],
     "source": "https://github.com/you/hello-bridge",
     "license": "Apache-2.0",
     "client": "hello",
     "provides": [],
     "requires": ["notice.show@1"]
   }
   ```
   The source can stay in your own repository. A client whose client half lives in the service also adds it under
   `clients/<id>/` (see [Integrating a client](integrating-a-client.md)).
2. CI builds your plugin from the source at the tag you name, checks it against the rules above, and runs it in the
   simulator for every board.
3. A maintainer reviews it and tests it on a real board.
4. On merge, the release workflow builds the package, signs it with the project key and attaches it to a release.
   Gadgets and services see the new version; people update it when they choose.

New versions are pull requests that change the tag in the entry.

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
