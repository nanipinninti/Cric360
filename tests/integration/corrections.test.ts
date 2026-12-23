import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import {
  readScore,
  score,
  type Setup,
  type Change,
  type Ball,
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

const setup: Setup = {
  teams: [
    { name: "Kites", players: ["Ash", "Lee", "Sam"] },
    { name: "Owls", players: ["Rio", "Sky", "Dev"] },
  ],
  overs: 1,
  wide: 1,
  noBall: 1,
  maxOvers: 0,
  freeHit: true,
  lastMan: false,
};
function delivery(
  index: number,
  runs = 0,
  extra: Ball["extra"] = "none",
): Change {
  return {
    id: randomUUID(),
    index,
    ball: { bowler: 0, wicket: "none", runs, extra },
  };
}

async function chase(firstRuns = 0) {
  const owner = request.agent(app);
  const session = async () => (await owner.get("/v1/session").expect(200)).body;
  const initial = await session();
  await owner
    .post("/v1/auth/demo")
    .set("X-CSRF-Token", initial.csrf)
    .send({ identity: "other" })
    .expect(200);
  const { csrf, user } = await session();
  const match = await owner
    .post("/v1/quick")
    .set("X-CSRF-Token", csrf)
    .set("Idempotency-Key", randomUUID())
    .send(setup)
    .expect(200);
  const id = match.body.id,
    path = "/v1/quick/" + id;
  const post = (revision: number, change: Change) =>
    owner
      .post(path + "/changes")
      .set("X-CSRF-Token", csrf)
      .send({ revision, change });
  const opening = Array.from({ length: 11 }, (_, i) =>
    delivery(i, i === 0 ? firstRuns : 0),
  );
  for (const change of opening) await post(change.index, change).expect(200);
  async function verify(...tail: Change[]) {
    for (const reader of [owner, request(app)]) {
      const { body } = await reader.get(path).expect(200);
      expect(body.changes).toEqual([...opening, ...tail]);
      expect(body.canScore).toBe(reader === owner);
    }
  }
  return { id, actor: user.id, post, verify, opening };
}

test.each([
  ["wide", 3],
  ["noBall", 6],
] as const)(
  "%s already wins before additional runs, including duplicate requests and corrections",
  async (extra, runs) => {
    const { post, verify, opening } = await chase();
    const invalid = delivery(11, runs, extra);
    await Promise.all([
      post(11, invalid).expect(400),
      post(11, invalid).expect(400),
    ]);
    await verify();
    const win = delivery(11, 0, extra);
    await Promise.all([post(11, win).expect(200), post(11, win).expect(200)]);
    await post(12, delivery(11, runs, extra)).expect(400);
    await verify(win);
    const final = score(setup, [...opening, win]);
    expect(final.result).toBe("Owls won by 2 wickets");
    expect(final.innings[1]).toMatchObject({ runs: 1, extras: 1, legal: 5 });
    expect(final.innings[1].batters[0].runs).toBe(0);
  },
);

test("a penalty that only ties allows a winning six, but a correction cannot retroactively make the penalty win first", async () => {
  const { post, verify, opening } = await chase(1);
  const six = delivery(11, 6, "noBall");
  await post(11, six).expect(200);
  const final = score(setup, [...opening, six]);
  expect(final.innings[1]).toMatchObject({ runs: 7, extras: 1, legal: 5 });
  expect(final.innings[1].batters[0]).toMatchObject({ runs: 6, sixes: 1 });
  await post(12, delivery(0, 0)).expect(400);
  await verify(six);
  const four = delivery(11, 4);
  await post(12, four).expect(200);
  await verify(six, four);
  expect(score(setup, [...opening, six, four]).innings[1]).toMatchObject({
    runs: 4,
    legal: 6,
    extras: 0,
  });
});

test("a pre-fix match remains readable, retryable and correctable without rewriting history", async () => {
  const { id, actor, post, verify, opening } = await chase();
  const legacy = delivery(11, 6, "noBall");
  // Simulate the exact row an older build could persist without relaxing new write validation.
  await pool.query(
    "INSERT INTO quick_changes(match_id,revision,actor_id,change_id,ball_index,ball) VALUES($1,12,$2,$3,11,$4)",
    [id, actor, legacy.id, legacy.ball],
  );
  await verify(legacy);
  const normalized = readScore(setup, [...opening, legacy]);
  expect(normalized.innings[1]).toMatchObject({ runs: 1, extras: 1, legal: 5 });
  expect(normalized.innings[1].batters[0]).toMatchObject({ runs: 0, sixes: 0 });
  expect(legacy.ball.runs).toBe(6);
  await post(11, legacy).expect(200);
  const repair = delivery(11, 0, "noBall");
  await post(12, repair).expect(200);
  await post(13, delivery(11, 6, "noBall")).expect(400);
  await verify(legacy, repair);
});
