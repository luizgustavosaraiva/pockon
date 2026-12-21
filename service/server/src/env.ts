// The service's settings, from the environment. Missing required ones stop the start with a sentence saying which.
const need = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`${name} is not set: see service/.env.example`);
  return v;
};

const dev = process.env.NODE_ENV !== "production";

export const env = {
  dev,
  port: Number(process.env.PORT ?? 3000),
  // Where people open the dashboard, e.g. https://pockon.cubo.company. Login cookies and links use it.
  publicUrl: need("PUBLIC_URL", dev ? "http://localhost:3000" : undefined),
  databaseUrl: need("DATABASE_URL", dev ? "postgres://postgres:proto@127.0.0.1:55432/pockon" : undefined),
  // Signs login sessions: 32 random bytes or more, kept secret. A fixed one only on a developer's machine.
  authSecret: need("BETTER_AUTH_SECRET", dev ? "dev-only-secret-not-for-production-use-0000" : undefined),
  // Asked for when the owner's account is made, so whoever finds a new Pockon on the internet first can't take it.
  // Required in production; on a developer's machine the first account needs none.
  setupCode: process.env.SETUP_CODE ?? (dev ? "" : need("SETUP_CODE")),
  // The built dashboard (service/web/dist), served by this same process, and the database migrations. Set in the
  // container, where the server is one bundled file and these folders sit beside it.
  webDir: process.env.WEB_DIR ?? new URL("../../web/dist", import.meta.url).pathname,
  migrationsDir: process.env.MIGRATIONS_DIR ?? new URL("../drizzle", import.meta.url).pathname,
};
