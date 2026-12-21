import { app } from "./app";
import { migrateDb } from "./db";
import { env } from "./env";
import { startReleases } from "./releases";

await migrateDb();
startReleases();
// A gadget's status request may wait at the service for news (devices.ts, WAIT_MAX_S): the connection stays open longer
// than Bun's default 10 seconds.
const server = Bun.serve({ port: env.port, fetch: app.fetch, idleTimeout: 60 });
console.log(`Pockon service on ${server.url} (public address ${env.publicUrl})`);
