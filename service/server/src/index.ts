import { app } from "./app";
import { migrateDb } from "./db";
import { env } from "./env";

await migrateDb();
const server = Bun.serve({ port: env.port, fetch: app.fetch });
console.log(`Pockon service on ${server.url} (public address ${env.publicUrl})`);
