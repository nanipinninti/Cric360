import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import {
  bucketStore,
  moveImages,
  sweep,
  type Store,
} from "../../apps/api/src/images.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test"
)
  throw new Error("Use tooling/test.sh with a disposable database");
// Moving images touches every one, so this file has a database of its own.
const shared = new Pool({ connectionString: process.env.DATABASE_URL });
const address = new URL(process.env.DATABASE_URL);
const own = address.pathname.slice(1) + "_images";
address.pathname = "/" + own;
const pool = new Pool({ connectionString: address.href });
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
// Answers like S3 on this computer, so the real client is used from end to end.
const objects = new Map<string, Buffer>();
let broken = false;
const bucket = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const key = req.url!.split("?")[0];
    if (broken) return res.writeHead(500).end();
    if (!/^AWS4-HMAC-SHA256 /.test(req.headers.authorization ?? ""))
      return res.writeHead(403).end();
    if (req.method === "PUT") {
      objects.set(key, Buffer.concat(chunks));
      return res.writeHead(200).end();
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      return res.writeHead(204).end();
    }
    const found = objects.get(key);
    return found ? res.writeHead(200).end(found) : res.writeHead(404).end();
  });
});
const names = [
  "CRIC_S3_BUCKET",
  "CRIC_S3_ENDPOINT",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
];
let store: Store, app: ReturnType<typeof createApp>;
beforeAll(async () => {
  await shared.query("CREATE DATABASE " + own);
  await pool.query(await readFile("packages/db/up.sql", "utf8"));
  expect(bucketStore()).toBeNull();
  await new Promise<void>((done) => bucket.listen(0, "127.0.0.1", done));
  const { port } = bucket.address() as AddressInfo;
  process.env.CRIC_S3_BUCKET = "pictures";
  process.env.CRIC_S3_ENDPOINT = "http://127.0.0.1:" + port;
  process.env.AWS_ACCESS_KEY_ID = "test";
  process.env.AWS_SECRET_ACCESS_KEY = "test";
  store = bucketStore()!;
  names.forEach((name) => delete process.env[name]);
  // The client reads its keys once, on first use.
  process.env.AWS_ACCESS_KEY_ID = "test";
  process.env.AWS_SECRET_ACCESS_KEY = "test";
  app = createApp(pool, store);
});
afterAll(async () => {
  names.forEach((name) => delete process.env[name]);
  bucket.close();
  await pool.end();
  await shared.query("DROP DATABASE " + own);
  await shared.end();
});

async function person(on = app) {
  const { rows } = await pool.query(
    "INSERT INTO users(subject,email,name) VALUES($1,$2,'Asha') RETURNING id",
    ["fixture:" + randomUUID(), "asha@example.invalid"],
  );
  const id: string = rows[0].id,
    sid = randomUUID();
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(sid).digest("hex"), id],
  );
  const client = request.agent(on);
  client.jar.setCookie("cric_session=" + sid + "; Path=/v1", "127.0.0.1");
  const headers = {
    "X-CSRF-Token": (await client.get("/v1/session").expect(200)).body.csrf,
  };
  const share = (photoPublic: boolean) =>
    client
      .put("/v1/profile")
      .set(headers)
      .send({ name: "Asha", visible: true, photoPublic })
      .expect(200);
  await share(true);
  const upload = () =>
    client
      .post("/v1/profile/photo")
      .set(headers)
      .attach("photo", png, "me.png");
  const kept = async () =>
    (
      await pool.query(
        "SELECT photo_id AS id,photo IS NOT NULL AS here FROM profiles WHERE user_id=$1",
        [id],
      )
    ).rows[0];
  return { id, client, headers, share, upload, kept };
}
const key = (id: string) => `/pictures/images/${id}.webp`;

test("images go to the bucket, and permission is still checked on every view", async () => {
  const p = await person();
  const url = (await p.upload().expect(200)).body.photoUrl;
  const { id, here } = await p.kept();
  expect(url).toBe("/v1/photos/" + id);
  expect(here).toBe(false);
  expect(objects.has(key(id))).toBe(true);
  const shown = await request(app)
    .get(url)
    .expect(200)
    .expect("Content-Type", /image\/webp/)
    .expect("Cache-Control", /no-store/);
  expect(Buffer.compare(shown.body, objects.get(key(id))!)).toBe(0);
  await p.share(false);
  await request(app).get(url).expect(404);
  await p.client.get(url).expect(200);

  // A replacement and a removal both delete the old file.
  await p.upload().expect(200);
  const next = (await p.kept()).id;
  await sweep(pool, store);
  expect([objects.has(key(id)), objects.has(key(next))]).toEqual([false, true]);
  await p.client.delete("/v1/profile/photo").set(p.headers).expect(200);
  // The bucket being away only delays it.
  broken = true;
  await expect(sweep(pool, store)).rejects.toThrow();
  broken = false;
  await sweep(pool, store);
  expect(objects.has(key(next))).toBe(false);
});

test("a bucket that fails changes nothing and never shows a broken page", async () => {
  const p = await person();
  await p.upload().expect(200);
  const before = await p.kept();
  broken = true;
  const refused = await p.upload().expect(503);
  expect(refused.body.error).toMatch(/cannot be saved right now/);
  expect(await p.kept()).toEqual(before);
  await p.client.get("/v1/photos/" + before.id).expect(503);
  broken = false;
  await p.client.get("/v1/photos/" + before.id).expect(200);
  // Refused after the file had already been sent, so the file goes again.
  const stranger = await person();
  await pool.query("DELETE FROM profiles WHERE user_id=$1", [stranger.id]);
  const count = objects.size;
  await stranger.upload().expect(404);
  await expect.poll(() => objects.size).toBe(count);
});

test("images saved before the bucket was set up are moved once and stay visible", async () => {
  const p = await person(createApp(pool, null));
  const url = (await p.upload().expect(200)).body.photoUrl;
  const { id, here } = await p.kept();
  expect(here).toBe(true);
  // Both kinds work side by side until they are moved.
  const original = (await request(app).get(url).expect(200)).body;
  broken = true;
  await expect(moveImages(pool, store)).rejects.toThrow();
  expect((await p.kept()).here).toBe(true);
  broken = false;
  expect(await moveImages(pool, store)).toBe(1);
  expect(await p.kept()).toEqual({ id, here: false });
  const moved = (await request(app).get(url).expect(200)).body;
  expect(Buffer.compare(moved, original)).toBe(0);
  // Without its settings the server says so instead of losing the photo.
  await request(createApp(pool, null)).get(url).expect(503);
});
