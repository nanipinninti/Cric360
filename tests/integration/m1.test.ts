// Run only through the disposable, seeded integration database harness.
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";

if (
  !process.env.DATABASE_URL ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
) {
  throw new Error("Expected a seeded demo database in test mode");
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());

const eventId = "00000000-0000-4000-8000-000000000005";
const second = "00000000-0000-4000-8000-000000000006";
const guests = (event: string) => "/v1/events/" + event + "/guests";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
async function login(identity: string) {
  const client = request.agent(app);
  const start = await client.get("/v1/session").expect(200);
  await client
    .post("/v1/auth/demo")
    .set("X-CSRF-Token", start.body.csrf)
    .send({ identity })
    .expect(200);
  const { body } = await client.get("/v1/session").expect(200);
  expect(body.user.id).toBeTruthy();
  return { client, id: body.user.id, headers: { "X-CSRF-Token": body.csrf } };
}

test("anonymous, forged and logged-out sessions cannot change protected resources", async () => {
  const anon = request.agent(app);
  const { body } = await anon.get("/v1/session").expect(200);
  expect(body.user).toBeNull();
  await anon.get("/v1/admin").expect(401);
  await anon.post("/v1/auth/demo").send({ identity: "admin" }).expect(403);
  const failed = await anon
    .post("/v1/auth/google")
    .set("X-CSRF-Token", body.csrf)
    .send({ credential: "invalid" });
  expect([401, 503]).toContain(failed.status);
  expect((await anon.get("/v1/session")).body.user).toBeNull();
  const { client, headers, id } = await login("player");
  await client.get("/v1/admin").expect(403);
  await client
    .put("/v1/admin/users/" + id)
    .set(headers)
    .send({ eventId, role: "owner", grant: true })
    .expect(403);
  await client.post("/v1/logout").set(headers).send({}).expect(200);
  await client.get("/v1/me").expect(401);
  expect(
    (await pool.query("SELECT 1 FROM sessions WHERE user_id=$1", [id]))
      .rowCount,
  ).toBe(0);
});

test("public profile never leaks birth date or private media, replacement revokes previous URL", async () => {
  const { client, headers, id } = await login("player");
  const profile = {
    name: "Player One",
    visible: false,
    photoPublic: false,
    dob: "2000-03-02",
  };
  const path = "/v1/players/" + id;
  const save = (data: object) =>
    client
      .put("/v1/profile")
      .set(headers)
      .send({ ...profile, ...data });
  const upload = (bytes: Buffer) =>
    client
      .post("/v1/profile/photo")
      .set(headers)
      .attach("photo", bytes, "pixel.png");
  const me = async () => (await client.get("/v1/me").expect(200)).body.profile;
  await save({}).expect(200);
  await request(app).get(path).expect(404);
  await save({ dob: "2000-02-31" }).expect(400);
  expect((await me()).dob).toBe(profile.dob);
  expect([400, 415, 422]).toContain(
    (await upload(Buffer.from("not an image"))).status,
  );
  await upload(png).expect(200);
  const url = (await me()).photoUrl;
  await client
    .get(url)
    .expect(200)
    .expect("Content-Type", /image\/webp/);
  await save({ visible: true }).expect(200);
  const view = (await request(app).get(path).expect(200)).body;
  expect(view).toMatchObject({ name: profile.name, photoUrl: null });
  expect(view).not.toHaveProperty("dob");
  expect(view).not.toHaveProperty("email");
  await request(app).get(url).expect(404);
  await save({ visible: true, photoPublic: true }).expect(200);
  await request(app).get(url).expect(200);
  // A replacement follows the choice already made. The old address stops.
  await upload(png).expect(200);
  await request(app).get(url).expect(404);
  const replacement = await me();
  expect(replacement.photoUrl).not.toBe(url);
  await request(app).get(replacement.photoUrl).expect(200);
  await save({ visible: true, photoPublic: false }).expect(200);
  await request(app).get(replacement.photoUrl).expect(404);
  await upload(png).expect(200);
  const hidden = await me();
  expect(hidden.photoPublic).toBe(false);
  await request(app).get(hidden.photoUrl).expect(404);
  // Hiding the page hides the photo, and showing it again restores the choice.
  await save({ visible: false, photoPublic: true }).expect(200);
  await request(app).get(hidden.photoUrl).expect(404);
  await save({ visible: true, photoPublic: true }).expect(200);
  await request(app).get(hidden.photoUrl).expect(200);
  await client.delete("/v1/profile/photo").set(headers).expect(200);
  await client.get(hidden.photoUrl).expect(404);
  expect((await me()).photoUrl).toBeNull();
});

test("guest creation retries, scoped photo consent and wrong-event writes", async () => {
  const { client, headers } = await login("other");
  await client.get(guests(eventId)).expect(403);
  const key = randomUUID();
  const submit = (name: string) =>
    client
      .post(guests(second))
      .set(headers)
      .set("Idempotency-Key", key)
      .send({ name });
  const name = "New guest";
  await Promise.all([submit(name).expect(200), submit(name).expect(200)]);
  await submit("Different guest").expect(409);
  const list = async () =>
    (await client.get(guests(second)).expect(200)).body.filter(
      (g: { name: string }) => g.name === name,
    );
  const rows = await list();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ photoUrl: null, photoPublic: false });
  const base = guests(second) + "/" + rows[0].id;
  const admin = await login("admin");
  await admin.client
    .patch(guests(eventId) + "/" + rows[0].id)
    .set(admin.headers)
    .send({ name: "Wrong event", photoPublic: true })
    .expect(404);
  await client
    .post(base + "/photo")
    .set(headers)
    .attach("photo", png, "guest.png")
    .expect(200);
  const url = (await list())[0].photoUrl;
  await request(app).get(url).expect(404);
  await client
    .patch(base)
    .set(headers)
    .send({ name, photoPublic: true, photoUrl: url })
    .expect(200);
  await request(app).get(url).expect(200);
  // A name alone leaves the permission as it is, in both directions.
  const rename = (name: string) =>
    client.patch(base).set(headers).send({ name, photoUrl: url }).expect(200);
  await rename("Renamed");
  await request(app).get(url).expect(200);
  await client
    .patch(base)
    .set(headers)
    .send({ name, photoPublic: false })
    .expect(200);
  await request(app).get(url).expect(404);
  await rename(name);
  await request(app).get(url).expect(404);
  await client
    .delete(base + "/photo")
    .set(headers)
    .expect(200);
  expect((await list())[0].photoUrl).toBeNull();
});

test("concurrent approval creates one grant and audit entry, revocation takes effect immediately", async () => {
  const user = await login("organizer");
  const admin = await login("admin");
  const apply = () =>
    user.client
      .post("/v1/applications")
      .set(user.headers)
      .send({ reason: "Local tournament organizers" });
  const replies = await Promise.all([apply(), apply()]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
  const id = replies.find((r) => r.status === 200)!.body.id;
  const path = "/v1/admin/applications/" + id;
  const payload = { status: "approved", note: "Accepted", eventId };
  await user.client.post(path).set(user.headers).send(payload).expect(403);
  const approve = () =>
    admin.client.post(path).set(admin.headers).send(payload);
  await Promise.all([approve().expect(200), approve().expect(200)]);
  await admin.client
    .post(path)
    .set(admin.headers)
    .send({ ...payload, status: "rejected" })
    .expect(409);
  const view = await admin.client.get("/v1/admin").expect(200);
  expect(
    view.body.audit.filter((entry: { target: string }) => entry.target === id),
  ).toHaveLength(1);
  const me = (await user.client.get("/v1/me")).body;
  expect(me.roles).toEqual([{ eventId, role: "organizer" }]);
  expect(me.application.status).toBe("approved");
  await user.client.get(guests(eventId)).expect(200);
  await user.client.get(guests(second)).expect(403);
  const change = (body: object) =>
    admin.client
      .put("/v1/admin/users/" + user.id)
      .set(admin.headers)
      .send(body)
      .expect(200);
  await change({ eventId, role: "organizer", grant: false });
  await user.client.get(guests(eventId)).expect(403);
  await change({ eventId, role: "captain", grant: true });
  await user.client
    .post(guests(eventId))
    .set(user.headers)
    .send({ name: "Unauthorized" })
    .expect(403);
  await change({ active: false });
  await user.client.get("/v1/me").expect(401);
  await change({ active: true });
  await user.client.get("/v1/me").expect(401);
  await login("organizer");
});

test("rejected applicants retain the decision without receiving organizer access", async () => {
  const user = await login("player");
  const admin = await login("admin");
  const { body } = await user.client
    .post("/v1/applications")
    .set(user.headers)
    .send({ reason: "Demo request" })
    .expect(200);
  await admin.client
    .post("/v1/admin/applications/" + body.id)
    .set(admin.headers)
    .send({ status: "rejected", note: "Please provide details" })
    .expect(200);
  const me = (await user.client.get("/v1/me")).body;
  expect(me.application).toMatchObject({
    status: "rejected",
    note: "Please provide details",
  });
  expect(me.roles).toEqual([]);
  await user.client.get(guests(eventId)).expect(403);
});

test("non-demo login creates one account per verified Google subject and rotates sessions", async () => {
  // Only the external Google verifier is simulated. No fixture route is exposed in this mode.
  const { vi } = await import("vitest");
  const { createRequire } = await import("node:module");
  const google = createRequire(
    new URL("../../apps/api/package.json", import.meta.url),
  )("google-auth-library");
  const provider = vi.spyOn(google.OAuth2Client.prototype, "verifyIdToken");
  vi.stubEnv("CRIC_DEMO", "0");
  vi.stubEnv("GOOGLE_CLIENT_ID", "web-client.example.invalid");
  vi.stubEnv("CRIC_ADMIN_SUB", "trusted-fixture");
  try {
    const server = createApp(pool);
    const session = request.agent(server);
    const loginGoogle = async (
      sub: string,
      verified: boolean,
      status = 200,
    ) => {
      const { body } = await session.get("/v1/session").expect(200);
      expect(body.demo).toBe(false);
      const auth = { "X-CSRF-Token": body.csrf };
      await session
        .post("/v1/auth/demo")
        .set(auth)
        .send({ identity: "admin" })
        .expect(404);
      provider.mockResolvedValueOnce({
        getPayload: () => ({
          sub,
          email: "fixture@example.invalid",
          email_verified: verified,
          name: "Test",
        }),
      });
      const response = await session
        .post("/v1/auth/google")
        .set(auth)
        .send({ credential: "fixture" })
        .expect(status);
      expect(provider).toHaveBeenCalledWith({
        audience: "web-client.example.invalid",
        idToken: "fixture",
      });
      return response.body.user;
    };
    await loginGoogle("ordinary-fixture", false, 401);
    const user = await loginGoogle("ordinary-fixture", true);
    expect(user.admin).toBe(false);
    expect((await loginGoogle("ordinary-fixture", true)).id).toBe(user.id);
    const admin = await loginGoogle("trusted-fixture", true);
    expect(admin.id).not.toBe(user.id);
    expect(admin.admin).toBe(true);
    await session.get("/v1/admin").expect(200);
    expect(
      (await pool.query("SELECT 1 FROM sessions WHERE user_id=$1", [user.id]))
        .rowCount,
    ).toBe(0);
  } finally {
    provider.mockRestore();
    vi.unstubAllEnvs();
  }
});
