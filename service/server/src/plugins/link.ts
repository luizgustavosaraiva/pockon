// A plugin from its author's own repository on GitHub (docs/publishing-a-plugin.md). The person pastes the link, and the
// packages of its latest release come. Only GitHub is asked, and always at its API's address: a link never makes this
// service open an address someone chose.
import { env } from "../env";
import { PACKAGE_MAX } from "./package";

export class BadLink extends Error {}
export type Link = { repo: string; tag?: string };
type Asset = { name: string; size: number; digest?: string | null; browser_download_url: string };

const MOST = 8; // plugins in one release

export function readLink(text: string): Link {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})(?:\/(.*))?$/.exec(text.trim());
  const name = m?.[2]!.replace(/\.git$/, "");
  if (!m || !name || /^\.+$/.test(name)) throw new BadLink("Cole o endereço de um repositório do GitHub, como github.com/fulano/plugin.");
  const tag = /^releases\/(?:tag|download)\/([^/?#]+)/.exec(m[3] ?? "")?.[1];
  try {
    return { repo: `${m[1]}/${name}`, ...(tag ? { tag: decodeURIComponent(tag) } : {}) };
  } catch {
    throw new BadLink("Esse endereço está com defeito.");
  }
}

const ask = (url: string, accept: string) =>
  fetch(url, { headers: { accept, "user-agent": "pockon-service" }, signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new BadLink("O GitHub não respondeu. Tente de novo daqui a pouco.");
  });

// The packages of a release, without those whose SHA-256 is in `have`.
export async function fromLink({ repo, tag }: Link, have: string[] = []): Promise<Uint8Array[]> {
  const which = tag ? `tags/${encodeURIComponent(tag)}` : "latest";
  const res = await ask(`${env.githubApi}/repos/${repo}/releases/${which}`, "application/vnd.github+json");
  if (res.status === 404) throw new BadLink(`${repo} não existe, é privado ou ainda não tem uma release.`);
  if (!res.ok) throw new BadLink(`O GitHub respondeu ${res.status}. Tente de novo daqui a pouco.`);
  const { assets } = (await res.json()) as { assets: Asset[] };
  const packages = assets.filter((a) => a.name.endsWith(".pockon") && !a.name.endsWith("-host.pockon"));
  if (!packages.length) throw new BadLink(`A release de ${repo} não tem um arquivo .pockon.`);
  if (packages.length > MOST) throw new BadLink(`A release de ${repo} tem mais de ${MOST} plugins.`);
  const files: Uint8Array[] = [];
  for (const a of packages) {
    if (a.digest && have.includes(a.digest.replace("sha256:", ""))) continue;
    if (a.size > PACKAGE_MAX) throw new BadLink(`${a.name} é maior do que o espaço de plugins de um gadget.`);
    const file = await ask(a.browser_download_url, "application/octet-stream");
    if (!file.ok) throw new BadLink(`O GitHub respondeu ${file.status}. Tente de novo daqui a pouco.`);
    files.push(new Uint8Array(await file.arrayBuffer()));
  }
  return files;
}
