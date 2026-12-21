import { beforeAll, describe, expect, test } from "bun:test";
import { app } from "../src/app";
import { migrateDb } from "../src/db";

const ORIGIN = "http://localhost:3000";

beforeAll(async () => {
  await migrateDb();
});

function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (init.body) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  return app.fetch(
    new Request(ORIGIN + path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers,
      body: init.body ? JSON.stringify(init.body) : undefined,
    }),
  );
}

const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

const OWNER = { name: "Dona", email: "dona@example.com", password: "uma-senha-longa-1" };

describe("login", () => {
  test("a new Pockon has no owner", async () => {
    const res = await call("/api/state");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ hasOwner: false, needsSetupCode: true });
  });

  test("the dashboard API asks for a login", async () => {
    const res = await call("/api/me");
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Entre para continuar.");
  });

  test("a short password is refused", async () => {
    const res = await call("/api/auth/sign-up/email", {
      body: { ...OWNER, password: "curta", setupCode: "codigo-de-teste" },
    });
    expect(res.status).toBe(400);
    expect((await call("/api/state").then((r) => r.json())).hasOwner).toBe(false);
  });

  test("the owner's account needs the setup code", async () => {
    for (const setupCode of [undefined, "", "codigo-errado"]) {
      const res = await call("/api/auth/sign-up/email", { body: { ...OWNER, setupCode } });
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("BAD_SETUP_CODE");
    }
    expect((await call("/api/state").then((r) => r.json())).hasOwner).toBe(false);
  });

  let cookie = "";

  test("the first account is the owner's and is signed in", async () => {
    const res = await call("/api/auth/sign-up/email", { body: { ...OWNER, setupCode: "codigo-de-teste" } });
    expect(res.status).toBe(200);
    cookie = cookieOf(res);
    expect(cookie).toContain("session_token");
    const me = await call("/api/me", { cookie });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ name: OWNER.name, email: OWNER.email });
    expect((await call("/api/state").then((r) => r.json())).hasOwner).toBe(true);
  });

  test("nobody else can make an account", async () => {
    const res = await call("/api/auth/sign-up/email", {
      body: { name: "Outra", email: "outra@example.com", password: "outra-senha-longa", setupCode: "codigo-de-teste" },
    });
    expect(res.status).toBe(403);
    expect((await res.json()).message).toBe("Este Pockon já tem dono. Entre com a sua conta.");
  });

  test("a wrong password does not sign in", async () => {
    const res = await call("/api/auth/sign-in/email", { body: { email: OWNER.email, password: "errada-errada" } });
    expect(res.status).toBe(401);
  });

  test("signing out ends the session, and signing in starts a new one", async () => {
    const out = await call("/api/auth/sign-out", { method: "POST", cookie });
    expect(out.status).toBe(200);
    expect((await call("/api/me", { cookie })).status).toBe(401);
    const back = await call("/api/auth/sign-in/email", { body: { email: OWNER.email, password: OWNER.password } });
    expect(back.status).toBe(200);
    expect((await call("/api/me", { cookie: cookieOf(back) })).status).toBe(200);
  });
});

describe("routes", () => {
  test("health", async () => {
    expect(await (await call("/api/health")).json()).toEqual({ ok: true });
  });

  test("an unknown API path is a 404 in words", async () => {
    const res = await call("/api/nada");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Esse caminho não existe.");
  });

  test("a path outside the API gets the dashboard, or says it is not built", async () => {
    const res = await call("/gadgets/abc");
    expect([200, 503]).toContain(res.status);
    if (res.status === 200) expect(res.headers.get("content-type")).toContain("text/html");
  });

  test("a path that climbs out of the dashboard's folder gets the page, not the file", async () => {
    const res = await call("/..%2f..%2fpackage.json");
    expect(await res.text()).not.toContain('"name": "server"');
  });
});
