// The service started from nothing, as on a new server: an empty database, and robots that try addresses right away.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { connect } from "node:net";

const root = mkdtempSync(`${tmpdir()}/pockon-start-`), web = `${root}/web`;
mkdirSync(`${web}/assets`, { recursive: true });
writeFileSync(`${web}/index.html`, "<title>Pockon</title>");
writeFileSync(`${web}/assets/index-B_x9.js`, "the page's code");
writeFileSync(`${root}/secret.txt`, "not for the web");

const p = Bun.spawn(["bun", `${import.meta.dir}/../src/index.ts`], {
  env: { ...process.env, PORT: "0", WEB_DIR: web, PUBLIC_URL: "https://pockon.example.com" }, stdout: "pipe", stderr: "pipe" });
afterAll(() => (p.kill(), rmSync(root, { recursive: true })));

/** The address goes as it is typed: fetch would tidy it first. */
const ask = (port: number, path: string) => new Promise<string>((yes, no) => {
  let out = "";
  const s = connect(port, "127.0.0.1", () => s.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
  s.on("data", (d) => (out += d)).on("end", () => yes(out)).on("error", no);
});

test("starts on an empty database, and an odd address gets the page and no error", async () => {
  let said = "";
  for await (const part of p.stdout.pipeThrough(new TextDecoderStream())) if (/localhost:\d+/.test((said += part))) break;
  const port = Number(said.match(/localhost:(\d+)/)?.[1]);
  expect(await ask(port, "/assets/index-B_x9.js")).toContain("the page's code");
  for (const path of ["/", "/entrar", `/@id/${"x".repeat(5000)}`, `/console/${"%5Cx66".repeat(300)}`, "/%", "/%E0%A4%A", "/a%00b", "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets"]) {
    const answer = await ask(port, path);
    expect([path.slice(0, 40), answer.split("\r\n")[0]]).toEqual([path.slice(0, 40), "HTTP/1.1 200 OK"]);
    expect(answer).toContain("<title>Pockon</title>");
    expect(answer.toLowerCase()).toContain("strict-transport-security: max-age=15552000");
  }
  p.kill();
  expect(await new Response(p.stderr).text()).toBe("");
}, 20_000);
