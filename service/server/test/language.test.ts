import { beforeAll, expect, test } from "bun:test";
import { app } from "../src/app";
import { clock, say, whyWords } from "../src/voice/words";
import { stepOf } from "../src/brain/steps";
import { languageOf } from "../src/brain/state";
import { VoiceError } from "../src/voice/ask";
import { preferred, tr, withLanguage } from "../src/i18n";
import en from "../src/translations/en.json";
import fr from "../src/translations/fr.json";
import { migrateDb } from "../src/db";
import { call, ownerCookie, ORIGIN } from "./helpers";

beforeAll(migrateDb);

test("simultaneous requests translate the same error independently", async () => {
  const errors = await Promise.all(["en-US", "pt-BR", "pt;q=0.2, en;q=0.9", "fr-CA, en;q=0.5", "de", "constructor"].map(async language => {
    const res = await app.request(ORIGIN + "/api/devices", { headers: { "accept-language": language } });
    expect(res.status).toBe(401);
    return (await res.json() as { error: string }).error;
  }));
  expect(errors).toEqual(["Sign in to continue.", "Entre para continuar.", "Sign in to continue.", "Connectez-vous pour continuer.", "Sign in to continue.", "Sign in to continue."]);
});

test("a gadget can specify its language before its token is recognized", async () => {
  const res = await call("/api/device/status", { body: { language: "en" } });
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ code: "UNKNOWN_DEVICE", error: "Unknown gadget. Register again." });
  const registration = await call("/api/device/register", { body: { board: "test", version: "1", language: "en" } });
  const { token } = await registration.json() as { token: string };
  expect((await (await call("/api/device/status", { token, body: {} })).json())).toEqual({ error: "Invalid status." });
});

test("the account preference survives a session read and supplies the language without a gadget", async () => {
  const cookie = await ownerCookie();
  for (const language of ["en", "pt-BR", "fr"]) {
    expect((await call("/api/auth/update-user", { cookie, body: { language } })).ok).toBe(true);
    const session = await (await call("/api/auth/get-session", { cookie })).json() as { user: { id: string; language: string } };
    expect(session.user.language).toBe(language);
    expect(await languageOf(null, session.user.id)).toBe(language);
  }
});

// It may be incomplete: what it lacks is said in English. What it has keeps the values of the English text.
test("the French texts fit the English ones", () => {
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const [key, text] of Object.entries(fr)) {
    const source = (en as Record<string, string>)[key];
    expect([key, typeof source]).toEqual([key, "string"]);
    expect([key, text.trim() !== "", holes(text)]).toEqual([key, true, holes(source!)]);
    if (key.startsWith("messages.")) expect([key, text.length <= 12]).toEqual([key, true]); // a button of the gadget
  }
});

test("a header, a gadget or an account in French gets French, and an unknown language English", () => {
  expect([undefined, "", "fr", "fr-FR,fr;q=0.9,en;q=0.8", "de", "de, fr;q=0.5", "*"].map((h) => preferred(h))).toEqual(["pt-BR", "pt-BR", "fr", "fr", "en", "fr", "en"]);
  // Names that every object has are no languages.
  expect(["constructor", "__proto__", "toString", "constructor, fr;q=0.5"].map((h) => preferred(h))).toEqual(["en", "en", "en", "fr"]);
  expect(withLanguage("fr", () => tr("hooks.use", { tool: "Bash" }))).toBe("Utiliser Bash ?");
  expect([say("fr", "tasks"), say("de", "tasks")]).toEqual(["Tâches", "Tasks"]);
  expect(whyWords("fr", new VoiceError("hear", "custom", "odd", ""))).toBe("Votre serveur n'a pas réussi à écouter. Réessayez.");
  expect(whyWords("fr", new VoiceError("hear", "custom", "permission", ""))).toBe("Votre serveur n'autorise pas cette clé à écouter. Changez-la dans le dashboard, sous IA.");
  // A plan's name is a text too, in the language of the message and not of the request.
  const ended = (l: string, id: string) => withLanguage("pt-BR", () => whyWords(l, new VoiceError("think", id, "signin", "")).split(". ")[0]);
  expect(["pt-BR", "en", "fr"].map((l) => ended(l, "claudecode"))).toEqual(["A entrada em Plano do Claude terminou", "The sign-in to Claude plan ended", "La connexion à Claude a expiré"]);
  expect(["pt-BR", "en", "fr"].map((l) => ended(l, "codex"))).toEqual(["A entrada em Plano do ChatGPT terminou", "The sign-in to ChatGPT plan ended", "La connexion à ChatGPT a expiré"]);
  expect(stepOf("read_page", { address: "https://www.example.com/a" }, "", undefined, "fr")).toEqual({ what: "Je lis une page", where: "example.com" });
  expect(clock("fr", new Date(Date.UTC(2099, 0, 5, 9)).toISOString(), "UTC")).toBe("05/01 09:00");
});

test("a text that French does not have yet is said in English", () => {
  const key = "error.app.sign_in_to_continue", texts = fr as Partial<typeof fr>, kept = fr[key];
  try {
    delete texts[key];
    expect(withLanguage("fr", () => tr(key))).toBe(en[key]);
  } finally {
    texts[key] = kept;
  }
  expect(withLanguage("fr", () => tr(key))).toBe(kept);
});
