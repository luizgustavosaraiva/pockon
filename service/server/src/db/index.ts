// One connection pool for the process, and the migrations run at start so a new version brings its tables along.
import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { env } from "../env";
import * as schema from "./schema";

export const client = new SQL(env.databaseUrl);
export const db = drizzle({ client, schema });

export async function migrateDb() {
  await migrate(db, { migrationsFolder: env.migrationsDir });
}
