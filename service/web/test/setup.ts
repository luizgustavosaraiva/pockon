// The dashboard's tests run it in a page made of code (happy-dom): the real screens, with answers written here.
import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register({ url: "http://localhost:3000/", width: 1280, height: 800 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The login keeps the fetch it finds when it loads: this one is there first and asks the test each time.
export const server: { answer: (path: string) => unknown } = { answer: () => ({}) };
globalThis.fetch = (async (to: string | URL | Request) =>
  Response.json(server.answer(new URL(to instanceof Request ? to.url : String(to), "http://localhost:3000").pathname))) as typeof fetch;
