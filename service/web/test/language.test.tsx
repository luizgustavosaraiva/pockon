import { expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { setLanguage, tr } from "../src/lib/i18n";
import { ANSWERS, server } from "./setup";
import en from "../src/translations/en.json";
import pt from "../src/translations/pt-BR.json";
import serverEn from "../../server/src/translations/en.json";
import serverPt from "../../server/src/translations/pt-BR.json";

for (const [area, english, portuguese] of [["web", en, pt], ["server", serverEn, serverPt]] as const) {
  test(area + " has matching keys, nonempty translations and matching placeholders", () => {
    const tokens = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];
    expect(Object.keys(english).sort()).toEqual(Object.keys(portuguese).sort());
    for (const [key, text] of Object.entries(english)) {
      const other = (portuguese as Record<string, string>)[key]!;
      expect(text.trim().length && other.trim().length).toBeGreaterThan(0);
      expect({ key, tokens: tokens(text) }).toEqual({ key, tokens: tokens(other) });
    }
  });
}

// Another language may miss texts, which are then in English; what it has is checked like the others.
test("a language that is not whole has only known keys, with text and the same placeholders", async () => {
  const wrong = (texts: Record<string, string>, source: Record<string, string>) => Object.entries(texts).filter(([key, text]) => {
    const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    return !source[key] || !text.trim() || tokens(text) !== tokens(source[key]);
  }).map(([key]) => key);
  expect(wrong({ "language.title": "Langue", other: "x", "language.failed": " ", "language.choose": "{n}" }, en))
    .toEqual(["other", "language.failed", "language.choose"]);
  for (const [folder, source] of [["../src/translations/", en], ["../../server/src/translations/", serverEn]] as const) {
    const at = new URL(folder, import.meta.url).pathname;
    for await (const file of new Bun.Glob("*.json").scan(at)) expect({ file, wrong: wrong(await Bun.file(at + file).json(), source) }).toEqual({ file, wrong: [] });
  }
});

test("dashboard source keeps Portuguese copy in the catalogs", async () => {
  const src = new URL("../src/", import.meta.url).pathname;
  for await (const path of new Bun.Glob("**/*.{tsx,ts}").scan(src)) {
    if (path === "components/pixel.tsx" || path === "lib/i18n.tsx") continue;
    const lines = (await Bun.file(src + path).text()).split("\n");
    expect(lines.filter(line => /[áàâãéêíóôõúç]/i.test(line.split("//")[0]!))).toEqual([]);
  }
});

test("changing language on My account preserves the path and the active form", async () => {
  server.answer = path => ANSWERS[path] ?? {};
  history.replaceState(null, "", "/conta");
  const dashboard = makeDashboard();
  render(<App {...dashboard} />);
  try {
    const name = await screen.findByLabelText("Nome");
    fireEvent.change(name, { target: { value: "João" } });
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    await screen.findByRole("heading", { name: "MY ACCOUNT" });
    expect(screen.getByLabelText("Name")).toBe(name);
    expect((name as HTMLInputElement).value).toBe("João");
    expect(location.pathname).toBe("/conta");
    expect(localStorage.getItem("pockon:language")).toBe("en");
    expect(document.documentElement.lang).toBe("en-US");
    expect(tr("brain.score.answers", { n: 1 })).toBe("1 answer");
    expect(tr("brain.score.answers", { n: 2 })).toBe("2 answers");
    fireEvent.click(screen.getByRole("button", { name: "Português" }));
    await waitFor(() => expect(document.documentElement.lang).toBe("pt-BR"));
    expect(screen.getByLabelText("Nome")).toBe(name);
  } finally {
    cleanup();
    dashboard.router.dispose();
    dashboard.client.clear();
    setLanguage("pt-BR");
    history.replaceState(null, "", "/");
  }
});
