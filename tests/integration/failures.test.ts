import { createHash, randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { memoryBus, redisBus, type Bus } from "../../apps/api/src/live.js";
import { deliver, type Message } from "../../apps/api/src/mail.js";
import { activity, history } from "../../packages/contracts/src/desk.js";
import type { components } from "../../packages/contracts/src/index.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());
const mail = ["CRIC_SMTP_URL", "CRIC_MAIL_FROM", "CRIC_PUBLIC_URL"];
afterEach(() => {
  vi.restoreAllMocks();
  mail.forEach((k) => delete process.env[k]);
});
function configure() {
  process.env.CRIC_SMTP_URL = "smtp://127.0.0.1:1";
  process.env.CRIC_MAIL_FROM = "updates@cric.invalid";
  process.env.CRIC_PUBLIC_URL = "https://cric.invalid";
}
type Admin = components["schemas"]["Admin"];

async function account(name: string, admin = false) {
  const id = randomUUID(),
    sid = randomUUID(),
    email = id + "@example.invalid";
  await pool.query(
    "INSERT INTO users(id,subject,name,email,admin,organizer) VALUES($1,$2,$3,$4,$5,$5)",
    [id, "test:" + id, name, email, admin],
  );
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(sid).digest("hex"), id],
  );
  const client = request.agent(app);
  client.jar.setCookie("cric_session=" + sid + "; Path=/v1", "127.0.0.1");
  const { csrf } = (await client.get("/v1/session").expect(200)).body;
  const send = (
    method: "post" | "put" | "patch" | "delete",
    url: string,
    data: object = {},
  ) =>
    client[method]("/v1" + url)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", randomUUID())
      .send(data);
  const get = (url: string) => client.get("/v1" + url);
  const office = async () => (await get("/admin").expect(200)).body as Admin;
  return { id, name, email, send, get, office };
}

const health = async (from: Pool, bus: Bus | null = null) => {
  const began = Date.now();
  const { status, body, text } = await request(
    createApp(from, null, undefined, bus),
  ).get("/v1/health");
  return { status, body, text, took: Date.now() - began };
};

test("health tells anyone what works, and nothing else", async () => {
  expect(await health(pool)).toMatchObject({
    status: 200,
    body: { ok: true, database: true, live: "none" },
  });
  expect((await health(pool, memoryBus())).body.live).toBe("local");
  // A lost live line is reported, but pages still work without it.
  const lost = redisBus("redis://secret-host.invalid:1");
  const without = await health(pool, lost);
  lost.close();
  expect(without).toMatchObject({
    status: 200,
    body: { ok: true, database: true, live: "down" },
  });
  expect(without.text).not.toMatch(/secret|redis|error/i);
});

test("health answers 503 soon when the database refuses or stays silent", async () => {
  const refused = new Pool({
    connectionString: "postgres://hidden:hidden@127.0.0.1:1/hidden",
  });
  const no = await health(refused);
  expect(no).toMatchObject({
    status: 503,
    text: '{"ok":false,"database":false,"live":"none"}',
  });
  await refused.end();

  // It accepts the connection and never says a word.
  const sockets = new Set<Socket>();
  const silent = createServer((s) => {
    sockets.add(s);
    s.on("error", () => {});
  });
  await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
  const { port } = silent.address() as { port: number };
  const quiet = new Pool({
    connectionString: `postgres://a:b@127.0.0.1:${port}/c`,
  });
  quiet.on("error", () => {});
  const bare = createApp(quiet);
  const began = Date.now();
  const answers = await Promise.all(
    Array.from({ length: 30 }, () => request(bare).get("/v1/health")),
  );
  expect(new Set(answers.map((a) => a.status))).toEqual(new Set([503]));
  expect(Date.now() - began).toBeLessThan(3500);
  // Thirty people asking are one question, so nobody can fill the pool.
  expect(quiet.totalCount).toBe(1);
  sockets.forEach((s) => s.destroy());
  silent.close();
});

// One waiting email to a new person who wants them.
async function stuck(title = "Reds v Blues is scheduled") {
  const reader = await account("Reader");
  await pool.query(
    "INSERT INTO notification_settings(user_id,email) VALUES($1,true)",
    [reader.id],
  );
  const note = (
    await pool.query<{ id: string }>(
      `INSERT INTO notifications(user_id,key,kind,title,body,path)
       VALUES($1,'test','match',$2,'Body','matches') RETURNING id`,
      [reader.id, title],
    )
  ).rows[0].id;
  const add = async (status: string, error: string | null, text = title) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO email_outbox(notification_id,title,body,status,attempts,error)
         VALUES($1,$2,'Body',$3,5,$4) RETURNING id`,
        [note, text, status, error],
      )
    ).rows[0].id;
  return { reader, note, add };
}

test("an administrator sees emails that did not leave, without the address", async () => {
  configure();
  const admin = await account("Admin", true);
  const { reader, add, note } = await stuck();
  const failed = await add("failed", "EENVELOPE");
  const sent = await add("sent", null, "Older text");
  const fresh = (
    await pool.query<{ id: string }>(
      "INSERT INTO email_outbox(notification_id,title,body) VALUES($1,'New','Body') RETURNING id",
      [note],
    )
  ).rows[0].id;
  const late = (
    await pool.query<{ id: string }>(
      `INSERT INTO email_outbox(notification_id,title,body,next_at)
       VALUES($1,'Late','Body',now()-interval '11 minutes') RETURNING id`,
      [note],
    )
  ).rows[0].id;
  const { emails, live } = await admin.office();
  expect(live).toBe("none");
  expect(emails.ready).toBe(true);
  const item = (id: string) => emails.items.find((e) => e.id === id);
  expect(item(failed)).toEqual({
    id: failed,
    kind: "match",
    address: reader.email[0] + "•••@example.invalid",
    failed: true,
    attempts: 5,
    reason: "EENVELOPE",
    createdAt: expect.any(String),
    again: true,
  });
  expect(item(late)).toMatchObject({ failed: false, again: false });
  // Sent, or on its way for a moment only.
  expect(item(sent)).toBeUndefined();
  expect(item(fresh)).toBeUndefined();
  expect(JSON.stringify(emails)).not.toContain(reader.email);
  await reader.get("/admin").expect(403);
  await pool.query("DELETE FROM email_outbox WHERE notification_id=$1", [note]);
});

test("send again sends one email, however often it is pressed", async () => {
  configure();
  const admin = await account("Admin", true);
  const { reader, add, note } = await stuck("Old title");
  const id = await add("failed", "ETIMEDOUT");
  const twin = await add("failed", "ETIMEDOUT");
  await pool.query("UPDATE notifications SET title='New title' WHERE id=$1", [
    note,
  ]);
  const again = (which: string) => admin.send("post", "/admin/emails/" + which);
  await reader.send("post", "/admin/emails/" + id).expect(403);
  await again(randomUUID()).expect(404);
  expect(
    (await Promise.all([again(id), again(id), again(id)])).map((r) => r.status),
  ).toEqual([200, 200, 200]);
  // The other failed copy of the same message has nothing to add.
  await again(twin).expect(409);
  const got: Message[] = [];
  const send = async (m: Message) => got.push(m);
  await Promise.all([deliver(pool, send), deliver(pool, send)]);
  await again(id).expect(200);
  await deliver(pool, send);
  const mine = got.filter((m) => m.to === reader.email);
  // It says what is true now, under the identity it always had.
  expect(mine).toMatchObject([{ id, subject: "New title" }]);
  const log = (await admin.office()).audit.filter((a) => a.target === id);
  expect(log).toHaveLength(1);
  expect(JSON.stringify(log)).not.toContain("example.invalid");
  await pool.query("DELETE FROM email_outbox WHERE notification_id=$1", [note]);
});

test("an email nobody wants any more is not sent again", async () => {
  configure();
  const admin = await account("Admin", true);
  const { reader, add, note } = await stuck();
  const id = await add("failed", "EAUTH");
  const press = () => admin.send("post", "/admin/emails/" + id);
  const offered = async () =>
    (await admin.office()).emails.items.find((e) => e.id === id)?.again;
  await pool.query("UPDATE notifications SET read_at=now() WHERE id=$1", [
    note,
  ]);
  expect(await offered()).toBe(false);
  await press().expect(409);
  await pool.query("UPDATE notifications SET read_at=NULL WHERE id=$1", [note]);
  await pool.query(
    "UPDATE notification_settings SET email=false WHERE user_id=$1",
    [reader.id],
  );
  await press().expect(409);
  await pool.query(
    "UPDATE notification_settings SET email=true WHERE user_id=$1",
    [reader.id],
  );
  expect(await offered()).toBe(true);
  // Without mail settings it would only wait.
  mail.forEach((k) => delete process.env[k]);
  expect(await offered()).toBe(false);
  await press().expect(409);
  const { rows } = await pool.query(
    "SELECT status FROM email_outbox WHERE id=$1",
    [id],
  );
  expect(rows).toEqual([{ status: "failed" }]);
  await pool.query("DELETE FROM email_outbox WHERE notification_id=$1", [note]);
});

test("the activity log says what changed, from what to what", async () => {
  const admin = await account("Admin", true);
  const made = async (url: string, data: object) =>
    (await admin.send("post", url, data).expect(200)).body.id as string;
  const cup = await made("/tournaments", {
    name: "Spring Cup",
    format: "league",
    overs: 5,
  });
  const base = "/tournaments/" + cup;
  const team = (name: string, players: string[]) =>
    made(base + "/entries", { kind: "team", name, players });
  const reds = await team("Reds", ["Ari", "Bex", "Cole"]),
    blues = await team("Blues", ["Finn", "Gio"]),
    greens = await team("Greens", ["Hal", "Ivy"]);
  const match = await made(base + "/fixtures", {
    home: reds,
    away: blues,
    stage: "League",
    knockout: false,
    startsAt: "2035-01-02T09:00:00.000Z",
  });
  // The newest record about something, in the words both pages show.
  const last = async (target: string) => {
    const data = await admin.office();
    const entry = data.audit.find((a) => a.target === target)!;
    return [entry.action, history(entry, data, (d) => d)] as const;
  };
  const post = (url: string, data: object) =>
    admin.send("post", url, data).expect(200);

  await post(base, { name: "Summer Cup", overs: 6 });
  expect(await last(cup)).toEqual([
    "Tournament edited",
    {
      about: "Summer Cup",
      changes: ["Name: from Spring Cup to Summer Cup", "Overs: from 5 to 6"],
    },
  ]);
  await post(`${base}/entries/${reds}/name`, { name: "Royals" });
  expect((await last(reds))[1].changes).toEqual(["Name: from Reds to Royals"]);
  await post(`${base}/entries/${reds}/players`, {
    players: ["Ari", "Bex", "Dev"],
  });
  expect((await last(reds))[1]).toEqual({
    about: "Royals · Summer Cup",
    changes: ["Players: added Dev; removed Cole"],
  });
  await post(`${base}/entries/${reds}/players`, {
    players: ["Bex", "Ari", "Dev"],
  });
  expect((await last(reds))[1].changes).toEqual([
    "Players: from Ari, Bex, Dev to Bex, Ari, Dev",
  ]);
  await post(`${base}/entries/${reds}/leaders`, {
    captain: "Ari",
    viceCaptain: null,
    keeper: null,
  });
  expect((await last(reds))[1].changes).toEqual(["Captain: from none to Ari"]);

  await post(`/quick/${match}/toss`, { winner: 0, chose: "bat" });
  await post(`/quick/${match}/toss`, { winner: 1, chose: "bowl" });
  expect(await last(match)).toEqual([
    "Toss changed",
    {
      about: "Reds v Blues",
      changes: ["Toss: from Reds chose to bat to Blues chose to bowl"],
    },
  ]);
  await post(`${base}/fixtures/${match}/overs`, { overs: 7 });
  expect((await last(match))[1].changes).toEqual(["Overs: from 5 to 7"]);
  await post(`${base}/fixtures/${match}/lineups`, {});
  expect(await last(match)).toEqual([
    "Match lineups changed",
    {
      about: "Reds v Blues · Summer Cup",
      changes: ["First lineup: added Dev; removed Cole"],
    },
  ]);
  await post(`${base}/fixtures/${match}`, {
    away: greens,
    stage: "Semi-final",
    startsAt: "2035-01-03T09:00:00.000Z",
  });
  expect((await last(match))[1].changes).toEqual([
    "Teams: from Reds v Blues to Royals v Greens",
    "Start: from 2035-01-02T09:00:00.000Z to 2035-01-03T09:00:00.000Z",
    "Stage: from League to Semi-final",
    "Toss: from Blues chose to bowl to none",
    "Second lineup: from Finn, Gio to Hal, Ivy",
  ]);
  await post(`${base}/fixtures/${match}`, { final: true });
  expect((await last(match))[1].changes).toEqual([
    "Knockout match: from no to yes",
    "The final: from no to yes",
  ]);
  await post(`/quick/${match}/no-result`, { changes: 0, reason: "Rain" });
  expect(await last(match)).toEqual([
    "Match ended without a result",
    {
      about: "Royals v Greens",
      changes: ["Ended without a result: from none to Rain"],
    },
  ]);

  const solo = (name: string) =>
    made(base + "/entries", { kind: "player", name, players: [] });
  const jo = await solo("Jo"),
    lee = await solo("Lee");
  await post(`${base}/entries/${jo}/role`, { role: "Bowler" });
  expect((await last(jo))[1]).toEqual({
    about: "Jo · Summer Cup",
    changes: ["Playing role: from none to Bowler"],
  });
  const stars = await made(base + "/categories", { name: "Stars" }),
    others = await made(base + "/categories", { name: "Others" });
  await post(`${base}/categories/${stars}/players`, {
    add: [jo, lee],
    remove: [],
  });
  expect((await last(stars))[1]).toEqual({
    about: "Stars · Summer Cup",
    changes: ["Players: from nobody to Jo, Lee"],
  });
  await post(`${base}/categories/order`, { order: [stars, others] });
  const [ordered, sets] = await last(cup);
  expect(activity(ordered)).toBe("Auction sets ordered");
  expect(sets.changes).toEqual(["Order: from Others, Stars to Stars, Others"]);

  const guest = await made(`/events/${cup}/guests`, { name: "Kit" });
  await admin
    .send("patch", `/events/${cup}/guests/${guest}`, { name: "Kim" })
    .expect(200);
  expect((await last(guest))[1].changes).toEqual(["Name: from Kit to Kim"]);

  const member = await account("Asha");
  const access = (data: object) =>
    admin.send("put", "/admin/users/" + member.id, data).expect(200);
  await access({ eventId: cup, role: "captain", grant: true });
  expect(await last(member.id)).toEqual([
    "Role granted",
    {
      about: "Asha · Summer Cup",
      changes: ["Role: from none to captain"],
    },
  ]);
  await access({ eventId: cup, role: "captain", grant: false });
  expect((await last(member.id))[1].changes).toEqual([
    "Role: from captain to none",
  ]);
  const { code } = (await post(`/quick/${match}/code`, {})).body;
  await member.send("post", `/quick/${match}/join`, { code }).expect(200);
  await admin.send("delete", `/quick/${match}/code`).expect(200);
  expect((await last(match))[1].changes).toEqual([
    "Scorers: from Asha to nobody",
  ]);
  await access({ active: false });
  expect((await last(member.id))[1].changes).toEqual([
    "Account is active: from yes to no",
  ]);

  // Names yes, but no address and no code.
  const { rows } = await pool.query(
    "SELECT details::text FROM audit WHERE actor_id=ANY($1::uuid[])",
    [[admin.id, member.id]],
  );
  const all = JSON.stringify(rows);
  expect(all).not.toMatch(/@|digest/);
  expect(all).not.toContain(code);
});

test("a corrected bid, a changed squad and access are logged with names", async () => {
  const admin = await account("Admin", true);
  const made = async (url: string, data: object) =>
    (await admin.send("post", url, data).expect(200)).body.id as string;
  const cup = await made("/tournaments", {
    name: "Bid Cup",
    format: "league",
    overs: 5,
  });
  const entry = (kind: string, name: string) =>
    made(`/tournaments/${cup}/entries`, { kind, name, players: [] });
  const reds = await entry("team", "Reds"),
    blues = await entry("team", "Blues"),
    arun = await entry("player", "Arun");
  const room = async () => (await admin.get("/auctions/" + cup)).body;
  const act = async (action: object) => {
    const { version } = await room();
    return (
      await admin
        .send("post", "/auctions/" + cup, { ...action, version })
        .expect(200)
    ).body;
  };
  const last = async () => {
    const data = await admin.office();
    const a = data.audit.find((x) => x.target === cup)!;
    return { ...history(a, data, String), action: a.action };
  };
  await admin
    .send("post", "/auctions/" + cup, {
      action: "setup",
      mode: "hybrid",
      budget: 1000,
      base: 100,
      bands: [{ from: 0, step: 10 }],
      categories: [],
      retention: false,
    })
    .expect(200);
  const owner = await account("Asha");
  const access = async (action: string) =>
    (
      await admin
        .send("post", "/auctions/" + cup, {
          action,
          teamId: reds,
          expectedVersion: (await room()).version,
        })
        .expect(200)
    ).body;
  const { code } = await access("invite");
  expect(await last()).toMatchObject({
    about: "Reds · Bid Cup",
    changes: ["Access: from none to unused invitation"],
  });
  await owner
    .send("post", "/auctions/" + cup, { action: "claim", code })
    .expect(200);
  expect((await last()).changes).toEqual([
    "Access: from unused invitation to Asha",
  ]);
  await access("revoke");
  expect((await last()).changes).toEqual(["Access: from Asha to none"]);

  await act({ action: "present", playerId: arun });
  await act({
    action: "bid",
    playerId: arun,
    teamId: reds,
    amount: 100,
    floor: true,
  });
  await act({ action: "correct", playerId: arun, teamId: blues, amount: 120 });
  expect(await last()).toEqual({
    action: "auction.correct",
    about: "Arun · Bid Cup",
    changes: ["Team: from Reds to Blues", "Points: from 100 to 120"],
  });
  await act({ action: "undo", playerId: arun });
  const undone = await last();
  expect(undone.action).toBe("auction.undo");
  expect(undone.changes[0]).toBe("Team: from Blues to none");
  await act({ action: "close", playerId: arun });
  await act({ action: "assign", playerId: arun, teamId: reds, amount: 50 });
  expect((await last()).changes).toEqual([
    "Team: from none to Reds",
    "Points: from none to 50",
  ]);
  await admin
    .send("post", `/tournaments/${cup}/entries/${reds}/leaders`, {
      captain: arun,
      viceCaptain: null,
      keeper: null,
    })
    .expect(200);
  const data = await admin.office();
  expect(
    history(
      data.audit.find((a) => a.target === reds)!,
      data,
      String,
    ).changes,
  ).toEqual(["Captain: from none to Arun"]);
  const { rows } = await pool.query(
    "SELECT details::text FROM audit WHERE target_id=$1",
    [cup],
  );
  expect(JSON.stringify(rows)).not.toContain(code);
});

test("records from before this change are still readable", () => {
  const people = {
    users: [],
    events: [],
  };
  const old = (details: Record<string, unknown>) =>
    history(
      {
        action: "Match edited",
        createdAt: "",
        actor: randomUUID(),
        target: null,
        details,
      },
      people,
      String,
    );
  expect(old({})).toEqual({ about: "", changes: [] });
  expect(old({ teams: true, overs: 5 })).toEqual({ about: "", changes: [] });
  // The first captains were kept by number after an auction.
  expect(
    old({
      before: { captain: null, keeper: null },
      after: { captain: randomUUID(), keeper: null },
    }).changes,
  ).toEqual(["Captain: from none to a player"]);
});
