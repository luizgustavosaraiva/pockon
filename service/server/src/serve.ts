// The service itself, once the database has its tables (index.ts).
import { app } from "./app";
import { hasOwner } from "./auth";
import { startBrain } from "./brain/run";
import { env } from "./env";
import { startLinks, translatorsFromStore } from "./plugins";
import { startTranslators } from "./plugins/platform";
import { startStore } from "./plugins/store";
import { startRecordings } from "./recordings";
import { startKept } from "./voice/kept";
import { startReleases } from "./releases";

startReleases();
startStore(translatorsFromStore);
startLinks();
void startTranslators().catch((e) => console.error(`translator: ${(e as Error).message}`));
startBrain();
startRecordings();
startKept();
// A gadget's status request waits at the service for news (devices.ts, WAIT_MAX_S), and an approval asked through the
// API waits for its answer (messages.ts, HTTP_WAIT_MAX_S): connections stay open longer than Bun's default 10 seconds.
// 255 is Bun's most.
const server = Bun.serve({ port: env.port, fetch: app.fetch, idleTimeout: 255 });
console.log(`Pockon service on ${server.url} (public address ${env.publicUrl})`);
if (env.setupCodeMade && !(await hasOwner())) console.log(`\n  Open ${env.publicUrl} and make your account. The code it asks for: ${env.setupCode}\n`);
