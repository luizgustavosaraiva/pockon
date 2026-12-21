import { app } from "../src/app";

export const ORIGIN = "http://localhost:3000";

export function call(
  path: string,
  init: { method?: string; body?: unknown; cookie?: string; token?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  return Promise.resolve(
    app.fetch(
      new Request(ORIGIN + path, {
        method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
        headers,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      }),
    ),
  );
}

export const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

export const OWNER = { name: "Dona", email: "dona@example.com", password: "uma-senha-longa-1" };

// The owner's session, making the account when this file runs first.
export async function ownerCookie(): Promise<string> {
  const up = await call("/api/auth/sign-up/email", { body: { ...OWNER, setupCode: "codigo-de-teste" } });
  if (up.ok) return cookieOf(up);
  const inn = await call("/api/auth/sign-in/email", { body: { email: OWNER.email, password: OWNER.password } });
  if (!inn.ok) throw new Error(`could not sign in: ${inn.status}`);
  return cookieOf(inn);
}
