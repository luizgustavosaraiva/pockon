// The dashboard's tests run it in a page made of code (happy-dom): the real screens, with answers written here.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost:3000/", width: 1280, height: 800 });
localStorage.setItem("pockon:language", "pt-BR");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// As in Chromium since 2026: scrolling answers with a promise, which an effect must not hand to React as its clean-up.
Element.prototype.scrollIntoView = (() => Promise.resolve()) as unknown as typeof Element.prototype.scrollIntoView;

// The login keeps the fetch it finds when it loads: this one is there first and asks the test each time.
export const server: { answer: (path: string, body?: string) => unknown; wait: number } = { answer: () => ({}), wait: 0 };
globalThis.fetch = (async (to: string | URL | Request, init?: RequestInit) => {
  const path = new URL(to instanceof Request ? to.url : String(to), "http://localhost:3000").pathname;
  if (server.wait) await new Promise((r) => setTimeout(r, server.wait));
  const body = to instanceof Request ? await to.clone().text() : init?.body;
  const a = server.answer(path, typeof body === "string" ? body : undefined);
  return a instanceof Response ? a : Response.json(a);
}) as typeof fetch;

const at = "2026-12-21T10:00:00Z";
const user = { language: "pt-BR", id: "u1", name: "Dona", email: "dona@example.com", emailVerified: true, createdAt: at, updatedAt: at };
/** What a Pockon with nothing in it answers to its owner. */
export const ANSWERS: Record<string, unknown> = {
  "/api/auth/get-session": { user, session: { id: "s1", userId: "u1", token: "t", expiresAt: "2030-01-01T00:00:00Z", createdAt: at, updatedAt: at } },
  "/api/auth/list-sessions": [],
  "/api/state": { hasOwner: true, needsSetupCode: false },
  "/api/devices": { devices: [] },
  "/api/plugins": { packages: [], gadgets: [], connections: [] },
  "/api/connections": { connections: [], gadgets: [] },
  "/api/ai": { accounts: { model: [], hear: [], speak: [], decide: [], search: [] }, included: { parts: [], voiceGone: null }, local: { tinyasr: true, parakeet: { here: true, ready: false, got: null, total: 1, error: null } }, ready: false, hear: null, think: null, speak: null, small: null, work: null, decide: null, search: null },
  "/api/brain": {
    instructions: "", timeZone: "America/Sao_Paulo", serverZone: "UTC", remembers: true, learns: true, proactive: true, picksModel: true,
    soundsPerDay: 3, quietFrom: 22, quietTo: 8, day: false, computer: true, can: { read: "free", write: "task", run: "ask", install: "ask", net: "ask" }, ran: [{ id: 1, command: "rm -rf /", from: null, at, end: "blocked" }], dayHour: 8, summary: "", waiting: { offers: 0, disputed: 0, working: 0, asking: 0, lost: 0 },
  },
  "/api/brain/turns": { turns: [], more: false },
  "/api/brain/memories": { memories: [] },
  "/api/brain/skills": { skills: [] },
  "/api/brain/services": { services: [] },
  "/api/brain/reminders": { reminders: [] },
  "/api/brain/notes": { notes: [] },
  "/api/brain/lists": { lists: [] },
  "/api/brain/works": { works: [] },
  "/api/recordings": { keep: "ask", recordings: [] },
  "/api/keys": { keys: [] },
  "/api/webhooks": { webhooks: [] },
  "/api/calls": { calls: [], more: false, today: { calls: 0, failed: 0 } },
};
