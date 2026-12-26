import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import type {
  Person,
  Tournament,
} from "../../packages/contracts/src/tournament.js";
import {
  decidedFinal,
  matchSeen,
  nowSeen,
} from "../../packages/contracts/src/tournament.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());

const root = "/v1/tournaments";
const settings = () => ({
  name: "Cup " + randomUUID(),
  format: "league",
  overs: 1,
});
const player = () => ({
  kind: "player",
  name: "River",
  email: randomUUID() + "@example.invalid",
  players: [],
});
const team = (name: string) => ({
  ...player(),
  kind: "team",
  name,
  players: [name + " One", name + " Two"],
});

// Keep M1's player logout and organizer verification fixtures independent.
async function browser(identity?: "admin" | "other", account?: string) {
  const client = request.agent(app);
  if (account) {
    const sid = randomUUID();
    await pool.query(
      "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(sid).digest("hex"), account],
    );
    client.jar.setCookie("cric_session=" + sid + "; Path=/v1", "127.0.0.1");
  }
  const session = async () =>
    (await client.get("/v1/session").expect(200)).body;
  if (identity) {
    const initial = await session();
    await client
      .post("/v1/auth/demo")
      .set("X-CSRF-Token", initial.csrf)
      .send({ identity })
      .expect(200);
  }
  const { csrf, user } = await session();
  if (!identity && !account) expect(user).toBeNull();
  const headers = { "X-CSRF-Token": csrf };
  const post = (url: string, data: object) =>
    client.post(url).set(headers).send(data);
  const create = (url: string, data: object, key: string = randomUUID()) =>
    post(url, data).set("Idempotency-Key", key);
  const read = async (url: string): Promise<Tournament> =>
    (await client.get(url).expect(200)).body;
  return { client, headers, post, create, read };
}

async function competition(
  identity: "other" | "admin" = "other",
  format = "league",
) {
  const manager = await browser(identity),
    guest = await browser();
  const { body } = await manager
    .create(root, { ...settings(), format })
    .expect(200);
  const url = root + "/" + body.id,
    entries = url + "/entries",
    guests = "/v1/events/" + body.id + "/guests";
  const review = (id: string, status = "approved") =>
    manager.post(entries + "/" + id + "/review", { status });
  const submit = async (input: object) =>
    (await guest.create(entries, input).expect(200)).body.id as string;
  const accept = async (input: object) => {
    const id = await submit(input);
    await review(id).expect(200);
    return id;
  };
  return { manager, guest, url, entries, guests, review, submit, accept };
}

test("anonymous creation is denied and a verified creator's parallel retries create one event", async () => {
  const visitor = await browser(),
    owner = await browser("other");
  const key = randomUUID(),
    payload = settings();
  await visitor.create(root, payload).expect(401);
  await owner.post(root, payload).expect(400);
  const send = () => owner.create(root, payload, key).expect(200);
  const [a, b] = await Promise.all([send(), send()]);
  expect(a.body.id).toBeTruthy();
  expect(b.body.id).toBe(a.body.id);
  await owner.create(root, { ...payload, overs: 2 }, key).expect(409);
  const list = (await owner.client.get(root).expect(200)).body;
  expect(list.canCreate).toBe(true);
  expect(
    list.items.filter((item: { name: string }) => item.name === payload.name),
  ).toEqual([expect.objectContaining({ id: a.body.id, manager: true })]);
});

test("organizers add people without an email or approval, and accounts register with their own email", async () => {
  const { manager, guest, url, entries, accept } = await competition();
  const key = randomUUID(),
    walkIn = { kind: "player", name: "Walk In", players: [] };
  const add = (input: object) => manager.create(entries, input).expect(200);
  // Even while registration is closed. A repeated request adds nobody twice.
  await manager.post(url + "/open", { open: false }).expect(200);
  const twice = await Promise.all(
    [1, 2].map(() => manager.create(entries, walkIn, key).expect(200)),
  );
  expect(twice[0].body).toEqual(twice[1].body);
  await add({ ...walkIn, email: "typed@example.invalid" });
  const sky = (await add({ kind: "team", name: "Sky", players: [] })).body.id;
  await manager
    .create(entries, { kind: "team", name: "SKY", players: [] })
    .expect(409);
  const view = await manager.read(url);
  expect(view.entries).toHaveLength(3);
  for (const entry of view.entries)
    expect(entry).toMatchObject({ status: "approved", email: null });
  expect(view.players.map((p) => p.name)).toEqual(["Walk In", "Walk In"]);
  expect(view.teams.map((t) => t.name)).toEqual(["Sky"]);
  await manager.post(url + "/open", { open: true }).expect(200);

  // Someone without an account still gives an email and waits for approval.
  await guest.create(entries, walkIn).expect(400);
  const hill = await accept({ ...team("Hill"), players: ["Only"] });

  // An account's own email is used, whatever is sent.
  const own = await competition("admin"),
    member = await browser("other");
  const { email } = (await member.client.get("/v1/session")).body.user;
  await member
    .create(own.entries, { ...walkIn, email: "someone@example.invalid" })
    .expect(200);
  await member.create(own.entries, walkIn).expect(409);
  const [entry] = (await own.manager.read(own.url)).entries;
  expect(entry).toMatchObject({ email, status: "pending" });
  // Someone who was rejected can correct the entry and try again, once.
  await own.review(entry.id, "rejected").expect(200);
  await member.create(own.entries, walkIn).expect(200);
  await member.create(own.entries, walkIn).expect(409);
  // Running one event gives no rights in another.
  await member
    .post(`${own.entries}/${entry.id}/players`, { players: ["Asha", "Bela"] })
    .expect(403);

  // A match needs two players a side, and names what is missing.
  const schedule = () =>
    manager.create(url + "/fixtures", {
      home: sky,
      away: hill,
      startsAt: "2035-01-01T09:00:00Z",
      stage: "League",
      knockout: false,
    });
  expect((await schedule().expect(400)).body.error).toContain(
    "Sky needs at least two players",
  );
  const players = (id: string, names: string[]) =>
    manager.post(`${entries}/${id}/players`, { players: names });
  await players(sky, ["Asha", "ASHA"]).expect(400);
  await players(
    sky,
    Array(16)
      .fill("A")
      .map((a, i) => a + i),
  ).expect(400);
  await players(twice[0].body.id, ["Asha", "Bela"]).expect(404);
  await players(randomUUID(), ["Asha", "Bela"]).expect(404);
  await guest
    .post(`${entries}/${sky}/players`, { players: ["Asha", "Bela"] })
    .expect(401);
  await players(sky, ["Asha", "Bela"]).expect(200);
  await players(hill, ["Chen", "Dev"]).expect(200);
  const match = (await schedule().expect(200)).body.id;
  // A scheduled match keeps its names.
  await players(sky, ["Someone", "Else"]).expect(200);
  const { body } = await guest.client.get("/v1/quick/" + match).expect(200);
  expect(body.setup.teams[0].players).toEqual(["Asha", "Bela"]);
});

test("an organizer removes a wrong entry with everything it owned, but never one in a match or an auction", async () => {
  const { manager, guest, url, entries, submit } = await competition();
  const add = async (kind: string, name: string) =>
    (
      await manager
        .create(entries, {
          kind,
          name,
          players: kind === "team" ? ["Asha", "Bela"] : [],
        })
        .expect(200)
    ).body.id as string;
  const remove = (id: string, who = manager, from = entries) =>
    who.client.delete(from + "/" + id).set(who.headers);
  const event = url.split("/").pop();
  const count = async (sql: string, value: string) =>
    Number((await pool.query(sql, [value])).rows[0].count);
  const [sky, hill, lake, typo] = [
    await add("team", "Sky"),
    await add("team", "Hill"),
    await add("team", "Lake"),
    await add("player", "Typo"),
  ];
  const waiting = await submit(player());
  await pool.query(
    "INSERT INTO logos(event_id,team_id,image) VALUES($1,$2,'x')",
    [event, lake],
  );
  await pool.query(
    "INSERT INTO follows(user_id,kind,target_id) SELECT id,'team',$1 FROM users LIMIT 1",
    [lake],
  );
  await pool.query(
    "UPDATE guests SET photo_id=gen_random_uuid() WHERE event_id=$1",
    [event],
  );
  await remove(typo, guest).expect(401);
  const other = await competition("admin");
  await remove(typo, manager, other.entries).expect(403);
  // Naming another tournament's entry removes nothing.
  await remove(typo, other.manager, other.entries).expect(200);
  expect((await manager.read(url)).entries).toHaveLength(5);

  // Two taps at once, then once more after a lost answer.
  await Promise.all([remove(typo).expect(200), remove(typo).expect(200)]);
  await remove(typo).expect(200);
  await remove(lake).expect(200);
  await remove(waiting).expect(200);
  const left = await manager.read(url);
  expect(left.entries.map((e) => e.name)).toEqual(["Hill", "Sky"]);
  expect(left.players).toEqual([]);
  const own = "SELECT count(*) FROM ";
  expect(await count(own + "guests WHERE event_id=$1", event!)).toBe(0);
  expect(await count(own + "logos WHERE event_id=$1", event!)).toBe(0);
  expect(await count(own + "follows WHERE target_id=$1", lake)).toBe(0);
  // The name is free again.
  const again = await add("team", "Lake");

  await manager
    .create(url + "/fixtures", {
      home: sky,
      away: hill,
      startsAt: "2035-01-01T09:00:00Z",
      stage: "League",
      knockout: false,
    })
    .expect(200);
  expect((await remove(sky).expect(409)).body.error).toContain(
    "Sky is in a scheduled match",
  );
  const bid = await add("player", "Bidder");
  await manager
    .create("/v1/auctions/" + event, {
      action: "setup",
      mode: "hybrid",
      budget: 100,
      base: 10,
      bands: [{ from: 0, step: 5 }],
      categories: [],
      retention: false,
    })
    .expect(200);
  for (const id of [bid, again])
    expect((await remove(id).expect(409)).body.error).toContain(
      "is in the auction",
    );
  // Someone added later is not part of it.
  await remove(await add("player", "Late")).expect(200);
});

test("a registered player sees their own entry, and their public photo appears once approved", async () => {
  const { manager, guest, url, entries, review } = await competition("admin");
  const member = await browser("other");
  const { id: account, email } = (await member.client.get("/v1/session")).body
    .user;
  const mine = async (who: typeof member) => (await who.read(url)).mine;
  const photo = async () => (await guest.read(url)).players[0]?.photoUrl;
  expect(await mine(member)).toEqual([]);
  const enter = () =>
    member.create(entries, { kind: "player", name: "Mira", players: [] });
  const { id } = (await enter().expect(200)).body;
  const waiting = {
    id,
    kind: "player",
    name: "Mira",
    status: "pending",
    added: false,
  };
  expect(await mine(member)).toEqual([waiting]);
  // Nobody else learns about it, not even that an email is used.
  expect(await mine(guest)).toEqual([]);
  expect(await mine(manager)).toEqual([]);
  expect(JSON.stringify(await guest.read(url))).not.toContain(email);
  await review(id).expect(200);
  expect(await mine(member)).toEqual([{ ...waiting, status: "approved" }]);

  // Other cases use this account too, so its profile goes back as it was.
  const saved = (
    await pool.query("SELECT * FROM profiles WHERE user_id=$1", [account])
  ).rows[0];
  const own = randomUUID();
  const set = (visible: boolean, shared: boolean) =>
    pool.query(
      `INSERT INTO profiles(user_id,visible,photo_public,photo_id) VALUES($1,$2,$3,$4)
       ON CONFLICT(user_id) DO UPDATE SET visible=$2,photo_public=$3,photo_id=$4,photo=NULL`,
      [account, visible, shared, own],
    );
  try {
    await set(true, true);
    expect(await photo()).toBe("/v1/photos/" + own);
    // The auction shows the same one.
    const room = await manager.client.get(
      "/v1/auctions/" + url.split("/").pop(),
    );
    expect(room.body.players[0].photoUrl).toBe("/v1/photos/" + own);
    for (const [visible, shared] of [
      [false, true],
      [true, false],
    ]) {
      await set(visible, shared);
      expect(await photo()).toBeNull();
    }
    await set(true, true);
    // A photo the organizer may share comes first, a private one does not.
    const other = randomUUID();
    const upload = (shared: boolean) =>
      pool.query(
        "UPDATE guests SET photo_id=$1,photo_public=$2 WHERE id=(SELECT guest_id FROM tournament_entries WHERE id=$3)",
        [other, shared, id],
      );
    await upload(false);
    expect(await photo()).toBe("/v1/photos/" + own);
    await upload(true);
    expect(await photo()).toBe("/v1/photos/" + other);
  } finally {
    await pool.query("DELETE FROM profiles WHERE user_id=$1", [account]);
    if (saved)
      await pool.query(
        "INSERT INTO profiles SELECT * FROM jsonb_populate_record(NULL::profiles,$1)",
        [JSON.stringify(saved)],
      );
  }

  // After a rejection the way is open again.
  const second = await competition("admin");
  const refused = (
    await member
      .create(second.entries, { kind: "player", name: "Mira", players: [] })
      .expect(200)
  ).body.id;
  await second.review(refused, "rejected").expect(200);
  expect((await member.read(second.url)).mine).toEqual([]);
  // Someone the organizer added, or a visitor's email, is nobody's account.
  await second.manager
    .create(second.entries, { kind: "player", name: "Walk In", players: [] })
    .expect(200);
  await second.accept(player());
  const owners = await pool.query(
    "SELECT account_id FROM tournament_entries WHERE event_id=$1 AND status='approved'",
    [second.url.split("/").pop()],
  );
  expect(owners.rows).toEqual([{ account_id: null }, { account_id: null }]);
});

test("an organizer picks existing players, who are told and can leave, and renames entries", async () => {
  const { manager, guest, url, entries } = await competition();
  const event = url.split("/").pop();
  // A person of its own, so other cases keep their profiles.
  const tag = "Zara" + randomUUID().slice(0, 6),
    photo = randomUUID();
  const person = (
    await pool.query(
      "INSERT INTO users(subject,email,name) VALUES($1,$2,$3) RETURNING id",
      ["fixture:" + tag, tag.toLowerCase() + "@example.invalid", tag],
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO profiles(user_id,data,visible,photo_public,photo_id,photo) VALUES($1,$2,true,true,$3,'x')`,
    [person, JSON.stringify({ name: tag, location: "Pune" }), photo],
  );
  const people = async (q = "") =>
    (
      await manager.client
        .get(url + "/people")
        .query({ q })
        .expect(200)
    ).body as Person[];
  const found = async (q = "") =>
    (await people(q)).filter((p) => p.name === tag);
  try {
    // Public profiles need a name in mind, and never show an email.
    expect(await found()).toEqual([]);
    expect(await found("z")).toEqual([]);
    expect(await found(tag)).toEqual([
      {
        id: person,
        name: tag,
        detail: "Pune",
        photoUrl: "/v1/photos/" + photo,
        added: false,
      },
    ]);
    const pick = (who = manager, key: string = randomUUID()) =>
      who.create(
        entries,
        { kind: "player", name: "Another name", players: [], person },
        key,
      );
    await pick(guest).expect(403);
    await manager
      .create(entries, { ...team("Sky"), email: undefined, person })
      .expect(400);
    const key = randomUUID();
    const [a, b] = await Promise.all([1, 2].map(() => pick(manager, key)));
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.body).toEqual(a.body);
    const id = a.body.id;
    await pick().expect(409);
    const view = await guest.read(url);
    // Their own name, never one the organizer typed.
    expect(view.players).toEqual([
      {
        id,
        name: tag,
        photoUrl: "/v1/photos/" + photo,
        teamId: null,
        price: null,
      },
    ]);
    expect((await found())[0].added).toBe(true);
    const row = async () =>
      (
        await pool.query(
          "SELECT status,email,user_id,guest_id FROM tournament_entries WHERE id=$1",
          [id],
        )
      ).rows[0];
    expect(await row()).toMatchObject({ email: null, user_id: null });
    const alerts = await pool.query(
      "SELECT key,path FROM notifications WHERE user_id=$1",
      [person],
    );
    expect(alerts.rows).toEqual([
      { key: "added:" + id, path: "tournaments/" + event },
    ]);

    // Only that person can leave. Nobody can be pulled back in.
    await manager.post(`${entries}/${id}/leave`, {}).expect(404);
    const member = await browser(undefined, person);
    expect((await member.read(url)).mine).toEqual([
      { id, kind: "player", name: tag, status: "approved", added: true },
    ]);
    await member
      .create(entries, { kind: "player", name: tag, players: [] })
      .expect(409);
    await member.post(`${entries}/${id}/leave`, {}).expect(200);
    await member.post(`${entries}/${id}/leave`, {}).expect(200);
    expect(await row()).toMatchObject({ status: "rejected", guest_id: null });
    expect((await guest.read(url)).players).toEqual([]);
    expect((await pick().expect(409)).body.error).toContain("left");
    // Clearing the record would open the way to add them again.
    const { csrf } = (await manager.client.get("/v1/session")).body;
    await manager.client
      .delete(`${entries}/${id}`)
      .set("X-CSRF-Token", csrf)
      .expect(409);
    await member
      .create(entries, { kind: "player", name: tag, players: [] })
      .expect(200);

    // A hidden profile cannot be found or picked.
    await pool.query("UPDATE profiles SET visible=false WHERE user_id=$1", [
      person,
    ]);
    expect(await found(tag)).toEqual([]);
    const other = await competition();
    await other.manager
      .create(other.entries, {
        kind: "player",
        name: tag,
        players: [],
        person,
      })
      .expect(404);
  } finally {
    await pool.query("DELETE FROM sessions WHERE user_id=$1", [person]);
    await pool.query("DELETE FROM notifications WHERE user_id=$1", [person]);
    await pool.query("DELETE FROM profiles WHERE user_id=$1", [person]);
    await pool.query("UPDATE users SET suspended=true WHERE id=$1", [person]);
  }

  // Names from this organizer's tournaments, players and team members alike.
  const add = async (kind: string, name: string, players: string[] = []) =>
    (await manager.create(entries, { kind, name, players }).expect(200)).body
      .id as string;
  const solo = await add("player", tag + " Solo");
  const sky = await add("team", tag + " Sky", [tag + " Bat"]);
  const hill = await add("team", tag + " Hill");
  // A longer name from the guest page is offered in a length that fits.
  await pool.query(
    "UPDATE guests SET name=$1 WHERE id=(SELECT guest_id FROM tournament_entries WHERE id=$2)",
    [tag + " Solo" + " ".repeat(40) + "x".repeat(20), solo],
  );
  const later = await competition();
  const names = async (who: typeof later) =>
    (
      await who.manager.client
        .get(who.url + "/people")
        .query({ q: tag })
        .expect(200)
    ).body.map((p: Person) => [p.id, p.name, p.added]);
  expect(await names(later)).toEqual([
    [null, tag + " Bat", false],
    [null, tag + " Solo", false],
  ]);
  const stranger = await competition("admin");
  expect(await names(stranger)).toEqual([]);

  const rename = (id: string, name: string, who = manager) =>
    who.post(`${entries}/${id}/name`, { name });
  await rename(solo, "New name", guest).expect(401);
  await rename(solo, " ").expect(400);
  await rename(solo, tag + " Star").expect(200);
  await rename(hill, (tag + " sky").toUpperCase()).expect(409);
  await rename(sky, tag + " SKY").expect(200);
  const view = await guest.read(url);
  expect(view.players.map((p) => p.name)).toEqual([tag + " Star"]);
  expect(view.teams.map((t) => t.name).sort()).toEqual(
    [tag + " Hill", tag + " SKY"].sort(),
  );
  await manager
    .post(`${later.entries}/${solo}/name`, { name: "Wrong cup" })
    .expect(404);
});

test("categories are made once, filled with players and copied into the auction", async () => {
  const { manager, guest, url, entries } = await competition();
  const event = url.split("/").pop();
  const base = url + "/categories";
  const add = async (kind: string, name: string) =>
    (await manager.create(entries, { kind, name, players: [] }).expect(200))
      .body.id as string;
  const make = async (name: string, who = manager, at = base) =>
    (await who.post(at, { name }).expect(200)).body.id as string;
  const drop = async (id: string) => {
    const { csrf } = (await manager.client.get("/v1/session")).body;
    return manager.client.delete(`${base}/${id}`).set("X-CSRF-Token", csrf);
  };
  const [asha, bela, chen, sky] = [
    await add("player", "Asha"),
    await add("player", "Bela"),
    await add("player", "Chen"),
    await add("team", "Sky"),
  ];
  await add("team", "Hill");
  // The same name is the same category, also at the same moment.
  const [batter, again] = await Promise.all([make("Batter"), make("batter ")]);
  expect(again).toBe(batter);
  // Either spelling can be first.
  await manager.post(`${base}/${batter}/name`, { name: "Batter" }).expect(200);
  const bowler = await make("Bowler");
  await manager.post(base, { name: " " }).expect(400);
  await guest.post(base, { name: "Keeper" }).expect(401);
  const fill = (
    id: string,
    add: string[],
    remove: string[] = [],
    who = manager,
    at = base,
  ) => who.post(`${at}/${id}/players`, { add, remove });
  await fill(batter, [asha, bela, asha]).expect(200);
  // One category each, so Bela moves.
  await fill(bowler, [bela, chen]).expect(200);
  await fill(bowler, [], [chen]).expect(200);
  // Taking someone out of a category they have left changes nothing.
  await fill(batter, [], [bela]).expect(200);
  const sorted = async () =>
    Object.fromEntries(
      (await manager.read(url)).entries
        .filter((e) => e.kind === "player")
        .map((e) => [e.name, e.categoryId]),
    );
  const expected = { Asha: batter, Bela: bowler, Chen: null };
  expect(await sorted()).toEqual(expected);
  // Teams and strangers are refused, and nothing changes halfway.
  await fill(batter, [sky]).expect(409);
  await fill(batter, [randomUUID()]).expect(409);
  expect(await sorted()).toEqual(expected);
  // Another tournament's category or players cannot be reached.
  const other = await competition();
  const theirs = await make("Batter", other.manager, other.url + "/categories");
  await fill(theirs, []).expect(404);
  await fill(
    theirs,
    [asha],
    [],
    other.manager,
    other.url + "/categories",
  ).expect(409);
  expect((await drop(theirs)).status).toBe(200);
  expect((await other.manager.read(other.url)).categories).toHaveLength(1);
  // Only organizers see them before the auction.
  expect((await guest.read(url)).categories).toEqual([]);

  const rename = (id: string, name: string) =>
    manager.post(`${base}/${id}/name`, { name });
  await rename(bowler, "BATTER").expect(409);
  await rename(bowler, "open").expect(409);
  await manager.post(base, { name: "Open" }).expect(409);
  await rename(bowler, "Pace").expect(200);
  const spare = await make("Spare");
  await fill(spare, [chen]).expect(200);
  expect((await drop(spare)).status).toBe(200);
  expect((await drop(spare)).status).toBe(200);
  expect(await sorted()).toEqual(expected);

  const room = async () =>
    Object.fromEntries(
      (
        await manager.client.get("/v1/auctions/" + event).expect(200)
      ).body.players.map((p: { name: string; category: string }) => [
        p.name,
        p.category,
      ]),
    );
  const copied = { Asha: "Batter", Bela: "Pace", Chen: "Open" };
  expect(await room()).toEqual(copied);
  await manager
    .create("/v1/auctions/" + event, {
      action: "setup",
      mode: "hybrid",
      budget: 1000,
      base: 100,
      bands: [{ from: 0, step: 10 }],
      categories: [],
      retention: false,
    })
    .expect(200);
  expect(await room()).toEqual(copied);
  // Fixed from here on, and it says so.
  await rename(bowler, "Spin").expect(409);
  await fill(batter, []).expect(409);
  await manager.post(base, { name: "Late" }).expect(409);
  expect((await drop(batter)).status).toBe(409);
  expect(await room()).toEqual(copied);
});

test("lost entry responses survive closure, with contact uniqueness scoped to event and kind", async () => {
  const { manager, guest, url, entries } = await competition();
  const input = player(),
    key = randomUUID();
  const retry = () => guest.create(entries, input, key).expect(200);
  const [a, b] = await Promise.all([retry(), retry()]);
  expect(a.body.id).toBeTruthy();
  expect(a.body).toEqual(b.body);
  await guest.create(entries, { ...input, name: "Changed" }, key).expect(409);
  await guest
    .create(entries, { ...input, email: input.email.toUpperCase() })
    .expect(409);
  await guest
    .create(entries, { ...team("Dunes"), email: input.email })
    .expect(200);
  const other = await competition();
  await other.guest.create(other.entries, input).expect(200);
  await manager.post(url + "/open", { open: false }).expect(200);
  await guest.create(entries, player()).expect(409);
  expect((await retry()).body).toEqual(a.body);
  expect((await manager.read(url)).entries).toHaveLength(2);
  const publicView = await guest.read(url);
  expect(publicView.open).toBe(false);
  expect(publicView.entries).toEqual([]);
  expect(publicView.players).toEqual([]);
  expect(publicView.teams).toEqual([]);
  expect(JSON.stringify(publicView)).not.toContain(input.email);
  await manager.post(url + "/open", { open: true }).expect(200);
  const raced = player();
  const outcomes = await Promise.all([
    guest.create(entries, raced),
    guest.create(entries, raced),
  ]);
  expect(outcomes.map((r) => r.status).sort()).toEqual([200, 409]);
});

test("opposite review decisions have one winner and create at most one event guest", async () => {
  const { manager, review, guest, url, guests, submit } = await competition();
  const input = player(),
    id = await submit(input);
  const decisions = await Promise.all([review(id), review(id, "rejected")]);
  expect(decisions.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = decisions[0].status === 200 ? "approved" : "rejected";
  await review(id, winner).expect(200);
  expect((await manager.read(url)).entries[0].status).toBe(winner);
  const expected = winner === "approved" ? 1 : 0;
  expect((await manager.client.get(guests).expect(200)).body).toHaveLength(
    expected,
  );
  expect((await guest.read(url)).players).toHaveLength(expected);
});

test("another verified organizer cannot manage the event or access private guest media", async () => {
  const { manager, guest, url, entries, guests, submit, review } =
    await competition("admin");
  const outsider = await browser("other"),
    unrelated = await competition("admin");
  const input = player(),
    id = await submit(input);
  await outsider.post(url + "/open", { open: false }).expect(403);
  await outsider
    .post(entries + "/" + id + "/review", { status: "approved" })
    .expect(403);
  expect((await outsider.read(url)).entries).toEqual([]);
  await unrelated.review(id).expect(404);
  await Promise.all([review(id).expect(200), review(id).expect(200)]);
  const approved = await manager.read(url);
  expect(approved.entries).toHaveLength(1);
  const guestId = approved.entries[0].guestId;
  expect(guestId).toBeTruthy();
  const record = guests + "/" + guestId;
  const list = await manager.client.get(guests).expect(200);
  expect(list.body).toHaveLength(1);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const upload = async () =>
    (
      await manager.client
        .post(record + "/photo")
        .set(manager.headers)
        .attach("photo", png, "pixel.png")
        .expect(200)
    ).body.photoUrl;
  const first = await upload();
  await outsider.client.get(first).expect(404);
  await guest.client.get(first).expect(404);
  const view = async () => {
    const card = await guest.read(url);
    expect(JSON.stringify(card)).not.toContain(input.email);
    expect(card.players).toHaveLength(1);
    return card.players[0].photoUrl;
  };
  expect(await view()).toBeNull();
  const consent = { name: input.name, photoPublic: true, photoUrl: first };
  await manager.client
    .patch(unrelated.guests + "/" + guestId)
    .set(manager.headers)
    .send(consent)
    .expect(404);
  await manager.client
    .patch(record)
    .set(manager.headers)
    .send(consent)
    .expect(200);
  expect(await view()).toBe(first);
  await guest.client.get(first).expect(200);
  const second = await upload();
  await guest.client.get(first).expect(404);
  await guest.client.get(second).expect(404);
  expect(await view()).toBeNull();
  await manager.client
    .patch(record)
    .set(manager.headers)
    .send(consent)
    .expect(409);
  await manager.client
    .delete(record + "/photo")
    .set(manager.headers)
    .expect(200);
  await manager.client.get(second).expect(404);
});

test("fixtures isolate approved teams, serialize kickoff slots and replay points and net run rate", async () => {
  const { manager, guest, url, accept, submit } = await competition();
  const home = await accept(team("Dunes")),
    away = await accept(team("Waves")),
    third = await accept(team("Bay"));
  const pending = await submit(team("Ridge"));
  const other = await competition(),
    foreign = await other.accept(team("Fort"));
  const data = {
    home,
    away,
    startsAt: "2035-05-11T08:00:00.000Z",
    stage: "League",
    knockout: false,
  };
  const schedule = (fields: object = {}, key?: string) =>
    manager.create(url + "/fixtures", { ...data, ...fields }, key);
  for (const opponent of [pending, foreign, home]) {
    const rejected = await schedule({ away: opponent });
    expect([400, 404, 409]).toContain(rejected.status);
  }
  const key = randomUUID();
  const [a, b] = await Promise.all([
    schedule({}, key).expect(200),
    schedule({}, key).expect(200),
  ]);
  expect(a.body.id).toBe(b.body.id);
  await schedule({ away: third }, key).expect(409);
  await schedule({ home: third, away: home }).expect(409);
  const card = async () => guest.read(url);
  expect((await card()).fixtures).toHaveLength(1);
  const match = "/v1/quick/" + a.body.id;
  const ball = (revision: number, index: number, runs: number) =>
    manager
      .post(match + "/changes", {
        revision,
        change: {
          id: randomUUID(),
          index,
          ball: { bowler: 0, runs, wicket: "none", extra: "none" },
        },
      })
      .expect(200);
  for (let i = 0; i < 6; i++) await ball(i, i, i === 0 ? 4 : 0);
  expect((await card()).standings.every((row) => row.played === 0)).toBe(true);
  await ball(6, 6, 6);
  // Waves 6 from 1 legal ball = 36 runs per over. Dunes 4 from 6 = 4.
  const win = await card();
  expect(win.standings).toMatchObject([
    { teamId: away, points: 2, nrr: 32, won: 1 },
    { teamId: home, points: 0, nrr: -32, lost: 1 },
  ]);
  await ball(7, 6, 4);
  expect((await card()).standings.every((row) => row.played === 0)).toBe(true);
  for (let i = 7; i < 12; i++) await ball(i + 1, i, 0);
  const tied = await card();
  expect(tied.standings).toHaveLength(2);
  for (const row of tied.standings)
    expect(row).toMatchObject({ tied: 1, played: 1, points: 1, nrr: 0 });
  await ball(13, 0, 6);
  const corrected = await card();
  expect(corrected.standings).toMatchObject([
    { teamId: home, points: 2, nrr: 2, won: 1 },
    { teamId: away, points: 0, nrr: -2, lost: 1 },
  ]);
  expect(corrected.fixtures[0].result).toContain("Dunes");

  // Rain stops another match. Each side gets a point, and its runs do not count.
  const rained = (
    await schedule({ startsAt: "2035-07-09T08:00:00.000Z" }).expect(200)
  ).body.id;
  const wet = "/v1/quick/" + rained;
  await manager
    .post(wet + "/changes", {
      revision: 0,
      change: {
        id: randomUUID(),
        index: 0,
        ball: { bowler: 0, runs: 6, wicket: "none", extra: "none" },
      },
    })
    .expect(200);
  const news = async () =>
    (await guest.read("/v1/feed")) as unknown as {
      live: { id: string }[];
      recent: { id: string; result: string }[];
    };
  expect((await news()).live.some((m) => m.id === rained)).toBe(true);
  const off = (reason: string | null) =>
    manager.post(wet + "/no-result", { changes: 1, reason }).expect(200);
  await off("Rain");
  // Both matches are over, so the awards are no longer about leaders so far.
  expect(
    (await guest.read(url + "/stats")) as unknown as { finished: boolean },
  ).toMatchObject({ finished: true });
  const table = await card();
  expect(table.standings).toMatchObject([
    { teamId: home, played: 2, points: 3, nrr: 2, won: 1, noResult: 1 },
    { teamId: away, played: 2, points: 1, nrr: -2, lost: 1, noResult: 1 },
  ]);
  expect(table.fixtures.find((f) => f.quickId === rained)).toMatchObject({
    result: "No result · Rain",
    winner: null,
  });
  const after = await news();
  expect(after.live.some((m) => m.id === rained)).toBe(false);
  expect(after.recent.find((m) => m.id === rained)!.result).toContain("Rain");
  await off(null);
  expect((await card()).standings).toMatchObject(corrected.standings);
  expect((await news()).live.some((m) => m.id === rained)).toBe(true);
});

test("a match that rain stopped before it began opens again with a new time", async () => {
  const { manager, guest, url, accept } = await competition();
  const home = await accept(team("Wet Kites")),
    away = await accept(team("Wet Larks"));
  const at = (day: number) => `2035-09-${10 + day}T08:00:00.000Z`;
  const ids: string[] = [];
  for (let day = 0; day < 13; day++)
    ids.push(
      (
        await manager
          .create(url + "/fixtures", {
            home,
            away,
            startsAt: at(day),
            stage: "League",
            knockout: false,
            overs: 1,
          })
          .expect(200)
      ).body.id,
    );
  for (const id of ids.slice(0, 12))
    await manager
      .post("/v1/quick/" + id + "/no-result", { changes: 0, reason: "Rain" })
      .expect(200);
  // Matches that ended do not hide the next one.
  const { upcoming } = (await guest.read("/v1/feed")) as unknown as {
    upcoming: { id: string }[];
  };
  expect(upcoming.map((m) => m.id)).not.toContain(ids[0]);
  expect(upcoming.length).toBeGreaterThan(0);
  const first = async () =>
    (await guest.read(url)).fixtures.find((f) => f.quickId === ids[0])!;
  expect((await first()).result).toBe("No result · Rain");
  const edit = (body: object) =>
    manager.post(url + "/fixtures/" + ids[0], body).expect(200);
  await edit({ stage: "Reserve day" });
  expect((await first()).result).toBe("No result · Rain");
  // Who follows it does not keep reading that it ended.
  const fan = randomUUID();
  await pool.query(
    "INSERT INTO users(id,subject,email,name) VALUES($1,$2,$3,'Fan')",
    [fan, "test:" + fan, fan + "@example.invalid"],
  );
  await pool.query(
    "INSERT INTO follows(user_id,kind,target_id) VALUES($1,'team',$2)",
    [fan, home],
  );
  const again = { changes: 0, reason: "Fog" };
  await manager.post("/v1/quick/" + ids[0] + "/no-result", again).expect(200);
  const told = async () =>
    (
      await pool.query<{ title: string }>(
        "SELECT title FROM notifications WHERE user_id=$1 AND read_at IS NULL ORDER BY title",
        [fan],
      )
    ).rows.map((n) => n.title);
  expect(await told()).toEqual(["No result · Fog"]);
  await edit({ startsAt: at(20 - 1) });
  expect((await first()).result).toBe("");
  expect(await told()).toEqual([
    "Wet Kites v Wet Larks has a new time",
    "Wet Kites v Wet Larks result withdrawn",
  ]);
});

test("the organizer marks one match as the final, whatever its name, and its winner is the champion", async () => {
  const { manager, guest, url, accept } = await competition();
  const home = await accept(team("Kites")),
    away = await accept(team("Larks"));
  const other = await browser("admin");
  const plan = (day: number, more: object = {}, key = randomUUID() as string) =>
    manager.create(
      url + "/fixtures",
      {
        home,
        away,
        startsAt: `2035-08-0${day}T08:00:00.000Z`,
        stage: "Cup night",
        knockout: false,
        overs: 1,
        ...more,
      },
      key,
    );
  const read = () => guest.read(url);
  const key = randomUUID();
  // A league can end with one, which counts for no table.
  const { id } = (await plan(1, { final: true }, key).expect(200)).body;
  expect((await plan(1, { final: true }, key).expect(200)).body.id).toBe(id);
  await plan(1, {}, key).expect(409);
  await plan(2, { knockout: true }).expect(400);
  expect((await plan(2, { final: true }).expect(409)).body.error).toContain(
    "Kites v Larks is marked as the final",
  );
  const usual = (await plan(3).expect(200)).body.id;
  const edit = (match: string, body: object, who = manager) =>
    who.post(url + "/fixtures/" + match, body);
  await edit(usual, { final: true }).expect(409);
  const [both] = (await read()).fixtures;
  expect(both).toMatchObject({ final: true, knockout: true });
  // Six from the first ball chasing nothing.
  const play = async (match: string, wins = true) => {
    for (let n = 0; n < (wins ? 7 : 1); n++)
      await manager
        .post("/v1/quick/" + match + "/changes", {
          revision: n,
          change: {
            id: randomUUID(),
            index: n,
            ball: {
              bowler: 0,
              runs: n === 6 ? 6 : 0,
              wicket: "none",
              extra: "none",
            },
          },
        })
        .expect(200);
  };
  await play(id);
  expect(decidedFinal(await read())).toMatchObject({
    quickId: id,
    winner: away,
  });
  expect((await read()).standings.every((s) => !s.played)).toBe(true);
  // A played match can lose the mark in any format. It stays a knockout match,
  // so the standings do not change, and the real final can have the mark.
  await edit(id, { final: false }).expect(200);
  expect((await read()).fixtures.find((f) => f.quickId === id)).toMatchObject({
    knockout: true,
    final: false,
  });
  expect((await read()).standings.every((s) => !s.played)).toBe(true);
  await edit(id, { final: true }).expect(200);
  // The format can change with a final in it.
  await manager.post(url, { format: "round-robin" }).expect(200);
  await manager.post(url, { format: "custom" }).expect(200);
  // Now it stays a knockout match, so the mark can go and move.
  const seen = { final: true };
  await edit(id, { final: false, seen }).expect(200);
  expect(decidedFinal(await read())).toBeUndefined();
  // Somebody else still sees the mark that was taken away.
  const told = await edit(id, { final: true, seen }, other).expect(409);
  expect(told.body.error).toContain("no longer marked as the final");
  await edit(id, { final: true, seen: told.body.changed }, other).expect(200);
  await edit(id, { final: false }).expect(200);
  await play(usual, false);
  expect((await edit(usual, { final: true }).expect(409)).body.error).toContain(
    "counts for the standings",
  );
  // Two organizers mark different matches at the same moment.
  const [a, b] = [
    (await plan(4).expect(200)).body.id,
    (await plan(5).expect(200)).body.id,
  ];
  const race = await Promise.all([
    edit(a, { final: true }),
    edit(b, { final: true }, other),
  ]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await read()).fixtures.filter((f) => f.final)).toHaveLength(1);
  // Without its knockout setting it is no final.
  const marked = (await read()).fixtures.find((f) => f.final)!;
  await edit(marked.quickId, { knockout: false }).expect(200);
  expect((await read()).fixtures.some((f) => f.final)).toBe(false);
});

test("one match can have its own overs until its first ball", async () => {
  const { manager, guest, url, accept } = await competition();
  const home = await accept(team("Reef")),
    away = await accept(team("Cape"));
  const usual = (await manager.read(url)).overs;
  const data = {
    home,
    away,
    startsAt: "2035-06-01T08:00:00.000Z",
    stage: "League",
    knockout: false,
  };
  const key = randomUUID();
  const schedule = (fields: object, id = randomUUID() as string) =>
    manager.create(url + "/fixtures", { ...data, ...fields }, id);
  for (const overs of [0, 51, 2.5, "3"]) await schedule({ overs }).expect(400);
  const { id } = (await schedule({}, key).expect(200)).body;
  // Leaving overs out and sending the usual number are the same request.
  expect((await schedule({ overs: usual }, key).expect(200)).body.id).toBe(id);
  await schedule({ overs: usual + 1 }, key).expect(409);
  const second = { startsAt: "2035-06-02T08:00:00.000Z", overs: 3 };
  const long = (await schedule(second).expect(200)).body.id;
  const fixtures = async () =>
    Object.fromEntries(
      (await guest.read(url)).fixtures.map((f) => [f.quickId, f]),
    );
  let list = await fixtures();
  expect(list[id]).toMatchObject({ overs: usual, started: false });
  expect(list[long]).toMatchObject({ overs: 3, started: false });

  const change = (overs: unknown, match = id, by = manager, on = url) =>
    by.post(`${on}/fixtures/${match}/overs`, { overs });
  await change(4, id, guest).expect(401);
  const other = await competition();
  await change(4, id, other.manager, other.url).expect(404);
  await change(0).expect(400);
  await change(2).expect(200);
  list = await fixtures();
  expect([list[id].overs, list[long].overs]).toEqual([2, 3]);
  expect((await manager.read(url)).overs).toBe(usual);

  // The match is really that long, and then stays so.
  const path = "/v1/quick/" + id;
  let revision = 0;
  const ball = (runs: number) =>
    manager.post(path + "/changes", {
      revision,
      change: {
        id: randomUUID(),
        index: revision++,
        ball: {
          bowler: revision > 6 && revision <= 12 ? 1 : 0,
          runs,
          wicket: "none",
          extra: "none",
        },
      },
    });
  // The first ball and a late change cannot both win.
  const [bowled, late] = await Promise.all([ball(1), change(5)]);
  expect(bowled.status).toBe(200);
  expect([200, 409]).toContain(late.status);
  const settled = (await fixtures())[id];
  expect(settled).toMatchObject({
    overs: late.status === 200 ? 5 : 2,
    started: true,
  });
  await change(settled.overs === 5 ? 2 : 5).expect(409);
  await change(settled.overs).expect(200);
  expect((await fixtures())[id].overs).toBe(settled.overs);
});

test("revocation removes fixture write access even for the tournament creator", async () => {
  const { manager, accept, url, guest } = await competition(
    "other",
    "knockout",
  );
  const admin = await browser("admin");
  const home = await accept(team("Forest")),
    away = await accept(team("Plain"));
  const input = {
    home,
    away,
    startsAt: "2035-05-11T08:00:00.000Z",
    stage: "Final",
    knockout: true,
  };
  await manager
    .create(url + "/fixtures", { ...input, knockout: false })
    .expect(400);
  const attempts = await Promise.all([
    manager.create(url + "/fixtures", input),
    manager.create(url + "/fixtures", { ...input, home: away, away: home }),
  ]);
  expect(attempts.map((a) => a.status).sort()).toEqual([200, 409]);
  const id = attempts.find((a) => a.status === 200)!.body.id;
  const path = "/v1/quick/" + id;
  expect((await manager.client.get(path).expect(200)).body.canScore).toBe(true);
  const creator = (await manager.client.get("/v1/session")).body.user.id;
  const eventId = (await manager.read(url)).id;
  await admin.client
    .put("/v1/admin/users/" + creator)
    .set(admin.headers)
    .send({ eventId, role: "organizer", grant: false })
    .expect(200);
  expect((await manager.read(url)).manager).toBe(false);
  expect((await manager.client.get(path).expect(200)).body).toMatchObject({
    owner: false,
    canScore: false,
  });
  await manager.post(path + "/code", {}).expect(403);
  const delivery = {
    revision: 0,
    change: {
      index: 0,
      id: randomUUID(),
      ball: { bowler: 0, wicket: "none", extra: "none", runs: 4 },
    },
  };
  await manager.post(path + "/changes", delivery).expect(403);
  await admin.post(path + "/changes", delivery).expect(200);
  expect((await guest.client.get(path).expect(200)).body.changes).toEqual([
    delivery.change,
  ]);
  expect((await guest.read(url)).standings).toEqual([]);
});

test("an organizer names a captain, who leads only while in the team", async () => {
  const { manager, guest, url, entries, accept } = await competition();
  const kites = await accept({
    ...team("Kites"),
    players: ["Ada", "Bea", "Cal"],
  });
  const path = entries + "/" + kites;
  const nobody = { captain: null, viceCaptain: null, keeper: null };
  const leaders = async () =>
    (await guest.read(url)).teams.find((t) => t.id === kites)!.leaders;
  expect(await leaders()).toEqual(nobody);
  const chosen = { captain: "Bea", viceCaptain: "Ada", keeper: "Bea" };
  await guest.post(path + "/leaders", chosen).expect(401);
  await manager.post(path + "/leaders", chosen).expect(200);
  expect(await leaders()).toEqual(chosen);
  // Nobody else's player, nobody twice, and nothing left out.
  for (const [body, status] of [
    [{ ...chosen, captain: "Zed" }, 409],
    [{ ...chosen, viceCaptain: "Bea" }, 400],
    [{ captain: "Bea" }, 400],
  ] as const)
    await manager.post(path + "/leaders", body).expect(status);
  const rival = await competition("admin");
  await manager
    .post(rival.entries + "/" + kites + "/leaders", chosen)
    .expect(403);
  // One corrected name is the same person. One who left leads no more.
  await manager
    .post(path + "/players", { players: ["Ada", "Beatrix", "Cal"] })
    .expect(200);
  expect(await leaders()).toEqual({
    captain: "Beatrix",
    viceCaptain: "Ada",
    keeper: "Beatrix",
  });
  await manager
    .post(path + "/players", { players: ["Beatrix", "Cal"] })
    .expect(200);
  expect(await leaders()).toEqual({
    captain: "Beatrix",
    viceCaptain: null,
    keeper: "Beatrix",
  });
  await manager.post(path + "/leaders", nobody).expect(200);
  expect(await leaders()).toEqual(nobody);
});

test("after an auction the squad has prices, and only a signed player can be captain", async () => {
  const { manager, guest, url, entries, accept } = await competition();
  const sky = await accept(team("Sky"));
  const hill = await accept(team("Hill"));
  const asha = await accept({ ...player(), name: "Asha" });
  const bela = await accept({ ...player(), name: "Bela" });
  const lead = (id: string, captain: string) =>
    manager.post(entries + "/" + id + "/leaders", {
      captain,
      viceCaptain: null,
      keeper: null,
    });
  await lead(sky, "Sky One").expect(200);
  const room = "/v1/auctions/" + url.split("/").at(-1);
  const act = (data: object) => manager.create(room, data);
  await act({
    action: "setup",
    mode: "hybrid",
    budget: 1000,
    base: 100,
    retention: false,
    bands: [{ from: 0, step: 50 }],
    categories: [],
  }).expect(200);
  // The names a team registered with are not its squad any more.
  const read = async () => guest.read(url);
  expect((await read()).teams.map((t) => t.leaders.captain)).toEqual([
    null,
    null,
  ]);
  await lead(sky, "Sky One").expect(409);
  await act({
    action: "assign",
    version: 1,
    playerId: asha,
    teamId: sky,
    amount: 300,
  }).expect(200);
  await lead(sky, bela).expect(409);
  await lead(hill, asha).expect(409);
  await lead(sky, asha).expect(200);
  const { players, teams } = await read();
  expect(players.map((p) => [p.name, p.teamId, p.price])).toEqual([
    ["Asha", sky, 300],
    ["Bela", null, null],
  ]);
  expect(teams.find((t) => t.id === sky)!.leaders.captain).toBe(asha);
  // Moved to another team, Asha leads neither.
  await act({
    action: "assign",
    version: 2,
    playerId: asha,
    teamId: hill,
    amount: 0,
  }).expect(200);
  const moved = await read();
  expect(moved.teams.map((t) => t.leaders.captain)).toEqual([null, null]);
  expect(moved.players[0].price).toBeNull();
});

test("a second organizer is told about a change instead of undoing it", async () => {
  const { manager, url, entries, accept } = await competition();
  const admin = await browser("admin");
  const kites = await accept({ ...team("Kites"), players: ["Ann", "Bob"] }),
    larks = await accept({ ...team("Larks"), players: ["Cid", "Dee"] }),
    owls = await accept({ ...team("Owls"), players: ["Eve", "Fay"] });
  const at = (id: string) => entries + "/" + id;
  const conflict = async (path: string, body: object, says: string) => {
    const { body: answer } = await admin.post(path, body).expect(409);
    expect(answer.error).toContain(says);
    // Knowing it, the same request may replace it. A repeat changes nothing.
    for (let i = 0; i < 2; i++)
      await admin.post(path, { ...body, seen: answer.changed }).expect(200);
    // An older app sends nothing about it, which still works.
    const { seen: _, ...old } = body as { seen: unknown };
    await admin.post(path, old).expect(200);
  };
  // The team list.
  const seen = ["Ann", "Bob"];
  await manager
    .post(at(kites) + "/players", { players: ["Ann", "Bob", "Gil"], seen })
    .expect(200);
  await conflict(
    at(kites) + "/players",
    { players: ["Ann", "Hal"], seen },
    "Ann, Bob, Gil",
  );
  // The roles.
  const nobody = { captain: null, viceCaptain: null, keeper: null };
  await manager
    .post(at(larks) + "/leaders", { ...nobody, captain: "Cid", seen: nobody })
    .expect(200);
  await conflict(
    at(larks) + "/leaders",
    { ...nobody, captain: "Dee", seen: nobody },
    "captain is Cid",
  );
  // A name, of a team and of a category.
  await manager
    .post(at(owls) + "/name", { name: "Night Owls", seen: "Owls" })
    .expect(200);
  await conflict(
    at(owls) + "/name",
    { name: "Barn Owls", seen: "Owls" },
    "Night Owls",
  );
  const category = async (name: string) =>
    (await manager.post(url + "/categories", { name }).expect(200)).body.id;
  const one = await category("Set 1"),
    two = await category("Set 2");
  const part = (id: string) => url + "/categories/" + id;
  // Players put into another category meanwhile.
  const [p, q] = [
    await accept({
      kind: "player",
      name: "Ivy",
      email: "ivy@example.invalid",
      players: [],
    }),
    await accept({
      kind: "player",
      name: "Jon",
      email: "jon@example.invalid",
      players: [],
    }),
  ];
  await manager
    .post(part(one) + "/players", { add: [p], remove: [], seen: { [p]: null } })
    .expect(200);
  await conflict(
    part(two) + "/players",
    { add: [p, q], remove: [], seen: { [p]: null, [q]: null } },
    "Ivy is now in Set 1",
  );
  await manager
    .post(part(one) + "/name", { name: "First set", seen: "Set 1" })
    .expect(200);
  await conflict(
    part(one) + "/name",
    { name: "Opening set", seen: "Set 1" },
    "First set",
  );
  // A match. Different details are merged, the same one is not.
  const { body } = await manager
    .create(url + "/fixtures", {
      home: kites,
      away: larks,
      startsAt: "2027-01-10T09:00:00.000Z",
      stage: "League",
      knockout: false,
    })
    .expect(200);
  const path = url + "/fixtures/" + body.id;
  const match = async () => (await manager.read(url)).fixtures[0];
  const opened = matchSeen(await match());
  await manager.post(path, { stage: "Opening day", seen: opened }).expect(200);
  await admin.post(path, { overs: 7, seen: opened }).expect(200);
  expect(await match()).toMatchObject({ stage: "Opening day", overs: 7 });
  await conflict(path, { stage: "Finale", seen: opened }, "Opening day");
  expect(await match()).toMatchObject({ stage: "Finale", overs: 7 });
  await manager.post(path, { seen: { invented: 1 } }).expect(400);
  // The refusal names only what was sent, so replacing that says nothing about
  // the overs, which changed as well.
  const now = matchSeen(await match());
  await manager.post(path, { stage: "Last", overs: 9, seen: now }).expect(200);
  const { body: told } = await admin
    .post(path, { stage: "Mine", seen: now })
    .expect(409);
  expect(told.changed).toEqual({ stage: "Last" });
  const merged = nowSeen(now, told.changed);
  await admin.post(path, { stage: "Mine", overs: 5, seen: merged }).expect(409);
  await admin.post(path, { stage: "Mine", seen: merged }).expect(200);
  expect(await match()).toMatchObject({ stage: "Mine", overs: 9 });
  // Lists and plain values are replaced as a whole.
  expect(nowSeen(["a"], ["b"])).toEqual(["b"]);
  expect(nowSeen("a", null)).toBeNull();
  // A guest's name can be longer than a new one may be.
  const long = "Iv" + "y".repeat(88);
  await manager
    .post(at(p) + "/name", { name: "Ivy B", seen: long })
    .expect(409);
});
