# Updates over the internet

**English** · [Português](updates.pt-BR.md)

A new firmware reaches a gadget without a cable. The service keeps no firmware: it reads the project's latest release
on GitHub and tells each gadget; the gadget downloads its file straight from GitHub, checks it and restarts into it.

## Making a release

1. Push a tag like `v0.2.0` (`git tag v0.2.0 && git push origin v0.2.0`).
2. [`release.yml`](../.github/workflows/release.yml) builds the firmware of each board with that version inside
   (`POCKON_VERSION`, read by `bench/ui/CMakeLists.txt` as the app's version) and publishes a GitHub Release with:
   - `pockon-<board id>-<version>.bin`, one per board (the id is the one in `boards/*/*/board.json`);
   - `manifest.json`: `{"version": "0.2.0", "boards": {"waveshare-154": {"file": "…", "size": 1234, "sha256": "…"}}}`.
3. Within 10 minutes every service sees it (`RELEASES_EVERY_S`, from `RELEASES_API`); `/api/health` shows the latest
   version it knows and, if reading failed, why.

A build made on a computer is the next version in development: after the tag `v0.2.0` it is `0.2.1-dev`. It stays
ahead of the latest release, so a developer's gadget is not offered it, and behind the next: when `v0.2.1` comes out it
is offered (`0.2.1-dev` < `0.2.1` in semver). Without git's tags (a copy of the files) it is `0.0.0-dev`.

## What the person sees

- **On the gadget:** a yellow icon on the status bar and the version in **Ajustes › Atualizar**, with the size and the
  time it takes. **Atualizar** starts it, **Depois** leaves it for later; while it downloads the screen shows the
  progress. Nothing starts by itself. The screens are the design system's 15 and 16
  ([screens](design-system.md#screens)).
- **On the dashboard:** "0.2.0 disponível" beside the version and an **Atualizar para a 0.2.0** button. The gadget
  hears it at once (it is waiting at the service) and the card follows the progress: sent, downloading, done or
  failed, in words.

## On the gadget

The core does the work ([`gadget/src/cloud.c`](../gadget/src/cloud.c)); the board's port only reads, writes and restarts
([`pockon/port.h`](../gadget/include/pockon/port.h)):

1. The status answer carries `update {version, url, size, sha256}` when a newer version exists for the gadget's board,
   and `install: true` when the dashboard asked for it.
2. The download follows GitHub's redirect and writes to the **other app slot** as it arrives, checking the size and
   computing the SHA-256 ([`sha256.c`](../gadget/src/sha256.c)). A wrong size or hash stops it: nothing is changed and
   the screen says why.
3. After a good download the gadget restarts into the new version **on trial**. It keeps it once it reaches the
   service, or after 60 seconds running.
4. If the new version restarts before that (it crashed, or never started), the bootloader goes back to the one
   before (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`). The gadget then says "A 0.2.0 não ligou" and tells the service,
   which shows it on the dashboard.

## Testing

- `bun run test` in `service/server`: offering, the dashboard's button, progress and failures, against a fake GitHub
  ([`test/fake-github.ts`](../service/server/test/fake-github.ts)).
- `bun sim/test.ts`: the real core in the [simulator](../sim/) updates from that fake GitHub, refuses a file whose hash
  does not match, and goes back by itself from a version that does not start. The simulator stands in for the
  bootloader: an image starting with `PKSIM-BROKEN` never confirms.
- `gadget/tests/test_sha256.c`: the hash against the standard's vectors.

## Not yet

- A **development channel** (a build of `main` on every push) for whoever tests.
- **Signed images**, before the first public release. Today the hash comes from the release over HTTPS.
- Builds for the Spotpear board: only the Waveshare has a firmware project today.
