import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import type {
  Career,
  MatchAward,
  TournamentStats,
} from "../../packages/contracts/src/stats.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());

type Identity = "admin" | "other" | "player";
async function browser(identity?: Identity) {
  const client = request.agent(app);
  const session = async () =>
    (await client.get("/v1/session").expect(200)).body;
  if (identity === "player") {
    // A new account per use. Other files sign the shared demo player out.
    const id = randomUUID(),
      sid = randomUUID();
    await pool.query(
      "INSERT INTO users(id,subject,name,email) VALUES($1,$2,'Arun','arun@example.invalid')",
      [id, "demo:" + id],
    );
    await pool.query(
      "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(sid).digest("hex"), id],
    );
    client.jar.setCookie("cric_session=" + sid + "; Path=/v1", "127.0.0.1");
  } else if (identity) {
    const { csrf } = await session();
    await client
      .post("/v1/auth/demo")
      .set("X-CSRF-Token", csrf)
      .send({ identity })
      .expect(200);
  }
  const { csrf, user } = await session();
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
  return { user, send, get };
}
type Browser = Awaited<ReturnType<typeof browser>>;
const profile = (name: string, visible: boolean) => ({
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
});
const setup = (overs = 1) => ({
  teams: [
    { name: "Kites", players: ["Ada", "Bea"] },
    { name: "Owls", players: ["Dan", "Eli"] },
  ],
  overs,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
});
const ball = (fields: object = {}) => ({
  runs: 0,
  extra: "none",
  wicket: "none",
  bowler: 0,
  ...fields,
});
async function newMatch(by: Browser, overs = 1): Promise<string> {
  return (
    await by.send("post", "/quick", setup(overs), randomUUID()).expect(200)
  ).body.id;
}
async function record(by: Browser, id: string, balls: object[], from = 0) {
  for (const [i, fields] of balls.entries())
    await by
      .send("post", "/quick/" + id + "/changes", {
        revision: from + i,
        change: { id: randomUUID(), index: from + i, ball: ball(fields) },
      })
      .expect(200);
}
// Ada scores four. Kites defend it.
const finish = [
  { runs: 4 },
  ...Array.from({ length: 5 }, () => ({})),
  ...Array.from({ length: 6 }, () => ({})),
];

test("match award follows corrections, keeps an override and rejects outsiders", async () => {
  const [owner, stranger, visitor, admin] = await Promise.all([
    browser("other"),
    browser("player"),
    browser(),
    browser("admin"),
  ]);
  const id = await newMatch(owner);
  const url = "/quick/" + id + "/award";
  const read = async (b: Browser): Promise<MatchAward> =>
    (await b.get(url).expect(200)).body;
  expect(await read(visitor)).toMatchObject({
    version: 0,
    finished: false,
    manager: false,
    recommended: null,
    chosen: null,
  });
  const pick = (version: number, player: object | null) => ({
    version,
    player,
  });
  await owner.send("post", url, pick(0, { side: 0, slot: 0 })).expect(409);
  await record(owner, id, finish);
  expect((await read(owner)).recommended).toEqual({
    side: 0,
    slot: 0,
    points: 5,
  });
  await visitor.send("post", url, pick(0, { side: 1, slot: 0 })).expect(401);
  await stranger.send("post", url, pick(0, { side: 1, slot: 0 })).expect(403);
  await owner.send("post", url, pick(0, { side: 1, slot: 9 })).expect(400);
  await owner.send("post", url, pick(0, { side: 2, slot: 0 })).expect(400);
  const choice = pick(0, { side: 1, slot: 1 });
  const saves = await Promise.all([
    owner.send("post", url, choice),
    owner.send("post", url, choice),
  ]);
  // A lost response retried unchanged returns the saved decision once.
  expect(saves.map((r) => r.status)).toEqual([200, 200]);
  expect(await read(visitor)).toMatchObject({
    version: 1,
    chosen: { side: 1, slot: 1 },
    manager: false,
  });
  await admin.send("post", url, pick(0, { side: 0, slot: 0 })).expect(409);
  await owner
    .send("post", "/quick/" + id + "/changes", {
      revision: 12,
      change: { id: randomUUID(), index: 0, ball: ball({ runs: 6 }) },
    })
    .expect(200);
  expect(await read(owner)).toMatchObject({
    recommended: { points: 8 },
    chosen: { side: 1, slot: 1 },
  });
  await admin.send("post", url, pick(1, null)).expect(200);
  expect(await read(visitor)).toMatchObject({ version: 2, chosen: null });
  const history = await pool.query(
    "SELECT count(*)::int AS n FROM match_awards WHERE match_id=$1",
    [id],
  );
  expect(history.rows[0].n).toBe(2);
  await visitor.get("/quick/" + randomUUID() + "/award").expect(404);
});

test("a player code links one place before play, stays private and can be removed", async () => {
  const [owner, player, visitor] = await Promise.all([
    browser("other"),
    browser("player"),
    browser(),
  ]);
  await visitor.send("post", "/me/code", { replace: false }).expect(401);
  await player.send("put", "/profile", profile("Arun", false)).expect(200);
  const { code } = (
    await player.send("post", "/me/code", { replace: false }).expect(200)
  ).body;
  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{10}$/);
  const same = await player.send("post", "/me/code", { replace: false });
  expect(same.body.code).toBe(code);
  const id = await newMatch(owner);
  const url = "/quick/" + id + "/players";
  const slot = { side: 0, slot: 0 };
  await visitor.send("post", url, { ...slot, code }).expect(401);
  await player.send("post", url, { ...slot, code }).expect(403);
  await owner.send("post", url, { ...slot, code: "WRONGCODE2" }).expect(404);
  await owner.send("post", url, { side: 0, slot: 7, code }).expect(400);
  const link = () =>
    owner.send("post", url, { ...slot, code: code.toLowerCase() });
  expect((await link().expect(200)).body).toEqual([
    { ...slot, playerId: null, me: false },
  ]);
  await link().expect(200);
  await owner.send("post", url, { side: 1, slot: 0, code }).expect(409);
  // A private profile is not revealed to spectators.
  expect((await visitor.get(url).expect(200)).body).toEqual([]);
  expect((await player.get(url).expect(200)).body[0].me).toBe(true);
  const career = "/players/" + player.user.id + "/career";
  await visitor.get(career).expect(404);
  await owner.get(career).expect(404);
  const read = async (b: Browser, query = ""): Promise<Career> =>
    (await b.get(career + query).expect(200)).body;
  expect((await read(player)).matches).toEqual([]);
  await record(owner, id, finish);
  const old = await newMatch(owner, 2);
  await record(owner, old, [{ runs: 1 }]);
  await owner
    .send("post", "/quick/" + old + "/players", { ...slot, code })
    .expect(409);
  const mine = await read(player);
  expect(mine).toMatchObject({ own: true, quick: true, overs: [1] });
  expect(mine.line).toMatchObject({ matches: 1, runs: 4, fours: 1 });
  expect(mine.line.best).toEqual({ wickets: 0, runs: 0 });
  expect((await read(player, "?overs=2")).line.matches).toBe(0);
  expect((await read(player, "?event=quick&overs=1")).line.runs).toBe(4);
  expect((await read(player, "?season=2001")).line.innings).toBe(0);
  await player.get(career + "?season=never").expect(400);
  await player.send("put", "/profile", profile("Arun", true)).expect(200);
  expect((await visitor.get(url).expect(200)).body).toEqual([
    { ...slot, playerId: player.user.id, me: false },
  ]);
  expect((await read(visitor)).own).toBe(false);
  expect(JSON.stringify(await read(visitor))).not.toContain(code);
  const next = (
    await player.send("post", "/me/code", { replace: true }).expect(200)
  ).body.code;
  expect(next).not.toBe(code);
  const third = "/quick/" + (await newMatch(owner)) + "/players";
  await owner.send("post", third, { ...slot, code }).expect(404);
  await owner.send("delete", "/me/matches/" + id).expect(200);
  expect((await read(player)).line.matches).toBe(1);
  await player.send("delete", "/me/matches/" + id).expect(200);
  expect((await read(player)).line.matches).toBe(0);
  await player.send("put", "/profile", profile("Arun", false)).expect(200);
});

async function cup(owner: Browser) {
  const id: string = (
    await owner
      .send(
        "post",
        "/tournaments",
        { name: "Cup " + randomUUID(), format: "league", overs: 1 },
        randomUUID(),
      )
      .expect(200)
  ).body.id;
  const entry = async (by: Browser, data: object) => {
    const { body } = await by
      .send(
        "post",
        "/tournaments/" + id + "/entries",
        { email: randomUUID() + "@example.invalid", players: [], ...data },
        randomUUID(),
      )
      .expect(200);
    await owner
      .send("post", "/tournaments/" + id + "/entries/" + body.id + "/review", {
        status: "approved",
      })
      .expect(200);
    return body.id as string;
  };
  return { id, entry };
}

test("tournament leaders, awards and overrides stay scoped to the event", async () => {
  const [owner, stranger, visitor] = await Promise.all([
    browser("other"),
    browser("player"),
    browser(),
  ]);
  const event = await cup(owner);
  const team = (name: string) => ({
    kind: "team",
    name,
    players: ["Sam", name + " Two"],
  });
  const home = await event.entry(visitor, team("Reds"));
  const away = await event.entry(visitor, team("Blues"));
  const url = "/tournaments/" + event.id;
  const read = async (b: Browser): Promise<TournamentStats> =>
    (await b.get(url + "/stats").expect(200)).body;
  expect(await read(visitor)).toMatchObject({
    players: [],
    matches: [],
    finished: false,
    manager: false,
  });
  const match = (
    await owner
      .send(
        "post",
        url + "/fixtures",
        {
          home,
          away,
          stage: "League",
          startsAt: "2031-01-01T10:00:00.000Z",
          knockout: false,
        },
        randomUUID(),
      )
      .expect(200)
  ).body.id;
  await record(owner, match, [
    { runs: 6, shot: "longOn" },
    { wicket: "caught" },
    ...Array.from({ length: 6 }, () => ({})),
  ]);
  const stats = await read(visitor);
  expect(stats.finished).toBe(true);
  expect(stats.uncredited).toBe(1);
  // Two different players share a display name.
  expect(stats.players.filter((p) => p.name === "Sam")).toHaveLength(2);
  const award = (s: TournamentStats, kind: string) =>
    s.awards.find((a) => a.kind === kind)!;
  expect(award(stats, "batting").recommended!.key).toBe(home + ":sam");
  expect(award(stats, "bowling").recommended!.key).toBe(away + ":sam");
  expect(award(stats, "fielding").recommended).toBeNull();
  expect(stats.matches[0]).toMatchObject({ player: "Sam", chosen: false });
  const choose = (b: Browser, version: number, player: string | null) =>
    b.send("post", url + "/awards", { kind: "player", version, player });
  await choose(visitor, 0, home + ":sam").expect(401);
  await choose(stranger, 0, home + ":sam").expect(403);
  await choose(owner, 0, "nobody").expect(400);
  await choose(owner, 0, away + ":blues two").expect(200);
  await choose(owner, 0, away + ":blues two").expect(200);
  await choose(owner, 0, home + ":sam").expect(409);
  expect(award(await read(visitor), "player")).toMatchObject({
    version: 1,
    chosen: away + ":blues two",
  });
  await choose(owner, 1, null).expect(200);
  expect(award(await read(visitor), "player").chosen).toBeNull();
  await visitor.get("/tournaments/" + randomUUID() + "/stats").expect(404);
  expect(JSON.stringify(await read(visitor))).not.toContain("@example");
});

test("a signed-in player entry carries into its auction fixture's statistics", async () => {
  const [owner, player, visitor] = await Promise.all([
    browser("other"),
    browser("player"),
    browser(),
  ]);
  await player.send("put", "/profile", profile("Arun", false)).expect(200);
  const event = await cup(owner);
  const url = "/tournaments/" + event.id;
  const single = (name: string, link?: boolean) => ({
    kind: "player",
    name,
    players: [],
    email: randomUUID() + "@example.invalid",
    ...(link === undefined ? {} : { link }),
  });
  await visitor
    .send("post", url + "/entries", single("Ghost", true), randomUUID())
    .expect(401);
  const key = randomUUID(),
    mine = single("Arun", true);
  const a = await player.send("post", url + "/entries", mine, key).expect(200);
  const b = await player.send("post", url + "/entries", mine, key);
  expect(b.body.id).toBe(a.body.id);
  await visitor.send("post", url + "/entries", mine, key).expect(401);
  const { link: _, ...plain } = mine;
  await player.send("post", url + "/entries", plain, key).expect(409);
  await player
    .send("post", url + "/entries", single("Again", true), randomUUID())
    .expect(409);
  await owner
    .send("post", url + "/entries/" + a.body.id + "/review", {
      status: "approved",
    })
    .expect(200);
  const others = [];
  for (const name of ["Bo", "Cy", "Di"])
    others.push(await event.entry(visitor, single(name)));
  const team = (name: string) => ({
    kind: "team",
    name,
    players: [name + " One", name + " Two"],
  });
  const home = await event.entry(visitor, team("Reds"));
  const away = await event.entry(visitor, team("Blues"));
  const admin = await browser("admin");
  const auction = (data: object) =>
    admin.send("post", "/auctions/" + event.id, data, randomUUID()).expect(200);
  await auction({
    action: "setup",
    mode: "hybrid",
    budget: 100,
    base: 10,
    bands: [{ from: 0, step: 5 }],
    retention: true,
    categories: [],
  });
  const squads: [string, string][] = [
    [home, others[0]],
    [home, a.body.id],
    [away, others[1]],
    [away, others[2]],
  ];
  for (const [teamId, playerId] of squads) {
    const { version } = (await admin.get("/auctions/" + event.id).expect(200))
      .body;
    await auction({ action: "retain", version, teamId, playerId, amount: 10 });
  }
  const { version } = (await admin.get("/auctions/" + event.id)).body;
  await auction({ action: "finish", version });
  const match = (
    await owner
      .send(
        "post",
        url + "/fixtures",
        {
          home,
          away,
          stage: "League",
          startsAt: "2031-01-01T10:00:00.000Z",
          knockout: false,
          lineups: { home: [others[0], a.body.id], away: others.slice(1) },
          reviewedNames: { home: ["Bo", "Arun"], away: ["Cy", "Di"] },
        },
        randomUUID(),
      )
      .expect(200)
  ).body.id;
  expect(
    (await player.get("/quick/" + match + "/players").expect(200)).body,
  ).toEqual([{ side: 0, slot: 1, playerId: null, me: true }]);
  await record(owner, match, [{ runs: 1 }, { runs: 4 }]);
  const career: Career = (
    await player
      .get("/players/" + player.user.id + "/career?event=" + event.id)
      .expect(200)
  ).body;
  expect(career.line).toMatchObject({ matches: 1, runs: 4, balls: 1 });
  expect(career).toMatchObject({ seasons: [2031], quick: false });
  const stats: TournamentStats = (await visitor.get(url + "/stats").expect(200))
    .body;
  expect(stats.players.map((p) => p.key)).toContain("entry:" + a.body.id);
});
