// Login: e-mail and password. The first account made is the owner's; after it, the dashboard makes no more accounts
// by itself (a self-hosted Pockon belongs to one person; inviting others comes later).
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { count } from "drizzle-orm";
import { db } from "./db";
import * as schema from "./db/schema";
import { env } from "./env";

export async function hasOwner(): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(schema.user);
  return (row?.n ?? 0) > 0;
}

export const auth = betterAuth({
  baseURL: env.publicUrl,
  basePath: "/api/auth",
  secret: env.authSecret,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  trustedOrigins: env.dev ? [env.publicUrl, "http://localhost:5173"] : [env.publicUrl],
  // The service runs behind a proxy (Traefik on Dokploy), which says who the visitor is in X-Forwarded-For: the
  // login's attempt limit counts per visitor with it.
  advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] } },
  databaseHooks: {
    user: {
      create: {
        before: async () => {
          if (await hasOwner())
            throw new APIError("FORBIDDEN", { message: "Este Pockon já tem dono. Entre com a sua conta." });
        },
      },
    },
  },
});

export type Session = typeof auth.$Infer.Session;
