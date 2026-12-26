import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test"
)
  throw new Error("Use tooling/test.sh with a disposable database");
// The hosted server starts from an empty database, so it gets one here.
const shared = new Pool({ connectionString: process.env.DATABASE_URL });
const address = new URL(process.env.DATABASE_URL);
const own = address.pathname.slice(1) + "_hosted";
address.pathname = "/" + own;
const pool = new Pool({ connectionString: address.href });
// The forced drop at the end can cut a connection that is just closing.
pool.on("error", () => {});
const objects = new Set<string>();
const bucket = createServer((req, res) => {
  req.resume().on("end", () => {
    const key = req.url!.split("?")[0];
    if (req.method === "PUT") objects.add(key);
    if (req.method === "DELETE") objects.delete(key);
    res.writeHead(200).end();
  });
});
const before = { ...process.env };
const context = Symbol.for("@vercel/request-context");
const hosted = globalThis as unknown as Record<symbol, unknown>;
const waiting: Promise<unknown>[] = [];
const finished = () => Promise.all(waiting.splice(0));
const migrate = () =>
  promisify(execFile)(
    process.execPath,
    ["--import", "tsx", "apps/api/src/migrate.ts"],
    { env: { ...process.env, DATABASE_URL: address.href } },
  );
let app: Parameters<typeof request>[0];
beforeAll(async () => {
  await shared.query("CREATE DATABASE " + own);
  await migrate();
  await new Promise<void>((done) => bucket.listen(0, "127.0.0.1", done));
  Object.assign(process.env, {
    NODE_ENV: "production",
    CRIC_DEMO: "1",
    DATABASE_URL: address.href,
    CRIC_S3_BUCKET: "live",
    CRIC_S3_ENDPOINT:
      "http://127.0.0.1:" + (bucket.address() as AddressInfo).port,
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
    CRIC_SMTP_URL: "smtp://127.0.0.1:1",
    CRIC_MAIL_FROM: "club@example.invalid",
    CRIC_PUBLIC_URL: "https://cricket.example.invalid",
  });
  hosted[context] = {
    get: () => ({ waitUntil: (work: Promise<unknown>) => waiting.push(work) }),
  };
  app = (await import("../../apps/api/src/vercel.js")).default;
});
afterAll(async () => {
  await finished();
  process.env = before;
  delete hosted[context];
  bucket.close();
  await pool.end();
  await shared.query(`DROP DATABASE ${own} WITH (FORCE)`);
  await shared.end();
});

test("an empty hosted database is prepared, and preparing it again changes nothing", async () => {
  const state = async () =>
    (
      await pool.query(
        `SELECT (SELECT count(*)::int FROM users) AS users,
          (SELECT array_agg(name) FROM events) AS events,
          (SELECT max(version) FROM schema_migrations) AS version`,
      )
    ).rows[0];
  const first = await state();
  // No fixture people reach a hosted site.
  expect(first).toMatchObject({ users: 0, events: ["Practice"] });
  await pool.query("UPDATE events SET name='Renamed'");
  const { stdout } = await migrate();
  expect(stdout).toContain("version " + first.version);
  expect(await state()).toEqual({ ...first, events: ["Renamed"] });
});

test("the upgrade links an old entry only to the account that surely made it", async () => {
  const people = await pool.query(
    `INSERT INTO users(subject,email,name) VALUES
      ('google:m','Mira@example.invalid','Mira'),('google:d1','twice@example.invalid','Dev'),
      ('google:d2','twice@example.invalid','Dev'),('google:l','l@example.invalid','Lee') RETURNING id,name`,
  );
  const id = (name: string) => people.rows.find((u) => u.name === name).id;
  const event = randomUUID();
  await pool.query("INSERT INTO events(id,name) VALUES($1,'Old Cup')", [event]);
  await pool.query(
    "INSERT INTO tournaments(event_id,creator_id,request_key,format,overs) VALUES($1,$2,$1,'league',5)",
    [event, id("Lee")],
  );
  const enter = (name: string, email: string | null, user?: string) =>
    pool.query(
      "INSERT INTO tournament_entries(event_id,request_key,kind,name,email,players,user_id) VALUES($1,gen_random_uuid(),'player',$2,$3,'[]',$4)",
      [event, name, email, user ?? null],
    );
  try {
    await enter(" mira", "mira@example.invalid");
    await enter("Dev", "twice@example.invalid");
    await enter("Someone", "l@example.invalid");
    await enter("Linked", "typed@example.invalid", id("Lee"));
    await enter("Added", null);
    await enter("Stranger", "s@example.invalid");
    await pool.query("DELETE FROM schema_migrations WHERE version=13");
    for (let i = 0; i < 2; i++) await migrate();
    const { rows } = await pool.query(
      "SELECT trim(e.name) AS entry,u.name FROM tournament_entries e LEFT JOIN users u ON u.id=e.account_id WHERE event_id=$1 AND u.id IS NOT NULL ORDER BY 1",
      [event],
    );
    expect(rows).toEqual([
      { entry: "Linked", name: "Lee" },
      { entry: "mira", name: "Mira" },
    ]);
  } finally {
    await pool.query("DELETE FROM tournament_entries WHERE event_id=$1", [
      event,
    ]);
    await pool.query("DELETE FROM tournaments WHERE event_id=$1", [event]);
    await pool.query("DELETE FROM events WHERE id=$1", [event]);
    await pool.query("DELETE FROM users");
  }
});

test("the hosted server is secure behind HTTPS and finishes its work after answering", async () => {
  const site = "https://cricket.example.invalid";
  const outside = {
    Host: "cricket.example.invalid",
    "X-Forwarded-Proto": "https",
  };
  const visit = await request(app).get("/v1/session").set(outside).expect(200);
  expect(visit.body.demo).toBe(false);
  const [cookie] = visit.get("Set-Cookie")!;
  expect(cookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);

  const { rows } = await pool.query(
    "INSERT INTO users(subject,email,name) VALUES('google:1','a@example.invalid','Asha') RETURNING id",
  );
  const id: string = rows[0].id,
    sid = randomUUID();
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(sid).digest("hex"), id],
  );
  const headers = {
    ...outside,
    Origin: site,
    Cookie: cookie.split(";")[0] + "; cric_session=" + sid,
    "X-CSRF-Token": visit.body.csrf,
  };
  // No demo account, even if the setting was copied by mistake.
  await request(app)
    .post("/v1/auth/demo")
    .set(headers)
    .send({ identity: "admin" })
    .expect(404);
  const save = (origin: string) =>
    request(app)
      .put("/v1/profile")
      .set({ ...headers, Origin: origin })
      .send({ name: "Asha", visible: true, photoPublic: true });
  await save("https://elsewhere.example.invalid").expect(403);
  await save("http://cricket.example.invalid").expect(403);
  await save(site).expect(200);

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = () =>
    request(app)
      .post("/v1/profile/photo")
      .set(headers)
      .attach("photo", png, "me.png")
      .expect(200);
  await upload();
  await finished();
  const [old] = objects;
  // An email waits. No timer runs here, so only a request can send it.
  await pool.query(
    `WITH n AS (INSERT INTO notifications(user_id,kind,key,title,body,path)
       VALUES($1,'account','test','Hello','','updates') RETURNING id),
     s AS (INSERT INTO notification_settings(user_id,email) VALUES($1,true)
       ON CONFLICT(user_id) DO UPDATE SET email=true)
     INSERT INTO email_outbox(notification_id,title,body) SELECT id,'Hello','' FROM n`,
    [id],
  );
  await upload();
  await finished();
  expect(objects.size).toBe(1);
  expect(objects.has(old)).toBe(false);
  const mail = await pool.query("SELECT attempts,status FROM email_outbox");
  // This mail server does not exist, so it is kept for another try.
  expect(mail.rows).toEqual([{ attempts: 1, status: "pending" }]);
});
