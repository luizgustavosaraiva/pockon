import { z } from "zod";
import { LANGUAGE_CODE, tr } from "./i18n";
// Login: e-mail and password. The first account made is the owner's; after it, the dashboard makes no more accounts
// by itself (a self-hosted Pockon belongs to one person; inviting others comes later).
import { APIError, betterAuth } from "better-auth";
import { mcp } from "@better-auth/mcp";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins";
import { count } from "drizzle-orm";
import { db } from "./db";
import * as oauth from "./db/oauth";
import * as schema from "./db/schema";
import { env } from "./env";

export async function hasOwner(): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(schema.user);
  return (row?.n ?? 0) > 0;
}

// What an agent's token is for: the MCP server and nothing else (docs/mcp.md).
export const MCP_RESOURCE = new URL("/mcp", env.publicUrl).href;
// The browser login for agents needs https, or this same computer: OAuth's rule. A Pockon served over plain http at
// home goes on with API keys.
const at = new URL(env.publicUrl);
export const oauthOn = at.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(at.hostname);

// Made only when it is on: the library refuses to start with an address that OAuth does not take.
const agentLogin = () => [
  jwt({ disableSettingJwtHeader: true }),
  mcp({
    loginPage: "/entrar",
    consentPage: "/permitir",
    resource: MCP_RESOURCE,
    scopes: ["notify", "ask", "offline_access"],
    // Claude Code, claude.ai, Codex and Gemini introduce themselves here before anyone is in. It gives them nothing:
    // the owner's "Permitir" does.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultApplicationType: "infer",
  }),
];

export const auth = betterAuth({
  baseURL: env.publicUrl,
  basePath: "/api/auth",
  secret: env.authSecret,
  database: drizzleAdapter(db, { provider: "pg", schema: { ...schema, ...oauth }, transaction: true }),
  disabledPaths: ["/token"], // the JWT plugin's own: agents get tokens from /oauth2/token
  plugins: oauthOn ? agentLogin() : [],
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  // No mail server is needed to run a Pockon, so a new e-mail counts at once: it is only the owner's login name.
  user: {
    additionalFields: { language: { type: "string", required: false, validator: { input: z.string().regex(LANGUAGE_CODE) } } },
    changeEmail: { enabled: true, updateEmailWithoutVerification: true } },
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
            throw new APIError("FORBIDDEN", { message: tr("error.auth.this_pockon_already_has_an") });
        },
      },
    },
  },
});

export type Session = typeof auth.$Infer.Session;
