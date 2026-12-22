import { app } from "./app";
import { followAll } from "./clients/agent";
import { migrateDb } from "./db";
import { env } from "./env";
import { startReleases } from "./releases";

await migrateDb();
startReleases();
followAll().catch((e) => console.warn(`agentes.chat: ${e.message}`));
// A gadget's status request waits at the service for news (devices.ts, WAIT_MAX_S), and an approval asked through the
// API waits for its answer (messages.ts, HTTP_WAIT_MAX_S): connections stay open longer than Bun's default 10 seconds.
// 255 is Bun's most.
const server = Bun.serve({ port: env.port, fetch: app.fetch, idleTimeout: 255 });
console.log(`Pockon service on ${server.url} (public address ${env.publicUrl})`);
