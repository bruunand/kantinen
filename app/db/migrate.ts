import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

/** Migration names in the order they must run, without the `.sql` suffix. */
async function migrationNames(): Promise<string[]> {
  const files = await readdir(MIGRATIONS_DIR);

  return files
    .filter((file) => file.endsWith(".sql"))
    .map((file) => file.slice(0, -".sql".length))
    .sort();
}

/**
 * Bring the database up to date with `drizzle/`, applying each migration not
 * yet recorded in `schema_migrations`. Everything runs in one transaction under
 * an advisory lock, so two instances starting together apply each migration
 * once, and a failing migration leaves the database as it found it.
 */
async function runMigrations(databaseUrl: string): Promise<string[]> {
  const names = await migrationNames();
  // "Already exists, skipping" notices from IF NOT EXISTS are expected noise.
  const sql = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 10,
    onnotice: () => {},
  });

  try {
    return await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('kantinen:migrations'))`;

      await tx`
        create table if not exists schema_migrations (
          name text primary key,
          applied_at timestamp with time zone not null default now()
        )
      `;

      const appliedRows = await tx<{ name: string }[]>`
        select name from schema_migrations
      `;
      const applied = new Set(appliedRows.map((row) => row.name));
      const pending = names.filter((name) => !applied.has(name));

      for (const name of pending) {
        const statements = await readFile(
          path.join(MIGRATIONS_DIR, `${name}.sql`),
          "utf8"
        );
        // The simple protocol takes a whole file of statements in one go.
        await tx.unsafe(statements).simple();
        await tx`insert into schema_migrations (name) values (${name})`;
      }

      return pending;
    });
  } finally {
    await sql.end();
  }
}

let startupPromise: Promise<void> | null = null;

/**
 * Migrate once on startup. Resets the cached promise on failure so transient
 * database boot delays recover on the next request instead of locking out.
 */
export function migrateOnStartup(): Promise<void> {
  if (!startupPromise) {
    startupPromise = (async () => {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) {
        if (process.env.NODE_ENV === "production") {
          throw new Error("DATABASE_URL is not set");
        }
        return;
      }

      try {
        const applied = await runMigrations(databaseUrl);
        if (applied.length > 0) {
          console.log(`[migrate] applied ${applied.join(", ")}`);
        }
      } catch (err) {
        startupPromise = null;
        if (process.env.NODE_ENV === "production") {
          throw err;
        }
        console.error("[migrate] skipped", err);
      }
    })();
  }

  return startupPromise;
}
