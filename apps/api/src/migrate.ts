import { readFile } from "node:fs/promises";
import { Client } from "pg";

// Brings a hosted database up to date. Every step in up.sql can be repeated,
// and one that fails is undone before the build stops.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL first. Nothing was changed.");
  process.exit(1);
}
const address = new URL(url);
// Neon's pooled address cannot be used to change tables. The direct address is
// the same without this ending.
address.hostname = address.hostname.replace("-pooler.", ".");
const db = new Client({
  connectionString: address.href,
  connectionTimeoutMillis: 20_000,
});
try {
  await db.connect();
  await db.query(await readFile("packages/db/up.sql", "utf8"));
  // Approving an organizer needs an event to approve them for.
  await db.query(
    "INSERT INTO events(id,name) VALUES('00000000-0000-4000-8000-000000000005','Practice') ON CONFLICT DO NOTHING",
  );
  const { rows } = await db.query(
    "SELECT max(version) AS version FROM schema_migrations",
  );
  console.log("The database is up to date, version " + rows[0].version + ".");
} catch (error) {
  // The message can repeat stored values. The code is enough to look it up.
  const { code, name, position } = error as Record<string, unknown>;
  console.error(
    `The database was not updated (${code ?? name}${position ? " at " + position : ""}).`,
  );
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}
