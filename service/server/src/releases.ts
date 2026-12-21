// Firmware releases (docs/updates.md). The service keeps no firmware: it reads the latest release of the project on
// GitHub every 10 minutes and tells each gadget, by its board's id (model), the version, the file's address, size
// and SHA-256. The gadget downloads the file straight from GitHub.
//
// A release carries one firmware file per board and a manifest.json, made by .github/workflows/release.yml:
//   {"version": "0.2.0", "boards": {"waveshare-154": {"file": "pockon-waveshare-154-0.2.0.bin", "size": 1234,
//    "sha256": "…"}}}
import { env } from "./env";

export type Firmware = { version: string; url: string; size: number; sha256: string };
type Latest = { version: string; boards: Record<string, Firmware>; checkedAt: Date } | null;

let latest: Latest = null;
let lastError: string | null = null;
const listeners: (() => void)[] = [];

// Called when the latest release changes, so gadgets waiting at the service hear of it at once.
export function onReleaseChange(fn: () => void) {
  listeners.push(fn);
}

function changed(before: Latest) {
  const key = (l: Latest) => JSON.stringify(l ? [l.version, l.boards] : null);
  if (key(before) !== key(latest)) for (const fn of listeners) fn();
}

type Asset = { name: string; browser_download_url: string };

// Reads the latest release now. A release without a manifest, or with one that doesn't parse, offers nothing.
export async function refreshReleases(): Promise<void> {
  try {
    const res = await fetch(`${env.releasesApi}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "pockon-service" },
    });
    if (res.status === 404) {
      const before = latest;
      latest = null, (lastError = null);
      changed(before);
      return;
    }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const release = (await res.json()) as { tag_name: string; assets: Asset[] };
    const manifestAsset = release.assets.find((a) => a.name === "manifest.json");
    if (!manifestAsset) throw new Error(`release ${release.tag_name} has no manifest.json`);
    const manifest = (await (await fetch(manifestAsset.browser_download_url)).json()) as {
      version: string;
      boards: Record<string, { file: string; size: number; sha256: string }>;
    };
    if (!parseVersion(manifest.version)) throw new Error(`manifest version "${manifest.version}" is not x.y.z`);
    const boards: Record<string, Firmware> = {};
    for (const [model, b] of Object.entries(manifest.boards ?? {})) {
      const asset = release.assets.find((a) => a.name === b.file);
      if (asset && /^[0-9a-f]{64}$/.test(b.sha256) && b.size > 0)
        boards[model] = { version: manifest.version, url: asset.browser_download_url, size: b.size, sha256: b.sha256 };
    }
    const before = latest;
    latest = { version: manifest.version, boards, checkedAt: new Date() };
    lastError = null;
    changed(before);
  } catch (e) {
    lastError = (e as Error).message;  // keeps what it knew: a hiccup at GitHub offers nothing new, takes nothing back
    console.error(`releases: ${lastError}`);
  }
}

export function startReleases() {
  void refreshReleases();
  setInterval(refreshReleases, env.releasesEverySeconds * 1000).unref();
}

export const releasesStatus = () => ({ latest: latest?.version ?? null, checkedAt: latest?.checkedAt ?? null, error: lastError });

// The firmware a gadget should be offered: the latest for its board, when newer than what it runs.
export function updateFor(model: string | null, running: string): Firmware | null {
  const fw = model ? latest?.boards[model] : undefined;
  return fw && newer(fw.version, running) ? fw : null;
}

// Semantic versions: x.y.z with an optional -pre part, which comes before the plain version (0.2.0-dev < 0.2.0).
function parseVersion(v: string) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v);
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null } : null;
}

export function newer(a: string, b: string): boolean {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x) return false;
  if (!y) return true;  // a gadget with a version we can't read is offered the release
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i]! > y.n[i]!;
  if (x.pre === y.pre) return false;
  if (x.pre === null) return true;  // 0.2.0 is newer than 0.2.0-dev
  if (y.pre === null) return false;
  return x.pre > y.pre;
}
