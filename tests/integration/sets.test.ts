import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import type { Room } from "../../packages/contracts/src/auction.js";
import type { Tournament } from "../../packages/contracts/src/tournament.js";
import {
  auctionSets,
  checklist,
  setNames,
  tournamentSets,
  type Ask,
} from "../../packages/contracts/src/sets.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());

async function person({ organizer = false, admin = false } = {}) {
  const id = randomUUID(),
    token = randomUUID();
  await pool.query(
    "INSERT INTO users(id,subject,email,name,organizer,admin) VALUES($1,$2,$3,'Someone',$4,$5)",
    [id, "test:" + id, id + "@example.invalid", organizer, admin],
  );
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), id],
  );
  return visitor("cric_session=" + token, id);
}
async function visitor(cookie?: string, id = "") {
  const client = request.agent(app);
  if (cookie) client.set("Cookie", cookie);
  const { csrf } = (await client.get("/v1/session").expect(200)).body;
  const send = (
    method: "post" | "delete",
    path: string,
    body: object,
    key: string = randomUUID(),
  ) =>
    client[method]("/v1" + path)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", key)
      .send(body);
  return {
    id,
    post: (path: string, body: object, key?: string) =>
      send("post", path, body, key),
    // What the website and the app send.
    ask: (a: Ask, key?: string) =>
      send(a.method === "POST" ? "post" : "delete", a.path, a.body, key),
    room: async (id: string): Promise<Room> =>
      (await client.get("/v1/auctions/" + id).expect(200)).body,
    cup: async (id: string): Promise<Tournament> =>
      (await client.get("/v1/tournaments/" + id).expect(200)).body,
  };
}
type Person = Awaited<ReturnType<typeof visitor>>;

const rules = {
  action: "setup",
  mode: "hybrid",
  budget: 1000,
  base: 100,
  retention: true,
  bands: [{ from: 0, step: 10 }],
  categories: [],
};
async function cup(players: string[], teams = ["Sky", "Hill"]) {
  const manager = await person({ organizer: true });
  const { id } = (
    await manager
      .post("/tournaments", { name: "Set Cup", format: "league", overs: 2 })
      .expect(200)
  ).body;
  const ids: Record<string, string> = {};
  const enter = async (name: string, kind = "player") =>
    (ids[name] = (
      await manager
        .post(`/tournaments/${id}/entries`, { kind, name, players: [] })
        .expect(200)
    ).body.id as string);
  for (const name of teams) await enter(name, "team");
  for (const name of players) await enter(name);
  const path = "/auctions/" + id;
  const run = (who: Person, body: object, key?: string) =>
    who.post(path, body, key);
  const grant = async (who: Person, teamId: string | null) => {
    const { body } = await run(manager, {
      action: "invite",
      teamId,
      expectedVersion: 1,
      seen: null,
    }).expect(200);
    await run(who, { action: "claim", code: body.code }).expect(200);
  };
  const sets = async () => auctionSets(await manager.room(id));
  // Who is where: { "Set 1": "Asha Bela" }
  const places = async () => {
    const room = await manager.room(id);
    return Object.fromEntries(
      setNames(room).map((set) => [
        set,
        room.players
          .filter((p) => p.category === set)
          .map((p) => p.name)
          .join(" "),
      ]),
    );
  };
  return { id, ids, manager, enter, run, grant, sets, places, path };
}
const of = (names: string, ids: Record<string, string>) =>
  names.split(" ").map((n) => ids[n]);

test("sets keep their order from the tournament into the auction, and twenty guests need few requests", async () => {
  const guests = Array.from({ length: 20 }, (_, i) => "G" + (i + 1));
  const c = await cup(guests);
  const desk = async () => tournamentSets(await c.manager.cup(c.id));
  for (const name of ["Set 10", "Set 2", "Marquee", "Spare"])
    await c.manager.ask((await desk()).add(name)).expect(200);
  const names = async () => (await desk()).sets.map((s) => s.name);
  // By name until somebody arranges them.
  expect(await names()).toEqual(["Marquee", "Set 2", "Set 10", "Spare"]);
  const before = await desk();
  const [marquee, two, ten, spare] = before.order.map((s) => s.key);
  const shown = before.order.map((s) => s.key);
  await c.manager
    .ask(before.arrange([ten, marquee, two, spare], shown))
    .expect(200);
  expect(await names()).toEqual(["Set 10", "Marquee", "Set 2", "Spare"]);
  // A new one comes last, and an old screen neither loses nor invents one.
  await c.manager.ask(before.add("Late")).expect(200);
  const admin = await person({ admin: true });
  const { body } = await admin
    .ask(before.arrange([two, ten, marquee, spare], shown))
    .expect(409);
  expect(body.error).toContain(
    "The order is now Set 10, Marquee, Set 2, Spare, Late.",
  );
  await admin
    .ask(before.arrange([two, ten, randomUUID(), marquee, spare], body.changed))
    .expect(200);
  expect(await names()).toEqual([
    "Set 2",
    "Set 10",
    "Marquee",
    "Spare",
    "Late",
  ]);

  // Five at once, then everybody who is left.
  const five = of("G1 G2 G3 G4 G5", c.ids);
  await c.manager
    .ask(
      before.fill(
        ten,
        five,
        [],
        Object.fromEntries(five.map((p) => [p, null])),
      ),
    )
    .expect(200);
  const rest = await desk();
  expect(rest.loose).toHaveLength(15);
  await c.manager
    .ask(
      rest.fill(
        two,
        rest.loose.map((p) => p.id),
        [],
        {},
      ),
    )
    .expect(200);
  expect((await desk()).loose).toEqual([]);

  const early = await c.manager.room(c.id);
  expect(setNames(early)).toEqual([
    "Set 2",
    "Set 10",
    "Marquee",
    "Spare",
    "Late",
  ]);
  expect(checklist(early)).toEqual([
    "Sets without players: Marquee, Spare, Late.",
  ]);
  await c.run(c.manager, rules).expect(200);
  expect(setNames(await c.manager.room(c.id))).toEqual(setNames(early));
  // From here the auction room is the place.
  const late = await c.manager.ask(before.arrange([ten], shown)).expect(409);
  expect(late.body.error).toContain("auction room");
});

test("sets change during a lot without refusing a bid, until their players are presented", async () => {
  const c = await cup(["Asha", "Bela", "Chen", "Dev"]);
  const owner = await person(),
    caller = await person();
  await c.run(c.manager, rules).expect(200);
  await c.grant(caller, null);
  await c.grant(owner, c.ids.Sky);
  const desk = await c.sets();
  await c.manager.ask(desk.add("One")).expect(200);
  await c.manager.ask(desk.add("one ")).expect(200);
  await c.manager.ask(desk.add("Two")).expect(200);
  await c.manager.ask(desk.add("open")).expect(409);
  await c.manager
    .ask(desk.fill("One", of("Asha Bela", c.ids), [], {}))
    .expect(200);
  const price = (set: string, base: number | null, seen: number | null) =>
    desk.edit(set, { base }, { name: set, base: seen });
  await c.manager.ask(price("Two", 1001, null)).expect(400);
  await c.manager.ask(price("Two", 250, null)).expect(200);
  await c.manager.ask(price("One", 60, null)).expect(200);

  let { version } = await c.manager.room(c.id);
  await c
    .run(caller, { action: "present", playerId: c.ids.Asha, version })
    .expect(200);
  version++;
  // The set's own price opens the bidding. The steps stay the auction's.
  expect((await c.manager.room(c.id)).live).toMatchObject({ next: 60 });
  const bid = (amount: number, at: number, floor = false) => ({
    action: "bid",
    playerId: c.ids.Asha,
    teamId: floor ? c.ids.Hill : c.ids.Sky,
    amount,
    version: at,
    floor,
  });
  // Everything an organizer does meanwhile.
  const late = await c.enter("Esha");
  await c.manager.ask(desk.fill("Two", [c.ids.Chen, late], [], {})).expect(200);
  await c.manager
    .ask(desk.arrange(["Two", "One"], ["One", "Two", "Open"]))
    .expect(409);
  await c.manager
    .ask(desk.arrange(["Two", "One"], ["Open", "One", "Two"]))
    .expect(200);
  await c.manager
    .ask(desk.edit("Two", { name: "Spin" }, { name: "Two", base: 250 }))
    .expect(200);
  await c.manager.ask(desk.add("Three")).expect(200);
  await c.run(owner, bid(50, version)).expect(409);
  await c.run(owner, bid(65, version)).expect(409);
  const [first, second] = await Promise.all([
    c.run(owner, bid(60, version)),
    c.manager.ask(desk.fill("Three", [c.ids.Dev], [], {})),
  ]);
  expect([first.status, second.status]).toEqual([200, 200]);
  await c.run(caller, bid(70, version + 1, true)).expect(200);
  // A correction may not go below where this set opens.
  const correct = (amount: number) => ({
    action: "correct",
    version: version + 2,
    playerId: c.ids.Asha,
    teamId: c.ids.Hill,
    amount,
  });
  expect((await c.run(caller, correct(50)).expect(400)).body.error).toContain(
    "60",
  );
  await c.run(caller, correct(60)).expect(200);

  // Asha was presented, so the set stays as it is. Bela can still go.
  for (const refused of [
    desk.fill("Spin", [c.ids.Asha], [], {}),
    desk.fill("One", [], [c.ids.Asha], {}),
    desk.edit("One", { name: "Uno" }, { name: "One", base: 60 }),
    price("One", 70, 60),
    desk.drop("One", 2),
  ])
    expect((await c.manager.ask(refused).expect(409)).body.error).toContain(
      "already presented",
    );
  await c.manager
    .ask(desk.fill("Spin", [c.ids.Bela], [], { [c.ids.Bela]: "One" }))
    .expect(200);
  expect(await c.places()).toEqual({
    Spin: "Bela Chen Esha",
    One: "Asha",
    Three: "Dev",
  });
  await c
    .run(caller, {
      action: "close",
      version: version + 3,
      playerId: c.ids.Asha,
    })
    .expect(200);
  const sold = await c.manager.room(c.id);
  await c.manager.ask(desk.drop("Three", 1)).expect(200);
  await c.manager.ask(desk.drop("Three", 1)).expect(200);
  await c.manager.ask(price("Spin", null, 250)).expect(200);
  const after = await c.manager.room(c.id);
  // No sale, purse, bid or version moved.
  expect(after.version).toBe(sold.version);
  expect(after.history).toEqual(sold.history);
  expect(after.teams).toEqual(sold.teams);
  expect(after.players.find((p) => p.name === "Asha")).toMatchObject({
    category: "One",
    status: "sold",
    price: 60,
  });
  expect(await c.places()).toEqual({
    Spin: "Bela Chen Esha",
    One: "Asha",
    Open: "Dev",
  });
  const { rows } = await pool.query(
    "SELECT action,details FROM audit WHERE target_id=$1 AND action LIKE '%\\_set%' ORDER BY created_at",
    [c.id],
  );
  // Adding the same set again did nothing, so nothing is recorded.
  const count = await pool.query("SELECT 1 FROM audit WHERE target_id=$1", [
    c.id,
  ]);
  await c.manager.ask((await c.sets()).add("One")).expect(200);
  expect(
    (await pool.query("SELECT 1 FROM audit WHERE target_id=$1", [c.id]))
      .rowCount,
  ).toBe(count.rowCount);
  expect(rows.map((r) => r.action)).toContain("auction.order_sets");
  expect(rows.at(-1)).toMatchObject({
    action: "auction.edit_set",
    details: {
      about: "Spin",
      before: { openingPrice: 250 },
      after: { openingPrice: null },
    },
  });
});

test("only the organizer and an administrator arrange sets and playing roles", async () => {
  const c = await cup(["Asha", "Bela"]);
  await c.run(c.manager, rules).expect(200);
  const owner = await person(),
    caller = await person();
  await c.grant(caller, null);
  await c.grant(owner, c.ids.Sky);
  const desk = await c.sets();
  await c.manager.ask(desk.add("One")).expect(200);
  const role = `/tournaments/${c.id}/entries/${c.ids.Asha}/role`;
  const each = [
    desk.add("Two"),
    desk.fill("One", [c.ids.Asha], [], {}),
    desk.arrange(["Open", "One", "Two"], ["Open", "One", "Two"]),
    desk.edit("One", { name: "Uno", base: 50 }, { name: "One", base: null }),
    { path: role, body: { role: "Bowler", seen: null }, method: "POST" },
    desk.drop("Two", 0),
  ] as Ask[];
  const before = await c.manager.room(c.id);
  const strangers = [
    [await visitor(), 401],
    [await person(), 403],
    [await person({ organizer: true }), 403],
    [owner, 403],
    [caller, 403],
  ] as const;
  for (const [who, status] of strangers)
    for (const a of each)
      expect([a.path, a.body, (await who.ask(a)).status]).toEqual([
        a.path,
        a.body,
        status,
      ]);
  expect(await c.manager.room(c.id)).toEqual(before);
  const admin = await person({ admin: true });
  for (const a of each) await admin.ask(a).expect(200);
  const room = await (await visitor()).room(c.id);
  expect(room.sets).toEqual([
    { name: "Open", base: null },
    { name: "Uno", base: 50 },
  ]);
  expect(room.players[0]).toMatchObject({
    name: "Asha",
    category: "Uno",
    playingRole: "Bowler",
  });
  expect(room.waiting).toEqual([]);
  // A team has no playing role, and only the known ones exist.
  await admin
    .post(role.replace(c.ids.Asha, c.ids.Sky), { role: "Bowler" })
    .expect(404);
  await admin.post(role, { role: "Captain" }).expect(400);
  expect(
    (await c.manager.post(role, { role: "Batter", seen: null }).expect(409))
      .body,
  ).toMatchObject({ changed: "Bowler" });
  await c.manager.post(role, { role: null, seen: "Bowler" }).expect(200);
});

test("two organizers never undo each other's sets, and a repeated request counts once", async () => {
  const c = await cup(["Asha", "Bela", "Chen"]);
  const admin = await person({ admin: true });
  await c.run(c.manager, rules).expect(200);
  const desk = await c.sets();
  for (const name of ["One", "Two"])
    await c.manager.ask(desk.add(name)).expect(200);
  const conflict = async (a: Ask, text: string) => {
    const { body } = await admin.ask(a).expect(409);
    expect(body.error).toContain(text);
    return body.changed;
  };
  const both = of("Asha Bela", c.ids);
  const [asha, bela] = both;
  const seen = { [asha]: null, [bela]: null };
  const move = desk.fill("One", both, [], seen);
  const key = randomUUID();
  await c.manager.ask(move, key).expect(200);
  const now = await conflict(
    desk.fill("Two", both, [], seen),
    "Asha is now in One. Bela is now in One.",
  );
  expect(now).toEqual({ [asha]: "One", [bela]: "One" });
  expect((await c.places()).Two).toBe("");
  await admin.ask(desk.fill("Two", both, [], now)).expect(200);
  // The lost answer is asked for again. It does not move them back.
  await c.manager.ask(move, key).expect(200);
  expect(await c.places()).toMatchObject({ One: "", Two: "Asha Bela" });
  // Somebody who left the set meanwhile stays where they are.
  await admin.ask(desk.fill("One", [], both, {})).expect(200);
  expect((await c.places()).Two).toBe("Asha Bela");

  const price = (base: number, was: number | null) =>
    desk.edit("Two", { base }, { name: "Two", base: was });
  await c.manager.ask(price(200, null)).expect(200);
  expect(await conflict(price(300, null), "now 200 points")).toEqual({
    base: 200,
  });
  await admin.ask(price(300, 200)).expect(200);
  // A new name does not touch the new price, and the old name is gone.
  await c.manager
    .ask(desk.edit("Two", { name: "Pace" }, { name: "Two", base: null }))
    .expect(200);
  await conflict(price(400, 300), "renamed or deleted");
  await c.manager
    .ask(desk.edit("Pace", { name: "one" }, { name: "Pace", base: null }))
    .expect(409);
  expect(
    (await c.sets()).sets.map((s) => [s.name, s.base, s.members.length]),
  ).toEqual([
    ["One", null, 0],
    ["Pace", 300, 2],
  ]);
  expect(await conflict(desk.drop("Pace", 0), "Pace now has 2 players")).toBe(
    2,
  );
  await admin.ask(desk.drop("Pace", 2)).expect(200);
  expect(await c.places()).toEqual({ Open: "Asha Bela Chen", One: "" });
  // Two at the same moment: one order wins, the other is told.
  const order = (await c.sets()).order.map((s) => s.key);
  const reversed = [...order].reverse();
  await c.manager.ask(desk.add("Six")).expect(200);
  const three = [...order, "Six"];
  const answers = await Promise.all([
    c.manager.ask(desk.arrange([...reversed, "Six"], three)),
    admin.ask(desk.arrange(["Six", ...order], three)),
  ]);
  expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
});

test("an auction from before sets had an order works as it did, also with the earlier server", async () => {
  const c = await cup(["Asha", "Bela", "Chen"]);
  const named = {
    ...rules,
    categories: [
      { playerId: c.ids.Asha, category: "Set 10" },
      { playerId: c.ids.Bela, category: "Set 2" },
    ],
  };
  await c.run(c.manager, named).expect(200);
  // The earlier server wrote no list.
  await pool.query("UPDATE auctions SET sets='[]' WHERE event_id=$1", [c.id]);
  const room = await c.manager.room(c.id);
  expect(room.sets).toEqual(
    ["Open", "Set 2", "Set 10"].map((name) => ({ name, base: null })),
  );
  // The first change keeps that order. An older app still names a new set.
  const late = await c.enter("Dev");
  const other = await c.enter("Esha");
  await c
    .run(c.manager, { action: "add", players: [late], category: "Set 3" })
    .expect(200);
  await c.manager
    .ask((await c.sets()).fill("Set 2", [other], [], { [other]: null }))
    .expect(200);
  expect(await c.places()).toEqual({
    Open: "Chen",
    "Set 2": "Bela Esha",
    "Set 3": "Dev",
    "Set 10": "Asha",
  });
  // A reset removes the auction's sets with it.
  const { version } = await c.manager.room(c.id);
  await c.manager
    .ask({ path: c.path, body: { version }, method: "DELETE" })
    .expect(200);
  expect(await c.places()).toEqual({ Open: "Asha Bela Chen Dev Esha" });
});

test("the checklist tells what the room really lacks", async () => {
  const c = await cup(["Asha", "Bela", "Chen"], ["Sky", "Hill", "Lake"]);
  const check = async () => checklist(await c.manager.room(c.id));
  const few = "3 players for 3 teams. A match needs 2 on each side.";
  expect(await check()).toEqual([few]);
  await c
    .run(c.manager, { ...rules, budget: 150, bands: [{ from: 0, step: 10 }] })
    .expect(200);
  const desk = await c.sets();
  await c.manager.ask(desk.add("One")).expect(200);
  await c.manager.ask(desk.add("Two")).expect(200);
  await c.manager.ask(desk.fill("One", [c.ids.Asha], [], {})).expect(200);
  await c.enter("Dev");
  expect(await check()).toEqual([
    "2 players have no set and are listed as Open.",
    "Sets without players: Two.",
    "1 player of the tournament is not in the auction yet.",
    few,
    "Nobody has the auctioneer role yet.",
    "Teams without an owner: Hill, Lake, Sky.",
    "The purse is too small for 2 players at the lowest opening price, 100 pts: Hill, Lake, Sky.",
  ]);
  // The copy on a phone has no roles, and must not claim that owners miss.
  const saved = { ...(await c.manager.room(c.id)), access: undefined };
  expect(checklist(saved as never).join()).not.toMatch(/owner|auctioneer/);
  // An invitation nobody used is not an owner yet.
  await c
    .run(c.manager, {
      action: "invite",
      teamId: c.ids.Hill,
      expectedVersion: 1,
      seen: null,
    })
    .expect(200);
  await c.grant(await person(), c.ids.Sky);
  await c.grant(await person(), null);
  await c.manager
    .ask(desk.edit("One", { base: 150 }, { name: "One", base: null }))
    .expect(200);
  const { version } = await c.manager.room(c.id);
  for (const [i, team] of ["Sky", "Hill", "Lake"].entries())
    await c
      .run(c.manager, {
        action: "retain",
        teamId: c.ids[team],
        playerId: i ? await poolIn(c, team) : c.ids.Bela,
        amount: 60,
        version: version + i,
      })
      .expect(200);
  const notes = await check();
  expect(notes).toContain("Teams without an owner: Hill, Lake.");
  expect(notes).toContain("No team can pay the opening price of: One.");
  expect(notes).not.toContain(few);
});
async function poolIn(c: Awaited<ReturnType<typeof cup>>, team: string) {
  const id = await c.enter("Kept " + team);
  await c.run(c.manager, { action: "add", players: [id] }).expect(200);
  return id;
}
