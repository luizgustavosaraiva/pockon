// Cloudflare puts its own page in the place of a 502 or a 504, and the reason is lost: 424 says the same and gets through.
import { expect, test } from "bun:test";

test("no answer of the service is a 502 or a 504", async () => {
  const src = `${import.meta.dir}/../src`, found: string[] = [];
  for await (const f of new Bun.Glob("**/*.ts").scan(src))
    for (const line of (await Bun.file(`${src}/${f}`).text()).split("\n")) if (/(, |status: )50[24]\b/.test(line)) found.push(`${f}: ${line.trim()}`);
  expect(found).toEqual([]);
});
