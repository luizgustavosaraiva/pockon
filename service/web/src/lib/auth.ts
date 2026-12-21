import { createAuthClient } from "better-auth/react";

// The login runs on the same address as the dashboard (/api/auth).
export const authClient = createAuthClient({ basePath: "/api/auth" });
