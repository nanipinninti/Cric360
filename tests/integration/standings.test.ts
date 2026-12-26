import { randomUUID } from "node:crypto";
import { test, expect } from "vitest";
import {
  summarize,
  type Game,
} from "../../packages/contracts/src/tournament.ts";

function game(runs: number[], stage = "Group A", knockout = false): Game {
  return {
    quickId: randomUUID(),
    home: "a",
    away: "b",
    stage,
    knockout,
    startsAt: "2030-01-01T09:00:00.000Z",
    setup: {
      teams: [
        { name: "A", players: ["Red", "Blue"] },
        { name: "B", players: ["Green", "Gold"] },
      ],
      wide: 1,
      noBall: 1,
      maxOvers: 0,
      overs: 1,
      lastMan: false,
      freeHit: true,
      superOver: knockout,
    },
    changes: runs.map((run, index) => ({
      id: randomUUID(),
      index,
      ball: {
        bowler: 0,
        runs: Math.max(0, run),
        extra: "none",
        wicket: run < 0 ? "caught" : "none",
      },
    })),
  };
}
test("aggregate NRR uses the full allocation for all-out teams and excludes knockouts and live innings", () => {
  const a = game([1, -1, 2]),
    b = game([4, 0, 0, 0, 0, 0, 1, -1]);
  const { standings, fixtures } = summarize([
    a,
    b,
    game([6]),
    game([1, -1, 6], "Final", true),
    game([-1, -1], "Group B"),
  ]);
  expect(fixtures).toHaveLength(5);
  expect(standings).toHaveLength(4);
  expect(standings[0]).toMatchObject({
    teamId: "b",
    stage: "Group A",
    points: 2,
    played: 2,
  });
  expect(standings[0].nrr).toBeCloseTo(18 / 7 - 30 / 12);
  expect(standings[2]).toMatchObject({
    stage: "Group B",
    tied: 1,
    points: 1,
    nrr: 0,
  });
});
test("matches of different lengths count their own overs in one table", () => {
  // All out for 1 in a match of two overs counts 12 balls, not 6.
  const long = game([1, -1, 2]);
  long.setup.overs = 2;
  const { standings, fixtures } = summarize([game([1, -1, 2]), long]);
  expect(fixtures.map((f) => f.overs)).toEqual([1, 2]);
  expect(standings[0]).toMatchObject({ teamId: "b", points: 4, played: 2 });
  expect(standings[0].nrr).toBeCloseTo(6 * (4 / 2 - 2 / 18));
});
test("chase won without a legal delivery assigns points without inventing a run rate", () => {
  const g = game([-1, 0]);
  g.changes[1].ball.extra = "wide";
  expect(summarize([g]).standings[0]).toMatchObject({
    teamId: "b",
    points: 2,
    nrr: null,
  });
});

test("the table credits runs to the team that made them when the away side bats first", () => {
  const usual = game([4, 0, 0, 0, 0, 0, 1, -1]);
  const swapped = structuredClone(usual);
  swapped.setup.toss = { winner: 0, chose: "bowl" };
  const row = (g: Game, id: string) =>
    summarize([g]).standings.find((s) => s.teamId === id)!;
  expect(row(usual, "a").points).toBe(2);
  expect(row(swapped, "b").points).toBe(2);
  expect(row(swapped, "b").nrr).toBeCloseTo(row(usual, "a").nrr!);
  expect(row(swapped, "a").nrr).toBeCloseTo(row(usual, "b").nrr!);
  expect(summarize([swapped]).fixtures[0].winner).toBe("b");
});
