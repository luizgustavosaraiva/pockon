// A Pockon at home, on plain http in the local network: it starts, and says that the agents' browser login is off.
import { expect, test } from "bun:test";

test("starts with an address of the local network", async () => {
  const code = `const { oauthOn, auth } = await import("${import.meta.dir}/../src/auth"); console.log(oauthOn, auth.options.plugins.length); process.exit(0)`;
  const p = Bun.spawn(["bun", "-e", code], { env: { ...process.env, PUBLIC_URL: "http://192.168.0.10:8080" }, stdout: "pipe", stderr: "pipe" });
  expect((await new Response(p.stdout).text()).trim() || (await new Response(p.stderr).text())).toBe("false 0");
});
