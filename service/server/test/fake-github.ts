// A stand-in for GitHub's releases API and file downloads, for the tests of updates (src/releases.ts).
// setRelease() picks what /releases/latest answers; files are served from /download/<name>.
// `served`, when set, is what the download gives instead of `bytes` (a file that does not match its hash).
export type FakeBoard = { file: string; bytes: Uint8Array; served?: Uint8Array };

let release: { version: string; boards: Record<string, FakeBoard> } | null = null;

// The releases of other people's repositories: "owner/name@latest" or "owner/name@<tag>", and their files.
export const repos = new Map<string, Record<string, Uint8Array>>();
const blobs = new Map<string, Uint8Array>();

let store: Record<string, Uint8Array> | null = null;

// The store's release: its packages by name, with the store.json that lists them. Null is a project without one.
export function setStore(files: Record<string, Uint8Array> | null) {
  const plugins = Object.entries(files ?? {}).map(([file, b]) => ({ file, size: b.length, sha256: sha256(b) }));
  store = files && { ...files, "store.json": new TextEncoder().encode(JSON.stringify({ plugins })) };
}
// The file of the store changes and the list does not.
export function spoilStore(name: string, bytes: Uint8Array) {
  store![name] = bytes;
}

const sha256 = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

export const fakeGithub = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    const base = `http://127.0.0.1:${fakeGithub.port}`;
    const repo = /^\/repos\/([^/]+\/[^/]+)\/releases\/(latest|tags\/.+)$/.exec(url.pathname);
    if (repo) {
      const files = repos.get(`${repo[1]}@${repo[2]!.replace("tags/", "")}`);
      if (!files) return Response.json({ message: "Not Found" }, { status: 404 });
      return Response.json({
        assets: Object.entries(files).map(([name, b]) => {
          const hash = sha256(b);
          blobs.set(hash, b);
          return { name, size: b.length, digest: `sha256:${hash}`, browser_download_url: `${base}/blob/${hash}` };
        }),
      });
    }
    if (url.pathname.startsWith("/blob/")) return new Response(blobs.get(url.pathname.slice(6)) as Uint8Array<ArrayBuffer>);
    if (url.pathname === "/releases/tags/store") {
      if (!store) return Response.json({ message: "Not Found" }, { status: 404 });
      return Response.json({ assets: Object.keys(store).map((name) => ({ name, browser_download_url: `${base}/store/${name}` })) });
    }
    if (url.pathname.startsWith("/store/")) {
      const file = store?.[url.pathname.slice(7)];
      if (file) return new Response(file as Uint8Array<ArrayBuffer>);
    }
    if (url.pathname === "/releases/latest") {
      if (!release) return Response.json({ message: "Not Found" }, { status: 404 });
      const files = Object.values(release.boards).map((b) => b.file);
      return Response.json({
        tag_name: `v${release.version}`,
        assets: ["manifest.json", ...files].map((name) => ({ name, browser_download_url: `${base}/redirect/${name}` })),
      });
    }
    // Like GitHub: a release file answers with a redirect to where it is stored.
    if (url.pathname.startsWith("/redirect/")) return Response.redirect(`${base}/download/${url.pathname.slice(10)}`, 302);
    if (url.pathname.startsWith("/download/") && release) {
      const name = url.pathname.slice(10);
      if (name === "manifest.json")
        return Response.json({
          version: release.version,
          boards: Object.fromEntries(
            Object.entries(release.boards).map(([m, b]) => [m, { file: b.file, size: b.bytes.length, sha256: sha256(b.bytes) }]),
          ),
        });
      const b = Object.values(release.boards).find((x) => x.file === name);
      if (b) return new Response(b.served ?? b.bytes);
    }
    return new Response("not found", { status: 404 });
  },
});

export function setRelease(version: string | null, boards: Record<string, FakeBoard> = {}) {
  release = version ? { version, boards } : null;
}
