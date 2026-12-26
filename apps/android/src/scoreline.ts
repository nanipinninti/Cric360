import { overs, rate, tossText, type Match, type Score } from "./shared";
import { plural } from "./words";

// The state of a match in a few words, from the shared scoring rules.
export function scoreline({ setup, changes }: Match, score: Score) {
  const idx = score.innings.length - 1;
  const current = score.innings[idx];
  const tieBreak = idx >= 2;
  const chasing = idx % 2 === 1;
  const length = tieBreak ? 1 : setup.overs;
  const first = score.innings[tieBreak ? 2 : 0];
  const left = length * 6 - current.legal;
  const need = first.runs + 1 - current.runs;
  const started = changes.length > 0;
  const ended = score.result !== "";
  const side = (i: typeof current) => ({
    side: i.side,
    name: setup.teams[i.side].name,
    runs: i.runs + "/" + i.wickets,
    overs: overs(i.legal) + " ov",
  });
  return {
    idx,
    current,
    started,
    ended,
    phase: ended
      ? "Final"
      : !started
        ? "Not started"
        : tieBreak
          ? "Super Over"
          : chasing
            ? "Second innings"
            : "First innings",
    batting: side(current),
    // The total being chased, or the other side of a finished match.
    other: chasing ? side(first) : undefined,
    text: ended
      ? score.result
      : !started
        ? tossText(setup) || "Waiting for the first ball"
        : chasing
          ? need + " needed off " + plural(left, "ball")
          : plural(left, "ball") + " left",
    freeHit: !ended && current.freeHit,
    rates: [
      ["Run rate", rate(current.runs, current.legal)],
      ...(chasing && !ended ? [["Required", rate(need, left)]] : []),
    ] as [string, string][],
  };
}
