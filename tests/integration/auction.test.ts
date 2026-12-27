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
    put: (url: string, data: object) =>
      client.put(url).set("X-CSRF-Token", csrf).send(data),
    del: (url: string, data: object) =>
      client.delete(url).set("X-CSRF-Token", csrf).send(data),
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

test("the auctioneer takes back or corrects a bid, also to a lower price, and the sale follows", async () => {
  const f = await fixture();
  const { manager, desk, guest, x, X, Y, Z, P, run, read, bid, close } = f;
  await f.open();
  const v = async () => (await read()).version;
  const call = async (team: string, amount: number) =>
    run(desk, bid(await v(), team, amount, true)).expect(200);
  const fix = async (teamId: string, amount: number, who = desk) =>
    run(who, {
      action: "correct",
      version: await v(),
      playerId: P,
      teamId,
      amount,
    });
  const undo = async (who = desk) =>
    run(who, { action: "undo", version: await v(), playerId: P });
  const live = async () => {
    const { live, history } = await read();
    return [
      live!.teamId,
      live!.amount,
      live!.next,
      history.filter((e) => e.action === "bid").map((e) => e.amount),
    ];
  };
  // Z has 40.
  await call(X, 45);
  await call(Y, 50);
  for (const [who, status] of [
    [guest, 401],
    [x, 403],
    [manager, 403],
  ] as const) {
    expect((await undo(who)).status).toBe(status);
    expect((await fix(X, 45, who)).status).toBe(status);
  }
  // The wrong team was tapped.
  expect((await fix(X, 50)).status).toBe(200);
  expect(await live()).toEqual([X, 50, 55, [50, 45, 40]]);
  expect((await read()).history[0].action).toBe("correct");
  expect((await fix(X, 50)).status).toBe(409);
  // Too high, so everything at or above the right price goes.
  expect((await fix(Y, 45)).status).toBe(200);
  expect(await live()).toEqual([Y, 45, 50, [45, 40]]);
  // Too low, and off the usual steps.
  expect((await fix(Y, 62)).status).toBe(200);
  expect(await live()).toEqual([Y, 62, 67, [62, 40]]);
  expect((await fix(Y, 39)).status).toBe(400);
  expect((await fix(Y, 101)).status).toBe(409);
  expect((await fix(randomUUID(), 60)).status).toBe(400);
  // One step back at a time, until nothing is left. A lost reply is harmless.
  const request = { action: "undo", version: await v(), playerId: P },
    key = randomUUID();
  await run(desk, request, key).expect(200);
  await run(desk, request, key).expect(200);
  expect(await live()).toEqual([Z, 40, 45, [40]]);
  expect((await undo()).status).toBe(200);
  expect(await live()).toEqual([null, 0, 40, []]);
  expect((await undo()).status).toBe(409);
  // Two corrections of the same bid cannot both count.
  await call(X, 40);
  const same = { action: "undo", version: await v(), playerId: P };
  const twice = await Promise.all([run(desk, same), run(desk, same)]);
  expect(twice.map((r) => r.status).sort()).toEqual([200, 409]);
  await call(X, 40);
  await call(Y, 45);
  expect((await fix(X, 45)).status).toBe(200);
  await run(desk, close(await v())).expect(200);
  const room = await read();
  expect(room.players.find((p) => p.id === P)).toMatchObject({
    status: "sold",
    teamId: X,
    price: 45,
  });
  expect(room.teams.map((t) => t.remaining).sort()).toEqual([100, 100, 55]);
});

test("nobody can touch an owner's bid in an online auction", async () => {
  const { manager, desk, x, X, P, grant, run, read, bid, setup } =
    await fixture("online");
  await run(manager, setup).expect(200);
  await grant(desk, null);
  await grant(x, X);
  const v = async () => (await read()).version;
  await run(desk, { action: "present", playerId: P, version: await v() });
  await run(x, bid(await v(), X, 40)).expect(200);
  for (const action of ["undo", "correct"])
    await run(desk, {
      action,
      version: await v(),
      playerId: P,
      ...(action === "correct" ? { teamId: X, amount: 40 } : {}),
    }).expect(403);
});

test("an organizer adds players to a running auction and puts anyone into any team, also afterwards", async () => {
  const f = await fixture();
  const { manager, desk, guest, x, X, Y, P, Q, run, read, bid, close } = f;
  const version = await f.open();
  const late = await f.register("Late"),
    free = await f.register("Free"),
    pending = await f.register("Pending", "player", false);
  expect((await read(manager)).waiting.map((p) => p.name)).toEqual([
    "Free",
    "Late",
  ]);
  expect((await read()).waiting).toEqual([]);
  const add = (players: string[], who = manager, category?: string) =>
    run(who, { action: "add", players, category });
  await add([late], guest).expect(401);
  await add([late], x).expect(403);
  await add([late], desk).expect(403);
  await add([late, pending]).expect(409);
  await add([late, randomUUID()]).expect(409);
  expect((await read(manager)).waiting).toHaveLength(2);
  // It never refuses the bid that is being called.
  await add([late], manager, "Pace").expect(200);
  await add([late]).expect(200);
  await run(desk, bid(version, X, 45, true)).expect(200);
  const who = async (id: string) =>
    (await read()).players.find((p) => p.id === id);
  expect(await who(late)).toMatchObject({
    status: "available",
    category: "Pace",
  });
  const put = async (
    playerId: string,
    teamId: string | null,
    amount = 0,
    by = manager,
  ) =>
    (
      await run(by, {
        action: "assign",
        version: (await read()).version,
        playerId,
        teamId,
        amount,
      })
    ).status;
  // The leading team's purse is spoken for until the lot closes.
  expect(await put(Q, X, 10)).toBe(409);
  await run(desk, close((await read()).version)).expect(200);
  for (const [by, status] of [
    [guest, 401],
    [x, 403],
    [desk, 403],
  ] as const)
    expect(await put(Q, X, 10, by)).toBe(status);
  const purse = async (id: string) =>
    (await read()).teams.find((t) => t.id === id)!.remaining;
  expect([await purse(X), await purse(Y)]).toEqual([55, 100]);
  // The sale went to the wrong team at the wrong price.
  expect(await put(P, Y, 30)).toBe(200);
  expect([await purse(X), await purse(Y)]).toEqual([100, 70]);
  expect(await who(P)).toMatchObject({ status: "sold", teamId: Y, price: 30 });
  // The same team can pay up to what it gets back.
  expect(await put(P, Y, 101)).toBe(409);
  expect(await put(P, Y, 100)).toBe(200);
  expect(await purse(Y)).toBe(0);
  // Free of charge, and straight from outside the auction.
  expect(await put(free, Y)).toBe(200);
  expect(await who(free)).toMatchObject({ teamId: Y, price: 0 });
  expect(await put(pending, Y)).toBe(400);
  expect(await put(Q, randomUUID())).toBe(400);
  // Taken back, the player can be presented again.
  expect(await put(P, null)).toBe(200);
  expect(await put(P, null)).toBe(409);
  expect(await purse(Y)).toBe(100);
  expect(await who(P)).toMatchObject({ status: "unsold", teamId: null });
  for (const id of [P, late, Q]) {
    await run(desk, {
      action: "present",
      playerId: id,
      version: (await read()).version,
    }).expect(200);
    await run(desk, {
      action: "close",
      playerId: id,
      version: (await read()).version,
    }).expect(200);
  }
  await run(desk, {
    action: "finish",
    version: (await read()).version,
  }).expect(200);
  // Squads can still be completed, and the auction stays finished.
  expect(await put(Q, X, 15)).toBe(200);
  expect((await read()).finished).toBe(true);
  await add([late]).expect(409);
  const cup = await manager.get("/v1/tournaments/" + f.id);
  expect(cup.auctionSquads).toEqual([
    { id: free, teamId: Y, name: "Free", retained: false },
    { id: Q, teamId: X, name: "Q", retained: false },
  ]);
  // Every purse still equals its budget less what its squad cost.
  const room = await read();
  for (const t of room.teams)
    expect(
      t.remaining +
        room.players
          .filter((p) => p.teamId === t.id)
          .reduce((n, p) => n + p.price!, 0),
    ).toBe(100);
});

test("names and squads are locked while the auction runs, and lineups follow the squads until the first ball", async () => {
  const f = await fixture();
  const { manager, desk, guest, x, X, Y, P, Q, run, read, close } = f;
  const cup = "/v1/tournaments/" + f.id;
  const rename = (id: string, name: string) =>
    manager.post(`${cup}/entries/${id}/name`, { name });
  const roster = (players: string[]) =>
    manager.post(`${cup}/entries/${X}/players`, { players });
  const state = async () => {
    const t = await manager.get(cup);
    return [t.auction, t.auctionRuns, t.auctionFinished];
  };
  const R = await f.register("R"),
    S = await f.register("S"),
    late = await f.register("Late");
  expect(await state()).toEqual([false, false, false]);
  await rename(P, "Pat").expect(200);
  const version = await f.open();
  expect(await state()).toEqual([true, true, false]);
  await rename(P, "Peter").expect(409);
  await rename(X, "Xenon").expect(409);
  await roster(["A", "B"]).expect(409);
  const { guestId } = (await manager.get(cup)).entries.find(
    (e: { id: string }) => e.id === P,
  );
  const guests = `/v1/events/${f.id}/guests/${guestId}`;
  await manager
    .patch(guests, { name: "Peter", photoPublic: false })
    .expect(409);
  await manager.patch(guests, { name: "Pat", photoPublic: false }).expect(200);
  await run(desk, close(version)).expect(200);
  const v = async () => (await read()).version;
  for (const playerId of (await read()).players
    .filter((p) => p.status === "available")
    .map((p) => p.id))
    for (const action of ["present", "close"])
      await run(desk, { action, playerId, version: await v() }).expect(200);
  await run(desk, { action: "finish", version: await v() }).expect(200);
  expect(await state()).toEqual([true, false, true]);
  await rename(P, "Peter").expect(200);

  const put = async (playerId: string, teamId: string | null) =>
    run(manager, {
      action: "assign",
      version: await v(),
      playerId,
      teamId,
      amount: 0,
    }).expect(200);
  for (const [player, team] of [
    [P, X],
    [Q, X],
    [R, Y],
    [S, Y],
  ])
    await put(player, team);
  // Q asked to count matches in the own statistics.
  await pool.query("UPDATE tournament_entries SET user_id=$1 WHERE id=$2", [
    x.id,
    Q,
  ]);
  const { id } = (
    await manager
      .post(cup + "/fixtures", {
        home: X,
        away: Y,
        startsAt: "2035-01-01T09:00:00.000Z",
        stage: "League",
        knockout: false,
        lineups: { home: [P, Q], away: [R, S] },
        reviewedNames: { home: ["Peter", "Q"], away: ["R", "S"] },
      })
      .expect(200)
  ).body;
  const match = "/v1/quick/" + id;
  const url = `${cup}/fixtures/${id}/lineups`;
  const linked = async () =>
    (
      await pool.query(
        "SELECT side,slot FROM match_players WHERE match_id=$1 AND user_id=$2",
        [id, x.id],
      )
    ).rows;
  expect(await linked()).toEqual([{ side: 0, slot: 1 }]);
  await manager.post(match + "/toss", { winner: 1, chose: "bat" }).expect(200);
  // Spectators see the match, never the entries behind it.
  expect((await guest.get(cup)).fixtures[0].lineups).toBeNull();
  expect((await manager.get(cup)).fixtures[0].lineups.home).toEqual([P, Q]);

  // An account linked by hand to P, and one that was taken off again: S.
  await pool.query("UPDATE tournament_entries SET user_id=$1 WHERE id=$2", [
    desk.id,
    S,
  ]);
  await pool.query(
    "INSERT INTO match_players(match_id,side,slot,user_id) VALUES($1,0,0,$2)",
    [id, f.y.id],
  );
  // P moves to the other side, and a new player takes the place.
  await put(P, Y);
  await put(late, X);
  const change = (
    home: string[],
    away: string[],
    names: { home: string[]; away: string[] },
    who = manager,
  ) => who.post(url, { lineups: { home, away }, reviewedNames: names });
  const names = { home: ["Q", "Late"], away: ["S", "Peter", "R"] };
  await change([Q, late], [S, P, R], names, guest).expect(401);
  await change([Q, late], [S, P, R], names, x).expect(403);
  await change([P, Q], [R, S], names).expect(400);
  await change([Q, late], [S, P, R], {
    ...names,
    home: ["Q", "Early"],
  }).expect(409);
  await manager.post(url, {}).expect(400);
  await change([Q, late], [S, P, R], names).expect(200);
  await change([Q, late], [S, P, R], names).expect(200);
  const { setup } = await manager.get(match);
  expect(setup.teams).toEqual([
    { name: "X", players: names.home },
    { name: "Y", players: names.away },
  ]);
  expect(setup.toss).toEqual({ winner: 1, chose: "bat" });
  expect((await manager.get(cup)).fixtures[0].lineups).toEqual({
    home: [Q, late],
    away: [S, P, R],
  });
  // The statistics follow the player to the new place.
  expect(await linked()).toEqual([{ side: 0, slot: 0 }]);
  const links = await pool.query(
    "SELECT user_id,side,slot FROM match_players WHERE match_id=$1 AND user_id=ANY($2)",
    [id, [f.y.id, desk.id]],
  );
  expect(links.rows).toEqual([{ user_id: f.y.id, side: 1, slot: 1 }]);
  await manager
    .post(match + "/players", { side: 0, slot: 0, code: null, name: "Peter" })
    .expect(409);
  // A ball recorded while the old lineup was on the screen.
  await manager
    .post(match + "/changes", {
      revision: 0,
      first: 1,
      players: [
        ["Peter", "Q"],
        ["R", "S"],
      ],
      change: {
        id: randomUUID(),
        index: 0,
        ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
      },
    })
    .expect(409);
  await manager
    .post(match + "/changes", {
      revision: 0,
      first: 1,
      players: [names.home, names.away],
      change: {
        id: randomUUID(),
        index: 0,
        ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
      },
    })
    .expect(200);
  // The repeat of a saved change is no error after the first ball.
  await change([Q, late], [S, P, R], names).expect(200);
  await change([late, Q], [S, P, R], {
    ...names,
    home: ["Late", "Q"],
  }).expect(409);
  expect((await manager.get(match)).setup).toEqual(setup);
});

test("a match keeps its players, links and followers right through edits and deletion", async () => {
  const f = await fixture();
  const { manager, desk, guest, x, y, X, Y, Z, P, Q, run, read } = f;
  const cup = "/v1/tournaments/" + f.id;
  const [R, S, T, U] = [
    await f.register("R"),
    await f.register("S"),
    await f.register("T"),
    await f.register("U"),
  ];
  await run(manager, { ...f.setup, categories: [] }).expect(200);
  const v = async () => (await read()).version;
  for (const [playerId, teamId] of [
    [P, X],
    [Q, X],
    [R, Y],
    [S, Y],
    [T, Z],
    [U, Z],
  ])
    await run(manager, {
      action: "assign",
      version: await v(),
      playerId,
      teamId,
      amount: 0,
    }).expect(200);
  await f.grant(desk, null);
  await run(desk, { action: "finish", version: await v() }).expect(200);
  await pool.query("UPDATE tournament_entries SET user_id=$1 WHERE id=$2", [
    x.id,
    P,
  ]);
  for (const [who, team] of [
    [desk, Y],
    [y, Z],
  ] as const)
    await pool.query(
      "INSERT INTO follows(user_id,kind,target_id) VALUES($1,'team',$2)",
      [who.id, team],
    );
  const add = async (startsAt: string) =>
    (
      await manager
        .post(cup + "/fixtures", {
          home: X,
          away: Y,
          startsAt,
          stage: "League",
          knockout: false,
          lineups: { home: [P, Q], away: [R, S] },
          reviewedNames: { home: ["P", "Q"], away: ["R", "S"] },
        })
        .expect(200)
    ).body.id as string;
  const id = await add("2035-01-01T09:00:00.000Z");
  await add("2035-01-02T09:00:00.000Z");
  const url = `${cup}/fixtures/${id}`;
  const match = "/v1/quick/" + id;
  const shown = async () =>
    (await manager.get(cup)).fixtures.find(
      (g: { quickId: string }) => g.quickId === id,
    );
  const notes = async (who: Actor) =>
    (
      await pool.query(
        "SELECT title,path,read_at IS NOT NULL AS read FROM notifications WHERE user_id=$1 ORDER BY created_at,title",
        [who.id],
      )
    ).rows;
  await manager.post(match + "/toss", { winner: 0, chose: "bowl" }).expect(200);

  // Who may, and what is refused.
  await guest.post(url, { stage: "Final" }).expect(401);
  await x.post(url, { stage: "Final" }).expect(403);
  await manager.post(url, { knockout: true }).expect(400);
  await manager.post(url, { away: X }).expect(400);
  await manager.post(url, { away: Z }).expect(400);
  await manager.post(url, { surprise: 1 }).expect(400);
  await manager.post(url, { startsAt: "2035-01-02T09:00:00.000Z" }).expect(409);
  expect((await shown()).startsAt).toBe("2035-01-01T09:00:00.000Z");

  // A new time keeps the toss, the lineups and the links.
  await manager
    .post(url, { startsAt: "2035-01-03T10:00:00+01:00" })
    .expect(200);
  await manager.post(url, { startsAt: "2035-01-03T09:00:00.000Z" }).expect(200);
  expect(await shown()).toMatchObject({
    startsAt: "2035-01-03T09:00:00.000Z",
    lineups: { home: [P, Q], away: [R, S] },
  });
  expect((await manager.get(match)).setup.toss).toBeTruthy();
  const moved = (await notes(desk)).filter((n) => /new time/.test(n.title));
  expect(moved).toHaveLength(1);

  // Z replaces X and Y moves to the other side of the card.
  const swap = {
    home: Z,
    away: X,
    lineups: { home: [U, T], away: [Q, P] },
    reviewedNames: { home: ["U", "T"], away: ["Q", "P"] },
  };
  await manager.post(url, swap).expect(200);
  await manager.post(url, swap).expect(200);
  const { setup } = await manager.get(match);
  expect(setup.teams).toEqual([
    { name: "Z", players: ["U", "T"] },
    { name: "X", players: ["Q", "P"] },
  ]);
  expect(setup.toss).toBeUndefined();
  const links = async () =>
    (
      await pool.query(
        "SELECT side,slot,user_id FROM match_players WHERE match_id=$1",
        [id],
      )
    ).rows;
  expect(await links()).toEqual([{ side: 1, slot: 1, user_id: x.id }]);
  for (const who of [desk, y])
    expect(
      (await notes(who)).filter((n) => n.title === "X v Y is now Z v X"),
    ).toHaveLength(1);

  // After the first ball only the time and stage move.
  await manager.post(url, { overs: 1 }).expect(200);
  await manager
    .post(match + "/changes", {
      revision: 0,
      change: {
        id: randomUUID(),
        index: 0,
        ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
      },
    })
    .expect(200);
  await manager.post(url, swap).expect(200);
  await manager.post(url, { overs: 2 }).expect(409);
  await manager.post(url, { home: Y }).expect(409);
  await manager
    .post(url, { stage: "Decider", startsAt: "2035-01-04T09:00:00.000Z" })
    .expect(200);
  expect(await shown()).toMatchObject({
    stage: "Decider",
    startsAt: "2035-01-04T09:00:00.000Z",
    changes: 1,
    overs: 1,
  });

  // Followers were told the new teams last. The earlier news is settled, and a
  // corrected time of a match under way tells nobody.
  const news = (await notes(y)).filter((n) => /new time|is now/.test(n.title));
  expect(news.map((n) => [n.title, n.read])).toEqual([
    ["X v Y is now Z v X", false],
  ]);
  expect(
    (await notes(desk))
      .filter((n) => /new time|is now/.test(n.title))
      .map((n) => n.read)
      .sort(),
  ).toEqual([false, true]);

  // A role without verified organizer status runs no auctioned tournament.
  // Not the shared account: other files create tournaments with it meanwhile.
  const helper = await actor();
  await pool.query(
    "INSERT INTO roles(user_id,event_id,role) SELECT $1,event_id,'organizer' FROM tournament_fixtures WHERE quick_id=$2",
    [helper.id, url.split("/").pop()],
  );
  await helper.post(url, { stage: "Mine" }).expect(403);
  await helper.post(url + "/overs", { overs: 3 }).expect(403);
  await helper.del(url, { changes: 1 }).expect(403);

  // Deleting names the score that was seen.
  const del = (who: Actor, path: string, data: object) => who.del(path, data);
  await del(guest, url, { changes: 1 }).expect(401);
  await del(x, url, { changes: 1 }).expect(403);
  await del(manager, url, {}).expect(400);
  await del(manager, url, { changes: 0 }).expect(409);
  await del(manager, match, { changes: 1 }).expect(409);
  expect(await shown()).toBeTruthy();
  await del(manager, url, { changes: 1 }).expect(200);
  await del(manager, url, { changes: 1 }).expect(200);
  expect(await shown()).toBeUndefined();
  await request(app).get(match).expect(404);
  expect((await manager.get(cup)).fixtures).toHaveLength(1);
  expect(await links()).toEqual([]);
  const left = await notes(y);
  expect(left.filter((n) => n.title === "Z v X was deleted")).toHaveLength(1);
  expect(left.filter((n) => /is now/.test(n.title) && !n.read)).toEqual([]);
  // No message opens a match that is gone.
  expect(left.some((n) => n.path === "card/" + id)).toBe(false);

  // Teams without a match can leave a tournament again, unless auctioned.
  const quick = (
    await x
      .post("/v1/quick", {
        ...setup,
        teams: [
          { name: "Oak", players: ["A", "B"] },
          { name: "Elm", players: ["C", "D"] },
        ],
      })
      .expect(200)
  ).body.id;
  await del(y, "/v1/quick/" + quick, { changes: 0 }).expect(403);
  await del(x, "/v1/quick/" + quick, { changes: 0 }).expect(200);
  await del(x, "/v1/quick/" + quick, { changes: 0 }).expect(200);
  await request(app)
    .get("/v1/quick/" + quick)
    .expect(404);
});

test("everyone sees who plays for which team, before and after the auction", async () => {
  const f = await fixture();
  const { manager, guest, X, P, Q, run } = f;
  const cup = "/v1/tournaments/" + f.id;
  await f.register("Hidden", "team", false);
  // Without an auction a team is the names it registered.
  const before = await guest.get(cup);
  expect(before.teams.map((t: { players: string[] }) => t.players)).toEqual([
    ["X One", "X Two"],
    ["Y One", "Y Two"],
    ["Z One", "Z Two"],
  ]);
  expect(JSON.stringify(before)).not.toContain("Hidden");
  expect(JSON.stringify(before)).not.toContain("@example.invalid");
  await run(manager, f.setup).expect(200);
  await run(manager, {
    action: "assign",
    version: (await f.read()).version,
    playerId: Q,
    teamId: X,
    amount: 0,
  }).expect(200);
  // Afterwards it is who it signed, and never the old list.
  const after = await guest.get(cup);
  expect(after.teams.flatMap((t: { players: string[] }) => t.players)).toEqual(
    [],
  );
  expect(after.players).toEqual([
    { id: P, name: "P", photoUrl: null, teamId: null, price: null },
    { id: Q, name: "Q", photoUrl: null, teamId: X, price: null },
  ]);
});

test("an auction can be set up again until the first player is presented", async () => {
  const f = await fixture();
  const { manager, desk, x, guest, url, X, P, Q, run, read } = f;
  await run(manager, f.setup).expect(200);
  await f.grant(desk, null);
  const v = async () => (await read()).version;
  await run(manager, {
    action: "retain",
    version: await v(),
    playerId: Q,
    teamId: X,
    amount: 40,
  }).expect(200);
  await run(manager, {
    action: "assign",
    version: await v(),
    playerId: P,
    teamId: X,
    amount: 0,
  }).expect(200);
  const version = await v();
  const signed = () =>
    pool.query("SELECT 1 FROM notifications WHERE starts_with(key,$1)", [
      "sale:" + f.id,
    ]);
  await pool.query(
    "INSERT INTO notifications(user_id,key,kind,title,body,path) VALUES($1,$2,'auction','Signed','Signed','auction')",
    [x.id, `sale:${f.id}:${Q}`],
  );
  await guest.del(url, { version }).expect(401);
  await x.del(url, { version }).expect(403);
  await desk.del(url, { version }).expect(403);
  await manager.del(url, { version: version - 1 }).expect(409);
  await manager.del(url, { version }).expect(200);
  await manager.del(url, { version }).expect(200);
  expect((await signed()).rowCount).toBe(0);
  const cup = await manager.read("/v1/tournaments/" + f.id);
  expect([cup.auction, cup.teams.length, cup.players.length]).toEqual([
    false,
    3,
    2,
  ]);
  // A late team joins, the purse is another one, and nobody kept a role.
  await f.register("W", "team");
  const again = await run(manager, { ...f.setup, budget: 500 }).expect(200);
  const room = await read(desk);
  // A late request from before the reset fits nothing in the new auction.
  expect([again.body.version, room.version]).toEqual([
    version + 1,
    version + 1,
  ]);
  await manager.del(url, { version }).expect(409);
  await manager.del(url, { version: 1 }).expect(409);
  expect(room.conductor).toBe(false);
  expect(room.teams.map((t) => t.remaining)).toEqual([500, 500, 500, 500]);
  expect(room.players.every((p) => !p.teamId)).toBe(true);
  await f.grant(desk, null);
  await run(desk, {
    action: "present",
    playerId: P,
    version: await v(),
  }).expect(200);
  await manager.del(url, { version: await v() }).expect(409);
  expect((await read()).live?.playerId).toBe(P);
});

test("a tournament is edited by its organizers and deleted by its creator with everything in it", async () => {
  const f = await fixture();
  const { manager, desk, x, y, guest, X, Y, run } = f;
  const cup = "/v1/tournaments/" + f.id;
  const other = await fixture();
  const { name } = await manager.read(cup);
  await guest.post(cup, { name: "New" }).expect(401);
  await x.post(cup, { name: "New" }).expect(403);
  await manager.post(cup, { name: " " }).expect(400);
  await manager.post(cup, { overs: 0 }).expect(400);
  await manager.post(cup, { open: false }).expect(400);
  const match = async (startsAt: string, knockout: boolean) =>
    (
      await manager
        .post(cup + "/fixtures", {
          home: X,
          away: Y,
          startsAt,
          stage: "One",
          knockout,
        })
        .expect(200)
    ).body.id as string;
  const league = await match("2035-01-01T09:00:00.000Z", false);
  await manager.post(cup, { format: "knockout" }).expect(409);
  await manager.post(cup, { format: "custom", overs: 7 }).expect(200);
  const knock = await match("2035-01-02T09:00:00.000Z", true);
  await manager.post(cup, { format: "round-robin" }).expect(409);
  await manager.post(cup, { name: "New name" }).expect(200);
  await manager.post(cup, { name: "New name" }).expect(200);
  const view = await manager.read(cup);
  expect([view.name, view.format, view.overs, view.canDelete]).toEqual([
    "New name",
    "custom",
    7,
    true,
  ]);
  expect(view.fixtures.map((g: { overs: number }) => g.overs)).toEqual([2, 7]);

  // Fill every table that belongs to it.
  await manager
    .post(`/v1/quick/${league}/changes`, {
      revision: 0,
      change: {
        id: randomUUID(),
        index: 0,
        ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
      },
    })
    .expect(200);
  await manager.post(`/v1/quick/${knock}/code`, {}).expect(200);
  await manager.post(cup + "/categories", { name: "Pace" }).expect(200);
  await pool.query(
    "INSERT INTO quick_scorers(match_id,user_id) VALUES($1,$2)",
    [league, x.id],
  );
  await pool.query(
    "INSERT INTO match_players(match_id,side,slot,user_id) VALUES($1,0,0,$2)",
    [league, x.id],
  );
  await pool.query(
    "INSERT INTO match_awards(match_id,version,side,slot,actor_id) VALUES($1,1,0,0,$2)",
    [league, manager.id],
  );
  await pool.query(
    "INSERT INTO tournament_awards(event_id,kind,version,actor_id) VALUES($1,'player',1,$2)",
    [f.id, manager.id],
  );
  await pool.query(
    "INSERT INTO logos(event_id,team_id) VALUES($1,NULL),($1,$2)",
    [f.id, X],
  );
  await pool.query(
    "INSERT INTO follows(user_id,kind,target_id) VALUES($1,'event',$2),($3,'team',$4)",
    [x.id, f.id, y.id, X],
  );
  await pool.query(
    "INSERT INTO notifications(user_id,key,kind,title,body,path) VALUES($1,'old:'||$2,'match','Old','Old','card/'||$2)",
    [x.id, league],
  );
  await f.open();
  await run(desk, f.close((await f.read()).version)).expect(200);
  // Another organizer may edit it, but not delete it.
  await pool.query("UPDATE users SET organizer=true WHERE id=$1", [y.id]);
  await pool.query(
    "INSERT INTO roles(event_id,user_id,role) VALUES($1,$2,'organizer')",
    [f.id, y.id],
  );
  await y.post(cup, { overs: 5 }).expect(200);
  expect((await y.read(cup)).canDelete).toBe(false);
  await y.del(cup, { name: "New name" }).expect(403);
  await x.del(cup, { name: "New name" }).expect(403);
  await guest.del(cup, { name: "New name" }).expect(401);
  await manager.del(cup, { name }).expect(409);
  await manager.del(cup, {}).expect(400);
  expect((await manager.read(cup)).fixtures).toHaveLength(2);
  await manager.del(cup, { name: " new NAME " }).expect(200);
  await manager.del(cup, { name: "New name" }).expect(200);
  await request(app).get(cup).expect(404);
  await request(app).get(f.url).expect(404);
  await request(app)
    .get("/v1/quick/" + league)
    .expect(404);

  // Nothing is left in any table that points to a tournament or its matches.
  const { rows } = await pool.query(
    "SELECT table_name AS t,column_name AS c FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('event_id','match_id','quick_id')",
  );
  for (const { t, c } of rows)
    expect(
      (
        await pool.query(`SELECT 1 FROM ${t} WHERE ${c}=ANY($1::uuid[])`, [
          [f.id, league, knock],
        ])
      ).rowCount,
      t,
    ).toBe(0);
  for (const who of [x, y])
    expect(
      (
        await pool.query(
          "SELECT title,path FROM notifications WHERE user_id=$1",
          [who.id],
        )
      ).rows,
    ).toEqual([{ title: "New name was deleted", path: "tournaments" }]);
  expect(
    (
      await pool.query(
        "SELECT 1 FROM events WHERE id=$1 UNION ALL SELECT 1 FROM follows WHERE target_id IN ($1,$2)",
        [f.id, X],
      )
    ).rowCount,
  ).toBe(0);
  // Organizer access outlives the tournament, and can still be taken away.
  const organizes = async () =>
    (await pool.query("SELECT organizer FROM users WHERE id=$1", [y.id]))
      .rows[0].organizer;
  expect(await organizes()).toBe(true);
  const admin = await actor("admin");
  await admin
    .put("/v1/admin/users/" + y.id, {
      eventId: other.id,
      role: "organizer",
      grant: false,
    })
    .expect(200);
  expect(await organizes()).toBe(false);
  // The neighbour is untouched.
  expect(
    (await other.manager.read("/v1/tournaments/" + other.id)).teams,
  ).toHaveLength(3);
});

test("a reset or a deletion at the same moment as other work leaves one clear outcome", async () => {
  for (let n = 0; n < 6; n++) {
    const f = await fixture();
    const { manager, desk, x, X, Y, P, url, run, read } = f;
    const cup = "/v1/tournaments/" + f.id;
    const { name } = await manager.read(cup);
    const { body: match } = await manager
      .post(cup + "/fixtures", {
        home: X,
        away: Y,
        startsAt: "2035-01-01T09:00:00.000Z",
        stage: "One",
        knockout: false,
      })
      .expect(200);
    await run(manager, f.setup).expect(200);
    await f.grant(desk, null);
    const { version } = await read();
    const [reset, present] = await Promise.all([
      manager.del(url, { version }),
      run(desk, { action: "present", playerId: P, version }),
    ]);
    // A reset ends the auctioneer's role, so the loser may also hear 403.
    expect([
      [200, 403],
      [200, 409],
      [409, 200],
    ]).toContainEqual([reset.status, present.status]);
    expect(!!(await read()).live).toBe(present.status === 200);

    const answers = await Promise.all([
      manager.del(cup, { name }),
      manager.del(cup, { name }),
      manager.post(`/v1/quick/${match.id}/changes`, {
        revision: 0,
        change: {
          id: randomUUID(),
          index: 0,
          ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
        },
      }),
      manager.post(cup + "/entries", {
        kind: "team",
        name: "Late",
        players: [],
      }),
      manager.post(`/v1/events/${f.id}/guests`, { name: "Late guest" }),
    ]);
    const states = answers.map((a) => a.status);
    expect(states.slice(0, 2)).toEqual([200, 200]);
    for (const state of states.slice(2)) expect(state).toBeLessThan(500);
    await x.del(cup, { name }).expect(200);
    await request(app).get(cup).expect(404);
    expect(
      (await pool.query("SELECT 1 FROM guests WHERE event_id=$1", [f.id]))
        .rowCount,
    ).toBe(0);
  }
});

test("a first ball and a deletion at the same moment never leave half a match", async () => {
  const f = await fixture();
  const { manager } = f;
  const cup = "/v1/tournaments/" + f.id;
  for (let i = 0; i < 6; i++) {
    const { id } = (
      await manager
        .post(cup + "/fixtures", {
          home: f.X,
          away: f.Y,
          startsAt: `2035-01-0${i + 1}T09:00:00.000Z`,
          stage: "League",
          knockout: false,
        })
        .expect(200)
    ).body;
    const [ball, gone] = await Promise.all([
      manager.post(`/v1/quick/${id}/changes`, {
        revision: 0,
        change: {
          id: randomUUID(),
          index: 0,
          ball: { runs: 1, extra: "none", wicket: "none", bowler: 0 },
        },
      }),
      manager.del(`${cup}/fixtures/${id}`, { changes: 0 }),
    ]);
    expect([
      [200, 409],
      [404, 200],
    ]).toContainEqual([ball.status, gone.status]);
    const { rowCount } = await pool.query(
      "SELECT 1 FROM quick_changes WHERE match_id=$1",
      [id],
    );
    expect(rowCount).toBe(ball.status === 200 ? 1 : 0);
  }
});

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
  const review = await manager.read(event);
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
  const refreshed = await manager.read(event);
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
  expect((await manager.read(event)).fixtures).toHaveLength(1);
});

test("an invitation or a claimed code during a lot does not refuse the next bid", async () => {
  const { manager, x, y, X, Y, open, run, read, bid } = await fixture();
  const admin = await actor("admin"),
    fresh = await actor();
  const version = await open();
  const grant = async (teamId: string) =>
    (await read(manager)).access.find((g) => g.teamId === teamId)?.id ?? null;
  const replace = (teamId: string, seen: string | null) => ({
    action: "invite",
    teamId,
    seen,
    // Bids go on while this is open, so the version is no longer the newest.
    expectedVersion: version,
  });
  const before = await grant(Y);
  expect(before).toBeTruthy();
  await run(x, bid(version, X, 45)).expect(200);
  const { body } = await run(manager, replace(Y, before)).expect(200);
  // Two organizers replace the same assignment: only the first one wins.
  await run(admin, replace(Y, before)).expect(409);
  const invited = await grant(Y);
  expect(invited).not.toBe(before);
  await run(fresh, { action: "claim", code: body.code }).expect(200);
  // A claimed code is another assignment, so nobody is displaced unseen.
  await run(admin, replace(Y, invited)).expect(409);
  await run(y, bid(version + 1, Y, 50)).expect(403);
  await run(fresh, bid(version + 1, Y, 50)).expect(200);
  expect((await read()).live).toMatchObject({ amount: 50, teamId: Y });
  expect((await read()).access).toEqual([]);
});

test("an older app, which only knows the version, still displaces nobody unseen", async () => {
  const { manager, X, open, run, read } = await fixture();
  const version = async () => (await read(manager)).version;
  const invite = (expectedVersion: number, more = {}) => ({
    action: "invite",
    teamId: X,
    expectedVersion,
    ...more,
  });
  const claim = async (code: string) => {
    const owner = await actor();
    await run(owner, { action: "claim", code }).expect(200);
    return owner;
  };
  await open();
  const next = await run(manager, invite(await version())).expect(200);
  // During a lot a claim leaves the version alone, so that bids go on.
  const seen = await version();
  const owner = await claim(next.body.code);
  expect(await version()).toBe(seen);
  expect((await run(manager, invite(seen)).expect(409)).body.error).toContain(
    "Access may have changed",
  );
  expect((await read(owner)).ownerTeamId).toBe(X);
  // It reads the room again, and then the same action works.
  expect(await version()).toBe(seen + 1);
  await run(manager, invite(seen)).expect(409);
  await run(manager, invite(seen + 1)).expect(200);
  expect((await read(owner)).ownerTeamId).toBeNull();
  // Two of its own changes in a row need no second look.
  await run(manager, invite(await version())).expect(200);
  // A newer app replaced it meanwhile.
  const before = await version();
  const grant = (await read(manager)).access.find((g) => g.teamId === X)!;
  await run(manager, invite(before, { seen: grant.id })).expect(200);
  await run(await actor("admin"), invite(before)).expect(409);
  // Without a player on the stage a claim counts as a change like any other.
  const calm = await fixture();
  await calm.run(calm.manager, calm.setup).expect(200);
  const now = async () => (await calm.read(calm.manager)).version;
  const early = await calm
    .run(calm.manager, { ...invite(await now()), teamId: calm.X })
    .expect(200);
  const waiting = await now();
  await calm
    .run(await actor(), { action: "claim", code: early.body.code })
    .expect(200);
  expect(await now()).toBe(waiting + 1);
  await calm
    .run(calm.manager, { ...invite(waiting), teamId: calm.X })
    .expect(409);
});
