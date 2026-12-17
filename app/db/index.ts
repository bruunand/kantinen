import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getEnv, getRequiredEnv } from "~/services/variables";
import { migrateOnStartup } from "./migrate";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

let client: postgres.Sql | null = null;
let database: Database | null = null;

export const isDatabaseConfigured = (): boolean =>
  Boolean(getEnv("DATABASE_URL"));

export const getDb = (): Database => {
  if (!database) {
    client = postgres(getRequiredEnv("DATABASE_URL"));
    database = drizzle(client, { schema });
  }

  return database;
};

export const getReadyDb = async (): Promise<Database> => {
  await migrateOnStartup();
  return getDb();
};

/** Release the pool when a one-shot script or test finishes using the database. */
export const closeDb = async (): Promise<void> => {
  if (client) {
    await client.end();
    client = null;
    database = null;
  }
};
