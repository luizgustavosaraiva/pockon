// The store (docs/publishing-a-plugin.md): the plugins of the project's repository, built and signed by its workflow and
// kept in one GitHub release, "store". Every Pockon service reads it every 10 minutes, so a new plugin shows up in the
// dashboards without a new version of the service. Only what each package says of itself is kept here: its file is fetched
// again when a gadget is to have it.
//   store.json: {"plugins": [{"file": "level-1.0.0.pockon", "size": 3712, "sha256": "…"}]}
import { z } from "zod";
import { env } from "../env";
import { FILE_MAX, type Package, picturesOf, readPackage } from "./package";

const Index = z.object({
  plugins: z.array(
    z.object({
      file: z.string().regex(/^[a-z][a-z0-9.-]{1,60}\.pockon$/),
      size: z.number().int().positive().max(FILE_MAX),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
});
type Release = { assets: { name: string; browser_download_url: string }[] };
type Item = { about: Package; url: string; pictures: Map<string, Uint8Array> }; // at most 1 MB of them each

const fileOf = ({ about }: Item) => about.whole ?? about.sha256;
let items = new Map<string, Item>();
let lastError: string | null = null;

export const store = (): ReadonlyMap<string, Item> => items;
export const storeStatus = () => ({ plugins: items.size, error: lastError });

const TIMEOUT_MS = 30_000;

async function get(url: string): Promise<Response> {
  const res = await fetch(url, { headers: { "user-agent": "pockon-service" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res;
}

// The bytes at `url`, only when they are the ones expected.
async function download(url: string, sha256: string): Promise<Uint8Array> {
  const file = new Uint8Array(await (await get(url)).arrayBuffer());
  if (new Bun.CryptoHasher("sha256").update(file).digest("hex") !== sha256) throw new Error(`${url} is not the file the store lists`);
  return file;
}

export async function refreshStore(): Promise<void> {
  try {
    const res = await fetch(`${env.releasesApi}/releases/tags/store`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "pockon-service" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) {
      items = new Map();
      lastError = null;
      return;
    }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const { assets } = (await res.json()) as Release;
    const at = (name: string) => assets.find((a) => a.name === name)?.browser_download_url;
    const index = at("store.json");
    if (!index) throw new Error("the store has no store.json");
    const known = new Map([...items.values()].map((i) => [fileOf(i), i]));
    const next = new Map<string, Item>(), bad: string[] = [];
    for (const { file, sha256 } of Index.parse(await (await get(index)).json()).plugins) {
      try {
        const url = at(file);
        if (!url) throw new Error("it is not in the release");
        const had = known.get(sha256), bytes = had ? undefined : await download(url, sha256);
        next.set(`store:${file}`, bytes ? { about: readPackage(bytes), pictures: picturesOf(bytes), url } : { ...had!, url });
      } catch (e) {
        bad.push(`${file}: ${(e as Error).message || "not a package"}`); // one bad file does not take the others away
        const before = items.get(`store:${file}`);
        if (before) next.set(`store:${file}`, before);
      }
    }
    items = next;
    lastError = bad.join("; ") || null;
  } catch (e) {
    lastError = (e as Error).message; // keeps what it knew
  }
  if (lastError) console.error(`store: ${lastError}`);
}

export async function storeFile(id: string): Promise<Uint8Array | undefined> {
  const item = items.get(id);
  return item && download(item.url, fileOf(item));
}

/** `after`: what follows each look at the store, as the service's part of a plugin that has a newer version there. */
export function startStore(after: () => Promise<void>) {
  const run = () => void refreshStore().then(after).catch((e) => console.error(`store: ${(e as Error).message}`));
  run();
  setInterval(run, env.releasesEverySeconds * 1000).unref();
}
