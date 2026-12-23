// The dashboard's tests run it in a page made of code (happy-dom): the real screens, with answers written here.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost:3000/", width: 1280, height: 800 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The login keeps the fetch it finds when it loads: this one is there first and asks the test each time.
export const server: { answer: (path: string) => unknown; wait: number } = { answer: () => ({}), wait: 0 };
globalThis.fetch = (async (to: string | URL | Request) => {
  const path = new URL(to instanceof Request ? to.url : String(to), "http://localhost:3000").pathname;
  if (server.wait) await new Promise((r) => setTimeout(r, server.wait));
  const a = server.answer(path);
  return a instanceof Response ? a : Response.json(a);
}) as typeof fetch;

const at = "2026-12-21T10:00:00Z";
const user = { id: "u1", name: "Dona", email: "dona@example.com", emailVerified: true, createdAt: at, updatedAt: at };
/** What a Pockon with nothing in it answers to its owner. */
export const ANSWERS: Record<string, unknown> = {
  "/api/auth/get-session": { user, session: { id: "s1", userId: "u1", token: "t", expiresAt: "2030-01-01T00:00:00Z", createdAt: at, updatedAt: at } },
  "/api/auth/list-sessions": [],
  "/api/state": { hasOwner: true, needsSetupCode: false },
  "/api/devices": { devices: [] },
  "/api/plugins": { packages: [], gadgets: [], connections: [] },
  "/api/connections": { connections: [], gadgets: [] },
  "/api/ai": { accounts: { model: [], voice: [] }, ready: false, hear: null, think: null, speak: null },
  "/api/keys": { keys: [] },
  "/api/calls": { calls: [], more: false, today: { calls: 0, failed: 0 } },
};
