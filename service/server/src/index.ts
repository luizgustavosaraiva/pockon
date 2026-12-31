// The tables come first: the login's library reads one of them as soon as it is loaded.
import { migrateDb } from "./db";

await migrateDb();
await import("./serve");
