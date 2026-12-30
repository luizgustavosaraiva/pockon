import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { locale } from "./i18n";
import { createAuthClient } from "better-auth/react";

// The login runs on the same address as the dashboard (/api/auth). The plugin carries an agent's request (docs/mcp.md)
// through the login and the "Permitir" screen.
export const authClient = createAuthClient({ basePath: "/api/auth", plugins: [
  oauthProviderClient(), inferAdditionalFields({ user: { language: { type: "string", required: false } } }),
], fetchOptions: { onRequest: ctx => { ctx.headers.set("Accept-Language", locale()); } } });
