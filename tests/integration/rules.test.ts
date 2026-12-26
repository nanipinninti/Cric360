import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  score,
  readScore,
  type Setup,
  type Change,
  type Ball,
} from "../../packages/contracts/src/quick.js";

const setup: Setup = {
  teams: [
    { name: "Kites", players: ["Ada", "Bea", "Cal"], captain: 0 },
    { name: "Owls", players: ["Dan", "Eli", "Flo", "Gus"], captain: 3 },
  ],
  overs: 1,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
};

function ball(index: number, runs = 0, fields: Partial<Ball> = {}): Change {
  return {
    index,
    id: randomUUID(),
    ball: { runs, extra: "none", wicket: "none", bowler: 0, ...fields },
  };
}
const dots = (count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => ball(i + start));

test("a single completes the chase even when three runs are entered, without mutating history", () => {
  const changes = [...dots(11), ball(11, 3)];
  for (const replay of [score, readScore]) {
    const state = replay(setup, changes);
    expect(state.balls[11].runs).toBe(1);
    expect(state.innings[1]).toMatchObject({ runs: 1, extras: 0, legal: 6 });
    expect(state.innings[1].batters[0]).toMatchObject({ runs: 1, balls: 6 });
    expect(state.innings[1].bowlers[0]).toMatchObject({ runs: 1, balls: 6 });
    expect(state.result).toContain("Owls");
  }
  expect(changes[11].ball.runs).toBe(3);
  const revised = score(setup, [...changes, ball(0, 4)]);
  expect(revised.innings[1].runs).toBe(3);
  expect(revised.result).toContain("Kites");
});

test.each([4, 6])(
  "a winning boundary of %i is distinct from completed runs",
  (runs) => {
    const boundary = score(setup, [...dots(6), ball(6, runs)]).innings[1];
    expect(boundary.runs).toBe(runs);
    expect(boundary.batters[0]).toMatchObject({
      runs,
      fours: +(runs === 4),
      sixes: +(runs === 6),
    });
    const running = score(setup, [
      ...dots(6),
      ball(6, runs, { kind: "completed" }),
    ]).innings[1];
    expect(running.batters[0]).toMatchObject({ runs: 1, fours: 0, sixes: 0 });
    const opening = score(setup, [ball(0, runs, { kind: "completed" })])
      .innings[0];
    expect(opening.batters[0]).toMatchObject({ runs, fours: 0, sixes: 0 });
  },
);

test("an overthrow boundary counts only when the chase is still live at the throw", () => {
  const throwBall = ball(6, 2, { kind: "overthrow" });
  const live = score(setup, [ball(0, 2), ...dots(5, 1), throwBall]).innings[1];
  expect(live.runs).toBe(6);
  expect(live.batters[0]).toMatchObject({ runs: 6, fours: 0, sixes: 0 });
  expect(live.bowlers[0].runs).toBe(6);
  const won = score(setup, [...dots(6), throwBall]).innings[1];
  expect(won.runs).toBe(1);
  expect(won.batters[0].runs).toBe(1);
});

test("a chase with a no-ball penalty counts only the additional completed runs needed", () => {
  const live = score(setup, [
    ball(0, 1),
    ...dots(5, 1),
    ball(6, 3, { extra: "noBall" }),
  ]).innings[1];
  expect(live).toMatchObject({ runs: 2, extras: 1, legal: 0 });
  expect(live.batters[0].runs).toBe(1);
  expect(live.bowlers[0].runs).toBe(2);
});

test("lineup captain and opening powerplay must be within the selected lineup and match length", () => {
  expect(() => score({ ...setup, powerplay: 2 }, [])).toThrow();
  expect(() => score({ ...setup, powerplay: -1 }, [])).toThrow();
  expect(() =>
    score(
      { ...setup, teams: [{ ...setup.teams[0], captain: 3 }, setup.teams[1]] },
      [],
    ),
  ).toThrow();
  expect(score({ ...setup, powerplay: 1 }, dots(6)).innings[1].start).toBe(6);
});

test("one-tip catches are opt-in, credit the bowler and respect free hits", () => {
  const oneTip = ball(0, 0, { wicket: "oneTip" });
  expect(() => score(setup, [oneTip])).toThrow();
  const local = { ...setup, oneTip: true };
  const first = score(local, [oneTip]).innings[0];
  expect(first).toMatchObject({ wickets: 1, striker: 2 });
  expect(first.batters[0].out).toBe("oneTip");
  expect(first.bowlers[0].wickets).toBe(1);
  expect(() =>
    score(local, [
      ball(0, 0, { extra: "noBall" }),
      ball(1, 0, { wicket: "oneTip" }),
    ]),
  ).toThrow();
});

test("retirement retains the boundary and is reversed by correction without a phantom wicket", () => {
  const local = { ...setup, retireAt: 3 };
  const changes = [ball(0, 4), ball(1, 2)];
  const first = score(local, changes).innings[0];
  expect(first.batters[0]).toMatchObject({
    runs: 4,
    retired: true,
    out: "none",
    fours: 1,
  });
  expect(first.batters[2].runs).toBe(2);
  expect(first.wickets).toBe(0);
  expect(first.bowlers[0]).toMatchObject({ runs: 6, wickets: 0 });
  const revised = score(local, [...changes, ball(0)]).innings[0];
  expect(revised.batters[0]).toMatchObject({ runs: 2, balls: 2, fours: 0 });
  expect(revised.batters[0].retired).toBeFalsy();
  expect(revised.batters[2].balls).toBe(0);
});

test("replay recalculates strike across overs and rejects illegal bowler or innings shifts", () => {
  const local = { ...setup, overs: 2 };
  const changes = [...dots(6), ball(6, 4, { bowler: 1 })];
  expect(score(local, changes).innings[0].batters[1].runs).toBe(4);
  const revised = score(local, [...changes, ball(5, 1)]).innings[0];
  expect(revised.batters[0]).toMatchObject({ runs: 5, balls: 7, fours: 1 });
  expect(revised.bowlers[1]).toMatchObject({ runs: 4, balls: 1 });
  expect(() =>
    score(local, [...changes, ball(5, 0, { extra: "wide" })]),
  ).toThrow();
  expect(() =>
    score(setup, [...dots(7), ball(5, 0, { extra: "wide" })]),
  ).toThrow();
});

const tiebreak = { ...setup, superOver: true };
test("a regulation tie starts a separate B then A super over with a two wicket ceiling", () => {
  const tied = dots(12);
  expect(score(setup, tied).innings).toHaveLength(2);
  const innings = score(tiebreak, [
    ...tied,
    ball(12, 0, { wicket: "bowled" }),
    ball(13, 0, { wicket: "caught" }),
    ball(14, 4),
  ]);
  expect(innings.innings.map((i) => i.start)).toEqual([0, 6, 12, 14]);
  expect(innings.innings.map((i) => i.batters.length)).toEqual([3, 4, 4, 3]);
  expect(innings.innings[2].wickets).toBe(2);
  expect(innings.innings[3].runs).toBe(4);
  expect(innings.result).toContain("Kites");
});

test("a tied super over ends the match and cannot admit another delivery", () => {
  const state = score(tiebreak, dots(24));
  expect(state.innings).toHaveLength(4);
  expect(state.result).toMatch(/tie/i);
  expect(() => score(tiebreak, dots(25))).toThrow();
});

test("corrections cannot orphan super-over deliveries or move the second super-over start", () => {
  expect(() => score(tiebreak, [...dots(13), ball(0, 1)])).toThrow();
  const changes = [...dots(12), ball(12, 0, { extra: "wide" }), ...dots(7, 13)];
  expect(score(tiebreak, changes).innings[3].start).toBe(19);
  expect(() => score(tiebreak, [...changes, ball(12, 1)])).toThrow();
});

test("nobody bowls two overs in a row unless the limit leaves nobody else", () => {
  const named = (count: number, bowler: number, from: number) =>
    Array.from({ length: count }, (_, n) => ball(from + n, 0, { bowler }));
  const rules = { ...setup, overs: 6, maxOvers: 0 };
  const over = named(6, 0, 0);
  const again = "A bowler cannot bowl two overs in a row.";
  expect(() => score(rules, [...over, ball(6)])).toThrow(again);
  // Not by an over that opens with a wide, nor by naming someone else later.
  expect(() => score(rules, [...over, ball(6, 0, { extra: "wide" })])).toThrow(
    again,
  );
  const next = [...over, ball(6, 0, { bowler: 1 })];
  expect(score(rules, next).innings[0].bowler).toBe(1);
  expect(() => score(rules, [...next, ball(6)])).toThrow(again);
  const third = [...over, ...named(6, 1, 6), ball(12)];
  expect(score(rules, third).innings[0].bowlers[0].balls).toBe(7);

  // Matches from before the rule still open, continue and accept corrections.
  const old = [...over, ...named(5, 0, 6)];
  expect(readScore(rules, [...over, ball(6)]).innings[0].legal).toBe(7);
  expect(score(rules, [...old, ball(11)]).innings[0].legal).toBe(12);
  expect(score(rules, [...over, ball(6), ball(6, 4)]).innings[0].runs).toBe(4);
  expect(() => score(rules, [...old, ball(11), ball(12)])).toThrow(again);

  // Everyone else has used their overs, so the match goes on.
  const count = rules.teams[1].players.length;
  const capped: Setup = {
    ...rules,
    teams: [{ name: "Kites", players: ["A", "B", "C", "D"] }, rules.teams[1]],
    overs: count * 2,
    maxOvers: 2,
  };
  const order = [
    ...Array.from({ length: count - 1 }, (_, n) => n),
    ...Array.from({ length: count - 1 }, (_, n) => n),
    count - 1,
  ];
  const nearly = order.flatMap((bowler, n) => named(6, bowler, n * 6));
  const end = nearly.length;
  expect(
    score(capped, [...nearly, ball(end, 0, { bowler: count - 1 })]).innings[0]
      .bowlers[count - 1].balls,
  ).toBe(7);
  expect(() => score(capped, [...nearly, ball(end)])).toThrow("over limit");
});
