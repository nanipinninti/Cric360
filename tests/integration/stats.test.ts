import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import {
  score,
  type Ball,
  type Change,
  type Setup,
} from "../../packages/contracts/src/quick.js";
import {
  addLines,
  analyse,
  battingAverage,
  bowlingAverage,
  economy,
  emptyLine,
  matchLines,
  performances,
  points,
  rank,
  strikeRate,
  totals,
  winningSide,
} from "../../packages/contracts/src/stats.js";

const setup: Setup = {
  teams: [
    { name: "Kites", players: ["Ada", "Bea", "Cal"] },
    { name: "Owls", players: ["Ada", "Eli", "Flo"] },
  ],
  overs: 1,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
};
type Entry = Partial<Ball>;
const play = (entries: Entry[], from = 0): Change[] =>
  entries.map((fields, i) => ({
    id: randomUUID(),
    index: from + i,
    ball: { runs: 0, extra: "none", wicket: "none", bowler: 0, ...fields },
  }));
const first: Entry[] = [
  { runs: 4, shot: "cover" },
  { runs: 1, shot: "midwicket" },
  { runs: 2, extra: "wide" },
  { runs: 1, extra: "legBye" },
  { wicket: "caught", fielder: 2, shot: "longOn" },
  { runs: 6 },
  { extra: "noBall" },
  { runs: 0 },
];
// Chasing 18 with a wicket: two late runs change the winner.
const chase: Entry[] = [
  { runs: 6 },
  { wicket: "runOut", fielder: 1 },
  { runs: 0 },
  { runs: 6 },
  { runs: 3 },
  { runs: 0 },
];

test("player lines reconcile with the replayed innings, extras and credited dismissals", () => {
  const changes = play(first);
  const innings = score(setup, changes).innings[0];
  const { lines, uncredited, started, result } = matchLines(setup, changes);
  expect(started).toBe(true);
  expect(result).toBe("");
  expect(uncredited).toBe(0);
  const batting = lines[0].reduce((n, l) => n + l.runs, 0);
  expect(batting + innings.extras).toBe(innings.runs);
  expect(lines[1].reduce((n, l) => n + l.wickets, 0)).toBe(innings.wickets);
  // Byes stay off the bowler. Wides and no-balls do not.
  expect(lines[1][0]).toMatchObject({
    legal: 6,
    conceded: innings.runs - 1,
    wickets: 1,
    best: { wickets: 1, runs: innings.runs - 1 },
  });
  expect(lines[1][2]).toMatchObject({ catches: 1, runOuts: 0, spells: 0 });
  expect(lines[0].map((l) => l.innings)).toEqual([1, 1, 1]);
  expect(lines[0].filter((l) => l.notOuts)).toHaveLength(2);
});

test("a corrected chase changes every derived figure and keeps the run-out off the bowler", () => {
  const changes = play([...first, ...chase]);
  const before = matchLines(setup, changes);
  expect(before.result).toContain("Kites won by");
  expect(winningSide(setup, changes)).toBe(0);
  const fixed = [...changes, ...play([{ runs: 2 }], first.length + 5)];
  const after = matchLines(setup, fixed);
  expect(after.result).toContain("Owls won by");
  expect(winningSide(setup, fixed)).toBe(1);
  const sum = (m: typeof before) => m.lines[1].reduce((n, l) => n + l.runs, 0);
  expect(sum(after)).toBeGreaterThan(sum(before));
  expect(after.lines[0].reduce((n, l) => n + l.wickets, 0)).toBe(0);
  expect(after.lines[0][1].runOuts).toBe(1);
  const analysis = analyse(setup, fixed);
  const total = score(setup, fixed).innings[1].runs;
  expect(analysis.innings[1].worm.at(-1)!.runs).toBe(total);
  expect(analysis.innings[1].overs.reduce((n, o) => n + o.runs, 0)).toBe(total);
  expect(analysis.innings[1].partnerships.reduce((n, p) => n + p.runs, 0)).toBe(
    total,
  );
  expect(analysis.chase).toBeNull();
});

test("missing denominators have no rate and best figures prefer wickets, then fewer runs", () => {
  const none = emptyLine();
  for (const rate of [battingAverage, strikeRate, economy, bowlingAverage])
    expect(rate(none)).toBeNull();
  expect(addLines([])).toEqual(none);
  const spell = (wickets: number, runs: number) => ({
    ...none,
    spells: 1,
    best: { wickets, runs },
  });
  expect(addLines([spell(2, 20), spell(3, 40), spell(3, 9)]).best).toEqual({
    wickets: 3,
    runs: 9,
  });
  const inn = (highest: number, notOut: boolean) => ({
    ...none,
    innings: 1,
    runs: highest,
    highest,
    highestNotOut: notOut,
    notOuts: Number(notOut),
  });
  const total = addLines([inn(20, false), inn(20, true), inn(5, false)]);
  expect(total).toMatchObject({ highest: 20, highestNotOut: true, runs: 45 });
  expect(battingAverage(total)).toBe(22.5);
  expect(battingAverage(inn(7, true))).toBeNull();
});

test("Super Over deliveries decide the match without entering player figures", () => {
  const rules = { ...setup, superOver: true };
  const dots = Array.from({ length: 12 }, () => ({}));
  const changes = play([
    ...dots,
    ...Array.from({ length: 6 }, () => ({ runs: 6 })),
    ...Array.from({ length: 6 }, () => ({})),
  ]);
  const { lines, result } = matchLines(rules, changes);
  expect(result).toContain("Super Over");
  expect(lines.flat().every((l) => l.runs === 0 && l.sixes === 0)).toBe(true);
  // The side batting first in the Super Over is the one that chased.
  expect(winningSide(rules, changes)).toBe(1);
});

test("same-name players on different teams and in different entries never merge", () => {
  const game = {
    quickId: randomUUID(),
    home: "h",
    away: "a",
    setup,
    changes: play([{ runs: 4 }]),
    lineups: null,
  };
  const list = performances(game).players;
  const merged = totals([...list, ...performances(game).players]);
  expect(merged.filter((p) => p.name === "Ada")).toHaveLength(2);
  expect(merged.find((p) => p.key === "h:ada")!.line).toMatchObject({
    matches: 2,
    runs: 8,
    fours: 2,
  });
  const drafted = performances({
    ...game,
    lineups: { home: ["e1", "e2", "e3"], away: ["e4", "e5", "e6"] },
  }).players;
  expect(
    totals([...list, ...drafted]).filter((p) => p.name === "Ada"),
  ).toHaveLength(4);
  expect(performances({ ...game, changes: [] }).started).toBe(false);
});

test("unrecorded shot directions and fielders are counted as missing, never filled in", () => {
  const { wagon } = analyse(setup, play(first)).innings[0];
  expect(wagon.recorded).toBe(3);
  // Wides and leg byes are not shots. Two hits have no direction.
  expect(wagon.possible).toBe(6);
  expect(wagon.zones.cover).toEqual({ shots: 1, runs: 4, boundaries: 1 });
  const missing = matchLines(setup, play([{ wicket: "caught" }]));
  expect(missing.uncredited).toBe(1);
  expect(missing.lines[1].every((l) => l.catches === 0)).toBe(true);
});

test("fielders and shot directions are rejected when the delivery cannot have them", () => {
  const reject = (fields: Entry) => () => score(setup, play([fields]));
  expect(reject({ wicket: "bowled", fielder: 1 })).toThrow("fielder");
  expect(reject({ runs: 1, fielder: 1 })).toThrow("fielder");
  expect(reject({ wicket: "caught", fielder: 3 })).toThrow("bowling side");
  expect(reject({ wicket: "caught", fielder: 1.5 })).toThrow("bowling side");
  expect(reject({ wicket: "stumped", fielder: 0 })).toThrow("stumping");
  expect(reject({ extra: "wide", shot: "cover" })).toThrow("shot");
  expect(reject({ wicket: "bowled", shot: "cover" })).toThrow("shot");
  expect(reject({ shot: "mid" as never })).toThrow("shot");
  // Caught and bowled credits the bowler with the catch.
  const own = matchLines(setup, play([{ wicket: "caught", fielder: 0 }]));
  expect(own.lines[1][0]).toMatchObject({ catches: 1, wickets: 1 });
});

test("partnerships follow a retirement and a last batter standing alone", () => {
  const rules = { ...setup, retireAt: 4, lastMan: true, overs: 2 };
  const { partnerships } = analyse(
    rules,
    play([
      { runs: 4 },
      { runs: 2 },
      { wicket: "bowled" },
      { runs: 2 },
      { runs: 1 },
    ]),
  ).innings[0];
  expect(partnerships.map((p) => [p.runs, p.unbroken])).toEqual([
    [4, false],
    [2, false],
    [3, true],
  ]);
  expect(partnerships[2].batters).toHaveLength(1);
});

test("a partnership counts the balls its batters faced", () => {
  const [stand] = analyse(
    setup,
    play([{ runs: 4, extra: "noBall" }, { extra: "wide" }, { runs: 1 }]),
  ).innings[0].partnerships;
  expect(stand.balls).toBe(2);
  expect(stand.batters.reduce((n, b) => n + b.balls, 0)).toBe(stand.balls);
});

test("projection and required rate appear only while they mean something", () => {
  const rules = { ...setup, overs: 2 };
  expect(analyse(rules, play([{ runs: 1 }])).innings[0].projected).toBeNull();
  const over = play([{ runs: 2 }, {}, {}, { runs: 4 }, {}, {}]);
  expect(analyse(rules, over).innings[0].projected).toBe(12);
  expect(analyse(rules, over).chase).toBeNull();
  const live = analyse(rules, play([...Array(12).fill({ runs: 2 }), {}, {}]));
  expect(live.innings[0].projected).toBeNull();
  expect(live.chase).toEqual({
    target: 25,
    needed: 25,
    ballsLeft: 10,
    required: 15,
  });
});

test("award points use published weights and break ties without randomness", () => {
  const line = (fields: object) => ({ ...emptyLine(), matches: 1, ...fields });
  const star = line({
    runs: 50,
    fours: 2,
    sixes: 3,
    fifties: 1,
    wickets: 3,
    threes: 1,
    catches: 1,
    stumpings: 1,
    runOuts: 1,
  });
  expect(points(star, 1)).toEqual({
    batting: 68,
    bowling: 70,
    fielding: 26,
    total: 164,
  });
  const p = (key: string, fields: object) => ({
    key,
    name: key,
    line: line(fields),
  });
  const list = [p("b", { runs: 20 }), p("a", { wickets: 1 }), p("c", {})];
  expect(rank(list, "player", 1).map((r) => r.key)).toEqual(["b", "a"]);
  expect(rank(list, "player", 1, (x) => x.key === "a")[0].key).toBe("a");
  expect(rank(list, "allRound", 1)).toEqual([]);
  expect(rank([], "batting", 1)).toEqual([]);
});
