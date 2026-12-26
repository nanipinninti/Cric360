import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  arrival,
  assumed,
  untouched,
  batted,
  score,
  readScore,
  trace,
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

const four: Setup = {
  ...setup,
  overs: 2,
  teams: [
    { name: "Kites", players: ["Ada", "Bea", "Cal", "Dot", "Eve"] },
    setup.teams[1],
  ],
};
const seats = (changes: Change[], rules = four) =>
  trace(rules, changes).facings.map((f) => [f.striker, f.partner]);

test("the scorer chooses the openers and every new batter", () => {
  const opening = ball(0, 1, { batters: [3, 1] });
  const out = ball(1, 0, { wicket: "bowled" });
  const next = ball(2, 4, { batters: [4] });
  // Nobody is at the crease until somebody is named.
  expect(score(four, []).innings[0]).toMatchObject({ striker: -2, order: [] });
  const waiting = score(four, [opening, out]).innings[0];
  expect(waiting).toMatchObject({ striker: -2, partner: 3, order: [3, 1] });
  const changes = [opening, out, next];
  expect(seats(changes)).toEqual([
    [3, 1],
    [1, 3],
    [4, 3],
  ]);
  const { innings } = score(four, changes);
  expect(innings[0].batters.map((b) => b.runs)).toEqual([0, 0, 0, 1, 4]);
  expect(batted(innings[0])).toEqual([3, 1, 4, 0, 2]);
});

test("a wicket on the last ball of an over leaves the new batter off strike", () => {
  const over = [
    ball(0, 0, { batters: [0, 1] }),
    ...dots(4, 1),
    ball(5, 0, { wicket: "bowled" }),
  ];
  expect(score(four, over).innings[0]).toMatchObject({
    striker: 1,
    partner: -2,
  });
  expect(
    seats([...over, ball(6, 0, { bowler: 1, batters: [4] })]).at(-1),
  ).toEqual([1, 4]);
});

test("impossible batters are refused, and only for the newest delivery", () => {
  const start = ball(0, 0, { wicket: "bowled", batters: [2, 1] });
  for (const batters of [[2], [1], [2, 3], [9], [], [0.5], "3"])
    expect(() =>
      score(four, [start, ball(1, 0, { batters: batters as number[] })]),
    ).toThrow();
  for (const batters of [[1], [1, 1], [0, 7]])
    expect(() => score(four, [ball(0, 0, { batters })])).toThrow();
  // Nobody comes in here.
  expect(() =>
    score(four, [
      ball(0, 0, { batters: [2, 1] }),
      ball(1, 0, { batters: [3] }),
    ]),
  ).toThrow("Choose a batter");
  expect(score(four, [start, ball(1, 0, { batters: [3] })]).balls).toHaveLength(
    2,
  );
});

test("matches without chosen batters keep the lineup's order", () => {
  const old = [
    ball(0, 0, { wicket: "bowled" }),
    ball(1, 1),
    ball(2, 0, { wicket: "caught" }),
    ball(3),
  ];
  expect(seats(old)).toEqual([
    [0, 1],
    [2, 1],
    [1, 2],
    [3, 2],
  ]);
  expect(batted(score(four, old).innings[0])).toEqual([0, 1, 2, 3, 4]);
});

test("the last batter comes in without a question, and nobody follows a closed innings", () => {
  const start = ball(0, 0, { wicket: "bowled", batters: [2, 1] });
  // Three players: only Ada is left.
  expect(score(setup, [start]).innings[0]).toMatchObject({
    striker: 0,
    partner: 1,
    order: [2, 1, 0],
  });
  const all = score(setup, [start, ball(1, 0, { wicket: "bowled" })]);
  expect(all.innings[0].striker).toBe(-1);
  expect(all.innings[1]).toMatchObject({ striker: -2, partner: -2 });
});

test("a correction keeps later choices and reports the batter it had to assume", () => {
  const changes = [
    ball(0, 0, { batters: [0, 1] }),
    ball(1),
    ball(2, 0, { wicket: "bowled" }),
    ball(3, 2, { batters: [4] }),
  ];
  // The wicket fell one ball earlier than recorded.
  const earlier = ball(1, 0, { wicket: "bowled" });
  expect(assumed(four, changes, earlier)).toBe(2);
  expect(assumed(four, changes, ball(1, 4))).toBeUndefined();
  const moved = [...changes, earlier, ball(2, 0, { batters: [4] })];
  expect(seats(moved)).toEqual([
    [0, 1],
    [0, 1],
    [4, 1],
    [4, 1],
  ]);
  // Without the wicket the later choice waits, and is not lost.
  const none = [...changes, ball(2)];
  expect(seats(none).at(-1)).toEqual([0, 1]);
  expect(arrival(four, none, 3)).toBeUndefined();
  expect(seats([...none, ball(2, 0, { wicket: "caught" })]).at(-1)).toEqual([
    4, 1,
  ]);
  // The wrong player was named. The later choice of the same player gives way.
  const later = [
    ...changes,
    ball(4, 0, { wicket: "bowled" }),
    ball(5, 0, { batters: [2] }),
  ];
  const wrong = ball(3, 2, { batters: [2] });
  expect(assumed(four, later, wrong)).toBe(5);
  expect(arrival(four, [...later, wrong], 5)?.free).toEqual([
    false,
    false,
    false,
    true,
    true,
  ]);
});

test("a retired batter is replaced by the scorer's choice, and a Super Over opens afresh", () => {
  const retire = { ...four, retireAt: 4 };
  expect(
    seats([ball(0, 4, { batters: [0, 1] }), ball(1, 0, { batters: [3] })], {
      ...retire,
    }),
  ).toEqual([
    [0, 1],
    [3, 1],
  ]);
  const tie = { ...setup, superOver: true };
  const level = dots(12);
  expect(score(tie, level).innings[2]).toMatchObject({ striker: -2, side: 1 });
  expect(
    seats([...level, ball(12, 0, { batters: [3, 1] })], tie).at(-1),
  ).toEqual([3, 1]);
});

test("a correction of the runs keeps the batters as they were recorded", () => {
  const old = ball(0, 4).ball;
  const shown = { ...old, batters: [0, 1] };
  // An older match has no chosen batters, and gets none by accident.
  expect(untouched({ ...shown, runs: 1 }, shown, old)).toEqual({
    ...old,
    runs: 1,
  });
  const chosen = { ...old, batters: [2, 1] };
  expect(untouched({ ...chosen, runs: 1 }, chosen, chosen).batters).toEqual([
    2, 1,
  ]);
  const changed = { ...shown, batters: [2, 1] };
  expect(untouched(changed, shown, old)).toEqual(changed);
});
