import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import type { Room, Mode } from "../../packages/contracts/src/auction.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  application_name: "auction-test",
});
const app = createApp(pool);
afterAll(() => pool.end());

// M1 concurrently suspends and logs out the shared demo accounts. Seed a
// separate session for each additional bidder, with no global privileges.
async function actor(
  identity: "other" | "admin" | "guest" | "member" = "member",
  server = app,
  resumeToken?: string,
) {
  const client = request.agent(server);
  const session = async () =>
    (await client.get("/v1/session").expect(200)).body;
  const token = resumeToken ?? randomUUID();
  if (identity === "member") {
    if (!resumeToken) {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO users(id,subject,email,name) VALUES($1,$2,$3,'Bidder')",
        [id, "test:" + id, id + "@example.invalid"],
      );
      await pool.query(
        "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
        [createHash("sha256").update(token).digest("hex"), id],
      );
    }
    client.set("Cookie", "cric_session=" + token);
  } else if (identity !== "guest") {
    const initial = await session();
    await client
      .post("/v1/auth/demo")
      .set("X-CSRF-Token", initial.csrf)
      .send({ identity })
      .expect(200);
  }
  const { csrf, user } = await session();
  const post = (url: string, data: object, key: string = randomUUID()) =>
    client
      .post(url)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", key)
      .send(data);
  const read = async (url: string): Promise<Room> =>
    (await client.get(url).expect(200)).body;
  // Resume an existing session with a new client and CSRF token.
  const reconnect = (next: typeof app) => actor(identity, next, token);
  return {
    post,
    read,
    id: user?.id,
    reconnect,
    patch: (url: string, data: object) =>
      client.patch(url).set("X-CSRF-Token", csrf).send(data),
    get: async (url: string) => (await client.get(url).expect(200)).body,
  };
}
type Actor = Awaited<ReturnType<typeof actor>>;

async function fixture(mode: Mode = "hybrid") {
  const manager = await actor("other"),
    guest = await actor("guest"),
    desk = await actor(),
    x = await actor(),
    y = await actor();
  const {
    body: { id },
  } = await manager
    .post("/v1/tournaments", {
      name: "Cup " + randomUUID(),
      format: "league",
      overs: 2,
    })
    .expect(200);
  const entries = "/v1/tournaments/" + id + "/entries",
    url = "/v1/auctions/" + id;
  async function register(name: string, kind = "player", approved = true) {
    const { body } = await guest
      .post(entries, {
        name,
        kind,
        email: randomUUID() + "@example.invalid",
        players: kind === "team" ? [name + " One", name + " Two"] : [],
      })
      .expect(200);
    if (approved)
      await manager
        .post(entries + "/" + body.id + "/review", { status: "approved" })
        .expect(200);
    return body.id as string;
  }
  const X = await register("X", "team"),
    Y = await register("Y", "team"),
    Z = await register("Z", "team"),
    P = await register("P"),
    Q = await register("Q");
  const setup = {
    action: "setup",
    mode,
    budget: 100,
    base: 40,
    retention: true,
    bands: [{ from: 0, step: 5 }],
    categories: [{ playerId: P, category: "Pace" }],
  };
  const read = (who: Actor = guest) => who.read(url);
  const run = (who: Actor, data: object, key?: string) =>
    who.post(url, data, key);
  async function grant(who: Actor, teamId: string | null) {
    const {
      body: { code },
    } = await run(manager, {
      action: "invite",
      teamId,
      expectedVersion: (await read(manager)).version,
    }).expect(200);
    await run(who, { action: "claim", code }).expect(200);
  }
  async function open() {
    await run(manager, setup).expect(200);
    await grant(desk, null);
    await grant(x, X);
    await grant(y, Y);
    await run(desk, {
      action: "present",
      playerId: P,
      version: (await read()).version,
    }).expect(200);
    // A third team holds 40, so either X or Y can legitimately offer 45.
    const { body } = await run(
      desk,
      bid((await read()).version, Z, 40, true),
    ).expect(200);
    return body.version as number;
  }
  const bid = (
    version: number,
    teamId: string,
    amount: number,
    floor = false,
  ) => ({ action: "bid", playerId: P, teamId, amount, version, floor });
  const close = (version: number) => ({
    action: "close",
    version,
    playerId: P,
  });
  return {
    id,
    url,
    manager,
    desk,
    x,
    y,
    guest,
    X,
    Y,
    Z,
    P,
    Q,
    setup,
    read,
    register,
    run,
    grant,
    open,
    bid,
    close,
  };
}

test("only managers configure approved entrants and photo consent is checked on every read", async () => {
  const { id, manager, x, read, register, run, setup, P } = await fixture();
  const pending = await register("Pending", "player", false);
  expect((await read()).players).toEqual([]);
  expect((await read(manager)).players).toHaveLength(2);
  await run(x, setup).expect(403);
  await run(manager, {
    ...setup,
    categories: [{ playerId: pending, category: "Late" }],
  }).expect(400);
  await run(manager, setup).expect(200);
  await register("Late");
  const photo = randomUUID();
  await pool.query(
    "UPDATE guests SET photo=$1, photo_id=$2 WHERE event_id=$3 AND name='P'",
    [Buffer.from("fixture"), photo, id],
  );
  const room = await read();
  expect(room.players).toHaveLength(2);
  expect(room.players[0]).toMatchObject({
    id: P,
    category: "Pace",
    photoUrl: null,
  });
  expect(JSON.stringify(room)).not.toContain("@example.invalid");
  for (const consent of [true, false]) {
    await pool.query("UPDATE guests SET photo_public=$1 WHERE photo_id=$2", [
      consent,
      photo,
    ]);
    expect((await read()).players[0].photoUrl).toBe(
      consent ? "/v1/photos/" + photo : null,
    );
  }
});

test("single-use codes reject expiry, cross-event reuse and concurrent redemption", async () => {
  const { id, X, x, y, manager, run, setup, read } = await fixture();
  const other = await fixture();
  await run(manager, setup).expect(200);
  await other.run(manager, other.setup).expect(200);
  const initial = {
    action: "invite",
    teamId: X,
    expectedVersion: (await read(manager)).version,
  };
  await other.run(manager, initial).expect(400);
  const expired = (await run(manager, initial).expect(200)).body.code;
  await pool.query(
    "UPDATE auction_grants SET expires_at=now() WHERE event_id=$1",
    [id],
  );
  await run(x, { action: "claim", code: expired }).expect(403);
  const key = randomUUID(),
    invite = { ...initial, expectedVersion: (await read(manager)).version };
  const { body } = await run(manager, invite, key).expect(200);
  expect((await run(manager, invite, key).expect(200)).body).toEqual(body);
  const claim = { action: "claim", code: body.code };
  await other.run(x, claim).expect(403);
  const replies = await Promise.all([run(x, claim), run(y, claim)]);
  expect(replies.map((r) => r.status).sort()).toEqual([200, 403]);
  const owner = replies[0].status === 200 ? x : y;
  expect((await other.read(owner)).ownerTeamId).toBeNull();
  expect((await read(owner)).ownerTeamId).toBe(X);
  expect((await read()).access).toEqual([]);
  expect(JSON.stringify(await read(manager))).not.toContain(body.code);
  expect(
    JSON.stringify(
      (await pool.query("SELECT details FROM audit WHERE target_id=$1", [id]))
        .rows,
    ),
  ).not.toContain(body.code);
});

test("stale manager actions cannot displace a replacement owner and original receipts are replayable", async () => {
  const { manager, x, y, X, run, read, setup, grant } = await fixture();
  const admin = await actor("admin");
  await run(manager, setup).expect(200);
  await grant(x, X);
  const reviewed = {
    teamId: X,
    expectedVersion: (await read(manager)).version,
  };
  const invite = { action: "invite", ...reviewed },
    key = randomUUID();
  await run(manager, { action: "invite", teamId: X }).expect(400);
  await run(manager, { action: "revoke", teamId: X }).expect(400);
  const { body } = await run(admin, invite, key).expect(200);
  await run(y, { action: "claim", code: body.code }).expect(200);
  const current = await read(manager);
  await run(manager, invite).expect(409);
  await run(manager, { action: "revoke", ...reviewed }).expect(409);
  expect((await run(admin, invite, key).expect(200)).body).toEqual(body);
  expect(await read(manager)).toEqual(current);
  expect((await read(x)).ownerTeamId).toBeNull();
  expect((await read(y)).ownerTeamId).toBe(X);
  const revoke = {
      action: "revoke",
      teamId: X,
      expectedVersion: current.version,
    },
    revokeKey = randomUUID();
  const revoked = await run(manager, revoke, revokeKey).expect(200);
  await grant(x, X);
  expect((await run(manager, revoke, revokeKey).expect(200)).body).toEqual(
    revoked.body,
  );
  expect((await read(x)).ownerTeamId).toBe(X);
});

test("A1 spectators, role spoofing and revoked operators cannot act or replay receipts", async () => {
  const { manager, desk, guest, x, X, Y, open, run, read, bid, close } =
    await fixture();
  const spectator = await actor();
  const version = await open(),
    proposal = bid(version, X, 45);
  const before = await read();
  await run(guest, proposal).expect(401);
  await run(spectator, proposal).expect(403);
  await run(manager, proposal).expect(403);
  await run(x, bid(version, Y, 45)).expect(403);
  await run(x, bid(version, X, 45, true)).expect(403);
  await run(x, close(version)).expect(403);
  expect(await read()).toEqual(before);
  const key = randomUUID();
  await run(x, proposal, key).expect(200);
  await run(manager, {
    action: "revoke",
    teamId: X,
    expectedVersion: (await read(manager)).version,
  }).expect(200);
  await run(manager, {
    action: "revoke",
    teamId: null,
    expectedVersion: (await read(manager)).version,
  }).expect(200);
  const revoked = await read();
  await run(x, proposal, key).expect(403);
  await run(desk, close(revoked.version)).expect(403);
  expect((await read(x)).ownerTeamId).toBeNull();
  expect((await read(desk)).conductor).toBe(false);
  expect(await read()).toEqual(revoked);
});

// Queue both transactions on one event, alternating which arrives first.
// Reconnect before consuming the held acknowledgement.
async function race(
  id: string,
  left: PromiseLike<request.Response>,
  right: PromiseLike<request.Response>,
  delayLeft: boolean,
  read: () => Promise<Room>,
) {
  const db = await pool.connect();
  const waiting = async () =>
    Number(
      (
        await pool.query(
          "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='auction-test' AND wait_event_type='Lock'",
        )
      ).rows[0].count,
    );
  try {
    await db.query("BEGIN");
    await db.query("SELECT 1 FROM tournaments WHERE event_id=$1 FOR UPDATE", [
      id,
    ]);
    const held = Promise.resolve(delayLeft ? left : right);
    let first: Promise<request.Response>;
    try {
      await expect.poll(waiting, { interval: 10, timeout: 2000 }).toBe(1);
      first = Promise.resolve(delayLeft ? right : left);
      await expect.poll(waiting, { interval: 10, timeout: 2000 }).toBe(2);
    } finally {
      await db.query("ROLLBACK");
    }
    const early = await first;
    const reconnect = await read();
    const late = await held;
    expect(await read()).toEqual(reconnect);
    return delayLeft ? [late, early] : [early, late];
  } finally {
    db.release();
  }
}

test.each([true, false])(
  "A2 two owners bid 45 concurrently, read X response last %s",
  async (delayLeft) => {
    const { id, x, y, X, Y, P, desk, open, run, read, bid, close } =
      await fixture();
    const v = await open();
    const [a, b] = await race(
      id,
      run(x, bid(v, X, 45)),
      run(y, bid(v, Y, 45)),
      delayLeft,
      read,
    );
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const winner = a.status === 200 ? X : Y;
    const current = await read(a.status === 200 ? y : x);
    expect(current.live).toMatchObject({
      amount: 45,
      teamId: winner,
      next: 50,
    });
    expect(current.history[0]).toMatchObject({
      action: "bid",
      version: v + 1,
      teamId: winner,
    });
    await run(desk, close(v + 1)).expect(200);
    const final = await read();
    expect(final.players.find((p) => p.id === P)).toMatchObject({
      status: "sold",
      price: 45,
      teamId: winner,
    });
    for (const team of final.teams)
      expect(team.remaining).toBe(team.id === winner ? 55 : 100);
  },
);

test("A3 reject low, off-step and over-budget bids, allow spending the last point", async () => {
  const { x, X, desk, open, run, read, bid, close } = await fixture();
  const v = await open(),
    before = await read();
  for (const amount of [40, 44, 105])
    await run(x, bid(v, X, amount)).expect(409);
  expect(await read()).toEqual(before);
  await run(x, bid(v, X, 100)).expect(200);
  await run(desk, close(v + 1)).expect(200);
  expect((await read()).teams.find((t) => t.id === X)?.remaining).toBe(0);
});

test("A4 lost bid and sale acknowledgements replay exactly once and reject changed arguments", async () => {
  const { id, x, X, desk, open, run, read, bid, close } = await fixture();
  const v = await open(),
    k = randomUUID(),
    c = randomUUID();
  await run(x, bid(v, X, 45), k).expect(200);
  const replies = await race(
    id,
    run(desk, close(v + 1), c),
    run(desk, close(v + 1), c),
    true,
    read,
  );
  expect(replies.map((r) => r.status)).toEqual([200, 200]);
  expect(replies[0].body).toEqual(replies[1].body);
  expect((await run(x, bid(v, X, 45), k).expect(200)).body.version).toBe(v + 1);
  await run(x, bid(v, X, 50), k).expect(409);
  expect((await run(desk, close(v + 1), c).expect(200)).body.version).toBe(
    v + 2,
  );
  const room = await read();
  expect(room.version).toBe(v + 2);
  expect(room.history.map((h) => h.action)).toEqual([
    "sold",
    "bid",
    "bid",
    "present",
  ]);
  expect(room.teams.find((t) => t.id === X)?.remaining).toBe(55);
  expect(
    (
      await pool.query("SELECT amount FROM auction_sales WHERE event_id=$1", [
        id,
      ])
    ).rows,
  ).toEqual([{ amount: 45 }]);
});

test.each([true, false])(
  "A5 bid races close, observe bid acknowledgement last %s",
  async (delayBid) => {
    const { id, x, X, Z, Q, desk, open, run, read, bid, close } =
      await fixture();
    const v = await open(),
      key = randomUUID(),
      offer = bid(v, X, 45);
    const [b, c] = await race(
      id,
      run(x, offer, key),
      run(desk, close(v)),
      delayBid,
      read,
    );
    expect([b.status, c.status].sort()).toEqual([200, 409]);
    const won = b.status === 200;
    if (won) await run(desk, close(v + 1)).expect(200);
    const room = await read();
    expect(room.history[0]).toMatchObject({
      action: "sold",
      amount: won ? 45 : 40,
      teamId: won ? X : Z,
    });
    await run(desk, {
      action: "present",
      version: room.version,
      playerId: Q,
    }).expect(200);
    const next = await read();
    await run(x, offer, key).expect(b.status);
    await run(x, { ...offer, version: next.version }).expect(409);
    expect(await read()).toEqual(next);
  },
);

test("A6 an interrupted debit rolls back the lot, sale and receipt before retry on a fresh app", async () => {
  const { url, read, open, close } = await fixture();
  const beforeVersion = await open(),
    before = await read(),
    key = randomUUID();
  const admin = await actor("admin");
  await pool.query(`
 CREATE FUNCTION fail_debit() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN RAISE EXCEPTION 'Interrupted debit'; END $$;
 CREATE TRIGGER fail_debit BEFORE UPDATE OF balance ON auction_teams
 FOR EACH ROW EXECUTE FUNCTION fail_debit();
 `);
  try {
    await admin.post(url, close(beforeVersion), key).expect(500);
  } finally {
    await pool.query(
      "DROP TRIGGER fail_debit ON auction_teams; DROP FUNCTION fail_debit()",
    );
  }
  const restarted = createApp(pool);
  expect(await (await actor("guest", restarted)).read(url)).toEqual(before);
  const retry = await actor("admin", restarted);
  await retry.post(url, close(beforeVersion), key).expect(200);
  const room = await read();
  expect(room.version).toBe(beforeVersion + 1);
  expect(room.history[0]).toMatchObject({ action: "sold", amount: 40 });
  expect(room.teams.map((t) => t.remaining)).toEqual([100, 100, 60]);
});

test("A6 unsold charges nothing, permits re-auction, and finish locks the ledger", async () => {
  const { manager, desk, X, P, Q, setup, grant, run, read, bid, close } =
    await fixture("physical");
  await run(manager, setup).expect(200);
  await grant(desk, null);
  const v = (await read()).version;
  await run(desk, { action: "finish", version: v }).expect(409);
  const retain = {
    action: "retain",
    version: v,
    teamId: X,
    playerId: Q,
    amount: 60,
  };
  const key = randomUUID();
  await run(manager, retain, key).expect(200);
  await run(manager, retain, key).expect(200);
  const present = { action: "present", playerId: P, version: v + 1 };
  await run(desk, present).expect(200);
  await run(desk, close(v + 2)).expect(200);
  const unsold = await read();
  expect(unsold.players[0]).toMatchObject({
    status: "unsold",
    teamId: null,
    price: null,
  });
  expect(unsold.players[1]).toMatchObject({
    status: "retained",
    teamId: X,
    price: 60,
  });
  expect(unsold.teams[0].remaining).toBe(40);
  await run(manager, {
    ...retain,
    playerId: P,
    amount: 10,
    version: v + 3,
  }).expect(409);
  await run(desk, { ...present, version: v + 3 }).expect(200);
  await run(desk, bid(v + 4, X, 45, true)).expect(409);
  await run(desk, bid(v + 4, X, 40, true)).expect(200);
  await run(desk, close(v + 5)).expect(200);
  await run(desk, { action: "finish", version: v + 6 }).expect(200);
  await run(desk, { ...present, version: v + 7 }).expect(409);
  expect((await read()).teams[0].remaining).toBe(0);
});

test.each(["online", "physical"] as const)(
  "%s enforces bid source and increment changes across skipped thresholds",
  async (mode) => {
    const { manager, desk, x, X, P, setup, grant, run, read, bid } =
      await fixture(mode);
    await run(manager, {
      ...setup,
      bands: [
        { from: 0, step: 5 },
        { from: 48, step: 10 },
      ],
    }).expect(200);
    await grant(desk, null);
    await grant(x, X);
    const v = (await read()).version;
    await run(desk, { action: "present", playerId: P, version: v }).expect(200);
    const floor = mode === "physical";
    await run(floor ? x : desk, bid(v + 1, X, 60, !floor)).expect(403);
    await run(floor ? desk : x, bid(v + 1, X, 55, floor)).expect(409);
    await run(floor ? desk : x, bid(v + 1, X, 60, floor)).expect(200);
    expect((await read()).live?.next).toBe(70);
  },
);

test.each(["physical", "online", "hybrid"] as const)(
  "%s concurrent full-purse bids persist once across fresh app and connection pools",
  async (mode) => {
    const {
      id,
      manager,
      desk,
      x,
      y,
      X,
      Y,
      P,
      url,
      setup,
      grant,
      run,
      read,
      bid,
      close,
    } = await fixture(mode);
    await run(manager, setup).expect(200);
    await grant(desk, null);
    await grant(x, X);
    await grant(y, Y);
    await run(desk, {
      action: "present",
      playerId: P,
      version: (await read()).version,
    }).expect(200);
    const v = (await read()).version;
    // Two calls from the same desk, two remote owners, or a floor call
    // racing a remote owner, respectively.
    const offers = [
      {
        who: mode === "online" ? x : desk,
        team: X,
        floor: mode !== "online",
        key: randomUUID(),
      },
      {
        who: mode === "physical" ? desk : y,
        team: Y,
        floor: mode === "physical",
        key: randomUUID(),
      },
    ];
    for (const { who, team, floor } of offers)
      await run(who, bid(v, team, 105, floor)).expect(409);
    const [a, b] = offers.map(({ who, team, floor, key }) =>
      run(who, bid(v, team, 100, floor), key),
    );
    const [left, right] = await race(id, a, b, true, read);
    expect([left.status, right.status].sort()).toEqual([200, 409]);
    const winner = offers[left.status === 200 ? 0 : 1];
    const commitKey = randomUUID();
    // Only the database survives replacement of the request handlers and pool.
    for (const settled of [false, true]) {
      const connections = new Pool({
        connectionString: process.env.DATABASE_URL,
      });
      try {
        const server = createApp(connections);
        const bidder = await winner.who.reconnect(server);
        const operator = await desk.reconnect(server);
        const room = await bidder.read(url);
        expect(room.version).toBe(v + (settled ? 2 : 1));
        if (!settled) {
          expect(room.live).toMatchObject({ amount: 100, teamId: winner.team });
          expect(room.teams.every((t) => t.remaining === 100)).toBe(true);
        } else expect(room.live).toBeNull();
        const retry = await bidder
          .post(url, bid(v, winner.team, 100, winner.floor), winner.key)
          .expect(200);
        expect(retry.body.version).toBe(v + 1);
        const receipt = await operator
          .post(url, close(v + 1), commitKey)
          .expect(200);
        expect(receipt.body.version).toBe(v + 2);
      } finally {
        await connections.end();
      }
    }
    const card = await read();
    expect(card.history.map((h) => h.action)).toEqual([
      "sold",
      "bid",
      "present",
    ]);
    expect(card.players.find((p) => p.id === P)).toMatchObject({
      teamId: winner.team,
      price: 100,
    });
    for (const team of card.teams)
      expect(team.remaining).toBe(team.id === winner.team ? 0 : 100);
  },
);

async function lineupFixture() {
  const room = await fixture("physical");
  const {
    id,
    manager,
    desk,
    X,
    Y,
    P,
    Q,
    run,
    grant,
    register,
    setup,
    read,
    bid,
    close,
  } = room;
  const R = await register("R"),
    S = await register("S"),
    bench = await register("Bench"),
    unsold = await register("Unsold");
  const event = "/v1/tournaments/" + id;
  const path = event + "/fixtures";
  const match = {
    home: X,
    away: Y,
    startsAt: "2035-01-02T09:00:00.000Z",
    stage: "League",
    knockout: false,
  };
  const lineups = { home: [Q, P], away: [S, R] };
  const confirmed = {
    ...match,
    lineups,
    reviewedNames: { home: ["Q", "P"], away: ["S", "R"] },
  };
  async function complete() {
    await run(manager, setup).expect(200);
    await grant(desk, null);
    let version = (await read()).version;
    for (const [teamId, playerId] of [
      [X, Q],
      [X, bench],
      [Y, R],
      [Y, S],
    ]) {
      await run(manager, {
        action: "retain",
        amount: 10,
        version: version++,
        teamId,
        playerId,
      }).expect(200);
    }
    await run(desk, {
      action: "present",
      version: version++,
      playerId: P,
    }).expect(200);
    await run(desk, close(version++)).expect(200);
    await run(desk, {
      action: "present",
      version: version++,
      playerId: P,
    }).expect(200);
    await run(desk, bid(version++, X, 40, true)).expect(200);
    await run(desk, close(version++)).expect(200);
    await run(desk, {
      action: "present",
      version: version++,
      playerId: unsold,
    }).expect(200);
    await run(desk, {
      action: "close",
      version: version++,
      playerId: unsold,
    }).expect(200);
    await manager.post(path, match).expect(409);
    await manager.post(path, confirmed).expect(409);
    await run(desk, { action: "finish", version }).expect(200);
  }
  return {
    ...room,
    complete,
    path,
    event,
    match,
    confirmed,
    R,
    S,
    bench,
    unsold,
  };
}

test("confirmed auction order survives scoring and duplicate submission without changing earlier fixture snapshots", async () => {
  const { manager, complete, path, match, confirmed, P, Q } =
    await lineupFixture();
  const old = { ...match, startsAt: "2034-01-02T09:00:00.000Z" };
  const oldKey = randomUUID();
  await manager.post(path, confirmed).expect(400);
  const previous = await manager.post(path, old, oldKey).expect(200);
  await complete();
  expect((await manager.post(path, old, oldKey).expect(200)).body).toEqual(
    previous.body,
  );
  const key = randomUUID();
  const responses = await Promise.all([
    manager.post(path, confirmed, key).expect(200),
    manager.post(path, confirmed, key).expect(200),
  ]);
  expect(responses[0].body.id).toBe(responses[1].body.id);
  await manager
    .post(
      path,
      { ...confirmed, lineups: { ...confirmed.lineups, home: [P, Q] } },
      key,
    )
    .expect(409);
  const card = "/v1/quick/" + responses[0].body.id;
  const change = {
    id: randomUUID(),
    index: 0,
    ball: { bowler: 0, runs: 4, wicket: "none", extra: "none" },
  };
  await manager.post(card + "/changes", { revision: 0, change }).expect(200);
  const reader = request(createApp(pool));
  const current = (await reader.get(card).expect(200)).body;
  expect(current.canScore).toBe(false);
  expect(current.setup.teams).toEqual([
    { name: "X", players: ["Q", "P"] },
    { name: "Y", players: ["S", "R"] },
  ]);
  expect(current.changes).toEqual([change]);
  expect(JSON.stringify(current)).not.toContain(P);
  expect(JSON.stringify(current)).not.toContain("@example.invalid");
  const prior = (await reader.get("/v1/quick/" + previous.body.id).expect(200))
    .body;
  expect(prior.setup.teams).toEqual([
    { name: "X", players: ["X One", "X Two"] },
    { name: "Y", players: ["Y One", "Y Two"] },
  ]);
  expect(prior.changes).toEqual([]);
});

test("finished auction requires an eligible lineup on each side and never substitutes registered players", async () => {
  const {
    complete,
    path,
    manager,
    event,
    match,
    confirmed,
    unsold,
    P,
    Q,
    S,
    Z,
    X,
    Y,
  } = await lineupFixture();
  await complete();
  const foreign = await fixture();
  const { lineups } = confirmed;
  await manager.post(path, match).expect(400);
  await manager.post(path, { ...match, lineups }).expect(400);
  for (const home of [
    [P],
    [P, P],
    [P, S],
    [P, unsold],
    [P, foreign.P],
    [P, X],
    ["P", "Q"],
    Array(16).fill(Q),
  ]) {
    await manager
      .post(path, { ...confirmed, lineups: { ...lineups, home } })
      .expect(400);
  }
  await manager.post(path, { ...confirmed, home: Y, away: X }).expect(400);
  await manager.post(path, { ...confirmed, away: Z }).expect(400);
  await manager
    .post(path, { ...confirmed, lineups: { home: lineups.home } })
    .expect(400);
  const { body } = await request(app).get(event).expect(200);
  expect(body.fixtures).toEqual([]);
  expect(body.auctionSquads).toEqual([]);
  await manager.post(path, confirmed).expect(200);
});

test("only verified event managers or admins schedule auction lineups and see selection data", async () => {
  const { complete, path, event, confirmed, id, desk, x, guest, P, Q, X } =
    await lineupFixture();
  await complete();
  const unverified = await actor();
  await pool.query(
    "INSERT INTO roles(user_id,event_id,role) VALUES($1,$2,'organizer')",
    [unverified.id, id],
  );
  await guest.post(path, confirmed).expect(401);
  for (const viewer of [desk, x, unverified])
    await viewer.post(path, confirmed).expect(403);
  const admin = await actor("admin");
  const { body } = await admin.post(path, confirmed).expect(200);
  expect(body.id).toBeTruthy();
  const read = async (who: Actor) => who.get(event);
  for (const viewer of [guest, desk, x, unverified])
    expect((await read(viewer)).auctionSquads).toEqual([]);
  const details = await read(admin);
  expect(details.auctionFinished).toBe(true);
  expect(details.auctionSquads).toEqual(
    expect.arrayContaining([
      { id: P, name: "P", teamId: X, retained: false },
      { id: Q, name: "Q", teamId: X, retained: true },
    ]),
  );
});

test("a guest rename racing lineup confirmation requires review and cannot rewrite a retried snapshot", async () => {
  const { complete, manager, path, event, id, confirmed, P } =
    await lineupFixture();
  await complete();
  const admin = await actor("admin");
  const review = await manager.get(event);
  const player = review.entries.find((e: { id: string }) => e.id === P);
  const rename = (name: string) =>
    admin
      .patch("/v1/events/" + id + "/guests/" + player.guestId, {
        name,
        photoPublic: false,
      })
      .expect(200);
  expect(review.auctionSquads).toContainEqual(
    expect.objectContaining({ id: P, name: "P" }),
  );
  // Pause the organizer's request before it reads the squad. A second session
  // saves the name while the reviewed request is in flight.
  const lock = await pool.connect();
  const key = randomUUID();
  let stale: Promise<request.Response>;
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT 1 FROM tournaments WHERE event_id=$1 FOR UPDATE", [
      id,
    ]);
    stale = Promise.resolve(manager.post(path, confirmed, key));
    await expect
      .poll(
        async () =>
          (
            await lock.query(
              "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pg_backend_pid()=ANY(pg_blocking_pids(pid))",
            )
          ).rowCount,
        { timeout: 2000, interval: 10 },
      )
      .toBe(1);
    await rename("Updated player");
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  expect((await stale).status).toBe(409);
  const refreshed = await manager.get(event);
  expect(refreshed.fixtures).toEqual([]);
  expect(refreshed.auctionSquads).toContainEqual(
    expect.objectContaining({ id: P, name: "Updated player" }),
  );
  const accepted = {
    ...confirmed,
    reviewedNames: {
      ...confirmed.reviewedNames,
      home: ["Q", "Updated player"],
    },
  };
  const original = await manager.post(path, accepted, key).expect(200);
  await rename("Later player");
  const retry = await manager.post(path, accepted, key).expect(200);
  expect(retry.body).toEqual(original.body);
  await manager
    .post(
      path,
      {
        ...accepted,
        reviewedNames: {
          ...accepted.reviewedNames,
          home: ["Q", "Later player"],
        },
      },
      key,
    )
    .expect(409);
  const card = await request(createApp(pool))
    .get("/v1/quick/" + original.body.id)
    .expect(200);
  expect(card.body.setup.teams[0].players).toEqual(["Q", "Updated player"]);
  expect((await manager.get(event)).fixtures).toHaveLength(1);
});
