import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import {
  battingFirst,
  readScore,
  score,
  type Setup,
  type Change,
  type Ball,
  type Match,
} from "../../packages/contracts/src/quick.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Run through tooling/test.sh with disposable fixtures");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());
const base = "/v1/quick";
const setup: Setup = {
  teams: [
    { name: "Kites", players: ["Ash", "Lee", "Sam"] },
    { name: "Owls", players: ["Rio", "Sky", "Dev"] },
  ],
  overs: 1,
  wide: 2,
  noBall: 1,
  maxOvers: 0,
  freeHit: true,
  lastMan: false,
};
const ball = (
  index: number,
  runs = 0,
  options: Partial<Ball> = {},
): Change => ({
  id: randomUUID(),
  index,
  ball: { bowler: 0, runs, wicket: "none", extra: "none", ...options },
});
const delivery = (revision: number, change: Change) => ({ revision, change });
// Use accounts without a conflicting session count or suspension in the parallel M1 suite.
async function actor(identity?: "other" | "admin") {
  const client = request.agent(app);
  const session = async () =>
    (await client.get("/v1/session").expect(200)).body;
  const initial = await session();
  if (identity)
    await client
      .post("/v1/auth/demo")
      .set("X-CSRF-Token", initial.csrf)
      .send({ identity })
      .expect(200);
  const { csrf, user } = await session();
  const headers = { "X-CSRF-Token": csrf };
  const post = (path: string, body: object) =>
    client.post(path).set(headers).send(body);
  return {
    client,
    headers,
    user,
    post,
    create: (id = randomUUID(), body: Setup = setup) =>
      post(base, body).set("Idempotency-Key", id),
  };
}

test("match creation and scoring serialize simultaneous requests without losing correction history", async () => {
  const owner = await actor("other");
  const key = randomUUID();
  const [a, b] = await Promise.all([
    owner.create(key).expect(200),
    owner.create(key).expect(200),
  ]);
  expect(a.body.id).toBe(b.body.id);
  expect(a.body).toMatchObject({
    owner: true,
    canScore: true,
    setup,
    changes: [],
  });
  await owner.create(key, { ...setup, overs: 2 }).expect(409);
  await owner.create(randomUUID(), { ...setup, overs: 0 }).expect(400);
  const path = base + "/" + a.body.id;
  const list = await owner.client.get(base).expect(200);
  expect(list.body.filter((m: Match) => m.id === a.body.id)).toHaveLength(1);
  const post = (revision: number, c: Change) =>
    owner.post(path + "/changes", delivery(revision, c));
  const original = ball(0, 1);
  await Promise.all([
    post(0, original).expect(200),
    post(0, original).expect(200),
  ]);
  await post(0, { ...original, ball: ball(0, 4).ball }).expect(409);
  const candidates = [ball(1, 4), ball(1, 6)];
  const race = await Promise.all(candidates.map((c) => post(1, c)));
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  const accepted = candidates[race.findIndex((r) => r.status === 200)];
  const correction = ball(0, 2);
  await post(1, correction).expect(409);
  await post(2, ball(2, 7)).expect(400);
  await post(2, correction).expect(200);
  await post(0, original).expect(200);
  const state = (await request(app).get(path).expect(200)).body;
  expect(state.changes).toEqual([original, accepted, correction]);
  const innings = score(state.setup, state.changes).innings[0];
  expect(innings.batters[0].runs).toBe(2 + accepted.ball.runs);
  expect(innings.batters[1].runs).toBe(0);
  expect(innings.legal).toBe(2);
});

test("anonymous readers, unrelated event scorers, rotating single-use codes and revocation", async () => {
  const owner = await actor("admin"),
    outsider = await actor("other"),
    visitor = await actor();
  await visitor.create().expect(401);
  await visitor.client.get(base).expect(401);
  const create = async () =>
    base + "/" + (await owner.create().expect(200)).body.id;
  const path = await create(),
    second = await create();
  const payload = delivery(0, ball(0, 4));
  const changes = path + "/changes";
  await visitor.post(changes, payload).expect(401);
  await outsider.post(changes, payload).expect(403);
  await outsider.post(path + "/code", {}).expect(403);
  await owner.client.post(changes).send(payload).expect(403);
  const issue = async () =>
    (await owner.post(path + "/code", {}).expect(200)).body.code;
  const expired = await issue(),
    code = await issue();
  expect(code).toBeTruthy();
  const join = (value: string) =>
    outsider.post(path + "/join", { code: value });
  await join(expired).expect(403);
  const accepted = await join(code).expect(200);
  expect(accepted.body).toMatchObject({ owner: false, canScore: true });
  await join(code).expect(403);
  await outsider.post(second + "/changes", payload).expect(403);
  await outsider.post(changes, payload).expect(200);
  const pending = await issue();
  await owner.client
    .delete(path + "/code")
    .set(owner.headers)
    .expect(200);
  await join(pending).expect(403);
  await outsider.post(changes, delivery(1, ball(0, 6))).expect(403);
  const publicView = await visitor.client.get(path).expect(200);
  expect(publicView.body).toMatchObject({
    canScore: false,
    owner: false,
    changes: [payload.change],
  });
  for (const secret of [
    owner.user.id,
    outsider.user.id,
    owner.user.email,
    outsider.user.email,
    code,
    pending,
  ])
    expect(publicView.text).not.toContain(secret);
});

test("penalties, free hit across a wide, batting and bowling attribution", () => {
  const opening = [
    ball(0, 4, { extra: "noBall" }),
    ball(1, 0, { extra: "wide" }),
  ];
  expect(score(setup, opening).innings[0]).toMatchObject({
    runs: 7,
    legal: 0,
    extras: 3,
    freeHit: true,
  });
  expect(() =>
    score(setup, [...opening, ball(2, 0, { wicket: "bowled" })]),
  ).toThrow();
  const sequence = [
    ...opening,
    ball(2, 1, { extra: "bye" }),
    ball(3, 0, { wicket: "runOut" }),
  ];
  const first = score(setup, sequence).innings[0];
  expect(first).toMatchObject({
    runs: 8,
    legal: 2,
    wickets: 1,
    extras: 4,
    freeHit: false,
  });
  expect(first.batters[0]).toMatchObject({ runs: 4, fours: 1 });
  expect(first.batters[1].out).toBe("runOut");
  expect(first.bowlers[0]).toMatchObject({ runs: 7, balls: 2, wickets: 0 });
});

test("over transition and bowler constraints survive correction replay", () => {
  const rules = { ...setup, overs: 2, maxOvers: 1 };
  const over = Array.from({ length: 6 }, (_, index) => ball(index));
  expect(score(rules, over).innings[0].striker).toBe(1);
  expect(() => score(rules, [ball(0), ball(1, 2, { bowler: 1 })])).toThrow();
  expect(() => score(rules, [...over, ball(6)])).toThrow();
  const played = [...over, ball(6, 2, { bowler: 1 })];
  expect(score(rules, played).innings[0].runs).toBe(2);
  expect(() =>
    score(rules, [...played, ball(1, 0, { extra: "wide" })]),
  ).toThrow();
});

test("chase closes on winning delivery and reopens on a historical score correction", () => {
  const sequence = [
    ball(0, 2),
    ball(1, 0, { wicket: "caught" }),
    ball(2, 0, { wicket: "bowled" }),
    ball(3, 4),
  ];
  const finished = score(setup, sequence);
  expect(finished.innings[1]).toMatchObject({ start: 3, runs: 4, legal: 1 });
  expect(finished.result).toContain("Owls");
  expect(() => score(setup, [...sequence, ball(4)])).toThrow();
  const reopened = score(setup, [...sequence, ball(0, 6)]);
  expect(reopened.result).toBe("");
  expect(reopened.innings[0].runs).toBe(6);
  expect(reopened.innings[1].runs).toBe(4);
  const solo = score({ ...setup, lastMan: true }, sequence);
  expect(solo.innings).toHaveLength(1);
  expect(solo.innings[0].runs).toBe(6);
});

test("a correction must not transfer an opposing innings delivery to the first team's totals", () => {
  const first = Array.from({ length: 6 }, (_, i) => ball(i, 1));
  const chase = [...first, ball(6, 4)];
  expect(score(setup, chase).innings[1].runs).toBe(4);
  expect(() =>
    score(setup, [...chase, ball(0, 0, { extra: "wide" })]),
  ).toThrow();
  const allOut = [
    ball(0, 0, { wicket: "bowled" }),
    ball(1, 0, { wicket: "caught" }),
    ball(2),
  ];
  expect(score(setup, allOut).innings[1].legal).toBe(1);
  expect(() => score(setup, [...allOut, ball(1)])).toThrow();
});

test("a winning penalty ends the chase before a dismissal can count", () => {
  const innings = [
    ball(0, 1),
    ball(1, 0, { wicket: "caught" }),
    ball(2, 0, { wicket: "bowled" }),
    ball(3, 0, { wicket: "bowled" }),
  ];
  expect(() =>
    score(setup, [
      ...innings,
      ball(4, 0, { extra: "wide", wicket: "stumped" }),
    ]),
  ).toThrow();
  expect(
    score(setup, [...innings, ball(4, 0, { extra: "wide" })]).result,
  ).toContain("Owls");
});

test("saved squads belong to their creator, while public matches freeze the chosen lineup", async () => {
  const path = "/v1/quick-squads";
  const owner = await actor("other"),
    another = await actor("admin");
  const team = {
    ...setup.teams[0],
    players: [...setup.teams[0].players, "Reserve"],
    captain: 1,
  };
  const put = (value: object) =>
    owner.client.put(path).set(owner.headers).send(value);
  await request(app).get(path).expect(401);
  await put({ ...team, captain: 4 }).expect(400);
  await put({ ...team, contact: "forbidden" }).expect(400);
  await Promise.all([put(team).expect(200), put(team).expect(200)]);
  expect((await owner.client.get(path).expect(200)).body).toEqual([team]);
  expect((await another.client.get(path).expect(200)).body).toEqual([]);
  const match = await owner
    .create(randomUUID(), {
      ...setup,
      teams: [{ ...setup.teams[0], captain: 1 }, setup.teams[1]],
    })
    .expect(200);
  await put({ ...team, players: ["New", "Squad"] }).expect(200);
  const publicCard = await request(app)
    .get(base + "/" + match.body.id)
    .expect(200);
  expect(publicCard.body.setup.teams[0]).toEqual({
    ...setup.teams[0],
    captain: 1,
  });
  expect(publicCard.text).not.toContain("Reserve");
});

test("the toss decides who bats first, from the first ball to the Super Over", () => {
  const first = (winner: 0 | 1, chose: "bat" | "bowl") =>
    battingFirst({ toss: { winner, chose } });
  expect([
    first(0, "bat"),
    first(0, "bowl"),
    first(1, "bat"),
    first(1, "bowl"),
    battingFirst({}),
  ]).toEqual([0, 1, 1, 0, 0]);
  const tossed: Setup = {
    ...setup,
    superOver: true,
    toss: { winner: 0, chose: "bowl" },
  };
  // Owls make 6, Kites level it. Then Kites bat first in the Super Over.
  const over = (n: number, runs: number) =>
    Array.from({ length: 6 }, (_, i) => ball(n + i, i ? 0 : runs));
  const level = [...over(0, 6), ...over(6, 6)];
  expect(score(tossed, level).innings.map((i) => i.side)).toEqual([1, 0, 0]);
  const done = readScore(tossed, [...level, ...over(12, 4), ...over(18, 2)]);
  expect(done.innings.map((i) => i.side)).toEqual([1, 0, 0, 1]);
  expect(done.result).toBe("Kites won by 2 runs (Super Over)");
  for (const toss of [
    { winner: 2, chose: "bat" },
    { winner: 0, chose: "field" },
    { winner: 0 },
  ])
    expect(() => score({ ...setup, toss } as Setup, [])).toThrow();
});

test("only a scorer records the toss, only before the first ball, and never moves a ball to the other team", async () => {
  const owner = await actor("other"),
    stranger = await actor("admin").then(() => actor());
  const key = randomUUID();
  const { id } = (await owner.create(key).expect(200)).body as Match;
  const path = base + "/" + id;
  const toss = (winner: number, chose: string, who = owner) =>
    who.post(path + "/toss", { winner, chose });
  expect((await toss(1, "bat", stranger)).status).toBe(401);
  await toss(2, "bat").expect(400);
  await toss(1, "field").expect(400);
  await toss(0, "bat").expect(200);
  // The mistake is put right, and a lost reply is repeated.
  const saved = (await toss(1, "bat").expect(200)).body as Match;
  await toss(1, "bat").expect(200);
  expect(saved.setup).toEqual({ ...setup, toss: { winner: 1, chose: "bat" } });
  expect((await request(app).get(path).expect(200)).body.setup.toss).toEqual({
    winner: 1,
    chose: "bat",
  });
  // Creating the match again under its key still finds it.
  expect((await owner.create(key).expect(200)).body.id).toBe(id);
  // A ball recorded elsewhere as if the first team batted is refused.
  const opening = ball(0, 4);
  await owner.post(path + "/changes", delivery(0, opening)).expect(409);
  await owner
    .post(path + "/changes", { ...delivery(0, opening), first: 1 })
    .expect(200);
  // Its repeat is still recognised, and later balls need no side.
  await owner.post(path + "/changes", delivery(0, opening)).expect(200);
  await owner.post(path + "/changes", delivery(1, ball(1, 1))).expect(200);
  await toss(0, "bat").expect(409);
  await toss(1, "bat").expect(200);
  const match = (await request(app).get(path).expect(200)).body as Match;
  const [innings] = score(match.setup, match.changes).innings;
  expect([innings.side, innings.runs]).toEqual([1, 5]);
});

test("a toss and a first ball at the same moment never disagree", async () => {
  const owner = await actor("other");
  for (let n = 0; n < 4; n++) {
    const { id } = (await owner.create().expect(200)).body as Match;
    const path = base + "/" + id;
    const [toss, first] = await Promise.all([
      owner.post(path + "/toss", { winner: 1, chose: "bat" }),
      owner.post(path + "/changes", delivery(0, ball(0, 4))),
    ]);
    expect([toss.status, first.status].sort()).toEqual([200, 409]);
  }
});

test("an organizer ends a match without a result, and lets it go on", async () => {
  const owner = await actor("other"),
    scorer = await actor("admin").then(() => actor());
  const { id } = (await owner.create().expect(200)).body as Match;
  const path = base + "/" + id;
  const end = (changes: number, reason: string | null, who = owner) =>
    who.post(path + "/no-result", { changes, reason });
  expect((await end(0, "Rain", scorer)).status).toBe(401);
  await owner.post(path + "/changes", delivery(0, ball(0, 4))).expect(200);
  // The organizer had not seen that ball.
  await end(0, "Rain").expect(409);
  await end(1, "x".repeat(81)).expect(400);
  const over = (await end(1, " Rain ").expect(200)).body as Match;
  expect(over.setup.noResult).toBe("Rain");
  expect(readScore(over.setup, over.changes)).toMatchObject({
    result: "No result · Rain",
    abandoned: true,
  });
  // A lost reply is repeated, whatever count it names.
  await end(0, "Rain").expect(200);
  // No new ball, but a wrong one can still be put right.
  await owner.post(path + "/changes", delivery(1, ball(1, 1))).expect(409);
  await owner.post(path + "/changes", delivery(1, ball(0, 6))).expect(200);
  const award = (await owner.client.get(path + "/award").expect(200)).body;
  expect(award).toMatchObject({ finished: false, recommended: null });
  await end(2, null).expect(200);
  await end(2, null).expect(200);
  await owner.post(path + "/changes", delivery(2, ball(1, 1))).expect(200);
  const match = (await request(app).get(path).expect(200)).body as Match;
  expect(match.setup).not.toHaveProperty("noResult");
  expect(score(match.setup, match.changes)).toMatchObject({ result: "" });
  // It never replaces a real result, and a new match has not ended.
  for (let i = 2; i < 6; i++)
    await owner
      .post(path + "/changes", delivery(i + 1, ball(i, 0)))
      .expect(200);
  await owner
    .post(path + "/changes", delivery(7, ball(6, 6, { bowler: 1 })))
    .expect(200);
  await owner
    .post(path + "/changes", delivery(8, ball(7, 6, { bowler: 1 })))
    .expect(200);
  await end(9, "Rain").expect(409);
  await owner.create(randomUUID(), { ...setup, noResult: "Rain" }).expect(400);
});

test("a match from before the bowling rules can end without a result", async () => {
  const owner = await actor("other");
  const { id } = (
    await owner.create(randomUUID(), { ...setup, overs: 3 }).expect(200)
  ).body as Match;
  // Its second over began with the bowler of the first one.
  for (let i = 0; i < 7; i++) {
    const old = ball(i, 0);
    await pool.query(
      "INSERT INTO quick_changes(match_id,revision,actor_id,change_id,ball_index,ball) VALUES($1,$2,$3,$4,$5,$6)",
      [id, i + 1, owner.user.id, old.id, i, old.ball],
    );
  }
  const end = (reason: string | null) =>
    owner.post(base + "/" + id + "/no-result", { changes: 7, reason });
  const { setup: ended } = (await end("Rain").expect(200)).body as Match;
  expect(ended.noResult).toBe("Rain");
  await end(null).expect(200);
});

test("a last ball and an early end at the same moment never disagree", async () => {
  const owner = await actor("other");
  for (let n = 0; n < 4; n++) {
    const { id } = (await owner.create().expect(200)).body as Match;
    const path = base + "/" + id;
    const both = await Promise.all([
      owner.post(path + "/no-result", { changes: 0, reason: "" }),
      owner.post(path + "/changes", delivery(0, ball(0, 4))),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  }
});
