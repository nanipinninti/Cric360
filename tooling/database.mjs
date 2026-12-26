// Copies a Cric360 database, saves it to a file, or loads a saved file.
//   pnpm db:backup    pnpm db:restore [file]    pnpm db:copy
// Links are asked for without showing them. CRIC_FROM_URL and CRIC_TO_URL
// answer instead, and CRIC_REPLACE names a database that may be replaced.
import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { createInterface } from "node:readline/promises";

process.umask(0o077);
const folder = process.env.CRIC_BACKUPS || "backups";
class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};

function hidden(question) {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) stop("Run this in a terminal, so it can ask for the link.");
  stdout.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((done, fail) => {
    let typed = "";
    const finish = (settle, value) => {
      stdin.off("data", read);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      settle(value);
    };
    function read(keys) {
      for (const key of keys) {
        if (key === "\r" || key === "\n") return finish(done, typed);
        if (key === "\u0003" || key === "\u0004")
          return finish(fail, new Stop("Stopped. Nothing was changed."));
        typed =
          key === "\u007f" || key === "\b" ? typed.slice(0, -1) : typed + key;
      }
    }
    stdin.on("data", read);
  });
}
async function link(name, question) {
  const text = process.env[name] || (await hidden(question));
  // Neon can copy the link inside a psql command.
  const found = /postgres(?:ql)?:\/\/[^\s'"]+/.exec(text)?.[0];
  let url;
  try {
    url = new URL(found);
  } catch {
    stop("That is not a Postgres link. It starts with postgresql://");
  }
  // Neon's pooled address cannot be used for this. The direct one can.
  const host = url.hostname.replace("-pooler.", ".").replace(/^\[|\]$/g, "");
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!host || !database) stop("The link must name a server and a database.");
  return {
    title: database + " on " + host,
    database,
    env: {
      PGHOST: host,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: database,
      PGSSLMODE:
        url.searchParams.get("sslmode") || (local ? "prefer" : "require"),
      PGCONNECT_TIMEOUT: "20",
    },
  };
}

// Postgres's own programs, in the version the server needs. Settings travel by
// name, so the password never shows in a list of running programs.
function run(major, command, { env = {}, input } = {}) {
  const names = Object.keys(env).flatMap((name) => ["-e", name]);
  const image = `postgres:${major}-alpine`;
  const child = spawn(
    "docker",
    ["run", "--rm", "-i", "--network", "host", ...names, image, ...command],
    { env: { ...process.env, ...env } },
  );
  const out = [],
    err = [];
  child.stdout.on("data", (part) => out.push(part));
  child.stderr.on("data", (part) => err.push(part));
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  return new Promise((done, fail) => {
    child.on("error", () =>
      fail(new Stop("Docker is needed. Start it and try again.")),
    );
    child.on("close", (code) => {
      if (!code) return done(Buffer.concat(out));
      const reason = Buffer.concat(err).toString().trim().split("\n");
      fail(new Stop(reason.slice(-4).join("\n")));
    });
  });
}
const ask = async (at, sql) =>
  (
    await run(16, ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1"], {
      env: at.env,
      input: sql,
    })
  )
    .toString()
    .trim();
async function look(at) {
  const [version, tables] = (
    await ask(
      at,
      `SELECT current_setting('server_version_num')::int/10000;
       SELECT count(*) FROM pg_class WHERE relnamespace=to_regnamespace('public') AND relkind IN ('r','p','v','m','S','f');`,
    )
  ).split("\n");
  return { major: Number(version), tables: Number(tables) };
}

// The file as SQL, and how many rows it holds for each table.
async function open(major, file) {
  const sql = await run(
    major,
    ["pg_restore", "--no-owner", "--no-acl", "-f", "-"],
    {
      input: file,
    },
  ).catch(() =>
    stop(
      `Postgres ${major} cannot read this file. It is damaged, or it came from a newer Postgres.`,
    ),
  );
  const rows = new Map();
  let table;
  for (let at = 0, end; at < sql.length; at = end + 1) {
    end = sql.indexOf(10, at);
    if (end < 0) end = sql.length;
    if (table) {
      if (end - at === 2 && sql[at] === 92 && sql[at + 1] === 46) table = "";
      else rows.set(table, rows.get(table) + 1);
    } else if (sql.subarray(at, at + 5).toString() === "COPY ") {
      table = /^COPY (public\.\S+) .*FROM stdin;$/.exec(
        sql.subarray(at, end).toString(),
      )?.[1];
      if (table) rows.set(table, 0);
    }
  }
  if (table || !rows.get("public.schema_migrations"))
    stop("This is not a complete Cric360 backup.");
  const from = /^-- Dumped from database version (\d+)/m.exec(
    sql.subarray(0, 2000).toString(),
  );
  return { sql, rows, major: Number(from?.[1]) };
}
const summary = (rows) =>
  ["users", "tournaments", "quick_matches", "auctions"]
    .filter((name) => rows.has("public." + name))
    .map((name) => rows.get("public." + name) + " " + name.replace("_", " "))
    .join(", ");

async function dump(at) {
  const { major, tables } = await look(at);
  if (!tables) stop(`There is nothing in ${at.title}.`);
  console.log(`Reading ${at.title} (Postgres ${major})…`);
  const file = await run(
    major,
    ["pg_dump", "-Fc", "--no-owner", "--no-acl", "--schema=public"],
    { env: at.env },
  );
  // Reading it back proves that the file is complete.
  return { file, major, ...(await open(major, file)) };
}
async function save({ file, rows }, label = "") {
  await mkdir(folder, { recursive: true });
  const now = new Date();
  const time = new Date(now - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 23)
    .replace("T", "-")
    .replace(/[:.]/g, "");
  const path = join(folder, `cric360-${time}${label}.dump`);
  await writeFile(path + ".part", file, { flag: "wx" });
  await rename(path + ".part", path);
  console.log(
    `Saved ${path} (${Math.ceil(file.length / 1024)} KB): ${summary(rows)}.`,
  );
}

async function load(at, state, from) {
  if (from.major > state.major)
    stop(
      `The data comes from Postgres ${from.major} and ${at.title} is older, Postgres ${state.major}. Use Postgres ${from.major} or newer. Nothing was changed.`,
    );
  if (state.tables) {
    console.log(`\n${at.title} already has data. All of it will be REPLACED.`);
    let answer = process.env.CRIC_REPLACE;
    if (answer === undefined && process.stdin.isTTY) {
      const lines = createInterface(process.stdin, process.stdout);
      answer = await lines.question(`Type ${at.database} to replace it: `);
      lines.close();
    }
    if (answer?.trim() !== at.database) stop("Stopped. Nothing was changed.");
    await save(await dump(at), "-before-replace");
  }
  // One transaction: either everything arrives with every row, or the database
  // stays as it was.
  const counts = [...from.rows]
    .map(
      ([table, count]) =>
        `IF (SELECT count(*) FROM ${table}) <> ${count} THEN RAISE EXCEPTION 'Rows are missing in ${table}'; END IF;`,
    )
    .join("\n");
  const makes = /^CREATE SCHEMA public;$/m.test(
    from.sql.subarray(0, 5000).toString(),
  );
  console.log(`Loading into ${at.title}…`);
  await run(
    state.major,
    [
      "psql",
      "-Xq",
      "-v",
      "ON_ERROR_STOP=1",
      "--single-transaction",
      "-o",
      "/dev/null",
    ],
    {
      env: at.env,
      input: Buffer.concat([
        Buffer.from(
          `SET lock_timeout='15s'; SET client_min_messages=warning;\nDROP SCHEMA IF EXISTS public CASCADE;\n${makes ? "" : "CREATE SCHEMA public;\n"}`,
        ),
        from.sql,
        Buffer.from(`\nDO $check$ BEGIN\n${counts}\nEND $check$;\n`),
      ]),
    },
  ).catch((error) =>
    stop(error.message + "\nIt did not load, and nothing was changed."),
  );
  console.log(`Done. Every row was counted: ${summary(from.rows)}.`);
  console.log("Deploy or start the app once, so it can update the tables.");
}

const actions = {
  async backup() {
    const from = await link("CRIC_FROM_URL", "Database link to back up: ");
    await save(await dump(from));
  },
  async restore(path) {
    if (!path) {
      const saved = (await readdir(folder).catch(() => []))
        .filter((name) => /^cric360-[\d-]+\.dump$/.test(name))
        .sort();
      if (!saved.length) stop(`There is no backup in ${folder} yet.`);
      path = join(folder, saved.at(-1));
    }
    const file = await readFile(path).catch(() => stop(`Cannot read ${path}.`));
    console.log(`Using ${basename(path)}.`);
    const to = await link("CRIC_TO_URL", "Database link to load it into: ");
    const state = await look(to);
    await load(to, state, await open(state.major, file));
  },
  async copy() {
    const from = await link("CRIC_FROM_URL", "Link of the EXISTING database: ");
    const to = await link("CRIC_TO_URL", "Link of the NEW database: ");
    if (
      ["PGHOST", "PGPORT", "PGDATABASE"].every((k) => from.env[k] === to.env[k])
    )
      stop("Both links are the same database. Nothing was changed.");
    const state = await look(to);
    await load(to, state, await dump(from));
  },
};
try {
  const action = actions[process.argv[2]];
  if (!action) stop("Use backup, restore or copy.");
  await action(process.argv[3]);
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
