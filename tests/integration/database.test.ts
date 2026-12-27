import { spawn } from "node:child_process";
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";

const url = process.env.DATABASE_URL!;
if (!url?.match(/\/cric_test_\d+_\d+$/) || process.env.NODE_ENV !== "test")
  throw new Error("Use tooling/test.sh with a disposable database");
// Other cases use the shared database at the same time, so these have their own.
const name = new URL(url).pathname.slice(1);
const names = { from: name + "_from", to: name + "_to" };
const at = (database: string) => url.replace(/[^/]+$/, database);
let folder: string;

async function query(database: string, sql: string) {
  const db = new Client({ connectionString: at(database) });
  await db.connect();
  try {
    return (await db.query(sql)).rows;
  } finally {
    await db.end();
  }
}
// Everything stored, table by table.
async function contents(database: string) {
  const tables = await query(
    database,
    "SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY 1",
  );
  const all: Record<string, string[]> = {};
  for (const { relname } of tables)
    all[relname] = (
      await query(
        database,
        `SELECT t::text AS row FROM ${relname} t ORDER BY 1`,
      )
    ).map((r) => r.row);
  return all;
}
function run(action: string[], env: Record<string, string>) {
  const child = spawn("node", ["tooling/database.mjs", ...action], {
    env: { ...process.env, CRIC_BACKUPS: folder, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  child.stdout.on("data", (part) => (text += part));
  child.stderr.on("data", (part) => (text += part));
  return new Promise<{ code: number | null; text: string }>((done) =>
    child.on("close", (code) => {
      // The password never reaches the screen.
      expect(text).not.toContain(new URL(url).password);
      done({ code, text });
    }),
  );
}
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "cric-backup-"));
  for (const database of Object.values(names))
    await query(name, `CREATE DATABASE ${database}`);
  await query(names.from, await readFile("packages/db/up.sql", "utf8"));
  await query(
    names.from,
    `INSERT INTO users(subject,email,name) SELECT 'fixture:'||n,n||'@example.invalid',E'Åsa \\t"\\\\."\\n'||n FROM generate_series(1,50) n;
     INSERT INTO events(id,name) VALUES('00000000-0000-4000-8000-000000000001','Cup');`,
  );
});
afterAll(async () => {
  for (const database of Object.values(names))
    await query(name, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await rm(folder, { recursive: true, force: true });
});

test("a database can be saved, loaded and copied without losing or overwriting anything", async () => {
  const from = { CRIC_FROM_URL: at(names.from) },
    to = { CRIC_TO_URL: at(names.to) };
  const original = await contents(names.from);
  expect(original.users).toHaveLength(50);

  expect(await run(["restore"], to)).toMatchObject({ code: 1 });
  expect((await run(["backup"], { CRIC_FROM_URL: at(names.to) })).text).toMatch(
    /nothing in/,
  );
  const saved = await run(["backup"], from);
  expect(saved).toMatchObject({ code: 0 });
  expect(saved.text).toContain("50 users");
  const [file] = await readdir(folder);
  expect((await stat(join(folder, file))).mode & 0o077).toBe(0);

  // The newest backup is loaded into an empty database.
  expect(await run(["restore"], to)).toMatchObject({ code: 0 });
  expect(await contents(names.to)).toEqual(original);
  // The app can bring the loaded tables up to date.
  await query(names.to, await readFile("packages/db/up.sql", "utf8"));
  expect((await contents(names.to)).users).toEqual(original.users);

  // A database with data is replaced only when it is named, and is saved first.
  await query(names.to, "UPDATE users SET name='Newer'; CREATE TABLE extra()");
  const newer = await contents(names.to);
  for (const answer of [{}, { CRIC_REPLACE: "yes" }]) {
    const refused = await run(["copy"], { ...from, ...to, ...answer });
    expect(refused.code).toBe(1);
    expect(refused.text).toContain("Nothing was changed");
  }
  expect(await contents(names.to)).toEqual(newer);
  const replace = { CRIC_REPLACE: names.to };
  expect(await run(["copy"], { ...from, ...to, ...replace })).toMatchObject({
    code: 0,
  });
  expect(await contents(names.to)).toEqual(original);
  const kept = (await readdir(folder)).find((f) => f.includes("before"))!;
  expect(
    await run(["restore", join(folder, kept)], { ...to, ...replace }),
  ).toMatchObject({ code: 0 });
  expect(await contents(names.to)).toEqual(newer);

  // A damaged file and the wrong links change nothing.
  const bytes = await readFile(join(folder, file));
  const broken = join(folder, "broken.dump");
  await writeFile(broken, bytes.subarray(0, bytes.length / 2));
  expect(await run(["restore", broken], { ...to, ...replace })).toMatchObject({
    code: 1,
  });
  expect(
    (await run(["copy"], { ...from, CRIC_TO_URL: at(names.from) })).text,
  ).toContain("same database");
  expect(await contents(names.to)).toEqual(newer);
  expect(await contents(names.from)).toEqual(original);
}, 90_000);

test("the tables can be brought up to date while somebody reads an auction", async () => {
  const sql = await readFile("packages/db/up.sql", "utf8");
  const viewer = new Client({ connectionString: at(names.from) });
  await viewer.connect();
  try {
    // A room reads its auction first and the players afterwards.
    await viewer.query("BEGIN; SELECT 1 FROM auctions");
    const upgrade = query(names.from, sql).then(
      () => "done",
      (error) => error.code,
    );
    await expect
      .poll(
        () =>
          query(
            names.from,
            "SELECT 1 FROM pg_locks WHERE relation='auctions'::regclass AND NOT granted",
          ),
        { timeout: 5000 },
      )
      .toHaveLength(1);
    await viewer.query("SELECT 1 FROM tournament_entries; COMMIT");
    expect(await upgrade).toBe("done");
  } finally {
    await viewer.end();
  }
});
