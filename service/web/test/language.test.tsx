import { expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App, makeDashboard } from "../src/app";
import { PixelText } from "../src/components/pixel";
import { date, initialLanguage, language, languages, percent, setLanguage, tr } from "../src/lib/i18n";
import { CALLS, curl } from "../src/lib/api-docs";
import pixel from "../src/design/pixel.json";
import { size } from "../src/pages/files";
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

test("French has its own dates, plurals, units and quotes, and the others keep theirs", () => {
  const all = () => [percent(0.426), size(3 * 1024 ** 2), tr("files.delete_confirm", { name: "a.txt" }), tr("ai.use", { value: "x" })];
  const day = () => date(new Date(2026, 11, 31), { day: "numeric", month: "long" });
  const answers = () => [0, 1, 2].map(n => tr("brain.score.answers", { n }));
  try {
    setLanguage("fr");
    // The spaces are no-break ones, so a sign never starts a line alone. Intl picks its own for "%", which may be the narrow one.
    expect(all()[0]).toMatch(/^43[\u00a0\u202f]%$/);
    expect(all().slice(1)).toEqual(["3\u00a0Mo", "Supprimer a.txt\u00a0?", "Utiliser «\u00a0x\u00a0»"]);
    expect(day()).toBe("31 décembre");
    expect(answers()).toEqual(["0 réponse", "1 réponse", "2 réponses"]);
    setLanguage("en");
    expect(all()).toEqual(["43%", "3 MB", "Delete a.txt?", "Use “x”"]);
    expect(day()).toBe("December 31");
    expect(answers()).toEqual(["0 answers", "1 answer", "2 answers"]);
    setLanguage("pt-BR");
    expect(all()).toEqual(["43%", "3 MB", "Apagar a.txt?", "Usar “x”"]);
    expect(day()).toBe("31 de dezembro");
    expect(answers()).toEqual(["0 resposta", "1 resposta", "2 respostas"]);
  } finally {
    setLanguage("pt-BR");
  }
});

test("without a choice, the browser's language is used when the dashboard has it", () => {
  const own = Object.getOwnPropertyDescriptor(navigator, "language");
  localStorage.removeItem("pockon:language");
  try {
    for (const [browser, expected] of [["fr", "fr"], ["fr-CA", "fr"], ["pt-PT", "pt-BR"], ["en-GB", "en"], ["de-DE", "en"]] as const) {
      Object.defineProperty(navigator, "language", { value: browser, configurable: true });
      expect({ browser, language: initialLanguage() }).toEqual({ browser, language: expected });
    }
  } finally {
    if (own) Object.defineProperty(navigator, "language", own);
    else delete (navigator as { language?: string }).language;
    localStorage.setItem("pockon:language", "pt-BR");
  }
});

test("French is offered on My account, which sends it to the account", async () => {
  const sent: unknown[] = [];
  server.answer = (path, body) => {
    if (path === "/api/auth/update-user") sent.push(JSON.parse(body ?? "null"));
    return ANSWERS[path] ?? {};
  };
  history.replaceState(null, "", "/conta");
  const dashboard = makeDashboard();
  render(<App {...dashboard} />);
  try {
    fireEvent.click(await screen.findByRole("button", { name: languages.fr.name }));
    await screen.findByRole("heading", { name: "MON COMPTE" });
    expect(language()).toBe("fr");
    expect(document.documentElement.lang).toBe("fr-FR");
    expect(localStorage.getItem("pockon:language")).toBe("fr");
    await waitFor(() => expect(sent).toEqual([{ language: "fr" }]));
  } finally {
    cleanup();
    dashboard.router.dispose();
    dashboard.client.clear();
    setLanguage("pt-BR");
    history.replaceState(null, "", "/");
  }
});

test("in every language, the pixel font has the letters of the titles, and the examples of the API are whole commands", async () => {
  const has = (ch: string) => ch in pixel.glyphs || ch.normalize("NFD")[0]! in pixel.glyphs;
  try {
    for (const l of Object.keys(languages) as (keyof typeof languages)[]) {
      setLanguage(l);
      const view = render(<PixelText text={tr("permit.allow")} />), plain = render(<PixelText text={tr("permit.allow").replace(/\u00a0/g, " ")} />);
      expect(view.container.querySelectorAll("rect").length).toBe(plain.container.querySelectorAll("rect").length);
      expect([...tr("permit.allow").toUpperCase().replace(/\u00a0/g, " ")].filter((ch) => !has(ch))).toEqual([]);
      for (const c of CALLS) {
        const read = Bun.spawnSync(["bash", "-n", "-c", curl(c, "https://pockon.example.com")]);
        expect({ l, call: c.path, wrong: read.stderr.toString() }).toEqual({ l, call: c.path, wrong: "" });
      }
    }
  } finally {
    cleanup();
    setLanguage("pt-BR");
  }
});
