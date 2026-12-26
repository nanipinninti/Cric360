// Names, columns and order of statistics, the same on the website and in the app.
import { overs } from "./scorecard.ts";
import {
  awardRules,
  battingAverage,
  bowlingAverage,
  dismissals,
  economy,
  strikeRate,
  type AwardKind,
  type AwardVersion,
  type InningsAnalysis,
  type Line,
  type PlayerTotal,
} from "./stats.ts";

const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");
export const fixed = (n: number | null, digits = 2) =>
  n === null ? "–" : n.toFixed(digits);
export const best = (l: Line) =>
  l.best ? l.best.wickets + "/" + l.best.runs : "–";
export const highest = (l: Line) =>
  l.innings ? l.highest + (l.highestNotOut ? "*" : "") : "–";

export type Board = "batting" | "bowling" | "fielding";
export const boards = [
  ["batting", "Batting"],
  ["bowling", "Bowling"],
  ["fielding", "Fielding"],
] as const;
export const boardColumns: Record<Board, string[]> = {
  batting: ["M", "Inn", "Runs", "HS", "Avg", "SR", "50", "100", "4s", "6s"],
  bowling: ["M", "Overs", "Runs", "Wkts", "Best", "Avg", "Econ"],
  fielding: ["M", "Catches", "Run-outs", "Stumpings", "Total"],
};
// The column that decides the order.
export const boardMain: Record<Board, number> = {
  batting: 2,
  bowling: 3,
  fielding: 4,
};
export const boardCells = (l: Line, board: Board): (string | number)[] =>
  ({
    batting: [
      l.matches,
      l.innings,
      l.runs,
      highest(l),
      fixed(battingAverage(l)),
      fixed(strikeRate(l), 1),
      l.fifties,
      l.hundreds,
      l.fours,
      l.sixes,
    ],
    bowling: [
      l.matches,
      overs(l.legal),
      l.conceded,
      l.wickets,
      best(l),
      fixed(bowlingAverage(l)),
      fixed(economy(l)),
    ],
    fielding: [l.matches, l.catches, l.runOuts, l.stumpings, dismissals(l)],
  })[board];
export function leaders(players: PlayerTotal[], board: Board) {
  const order = {
    batting: (a: Line, b: Line) =>
      b.runs - a.runs || (strikeRate(b) ?? 0) - (strikeRate(a) ?? 0),
    bowling: (a: Line, b: Line) =>
      b.wickets - a.wickets ||
      (economy(a) ?? Infinity) - (economy(b) ?? Infinity) ||
      0,
    fielding: (a: Line, b: Line) => dismissals(b) - dismissals(a),
  }[board];
  return players
    .filter(({ line: l }) =>
      board === "batting"
        ? l.innings
        : board === "bowling"
          ? l.spells
          : dismissals(l),
    )
    .sort((a, b) => order(a.line, b.line) || a.name.localeCompare(b.name));
}
export const noLeaders = (board: Board) =>
  board === "fielding"
    ? "No fielder has been recorded yet. Scorers can name the fielder when they enter a dismissal."
    : "No deliveries recorded yet.";

export const careerFigures = (
  l: Line,
): [caption: string, items: [string, string | number][]][] => [
  [
    "Batting",
    [
      ["Innings", l.innings],
      ["Runs", l.runs],
      ["Highest score", highest(l)],
      ["Average", fixed(battingAverage(l))],
      ["Strike rate", fixed(strikeRate(l), 1)],
      ["Fifties", l.fifties],
      ["Hundreds", l.hundreds],
      ["Fours", l.fours],
      ["Sixes", l.sixes],
    ],
  ],
  [
    "Bowling",
    [
      ["Overs", overs(l.legal)],
      ["Wickets", l.wickets],
      ["Best figures", best(l)],
      ["Average", fixed(bowlingAverage(l))],
      ["Economy", fixed(economy(l))],
    ],
  ],
  [
    "Fielding",
    [
      ["Catches", l.catches],
      ["Run-outs", l.runOuts],
      ["Stumpings", l.stumpings],
    ],
  ],
];
// What a player did in one match, for a list of matches.
export const matchFigures = (l: Line) =>
  (l.innings ? l.runs + (l.notOuts ? "*" : "") : "Did not bat") +
  (l.best ? ", " + best(l) : "");

export const awardNames: Record<AwardKind, string> = {
  player: "Player of the tournament",
  batting: "Best batter",
  bowling: "Best bowler",
  fielding: "Best fielder",
  allRound: "Best all-rounder",
};
export function awardWeights(rules: AwardVersion) {
  const w = awardRules[rules];
  return `Batting: ${w.run} point per run, ${w.four} extra per four, ${w.six} extra per six, ${w.fifty} for a fifty and ${w.hundred} for a hundred. Bowling: ${w.wicket} per wicket, ${w.threeWickets} for three wickets in an innings and ${w.fiveWickets} for five. Fielding: ${w.catch} per catch, ${w.runOut} per run-out and ${w.stumping} per stumping. All-round awards need both runs and wickets. Super Overs do not count.`;
}
// Name only what the player did. Nobody's image shows a row of zeros.
export function playerFigures(l: Line) {
  const list: { value: string; label: string }[] = [];
  if (l.innings)
    list.push({
      value: l.runs + (l.notOuts ? "*" : ""),
      label: "off " + plural(l.balls, "ball"),
    });
  if (l.spells)
    list.push({
      value: best(l),
      label: "in " + overs(l.legal) + " overs",
    });
  if (dismissals(l))
    list.push({
      value: String(dismissals(l)),
      label: "in the field",
    });
  return list;
}

// The scales of the charts.
export function ticks(max: number) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  const step = steps.find((s) => max / s <= 5) ?? 1000;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
export function marks(last: number, width: number) {
  const room = Math.max(2, Math.floor(width / 44));
  const step = [1, 2, 5, 10].find((s) => last / s <= room) ?? 10;
  return Array.from(
    { length: Math.floor(last / step) },
    (_, i) => step * (i + 1),
  );
}
export const scorePoints = (i: InningsAnalysis) =>
  i.worm.map((p) => ({
    x: p.legal / 6,
    y: p.runs,
    out: p.out,
    note: p.runs + " (" + overs(p.legal) + " ov)",
  }));
// The first ball of an over has no fair rate, so use completed totals.
export const ratePoints = (i: InningsAnalysis) =>
  i.overs
    .filter((o) => o.legal > 0)
    .map((o) => {
      const rate = (o.total * 6) / o.legal;
      return { x: o.legal / 6, y: rate, note: rate.toFixed(2) };
    });
