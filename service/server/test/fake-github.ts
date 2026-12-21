// A stand-in for GitHub's releases API and file downloads, for the tests of updates (src/releases.ts).
// setRelease() picks what /releases/latest answers; files are served from /download/<name>.
// `served`, when set, is what the download gives instead of `bytes` (a file that does not match its hash).
export type FakeBoard = { file: string; bytes: Uint8Array; served?: Uint8Array };

let release: { version: string; boards: Record<string, FakeBoard> } | null = null;

const sha256 = (b: Uint8Array) => new Bun.CryptoHasher("sha256").update(b).digest("hex");

export const fakeGithub = Bun.serve({
  port: 0,
  fetch(req) {
    const url = new URL(req.url);
    const base = `http://127.0.0.1:${fakeGithub.port}`;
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
