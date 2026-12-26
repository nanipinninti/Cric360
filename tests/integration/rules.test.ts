import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  arrival,
  assumed,
  untouched,
  batted,
  score,
  preview,
  readScore,
  entered,
  trace,
  type Setup,
  type Change,
  type Ball,
} from "../../packages/contracts/src/quick.js";
import {
  inShort,
  inningsDetail,
} from "../../packages/contracts/src/scorecard.js";
import {
  analyse,
  matchLines,
  winningSide,
} from "../../packages/contracts/src/stats.js";
import { openJournal } from "../../packages/contracts/src/journal.js";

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

const run = (index: number, runs: number, more: Partial<Ball> = {}) =>
  ball(index, runs, { wicket: "runOut", ...more });
const five: Setup = { ...four, overs: 3 };

test("a run-out keeps completed runs and dismisses either batter", () => {
  // One completed, the non-striker short of the second, not crossed.
  const [first] = score(five, [
    ball(0, 2, { batters: [0, 1] }),
    run(1, 1, { out: "partner" }),
  ]).innings;
  expect(first).toMatchObject({ runs: 3, wickets: 1, legal: 2, extras: 0 });
  expect(first.batters[0]).toMatchObject({ runs: 3, balls: 2, out: "none" });
  expect(first.batters[1]).toMatchObject({ runs: 0, balls: 0, out: "runOut" });
  expect(first.bowlers[0]).toMatchObject({ runs: 3, wickets: 0, balls: 2 });
  // After one run the striker stands at the other end, so a new batter faces.
  expect(first).toMatchObject({ striker: -2, partner: 0 });
});

test("who faces after a run-out follows the ends the batters reached", () => {
  const faces = (runs: number, more: Partial<Ball>) => {
    const { striker, partner } = score(five, [
      run(0, runs, { batters: [0, 1], ...more }),
    ]).innings[0];
    return [striker, partner];
  };
  const fresh = -2;
  // Worked out by hand: the survivor's end is the start plus every end changed.
  expect(faces(0, {})).toEqual([fresh, 1]);
  expect(faces(0, { crossed: true })).toEqual([1, fresh]);
  expect(faces(1, {})).toEqual([1, fresh]);
  expect(faces(1, { crossed: true })).toEqual([fresh, 1]);
  expect(faces(0, { out: "partner" })).toEqual([0, fresh]);
  expect(faces(0, { out: "partner", crossed: true })).toEqual([fresh, 0]);
  expect(faces(1, { out: "partner" })).toEqual([fresh, 0]);
  expect(faces(1, { out: "partner", crossed: true })).toEqual([0, fresh]);
  // The end of an over turns it round once more.
  const over = [ball(0, 0, { batters: [0, 1] }), ...dots(4, 1)];
  expect(
    score(five, [...over, run(5, 1, { out: "partner" })]).innings[0],
  ).toMatchObject({ striker: 0, partner: fresh });
});

test("run-outs on extras, and runs that are not boundaries", () => {
  const start = { batters: [0, 1] };
  const inn = (b: Change) => score(five, [b]).innings[0];
  const wide = inn(run(0, 1, { ...start, extra: "wide", out: "partner" }));
  expect(wide).toMatchObject({ runs: 2, extras: 2, legal: 0, wickets: 1 });
  expect(wide.batters[0]).toMatchObject({ runs: 0, balls: 0 });
  const noBall = inn(run(0, 1, { ...start, extra: "noBall" }));
  expect(noBall).toMatchObject({ runs: 2, extras: 1, freeHit: true });
  expect(noBall.batters[0]).toMatchObject({ runs: 1, out: "runOut" });
  const bye = inn(run(0, 1, { ...start, extra: "bye" }));
  expect(bye).toMatchObject({ runs: 1, extras: 1, legal: 1 });
  expect(bye.bowlers[0].runs).toBe(0);
  const boundary4 = inn(run(0, 4, start));
  expect(boundary4.batters[0]).toMatchObject({ runs: 4, fours: 0 });
  // A free hit allows it as well.
  const free = [ball(0, 0, { ...start, extra: "noBall" }), run(1, 2)];
  expect(score(five, free).innings[0]).toMatchObject({ runs: 3, wickets: 1 });
});

test("impossible run-outs are refused", () => {
  const start = { batters: [0, 1] };
  for (const b of [
    ball(0, 1, { ...start, wicket: "bowled" }),
    ball(0, 0, { ...start, wicket: "caught", out: "partner" }),
    ball(0, 0, { ...start, wicket: "bowled", crossed: true }),
    ball(0, 0, { ...start, out: "partner" }),
    run(0, 0, { ...start, out: "striker" as "partner" }),
    run(0, 1, { ...start, kind: "completed" }),
  ])
    expect(() => score(five, [b])).toThrow();
  // The last one standing has no partner.
  const alone = { ...setup, lastMan: true };
  const two = [
    run(0, 0, { batters: [0, 1] }),
    run(1, 0, { out: "partner" }),
    run(2, 0, { out: "partner" }),
    run(3, 0, { out: "partner" }),
  ];
  expect(() => score(alone, two)).toThrow("no partner");
  expect(() =>
    score(five, [ball(0, 0, { crossedBy: 1 } as Partial<Ball>)]),
  ).toThrow("Update the app");
  // A list shows the reason in place of the score, and the other matches.
  const newer = [ball(0, 0, { crossedBy: 1 } as Partial<Ball>)];
  expect(inShort({ setup: five, changes: newer })).toContain("Update the app");
});

test("a run-out on the last ball ties, and never follows a winning run", () => {
  const small = { ...setup, overs: 1 };
  const one = [ball(0, 1, { batters: [0, 1] }), ...dots(5, 1)];
  const chase = [ball(6, 0, { batters: [0, 1] }), ...dots(4, 7)];
  // One was needed to tie and two to win. The second run was not completed.
  expect(
    score(small, [...one, ...chase, run(11, 1, { out: "partner" })]).result,
  ).toBe("Match tied");
  expect(() => score(small, [...one, ...chase, run(11, 2)])).toThrow(
    "win the match before this wicket",
  );
});

test("retirement and a run-out of the partner on the same ball", () => {
  const retire = { ...five, retireAt: 1 };
  const inn = score(retire, [run(0, 1, { batters: [0, 1], out: "partner" })])
    .innings[0];
  expect(inn).toMatchObject({
    wickets: 1,
    retired: 1,
    striker: -2,
    partner: -2,
  });
});

test("scorecard, partnerships and career figures name the batter who was out", () => {
  const changes = [
    ball(0, 2, { batters: [0, 1] }),
    run(1, 1, { out: "partner", fielder: 2 }),
    ball(2, 4, { batters: [3] }),
  ];
  const now = score(five, changes);
  const { dismissal } = inningsDetail({ setup: five, changes }, now, 0);
  expect(dismissal(1, "runOut")).toBe("Run out by Flo");
  const { lines } = matchLines(five, changes);
  expect(lines[0][0]).toMatchObject({ runs: 3, notOuts: 1, balls: 2 });
  expect(lines[0][1]).toMatchObject({ runs: 0, notOuts: 0, innings: 1 });
  expect(lines[0][3]).toMatchObject({ runs: 4, fours: 1 });
  expect(lines[1][2].runOuts).toBe(1);
  const { partnerships } = analyse(five, changes).innings[0];
  expect(
    partnerships.map((p) => [p.runs, p.batters.map((b) => b.slot)]),
  ).toEqual([
    [3, [0, 1]],
    [4, [0, 3]],
  ]);
  // Corrected to the striker: figures follow.
  const fixed = [...changes, run(1, 1, { fielder: 2 })];
  expect(matchLines(five, fixed).lines[0][0]).toMatchObject({
    runs: 3,
    notOuts: 0,
  });
  // A draft on the phone and the server agree after a reload.
  const journal = JSON.stringify({
    match: { id: "m", setup: five, changes },
    ack: 1,
    seen: 0,
  });
  expect(openJournal(journal, "m")?.match.changes).toEqual(changes);
});

// A second scorer, written separately: it follows two people between two ends.
function byHand(s: Setup, changes: Change[]) {
  const n = s.teams[0].players.length;
  const at: (number | undefined)[] = [undefined, undefined]; // striker's end first
  const runs = Array(n).fill(0),
    out = new Set<number>();
  let total = 0,
    legal = 0;
  for (const { ball: b } of changes) {
    const names = [...(b.batters ?? [])];
    for (const end of [0, 1])
      if (at[end] === undefined)
        // The last one left comes in without being named.
        at[end] =
          names.shift() ??
          Array.from({ length: n }, (_, x) => x).find(
            (x) => !out.has(x) && !at.includes(x),
          );
    const penalty =
      b.extra === "wide" ? s.wide : b.extra === "noBall" ? s.noBall : 0;
    total += penalty + b.runs;
    if (b.extra === "none" || b.extra === "noBall") runs[at[0]!] += b.runs;
    const gone = b.wicket === "none" ? undefined : b.out ? at[1] : at[0];
    for (let r = 0; r < b.runs + (b.crossed ? 1 : 0); r++) at.reverse();
    if (gone !== undefined) {
      out.add(gone);
      at[at.indexOf(gone)] = undefined;
    }
    if (!penalty && ++legal % 6 === 0) at.reverse();
  }
  return { total, legal, runs, out: [...out].sort((a, b) => a - b), at };
}
test("random innings with run-outs equal a separately written scorer", () => {
  let seed = 7;
  const dice = (sides: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * sides);
  };
  const names = Array.from({ length: 11 }, (_, i) => "Player " + i);
  const long: Setup = {
    ...setup,
    overs: 10,
    teams: [
      { name: "Kites", players: names },
      { name: "Larks", players: names.map((x) => x + " L") },
    ],
  };
  let runOuts = 0;
  for (let game = 0; game < 150; game++) {
    const changes: Change[] = [];
    for (let k = 0; k < 58; k++) {
      const inn = score(long, changes).innings;
      if (inn.length > 1) break;
      const [now] = inn;
      const picks: number[] = [];
      for (
        let m = [now.striker, now.partner].filter((x) => x === -2).length;
        m;
        m--
      ) {
        const free = now.batters
          .map((b, x) =>
            b.out === "none" &&
            x !== now.striker &&
            x !== now.partner &&
            !picks.includes(x)
              ? x
              : -1,
          )
          .filter((x) => x >= 0);
        picks.push(free[dice(free.length)]);
      }
      const extra = (
        ["none", "none", "none", "wide", "noBall", "bye"] as const
      )[dice(6)];
      const falls = dice(7) === 0;
      if (falls) runOuts++;
      const bowler =
        now.legal % 6 || k === 0
          ? Math.max(now.bowler, 0)
          : (now.bowler + 1) % 11;
      changes.push(
        ball(k, dice(4), {
          extra,
          bowler:
            now.legal % 6 ||
            now.bowler < 0 ||
            changes.at(-1)!.ball.extra === "wide" ||
            changes.at(-1)!.ball.extra === "noBall"
              ? Math.max(now.bowler, 0)
              : bowler,
          ...(picks.length ? { batters: picks } : {}),
          ...(falls
            ? {
                wicket: "runOut" as const,
                ...(dice(2) ? { out: "partner" as const } : {}),
                ...(dice(2) ? { crossed: true as const } : {}),
              }
            : {}),
        }),
      );
    }
    const [mine] = score(long, changes).innings;
    const other = byHand(long, changes);
    expect(mine).toMatchObject({ runs: other.total, legal: other.legal });
    expect(mine.batters.map((b) => b.runs)).toEqual(other.runs);
    expect(
      mine.batters.flatMap((b, x) => (b.out === "none" ? [] : [x])),
    ).toEqual(other.out);
    if (score(long, changes).innings.length === 1 && other.out.length < 9)
      expect([mine.striker, mine.partner]).toEqual(
        other.at.map((x) => x ?? -2),
      );
  }
  expect(runOuts).toBeGreaterThan(500);
});

test("the batter left over when a run-out of the partner ends the innings is not out", () => {
  const rules = { ...setup, overs: 1 };
  const end = (more: Partial<Ball>) =>
    score(rules, [
      ball(0, 0, { batters: [0, 1] }),
      ...dots(4, 1),
      run(5, 0, more),
    ]).innings[0];
  expect(end({ out: "partner" })).toMatchObject({ striker: 0, partner: -1 });
  expect(end({})).toMatchObject({ striker: -1, partner: 1 });
});

test("a correction that makes a later run-out somebody else's asks about it", () => {
  const changes = [
    ball(0, 1, { batters: [0, 1] }),
    run(1, 0, { out: "partner" }),
  ];
  const now = trace(five, changes).innings[0];
  expect(now.batters[0].out).toBe("runOut");
  expect(assumed(five, changes, ball(0, 2, { batters: [0, 1] }))).toBe(1);
  expect(
    assumed(five, changes, ball(0, 3, { batters: [0, 1] })),
  ).toBeUndefined();
});

const fix = (index: number, now: Ball, more: Partial<Ball>): Change => ({
  index,
  id: randomUUID(),
  ball: { ...now, ...more },
});
test("a ball recorded by mistake is taken out, and can be put back", () => {
  const start = [
    ball(0, 1, { batters: [0, 1] }),
    ball(1, 4),
    ball(2, 0, { wicket: "bowled" }),
    ball(3, 2, { batters: [2] }),
  ];
  const plain = score(five, start).innings[0];
  // Taking out the last one gives the match before it.
  const without = [...start, fix(3, start[3].ball, { removed: true })];
  const now = score(five, without);
  expect(now.innings).toEqual(score(five, start.slice(0, 3)).innings);
  expect(now).toMatchObject({ last: 2, opening: false });
  // The next one is added behind it, and the lost place is not used again.
  const next = [...without, ball(4, 6, { batters: [3] })];
  expect(score(five, next).innings[0].batters[3].runs).toBe(6);
  expect(score(five, next).innings[0].batters[2].runs).toBe(0);
  // Back again, everything is as it was.
  const back = [...without, fix(3, start[3].ball, {})];
  expect(score(five, back).innings[0]).toEqual(plain);
  // Without the wicket, nobody has to come in.
  const lucky = score(five, [
    ...start.slice(0, 3),
    fix(2, start[2].ball, { removed: true }),
  ]);
  expect(lucky.innings[0]).toMatchObject({ wickets: 0, runs: 5, striker: 1 });
  // Without the single, the other batter faced the rest.
  const swapped = score(five, [
    ...start.slice(0, 2),
    fix(0, start[0].ball, { removed: true }),
  ]);
  expect(swapped.innings[0]).toMatchObject({ runs: 4, legal: 1 });
  expect(
    assumed(five, start.slice(0, 2), fix(0, start[0].ball, { removed: true })),
  ).toBe(1);
  // Never a ball that does not exist, or something in place of true.
  expect(() =>
    score(five, [ball(0, 0, { batters: [0, 1], removed: true })]),
  ).toThrow();
  expect(() =>
    score(five, [
      ...start,
      fix(1, start[1].ball, { removed: 1 as unknown as true }),
    ]),
  ).toThrow();
});

test("taking out a ball never mixes overs or innings", () => {
  const over = (from: number, bowler: number, count = 6) =>
    Array.from({ length: count }, (_, i) =>
      ball(from + i, 0, { bowler, ...(from + i ? {} : { batters: [0, 1] }) }),
    );
  // Seven were recorded in the first over because one was tapped twice.
  const extra = [...over(0, 0), ...over(6, 1, 1)];
  expect(() =>
    score(five, [...extra, fix(2, extra[2].ball, { removed: true })]),
  ).toThrow("cannot be removed");
  // The last ball of an over reopens it for the same bowler.
  const open = score(five, [
    ...over(0, 0),
    fix(5, over(0, 0)[5].ball, { removed: true }),
  ]);
  expect(open).toMatchObject({ opening: false, last: 4 });
  expect(open.innings[0]).toMatchObject({ legal: 5, bowler: 0 });
  // The second innings is not joined to the first.
  const small = { ...setup, overs: 1 };
  const both = [...over(0, 0), ball(6, 0, { batters: [0, 1] })];
  expect(() =>
    score(small, [...both, fix(5, both[5].ball, { removed: true })]),
  ).toThrow("cannot be removed");
  // Without the ball after it, the first innings goes on.
  const again = [
    ...both,
    fix(6, both[6].ball, { removed: true }),
    fix(5, both[5].ball, { removed: true }),
  ];
  expect(score(small, again).innings).toHaveLength(1);
  // Every ball taken out is a match that has not begun.
  const none = score(small, [both[0], fix(0, both[0].ball, { removed: true })]);
  expect(none).toMatchObject({ last: -1, opening: true });
  expect(none.innings[0]).toMatchObject({ runs: 0, legal: 0, striker: -2 });
});

test("a delivery never comes back into the other side's innings", () => {
  const removed = { removed: true } as const;
  const six = Array.from({ length: 6 }, (_, i) => ball(i, 1));
  const both = [
    ...six,
    ball(6, 4, { bowler: 2 }),
    ball(6, 4, { bowler: 2, ...removed }),
    ball(5, 1, removed),
  ];
  expect(score(setup, both).innings[0].runs).toBe(5);
  // The four belongs to the Owls. The Kites have one ball left to face.
  for (const bowler of [0, 2])
    expect(() => score(setup, [...both, ball(6, 4, { bowler })])).toThrow();
  expect(() => score(setup, [...both, ball(6, 4)])).toThrow(
    "Put the earlier delivery back first",
  );
  const back = score(setup, [...both, ball(5, 1), ball(6, 4, { bowler: 2 })]);
  expect(back.innings.map((i) => [i.side, i.runs])).toEqual([
    [0, 6],
    [1, 4],
  ]);
});

test("putting a delivery back follows the bowling rules and asks who came in", () => {
  const long: Setup = { ...five, overs: 5 };
  const over = (from: number, bowler: number, count = 6) =>
    Array.from({ length: count }, (_, i) =>
      ball(from + i, 0, { bowler, ...(from + i ? {} : { batters: [0, 1] }) }),
    );
  const out = (n: number, b: Ball) => fix(n, b, { removed: true });
  // Its over was bowled by somebody else before the over ahead changed hands.
  const next = ball(6, 0, { bowler: 1 });
  const moved = [
    ...over(0, 0),
    next,
    out(6, next.ball),
    fix(0, over(0, 0)[0].ball, { bowler: 1, whole: true }),
  ];
  expect(() => score(long, [...moved, fix(6, next.ball)])).toThrow(
    "two overs in a row",
  );
  score(long, [...moved, fix(6, next.ball, { bowler: 2 })]);
  // The ball that would start the third over belongs to the same bowler.
  const second = [6, 7, 8].map((n) => ball(n, 0, { bowler: 1 }));
  const full = [
    ...over(0, 0),
    ...second,
    out(7, second[1].ball),
    ...[9, 10, 11, 12].map((n) => ball(n, 0, { bowler: 1 })),
  ];
  expect(score(long, full).innings[0].legal).toBe(12);
  expect(() => score(long, [...full, fix(7, second[1].ball)])).toThrow(
    "two overs in a row",
  );
  // Overs recorded before that rule stay, also when a ball returns.
  const old = [...over(0, 0), ...over(6, 1), ...over(12, 2)];
  const early = [...old, out(17, old[17].ball), fix(17, old[17].ball)];
  expect(score(long, early).innings[0].legal).toBe(18);
  // A wicket fell just before it meanwhile, so somebody else faces it.
  const start = [ball(0, 0, { batters: [0, 1] }), ball(1), ball(2, 4)];
  const log = [
    ...start,
    out(2, start[2].ball),
    fix(1, start[1].ball, { wicket: "bowled" }),
  ];
  expect(assumed(long, log, fix(2, start[2].ball))).toBe(2);
  // Nothing to ask when the same two are in.
  expect(assumed(long, log.slice(0, 4), fix(2, start[2].ball))).toBeUndefined();
  // Nor for a new ball.
  expect(assumed(long, log, ball(3))).toBeUndefined();
});
test("a whole over moves to another bowler", () => {
  const setupOf: Setup = { ...five, overs: 5 };
  const wide = { extra: "wide" as const };
  const log = [
    ball(0, 1, { batters: [0, 1] }),
    ball(1, 0, wide),
    ...dots(5, 2),
    ball(7, 4, { bowler: 1 }),
    ball(8, 0, { bowler: 1, wicket: "caught", fielder: 0 }),
    ball(9, 0, { bowler: 1, batters: [2] }),
    ball(10, 0, { bowler: 1 }),
    ball(11, 0, { bowler: 1 }),
    ball(12, 0, { bowler: 1 }),
    ball(13, 2, { bowler: 2 }),
  ];
  const given = [...log, fix(9, log[9].ball, { bowler: 3, whole: true })];
  const now = score(setupOf, given);
  expect(now.balls.map((b) => b.bowler)).toEqual([
    ...Array(7).fill(0),
    ...Array(6).fill(3),
    2,
  ]);
  expect(now.balls[9]).not.toHaveProperty("whole");
  const { bowlers, runs, wickets } = now.innings[0];
  expect(bowlers[1]).toEqual({ runs: 0, balls: 0, wickets: 0 });
  expect(bowlers[3]).toEqual({ runs: 4, balls: 6, wickets: 1 });
  expect({ runs, wickets }).toEqual({ runs: 8, wickets: 1 });
  // Not to whoever bowled the over before or after it.
  for (const bowler of [0, 2])
    expect(() =>
      score(setupOf, [...log, fix(9, log[9].ball, { bowler, whole: true })]),
    ).toThrow("two overs in a row");
  // A later correction of another ball in it keeps the new bowler.
  const later = [...given, fix(7, entered(setupOf, given)[7], { runs: 6 })];
  expect(score(setupOf, later).innings[0].bowlers[3].runs).toBe(6);
  // One ball alone cannot change hands.
  expect(() =>
    score(setupOf, [...log, fix(9, log[9].ball, { bowler: 3 })]),
  ).toThrow("Keep the same bowler");
  // Over limits hold.
  const limited = { ...setupOf, maxOvers: 2 };
  expect(() =>
    score({ ...limited, maxOvers: 0 }, [
      ...log,
      fix(0, log[0].ball, { bowler: 2, whole: true }),
    ]),
  ).not.toThrow();
  expect(preview(setupOf, given, 9, entered(setupOf, given)[9])).toMatchObject({
    partner: 1,
  });
});

test("a match without a result has no winner and keeps its score", () => {
  const some = [ball(0, 4, { batters: [0, 1] })];
  const off = { ...setup, noResult: "Rain" };
  expect(readScore(off, some)).toMatchObject({ result: "No result · Rain" });
  expect(readScore({ ...setup, noResult: "" }, []).result).toBe("No result");
  expect(winningSide(off, some)).toBeNull();
  expect(readScore(off, some).innings[0].runs).toBe(4);
  expect(() => score({ ...setup, noResult: "x".repeat(81) }, [])).toThrow("80");
});
