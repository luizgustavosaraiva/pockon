import { beforeAll, expect, test } from "bun:test";
import { app } from "../src/app";
import { languageOf } from "../src/brain/state";
import { migrateDb } from "../src/db";
import { call, ownerCookie, ORIGIN } from "./helpers";

beforeAll(migrateDb);

test("simultaneous requests translate the same error independently", async () => {
  const errors = await Promise.all(["en-US", "pt-BR", "pt;q=0.2, en;q=0.9"].map(async language => {
    const res = await app.request(ORIGIN + "/api/devices", { headers: { "accept-language": language } });
    expect(res.status).toBe(401);
    return (await res.json() as { error: string }).error;
  }));
  expect(errors).toEqual(["Sign in to continue.", "Entre para continuar.", "Sign in to continue."]);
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
  for (const language of ["en", "pt-BR"]) {
    expect((await call("/api/auth/update-user", { cookie, body: { language } })).ok).toBe(true);
    const session = await (await call("/api/auth/get-session", { cookie })).json() as { user: { id: string; language: string } };
    expect(session.user.language).toBe(language);
    expect(await languageOf(null, session.user.id)).toBe(language);
  }
});
