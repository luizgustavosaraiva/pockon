// The service's settings, from the environment, or from a file when `<NAME>_FILE` says where (selfhost/platform.yml).
// Missing required ones stop the start with a sentence saying which.
import { existsSync, readFileSync } from "node:fs";

export const given = (name: string): string | undefined => {
  const file = process.env[`${name}_FILE`];
  return process.env[name] ?? (file ? readFileSync(file, "utf8").trim() : undefined);
};
const need = (name: string, fallback?: string): string => {
  const v = given(name) ?? fallback;
  if (!v) throw new Error(`${name} is not set: see service/.env.example`);
  return v;
};

const secret = "/run/secrets/computer_key";
const computerKey = given("COMPUTER_KEY") || (existsSync(secret) ? readFileSync(secret, "utf8").trim() : "");

const dev = process.env.NODE_ENV !== "production";

/** "pockon.example.com/" as people type it: only the origin, with https when they left it out, or http for a bare IP. */
export function addressFrom(typed: string): string {
  const s = typed.trim(), url = URL.parse(/^https?:\/\//i.test(s) ? s : `${/^(localhost|[\d.]+)(:|\/|$)/.test(s) ? "http" : "https"}://${s}`);
  if (!url || url.username || url.pathname !== "/" || url.search || url.hash) throw new Error(`PUBLIC_URL has to be only the address, as in https://pockon.example.com, and is "${s}"`);
  return url.origin;
}

/** The database's address, with its password from a setting of its own when it is not written in it. */
export function databaseFrom(address: string, password?: string): string {
  const url = new URL(address);
  if (password && !url.password) url.password = encodeURIComponent(password);
  return url.href;
}

export const env = {
  dev,
  port: Number(process.env.PORT ?? 3000),
  // Where people open the dashboard, e.g. https://pockon.cubo.company. Login cookies and links use it.
  publicUrl: addressFrom(need("PUBLIC_URL", dev ? "http://localhost:3000" : undefined)),
  databaseUrl: databaseFrom(need("DATABASE_URL", dev ? "postgres://postgres:proto@127.0.0.1:55432/pockon" : undefined), given("DATABASE_PASSWORD")),
  // Signs login sessions: 32 random bytes or more, kept secret. A fixed one only on a developer's machine.
  authSecret: need("BETTER_AUTH_SECRET", dev ? "dev-only-secret-not-for-production-use-0000" : undefined),
  // Asked for when the owner's account is made, so whoever finds a new Pockon on the internet first can't take it.
  // Required in production; on a developer's machine the first account needs none.
  setupCode: given("SETUP_CODE") ?? (dev ? "" : need("SETUP_CODE")),
  setupCodeMade: process.env.SETUP_CODE === undefined && !!process.env.SETUP_CODE_FILE, // nobody typed it: the log has to say it
  // The built dashboard (service/web/dist), served by this same process, and the database migrations. Set in the
  // container, where the server is one bundled file and these folders sit beside it.
  webDir: process.env.WEB_DIR ?? new URL("../../web/dist", import.meta.url).pathname,
  // Where firmware releases come from (docs/updates.md): a GitHub repository's API address. The service reads the
  // latest release every `releasesEverySeconds`; gadgets download its files straight from GitHub.
  releasesApi: process.env.RELEASES_API ?? "https://api.github.com/repos/luizgustavosaraiva/pockon",
  // Where a plugin's link is looked up (src/plugins/link.ts). Only the tests change it.
  githubApi: process.env.GITHUB_API ?? "https://api.github.com",
  releasesEverySeconds: Number(process.env.RELEASES_EVERY_S ?? 600),
  // The plugins that come with the service (docs/plugins.md), each signed by the project.
  libraryDir: process.env.LIBRARY_DIR ?? new URL("../library", import.meta.url).pathname,
  // Where the AI plans' own programs keep the person's sign-in (docs/ai-plans.md): a volume, or it is lost at each update.
  plansDir: process.env.PLANS_DIR ?? new URL("../.plans", import.meta.url).pathname,
  // Who hears on this server (src/voice/local.ts): the programs and the small model, which come in the container, and where a big
  // model that the person asks for is kept.
  localDir: process.env.LOCAL_DIR ?? new URL("../../local/out", import.meta.url).pathname,
  modelsDir: process.env.MODELS_DIR ?? new URL("../.models", import.meta.url).pathname,
  // The agent's computer (docs/computer.md): where its door answers, and the key both know. Without them the agent has
  // neither files nor commands. The key may come as a Docker secret, in a file.
  computerUrl: computerKey ? (process.env.COMPUTER_URL || "http://pockon-door:4000").replace(/\/$/, "") : "",
  computerKey,
  migrationsDir: process.env.MIGRATIONS_DIR ?? new URL("../drizzle", import.meta.url).pathname,
};
