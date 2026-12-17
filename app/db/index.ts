import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { migrateOnStartup } from "./migrate";
import * as schema from "./schema";

type Database = PostgresJsDatabase<typeof schema>;

let database: Database | null = null;

/**
 * Returns a migrated Drizzle client, or null when DATABASE_URL is not set
 * (e.g. local dev or unit tests running without Postgres).
 */
export const getReadyDb = async (): Promise<Database | null> => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return null;
  }

  await migrateOnStartup();

  if (!database) {
    const client = postgres(databaseUrl, { connect_timeout: 10 });
    database = drizzle(client, { schema });
  }

  return database;
};
