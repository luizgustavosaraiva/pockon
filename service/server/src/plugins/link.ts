import { tr } from "../i18n";
// A plugin from its author's own repository on GitHub (docs/publishing-a-plugin.md). The person pastes the link, and the
// packages of its latest release come. Only GitHub is asked, and always at its API's address: a link never makes this
// service open an address someone chose.
import { env } from "../env";
import { FILE_MAX } from "./package";

export class BadLink extends Error {}
export type Link = { repo: string; tag?: string };
type Asset = { name: string; size: number; digest?: string | null; browser_download_url: string };

const MOST = 8; // plugins in one release

export function readLink(text: string): Link {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})(?:\/(.*))?$/.exec(text.trim());
  const name = m?.[2]!.replace(/\.git$/, "");
  if (!m || !name || /^\.+$/.test(name)) throw new BadLink(tr("error.plugins.link.paste_a_github_repository_url"));
  const tag = /^releases\/(?:tag|download)\/([^/?#]+)/.exec(m[3] ?? "")?.[1];
  try {
    return { repo: `${m[1]}/${name}`, ...(tag ? { tag: decodeURIComponent(tag) } : {}) };
  } catch {
    throw new BadLink(tr("error.plugins.link.invalid_address"));
  }
}

const ask = (url: string, accept: string) =>
  fetch(url, { headers: { accept, "user-agent": "pockon-service" }, signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new BadLink(tr("error.plugins.link.github_didnt_respond_try_again"));
  });

// The packages of a release, without those whose SHA-256 is in `have`.
export async function fromLink({ repo, tag }: Link, have: string[] = []): Promise<Uint8Array[]> {
  const which = tag ? `tags/${encodeURIComponent(tag)}` : "latest";
  const res = await ask(`${env.githubApi}/repos/${repo}/releases/${which}`, "application/vnd.github+json");
  if (res.status === 404) throw new BadLink(tr("error.plugins.link.doesnt_exist_is_private_or", { value: repo }));
  if (!res.ok) throw new BadLink(tr("error.plugins.link.github_returned_try_again_shortly", { value: res.status }));
  const { assets } = (await res.json()) as { assets: Asset[] };
  const packages = assets.filter((a) => a.name.endsWith(".pockon") && !a.name.endsWith("-host.pockon"));
  if (!packages.length) throw new BadLink(tr("error.plugins.link.the_release_for_has_no", { value: repo }));
  if (packages.length > MOST) throw new BadLink(tr("error.plugins.link.the_release_for_has_more", { value: repo, other: MOST }));
  const files: Uint8Array[] = [];
  for (const a of packages) {
    if (a.digest && have.includes(a.digest.replace("sha256:", ""))) continue;
    if (a.size > FILE_MAX) throw new BadLink(tr("error.plugins.link.exceeds_the_gadgets_plugin_storage", { value: a.name }));
    const file = await ask(a.browser_download_url, "application/octet-stream");
    if (!file.ok) throw new BadLink(tr("error.plugins.link.github_returned_try_again_shortly", { value: file.status }));
    files.push(new Uint8Array(await file.arrayBuffer()));
  }
  return files;
}
