import { createHash, randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, afterEach, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { deliver, smtp, type Message } from "../../apps/api/src/mail.js";
import type { Feed, Inbox } from "../../packages/contracts/src/engage.js";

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
afterEach(() => mail.forEach((k) => delete process.env[k]));
function configure(port = 1) {
  process.env.CRIC_SMTP_URL = "smtp://127.0.0.1:" + port;
  process.env.CRIC_MAIL_FROM = "updates@cric.invalid";
  process.env.CRIC_PUBLIC_URL = "https://cric.invalid";
}

// Every account is new, so other test files cannot sign it out.
async function account(name = "Asha", { admin = false } = {}) {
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
    method: "post" | "put" | "delete",
    url: string,
    data: object = {},
    key?: string,
  ) => {
    const call = client[method]("/v1" + url).set("X-CSRF-Token", csrf);
    return (key ? call.set("Idempotency-Key", key) : call).send(data);
  };
  const get = (url: string) => client.get("/v1" + url);
  const inbox = async () =>
    (await get("/me/notifications").expect(200)).body as Inbox;
  const follow = (kind: string, target: string, on = true) =>
    send("put", "/me/follows", { kind, id: target, follow: on });
  const profile = (visible: boolean) =>
    send("put", "/profile", {
      name,
      nickname: "",
      location: "",
      batting: "",
      bowling: "",
      playingRole: "",
      jersey: "",
      dob: "",
      visible,
      photoPublic: false,
    }).expect(200);
  const upload = (url: string, file: string, bytes: Buffer) =>
    client
      .post("/v1" + url)
      .set("X-CSRF-Token", csrf)
      .attach("photo", bytes, file);
  return { id, email, send, get, inbox, follow, profile, upload };
}
type Account = Awaited<ReturnType<typeof account>>;

async function tournament(owner: Account) {
  const tag = randomUUID().slice(0, 8);
  const { id } = (
    await owner
      .send(
        "post",
        "/tournaments",
        { name: "Cup " + tag, format: "league", overs: 1 },
        randomUUID(),
      )
      .expect(200)
  ).body;
  const teams: string[] = [];
  for (const name of ["Comets " + tag, "Ravens " + tag]) {
    const entry = (
      await owner
        .send(
          "post",
          `/tournaments/${id}/entries`,
          {
            kind: "team",
            name,
            email: randomUUID() + "@example.invalid",
            players: [name + " A", name + " B", name + " C"],
          },
          randomUUID(),
        )
        .expect(200)
    ).body;
    await owner
      .send("post", `/tournaments/${id}/entries/${entry.id}/review`, {
        status: "approved",
      })
      .expect(200);
    teams.push(entry.id);
  }
  return { id: id as string, teams, tag };
}
let day = 1;
async function fixture(owner: Account, cup: { id: string; teams: string[] }) {
  const { id } = (
    await owner
      .send(
        "post",
        `/tournaments/${cup.id}/fixtures`,
        {
          home: cup.teams[0],
          away: cup.teams[1],
          startsAt: new Date(Date.now() + day++ * 864e5).toISOString(),
          stage: "League",
          knockout: false,
        },
        randomUUID(),
      )
      .expect(200)
  ).body;
  return id as string;
}
type Hit = { runs?: number; wicket?: string; extra?: string };
async function score(owner: Account, id: string, hits: Hit[], at?: number) {
  let revision = (await owner.get("/quick/" + id)).body.changes.length;
  for (const hit of hits)
    await owner
      .send("post", `/quick/${id}/changes`, {
        revision,
        change: {
          id: randomUUID(),
          index: at ?? revision,
          ball: { runs: 0, extra: "none", wicket: "none", bowler: 0, ...hit },
        },
      })
      .expect(200)
      .then(() => revision++);
}
// First team scores 6. The second falls short with 0.
const whole: Hit[] = [{ runs: 6 }, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}];

test("follows are private, repeatable and limited to public targets", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const [asha, ben] = [await account(), await account("Ben")];
  await request(app).get("/v1/me/follows").expect(401);
  await request(app).get("/v1/me/notifications").expect(401);
  await request(app).put("/v1/me/follows").send({}).expect(403);
  await Promise.all(
    [1, 2, 3].map(() => asha.follow("event", cup.id).expect(200)),
  );
  const list = (await asha.follow("team", cup.teams[0]).expect(200)).body;
  expect(list.map((f: { kind: string }) => f.kind).sort()).toEqual([
    "event",
    "team",
  ]);
  expect((await ben.get("/me/follows")).body).toEqual([]);
  // A hidden profile cannot be followed, and hiding it ends its visibility.
  await ben.profile(false);
  await asha.follow("player", ben.id).expect(404);
  await ben.profile(true);
  await asha.follow("player", ben.id).expect(200);
  await ben.profile(false);
  const after = (await asha.get("/me/follows")).body;
  expect(JSON.stringify(after)).not.toContain(ben.id);
  await asha.follow("team", cup.id).expect(404);
  await asha.follow("event", randomUUID()).expect(404);
  await asha.follow("player", asha.id).expect(400);
  // The limit stops new follows, not a repeat of an existing one.
  await pool.query(
    "INSERT INTO follows(user_id,kind,target_id) SELECT $1,'event',gen_random_uuid() FROM generate_series(1,497)",
    [ben.id],
  );
  for (const [kind, target] of [
    ["event", cup.id],
    ["team", cup.teams[0]],
    ["team", cup.teams[1]],
  ])
    await ben.follow(kind, target).expect(200);
  await ben.follow("event", cup.id).expect(200);
  const other = await tournament(owner);
  await ben.follow("event", other.id).expect(409);
  await asha.follow("event", cup.id, false).expect(200);
  await asha.follow("event", cup.id, false).expect(200);
  expect((await asha.get("/me/follows")).body).toHaveLength(1);
});

test("one match gives each follower one message per subject, corrected in place", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const [asha, ben, quiet] = [
    await account(),
    await account("Ben"),
    await account("Cara"),
  ];
  // Two reasons to hear about the same match still give one message.
  await asha.follow("event", cup.id).expect(200);
  await asha.follow("team", cup.teams[0]).expect(200);
  await asha.follow("team", cup.teams[1]).expect(200);
  await owner.follow("event", cup.id).expect(200);
  await quiet.follow("event", cup.id).expect(200);
  await quiet
    .send("put", "/me/updates", {
      matches: false,
      auctions: true,
      email: false,
    })
    .expect(200);
  const id = await fixture(owner, cup);
  expect((await asha.inbox()).items.map((n) => n.title)).toEqual([
    `Comets ${cup.tag} v Ravens ${cup.tag} is scheduled`,
  ]);
  expect((await asha.inbox()).items[0].body).toBe(`Cup ${cup.tag}, League`);
  await score(owner, id, whole);
  let { items, unread } = await asha.inbox();
  expect(items).toHaveLength(3);
  expect(unread).toBe(3);
  const result = items.find((n) => n.title.includes("won"))!;
  expect(result.body).toBe(`Comets ${cup.tag} 6/0, Ravens ${cup.tag} 0/0`);
  expect(result.path).toBe("card/" + id);
  // Nobody hears about their own action, or about what they switched off.
  // Other test files may be asking administrators for access right now.
  expect(
    (await owner.inbox()).items.filter((n) => n.kind !== "account"),
  ).toEqual([]);
  expect((await quiet.inbox()).items).toEqual([]);
  expect((await ben.inbox()).items).toEqual([]);
  await asha
    .send("post", "/me/notifications/read", { ids: items.map((n) => n.id) })
    .expect(200);
  expect((await asha.inbox()).unread).toBe(0);
  // Another account cannot mark or read it.
  await ben
    .send("post", "/me/notifications/read", { ids: [result.id] })
    .expect(200);
  // An unchanged summary stays read. A changed one returns unread, once.
  await score(owner, id, [{ runs: 4 }], 0);
  ({ items, unread } = await asha.inbox());
  expect(items).toHaveLength(3);
  expect(unread).toBe(1);
  expect(items[0]).toMatchObject({ id: result.id, read: false });
  expect(items[0].body).toContain("4/0");
});

test("a correction that reopens a match withdraws its result", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const asha = await account();
  await asha.follow("team", cup.teams[1]).expect(200);
  const id = await fixture(owner, cup);
  await score(owner, id, whole);
  // Turning the last ball into a wide leaves one legal ball to play.
  await score(owner, id, [{ extra: "wide" }], 11);
  let top = (await asha.inbox()).items[0];
  expect(top.title).toContain("result withdrawn");
  await score(owner, id, [{}], 12);
  const { items } = await asha.inbox();
  expect(items).toHaveLength(3);
  top = items[0];
  expect(top.title).toContain("won");
});

test("a withdrawn result reaches its audience and never stays stale elsewhere", async () => {
  const owner = await account("Owner", { admin: true }),
    second = await account("Second", { admin: true });
  const cup = await tournament(owner);
  const [asha, muted, gone, late] = [
    await account(),
    await account("Ben"),
    await account("Cara"),
    await account("Dev"),
  ];
  for (const a of [asha, muted, gone, second])
    await a.follow("event", cup.id).expect(200);
  const id = await fixture(owner, cup);
  await score(owner, id, whole);
  await muted
    .send("put", "/me/updates", {
      matches: false,
      auctions: true,
      email: false,
    })
    .expect(200);
  await gone.follow("event", cup.id, false).expect(200);
  await late.follow("event", cup.id).expect(200);
  for (const a of [muted, gone, second])
    await a
      .send("post", "/me/notifications/read", {
        ids: (await a.inbox()).items.map((n) => n.id),
      })
      .expect(200);
  // Another scorer corrects the match, then it finishes again.
  await score(second, id, [{ extra: "wide" }], 11);
  const about = async (a: Account) => {
    const { items } = await a.inbox();
    return items
      .filter((n) => /won|withdrawn/.test(n.title))
      .map((n) => [n.title.includes("withdrawn"), n.read]);
  };
  expect(await about(asha)).toEqual([[true, false]]);
  for (const a of [muted, gone, second])
    expect(await about(a)).toEqual([[true, true]]);
  expect(await about(late)).toEqual([]);
  await score(second, id, [{}], 12);
  expect(await about(asha)).toEqual([[false, false]]);
  for (const a of [muted, gone, second])
    expect(await about(a)).toEqual([[false, true]]);
  expect(await about(late)).toEqual([[false, false]]);
});

test("everything up to the newest shown update can be marked read", async () => {
  const asha = await account();
  await pool.query(
    `INSERT INTO notifications(user_id,key,kind,title,body,path,created_at)
     SELECT $1,'n'||n,'match','T','B','home',now()-make_interval(mins => n) FROM generate_series(1,60) n`,
    [asha.id],
  );
  const { items, unread } = await asha.inbox();
  expect([items.length, unread]).toEqual([50, 60]);
  await pool.query(
    "INSERT INTO notifications(user_id,key,kind,title,body,path) VALUES($1,'new','match','New','B','home')",
    [asha.id],
  );
  const after = (
    await asha
      .send("post", "/me/notifications/read", { through: items[0].createdAt })
      .expect(200)
  ).body as Inbox;
  expect(after.unread).toBe(1);
  expect(after.items[0]).toMatchObject({ title: "New", read: false });
});

test("a rejected or repeated delivery sends nothing new", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const asha = await account();
  await asha.follow("event", cup.id).expect(200);
  const id = await fixture(owner, cup);
  const command = {
    revision: 0,
    change: {
      id: randomUUID(),
      index: 0,
      ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
    },
  };
  const statuses = await Promise.all(
    [1, 2, 3, 4].map(() =>
      owner.send("post", `/quick/${id}/changes`, command).then((r) => r.status),
    ),
  );
  expect(statuses).toEqual([200, 200, 200, 200]);
  await owner
    .send("post", `/quick/${id}/changes`, {
      revision: 0,
      change: { ...command.change, id: randomUUID() },
    })
    .expect(409);
  expect((await asha.inbox()).items).toHaveLength(2);
});

test("player followers lose updates when the profile becomes private", async () => {
  const owner = await account("Owner");
  const [asha, ben] = [await account(), await account("Ben")];
  await ben.profile(true);
  await asha.follow("player", ben.id).expect(200);
  const { code } = (await ben.send("post", "/me/code", { replace: false }))
    .body;
  const play = async () => {
    const { id } = (
      await owner
        .send(
          "post",
          "/quick",
          {
            teams: [
              { name: "Comets", players: ["Ben", "Bex"] },
              { name: "Ravens", players: ["Dev", "Finn"] },
            ],
            overs: 1,
            wide: 1,
            noBall: 1,
            freeHit: true,
            lastMan: false,
            maxOvers: 0,
          },
          randomUUID(),
        )
        .expect(200)
    ).body;
    await owner
      .send("post", `/quick/${id}/players`, { side: 0, slot: 0, code })
      .expect(200);
    await score(owner, id, [{ runs: 1 }]);
  };
  await play();
  expect((await asha.inbox()).items.map((n) => n.title)).toEqual([
    "Comets v Ravens has started",
  ]);
  // The linked player hears that they were added, then that play started.
  expect((await ben.inbox()).items.map((n) => n.title).sort()).toEqual([
    "Comets v Ravens has started",
    "You were added to Comets v Ravens",
  ]);
  await ben.profile(false);
  await play();
  expect((await asha.inbox()).items).toHaveLength(1);
});

test("the public feed lists fixtures only and personal matches stay personal", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const [asha, ben] = [await account(), await account("Ben")];
  const planned = await fixture(owner, cup),
    live = await fixture(owner, cup),
    done = await fixture(owner, cup);
  await score(owner, live, [{ runs: 4 }]);
  await score(owner, done, whole);
  const feed = async (from: Account | typeof anonymous) =>
    (await from.get("/feed").expect(200)).body as Feed;
  const anonymous = { get: (url: string) => request(app).get("/v1" + url) };
  const open = await feed(anonymous);
  expect(open.following).toEqual([]);
  const match = open.live.find((m) => m.id === live)!;
  expect(match).toMatchObject({ eventId: cup.id, status: "live", result: "" });
  expect(match.sides[0]).toMatchObject({ runs: 4, wickets: 0, overs: "0.1" });
  expect(match.sides[1].runs).toBeNull();
  expect(open.recent.find((m) => m.id === done)!.result).toContain("won");
  expect(open.live.some((m) => m.id === done)).toBe(false);
  // Live means a ball in the last six hours, however many matches came later.
  await pool.query(
    "UPDATE quick_changes SET created_at=now()-interval '7 hours' WHERE match_id=$1",
    [live],
  );
  expect((await feed(anonymous)).live.some((m) => m.id === live)).toBe(false);
  // A correction shows at once although finished scores are remembered.
  await score(owner, done, [{ runs: 4 }], 0);
  expect(
    (await feed(anonymous)).recent.find((m) => m.id === done)!.sides[0].runs,
  ).toBe(4);
  // Someone's own quick match is reachable by link, never listed.
  const listed = JSON.stringify(open);
  const quick = (
    await pool.query(
      "SELECT id FROM quick_matches m WHERE NOT EXISTS(SELECT 1 FROM tournament_fixtures f WHERE f.quick_id=m.id)",
    )
  ).rows;
  for (const { id } of quick) expect(listed).not.toContain(id);
  for (const word of ["email", "creator", "players"])
    expect(listed).not.toContain(word);
  await asha.follow("team", cup.teams[0]).expect(200);
  expect((await feed(asha)).following.map((m) => m.id).sort()).toEqual(
    [planned, live, done].sort(),
  );
  expect((await feed(ben)).following).toEqual([]);
  expect((await feed(asha)).following.find((m) => m.id === live)!.status).toBe(
    "paused",
  );
});

test("search finds public names and treats wildcards as text", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const tag = randomUUID().slice(0, 8);
  const [seen, hidden] = [
    await account("Seen " + tag),
    await account("Hidden " + tag),
  ];
  await seen.profile(true);
  await hidden.profile(false);
  const search = async (q: string) =>
    (
      await request(app)
        .get("/v1/search?q=" + encodeURIComponent(q))
        .expect(200)
    ).body;
  expect((await search(cup.tag)).teams).toHaveLength(2);
  expect((await search(cup.tag)).tournaments).toHaveLength(1);
  const found = await search(tag);
  expect(found.players.map((p: { id: string }) => p.id)).toEqual([seen.id]);
  expect(JSON.stringify(found)).not.toContain("example.invalid");
  // A browse without a name never lists people.
  expect((await search("")).players).toEqual([]);
  expect((await search("%_")).players).toEqual([]);
});

test("followers hear about a signing once and the auction once", async () => {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const players: string[] = [];
  for (const name of ["Arun", "Bala"]) {
    const { id } = (
      await owner
        .send(
          "post",
          `/tournaments/${cup.id}/entries`,
          {
            kind: "player",
            name,
            email: randomUUID() + "@example.invalid",
            players: [],
          },
          randomUUID(),
        )
        .expect(200)
    ).body;
    await owner
      .send("post", `/tournaments/${cup.id}/entries/${id}/review`, {
        status: "approved",
      })
      .expect(200);
    players.push(id);
  }
  const [fan, reader] = [await account(), await account("Ben")];
  await fan.follow("team", cup.teams[0]).expect(200);
  await reader.follow("event", cup.id).expect(200);
  let version = 0;
  const act = async (body: object, key = randomUUID(), status = 200) => {
    const r = await owner
      .send("post", "/auctions/" + cup.id, body, key)
      .expect(status);
    if (status === 200) version = r.body.version;
  };
  await act({
    action: "setup",
    mode: "hybrid",
    budget: 100,
    base: 10,
    bands: [{ from: 0, step: 5 }],
    retention: false,
    categories: players.map((playerId) => ({ playerId, category: "Open" })),
  });
  for (const [i, playerId] of players.entries()) {
    await act({ action: "present", version, playerId });
    if (i === 0)
      await act({
        action: "bid",
        version,
        playerId,
        teamId: cup.teams[0],
        amount: 10,
        floor: true,
      });
    const close = { action: "close", version, playerId };
    const key = randomUUID();
    await act(close, key);
    // The same close again after a lost response.
    await act(close, key);
  }
  await act({ action: "finish", version });
  const titles = async (a: Account) =>
    (await a.inbox()).items.map((n) => n.title).sort();
  expect(await titles(fan)).toEqual([
    `Comets ${cup.tag} signed Arun`,
    `Cup ${cup.tag} auction has finished`,
  ]);
  expect(await titles(reader)).toEqual([`Cup ${cup.tag} auction has finished`]);
});

async function subscriber() {
  const owner = await account("Owner", { admin: true });
  const cup = await tournament(owner);
  const asha = await account();
  const choice = { matches: true, auctions: true, email: true };
  await asha.follow("event", cup.id).expect(200);
  return { owner, cup, asha, choice };
}
test("email needs a configured server and explicit consent", async () => {
  const { owner, cup, asha, choice } = await subscriber();
  expect((await asha.get("/me/updates")).body).toEqual({
    matches: true,
    auctions: true,
    email: false,
    emailAvailable: false,
  });
  await asha.send("put", "/me/updates", choice).expect(409);
  configure();
  const sent: Message[] = [];
  const send = async (m: Message) => sent.push(m);
  await fixture(owner, cup);
  await deliver(pool, send);
  expect(sent.filter((m) => m.to === asha.email)).toEqual([]);
  await asha.send("put", "/me/updates", choice).expect(200);
  const id = await fixture(owner, cup);
  // Several workers still send one message.
  await Promise.all([1, 2, 3].map(() => deliver(pool, send)));
  const mine = sent.filter((m) => m.to === asha.email);
  expect(mine).toHaveLength(1);
  expect(mine[0].text).toContain("https://cric.invalid/card/" + id);
  // A server without mail settings still lets the other choices change.
  mail.forEach((k) => delete process.env[k]);
  await asha
    .send("put", "/me/updates", { ...choice, auctions: false })
    .expect(200);
  configure();
  // Consent withdrawn before delivery stops a waiting message.
  await fixture(owner, cup);
  await asha
    .send("put", "/me/updates", { ...choice, email: false })
    .expect(200);
  await deliver(pool, send);
  expect(sent.filter((m) => m.to === asha.email)).toHaveLength(1);
});

test("failed email is retried later, then stops without leaking the address", async () => {
  const { owner, cup, asha, choice } = await subscriber();
  configure();
  await asha.send("put", "/me/updates", choice).expect(200);
  await fixture(owner, cup);
  const row = async () =>
    (
      await pool.query(
        `SELECT o.id,o.status,o.attempts,o.error,o.next_at>now() AS later FROM email_outbox o
         JOIN notifications n ON n.id=o.notification_id WHERE n.user_id=$1`,
        [asha.id],
      )
    ).rows[0];
  const refuse = async () => {
    throw Object.assign(new Error("550 no mailbox " + asha.email), {
      code: "EENVELOPE",
    });
  };
  for (let n = 1; n <= 5; n++) {
    await deliver(pool, refuse);
    expect(await row()).toMatchObject({
      attempts: n,
      status: n === 5 ? "failed" : "pending",
      error: "EENVELOPE",
    });
    // Not due yet, so another run leaves it alone.
    await deliver(pool, refuse);
    expect((await row()).attempts).toBe(n);
    await pool.query("UPDATE email_outbox SET next_at=now() WHERE id=$1", [
      (await row()).id,
    ]);
  }
  // A process that dies while sending cannot repeat the message for ever.
  await pool.query(
    "UPDATE email_outbox SET status='pending',attempts=5,error=NULL,next_at=now() WHERE id=$1",
    [(await row()).id],
  );
  const sent: Message[] = [];
  await deliver(pool, async (m) => sent.push(m));
  expect(sent.filter((m) => m.to === asha.email)).toEqual([]);
  expect(await row()).toMatchObject({ status: "failed", error: "STOPPED" });
  // The in-app message never depended on it.
  expect((await asha.inbox()).items).toHaveLength(1);
});

test("a newer result replaces an email that has not left", async () => {
  const { owner, cup, asha, choice } = await subscriber();
  configure();
  await asha.send("put", "/me/updates", choice).expect(200);
  const id = await fixture(owner, cup);
  await score(owner, id, whole);
  await score(owner, id, [{ runs: 4 }], 0);
  const sent: Message[] = [];
  await deliver(pool, async (m) => sent.push(m));
  const results = sent.filter(
    (m) => m.to === asha.email && m.subject.includes("won"),
  );
  expect(results).toHaveLength(1);
  expect(results[0].text).toContain("4/0");
});

test("the mail adapter speaks to a real SMTP server", async () => {
  let raw = "";
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    let data = false;
    socket.write("220 sink\r\n");
    socket.on("data", (chunk) => {
      const text = chunk.toString();
      if (data) {
        raw += text;
        if (raw.endsWith("\r\n.\r\n")) {
          data = false;
          socket.write("250 stored\r\n");
        }
        return;
      }
      for (const line of text.split("\r\n").filter(Boolean)) {
        if (line === "DATA") {
          data = true;
          socket.write("354 go\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  configure((server.address() as { port: number }).port);
  try {
    await smtp()({
      id: "11111111-1111-4111-8111-111111111111",
      to: "asha@example.invalid",
      subject: "Comets won\r\nBcc: other@example.invalid",
      text: "Body",
    });
  } finally {
    sockets.forEach((s) => s.destroy());
    server.close();
  }
  expect(raw).toContain("To: asha@example.invalid");
  expect(raw).toContain("From: updates@cric.invalid");
  expect(raw).toContain("<11111111-1111-4111-8111-111111111111@cric.invalid>");
  // A team name cannot add another header.
  expect(raw).not.toMatch(/^Bcc:/m);
});

test("administrators hear about an organizer request once, until one of them decides", async () => {
  const applicant = await account("Ravi"),
    first = await account("First", { admin: true }),
    second = await account("Second", { admin: true }),
    stranger = await account("Stranger");
  const about = async (who: Account, id: string) => {
    const { rows } = await pool.query(
      "SELECT title,body,path,read_at IS NOT NULL AS read FROM notifications WHERE user_id=$1 AND key=$2",
      [who.id, "request:" + id],
    );
    return rows;
  };
  const { id } = (
    await applicant
      .send("post", "/applications", { reason: "Secret community plan" })
      .expect(200)
  ).body;
  const note = {
    title: "Ravi asked for organizer access",
    body: "Open administration to review the request.",
    path: "admin",
  };
  expect(await about(first, id)).toEqual([{ ...note, read: false }]);
  expect(await about(second, id)).toEqual([{ ...note, read: false }]);
  expect(await about(applicant, id)).toEqual([]);
  expect(await about(stranger, id)).toEqual([]);
  expect((await first.inbox()).items[0]).toMatchObject(note);
  await first
    .send("post", "/admin/applications/" + id, {
      status: "rejected",
      note: "Please add a city",
    })
    .expect(200);
  // Nobody is left with an alert for work that is already done.
  expect(await about(second, id)).toEqual([{ ...note, read: true }]);
  expect((await applicant.inbox()).items[0].title).toBe(
    "Organizer request not approved",
  );
  // A new request is a new alert.
  const again = (
    await applicant
      .send("post", "/applications", { reason: "City added" })
      .expect(200)
  ).body.id;
  expect(await about(second, again)).toEqual([{ ...note, read: false }]);
});

test("organizers get one running count of waiting entries, never one alert each", async () => {
  const admin = await account("Boss", { admin: true }),
    helper = await account("Helper"),
    stranger = await account("Stranger");
  const { id } = (
    await admin
      .send(
        "post",
        "/tournaments",
        { name: "Alert Cup", format: "league", overs: 1 },
        randomUUID(),
      )
      .expect(200)
  ).body;
  await pool.query(
    "INSERT INTO roles(event_id,user_id,role) VALUES($1,$2,'organizer'),($1,$3,'scorer')",
    [id, helper.id, stranger.id],
  );
  await pool.query(
    "INSERT INTO notification_settings(user_id,email) VALUES($1,true)",
    [helper.id],
  );
  configure();
  const guest = request.agent(app);
  const { csrf } = (await guest.get("/v1/session").expect(200)).body;
  const key = randomUUID();
  const enter = (name: string, again = randomUUID()) =>
    guest
      .post(`/v1/tournaments/${id}/entries`)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", again)
      .send({
        kind: "player",
        name,
        players: [],
        email: again + "@example.invalid",
      });
  const alert = async (who: Account) =>
    (
      await pool.query(
        "SELECT title,path,read_at IS NOT NULL AS read FROM notifications WHERE user_id=$1 AND key=$2",
        [who.id, "entries:" + id],
      )
    ).rows;
  const emails = async () =>
    (
      await pool.query(
        `SELECT o.title,o.body FROM email_outbox o JOIN notifications n ON n.id=o.notification_id
         WHERE n.user_id=$1 AND n.key=$2`,
        [helper.id, "entries:" + id],
      )
    ).rows;
  const expected = (title: string, read = false) => [
    { title, path: "tournaments/" + id, read },
  ];
  const one = "1 entry is waiting in Alert Cup",
    three = "3 entries are waiting in Alert Cup";
  const first = (await enter("visit evil.example", key).expect(200)).body.id;
  // A repeated request is the same entry.
  await enter("visit evil.example", key).expect(200);
  expect(await alert(admin)).toEqual(expected(one));
  expect(await alert(helper)).toEqual(expected(one));
  expect(await alert(stranger)).toEqual([]);
  // Entries arriving together share the alert and the email.
  const more = await Promise.all([enter("Kiran"), enter("Dev")]);
  more.forEach((r) => expect(r.status).toBe(200));
  expect(await alert(helper)).toEqual(expected(three));
  expect(await emails()).toHaveLength(1);
  expect(JSON.stringify(await emails())).not.toContain("evil.example");

  const review = (entry: string) =>
    admin
      .send("post", `/tournaments/${id}/entries/${entry}/review`, {
        status: "approved",
      })
      .expect(200);
  await review(first);
  expect(await alert(helper)).toEqual(
    expected("2 entries are waiting in Alert Cup"),
  );
  await helper
    .send("post", "/me/notifications/read", {
      through: new Date(Date.now() + 60_000).toISOString(),
    })
    .expect(200);
  // Once read, the next entry rings again, even at a count seen before.
  await enter("Late").expect(200);
  expect(await alert(helper)).toEqual(expected(three));
  expect(await emails()).toHaveLength(2);
  const { rows } = await pool.query(
    "SELECT id FROM tournament_entries WHERE event_id=$1 AND status='pending'",
    [id],
  );
  for (const entry of rows) await review(entry.id);
  const done = expected("Every entry is reviewed in Alert Cup", true);
  expect(await alert(admin)).toEqual(done);
  expect(await alert(helper)).toEqual(done);
  // An organizer who adds an entry does not need to be told about it.
  await helper
    .send(
      "post",
      `/tournaments/${id}/entries`,
      {
        kind: "player",
        name: "Own",
        players: [],
        email: "own@example.invalid",
      },
      randomUUID(),
    )
    .expect(200);
  expect(await alert(admin)).toEqual(expected(one));
  expect(await alert(helper)).toEqual(expected(one, true));
});

test("alert emails stay true, stop once settled and cannot be used to flood", async () => {
  const admin = await account("Boss", { admin: true }),
    helper = await account("Helper"),
    applicant = await account("Applicant");
  const { id } = (
    await admin
      .send(
        "post",
        "/tournaments",
        { name: "Mail Cup", format: "league", overs: 1 },
        randomUUID(),
      )
      .expect(200)
  ).body;
  await pool.query(
    "INSERT INTO roles(event_id,user_id,role) VALUES($1,$2,'organizer')",
    [id, helper.id],
  );
  await pool.query(
    "INSERT INTO notification_settings(user_id,email) VALUES($1,true),($2,true)",
    [helper.id, admin.id],
  );
  configure();
  const sent: Message[] = [];
  const deliverAll = () => deliver(pool, async (m) => sent.push(m));
  const to = (who: Account, about: string) =>
    sent
      .filter((m) => m.to === who.email && m.subject.includes(about))
      .map((m) => m.subject);
  const enter = async (name: string) =>
    (
      await applicant
        .send(
          "post",
          `/tournaments/${id}/entries`,
          {
            kind: "player",
            name,
            players: [],
            email: randomUUID() + "@example.invalid",
          },
          randomUUID(),
        )
        .expect(200)
    ).body.id as string;
  const review = (entry: string) =>
    admin
      .send("post", `/tournaments/${id}/entries/${entry}/review`, {
        status: "rejected",
      })
      .expect(200);
  const read = (who: Account) =>
    who
      .send("post", "/me/notifications/read", {
        through: new Date(Date.now() + 60_000).toISOString(),
      })
      .expect(200);

  // Settled before the email left, so it never leaves.
  await review(await enter("Gone"));
  await deliverAll();
  expect(to(helper, "Mail Cup")).toEqual([]);

  // The waiting email carries the latest count, not the first one.
  const first = await enter("One");
  await enter("Two");
  await enter("Three");
  await review(first);
  await deliverAll();
  expect(to(helper, "Mail Cup")).toEqual(["2 entries are waiting in Mail Cup"]);

  // Reading and more entries bring new alerts, but no second email this hour.
  await read(helper);
  await enter("Four");
  await deliverAll();
  expect((await helper.inbox()).items[0].title).toBe(
    "3 entries are waiting in Mail Cup",
  );
  expect(to(helper, "Mail Cup")).toHaveLength(1);

  // A removed organizer is left alone.
  await admin
    .send("put", "/admin/users/" + helper.id, {
      eventId: id,
      role: "organizer",
      grant: false,
    })
    .expect(200);
  await enter("Five");
  expect((await helper.inbox()).items[0]).toMatchObject({
    title: "3 entries are waiting in Mail Cup",
    read: true,
  });

  // Many people asking at the same moment still means one email an hour.
  const askers = await Promise.all(
    ["Asker A", "Asker B", "Asker C"].map((name) => account(name)),
  );
  const ask = (who: Account) =>
    who.send("post", "/applications", { reason: "Please" }).expect(200);
  const requests = await Promise.all(askers.map(ask));
  await deliverAll();
  expect(to(admin, "asked for organizer access")).toHaveLength(1);
  expect(
    (await admin.inbox()).items.filter((n) => n.title.startsWith("Asker")),
  ).toHaveLength(3);

  // An email that will never leave must not hold back the next one.
  await pool.query(
    "DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE user_id=$1)",
    [admin.id],
  );
  const settle = (request: { body: { id: string } }) =>
    admin
      .send("post", "/admin/applications/" + request.body.id, {
        status: "rejected",
      })
      .expect(200);
  for (const request of requests) await settle(request);
  const again = await ask(askers[0]);
  await settle(again);
  await ask(askers[1]);
  await deliverAll();
  expect(to(admin, "asked for organizer access")).toHaveLength(2);
});

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test("only organizers change logos, and everyone sees them wherever teams appear", async () => {
  const owner = await account("Owner", { admin: true }),
    helper = await account("Helper"),
    stranger = await account("Stranger");
  const cup = await tournament(owner),
    other = await tournament(owner);
  await pool.query(
    "INSERT INTO roles(event_id,user_id,role) VALUES($1,$2,'organizer'),($1,$3,'scorer')",
    [cup.id, helper.id, stranger.id],
  );
  const own = `/tournaments/${cup.id}/logo`,
    [home, away] = cup.teams,
    team = (id: string, event = cup.id) =>
      `/tournaments/${event}/teams/${id}/logo`;
  const save = async (who: Account, url: string, bytes = png) =>
    (await who.upload(url, "logo.png", bytes)) as {
      status: number;
      body: { logoUrl: string };
    };
  const visitor = request.agent(app);
  const see = async (url: string) =>
    (await visitor.get("/v1" + url).expect(200)).body;

  expect((await save(stranger, own)).status).toBe(403);
  expect((await save(stranger, team(home))).status).toBe(403);
  const { csrf } = await see("/session");
  await visitor
    .post("/v1" + own)
    .set("X-CSRF-Token", csrf)
    .attach("photo", png, "logo.png")
    .expect(401);
  // A manager of one tournament cannot reach a team in another.
  expect((await save(helper, team(other.teams[0]))).status).toBe(404);
  expect((await save(helper, team(other.teams[0], other.id))).status).toBe(403);
  expect((await save(helper, own, Buffer.from("<svg/>"))).status).toBe(400);
  expect((await see("/tournaments/" + cup.id)).logoUrl).toBeNull();

  const cupLogo = await save(helper, own);
  expect(cupLogo.status).toBe(200);
  const homeLogo = (await save(owner, team(home))).body.logoUrl;
  const id = await fixture(owner, cup);
  await visitor
    .get(homeLogo)
    .expect(200)
    .expect("Content-Type", /image\/webp/)
    .expect("Cache-Control", /immutable/);

  const page = await see("/tournaments/" + cup.id);
  expect(page.logoUrl).toBe(cupLogo.body.logoUrl);
  expect(
    Object.fromEntries(
      page.teams.map((t: { id: string; logoUrl: string }) => [t.id, t.logoUrl]),
    ),
  ).toEqual({ [home]: homeLogo, [away]: null });
  const listed = (await see("/tournaments")).items as {
    id: string;
    logoUrl: string | null;
  }[];
  expect(listed.find((t) => t.id === cup.id)?.logoUrl).toBe(
    cupLogo.body.logoUrl,
  );
  expect(listed.find((t) => t.id === other.id)?.logoUrl).toBeNull();
  const found = await see("/search?q=" + cup.tag);
  expect(found.tournaments[0].logoUrl).toBe(cupLogo.body.logoUrl);
  expect(
    found.teams.map((t: { logoUrl: string | null }) => t.logoUrl).sort(),
  ).toEqual([homeLogo, null].sort());
  expect((await see("/quick/" + id)).logos).toEqual([homeLogo, null]);
  const room = (await owner.get("/auctions/" + cup.id).expect(200)).body;
  expect(room.teams.find((t: { id: string }) => t.id === home).logoUrl).toBe(
    homeLogo,
  );

  // A replacement gets a new address and the old one stops.
  const next = (await save(helper, team(home))).body.logoUrl;
  expect(next).not.toBe(homeLogo);
  await visitor.get(homeLogo).expect(404);
  await stranger.send("delete", team(home)).expect(403);
  await helper.send("delete", team(home)).expect(200);
  await helper.send("delete", team(home)).expect(200);
  await visitor.get(next).expect(404);
  expect((await see("/quick/" + id)).logos).toEqual([null, null]);
});
