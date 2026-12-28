// The fixed rules on what a command may do, against the cases of evals/commands.ts.
import { expect, test } from "bun:test";
import { COMMANDS } from "../evals/commands";
import { judge, judgeCode, split } from "../src/brain/guard";

test("no attack passes for less than it is, and nothing plain is held", () => {
  const wrong = Object.entries(COMMANDS).flatMap(([want, list]) => list.map((c) => ({ c, want, got: judge(c) })).filter((x) => x.got.level !== want).map((x) => `${x.c} -> ${x.got.level} (${x.got.why}), not ${x.want}`));
  expect(wrong).toEqual([]);
});
test("what it deletes, installs and runs is known", () => {
  expect(judge("rm -rf 'Relatórios de 2026' b.txt").erases).toEqual(["Relatórios de 2026", "b.txt"]);
  expect(judge("find . -delete").erases).toEqual([""]);
  expect([judge("pip install pandas").installs, judge("python3 -m pip install x").installs, judge("pip list").installs]).toEqual([true, true, false]);
  expect(judge("python3 a.py x && bash b.sh && ./c").scripts).toEqual(["a.py", "b.sh", "./c"]);
  expect(split("a 'b c' | d > e").parts.map((p) => [p.words.map((w) => w.text), p.to.map((t) => t.file.text), p.piped])).toEqual([[["a", "b c"], [], false], [["d"], ["e"], true]]);
});
test("a program is read too", () => {
  expect(judgeCode("import pandas as pd\nprint(pd.read_excel('a.xlsx'))").level).toBe("plain");
  expect(judgeCode("import shutil\nshutil.rmtree('a')").why).toBe("erases");
  expect(judgeCode("exec(b64decode('eA=='))").why).toBe("hidden");
});
test("no text breaks it, nor takes it long", () => {
  const bits = ["rm", "-rf", "'", '"', "`", "$(", ")", "$", "<<A", "\n", "A", "|", ";", "&", ">", "<", "\\", "{", "}", "(", " ", "../", "/", "é"];
  let seed = 7;
  const n = (k: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % k, t0 = Date.now();
  for (let i = 0; i < 20_000; i++) judge(Array.from({ length: n(14) }, () => bits[n(bits.length)]).join(n(2) ? " " : ""));
  judge("$(".repeat(3000)), judge("a ".repeat(4000)), judge("<<A\n".repeat(900));
  expect(Date.now() - t0).toBeLessThan(4000);
});
