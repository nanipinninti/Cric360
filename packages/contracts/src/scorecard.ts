// Wording and grouping of a scorecard, the same on the website and in the app.
import {
  dismissed,
  readScore,
  trace,
  type Ball,
  type Change,
  type Innings,
  type Match,
  type Score,
  type Setup,
  type Shot,
} from "./quick.ts";

export const shotNames: Record<Shot, string> = {
  fineLeg: "Fine leg",
  squareLeg: "Square leg",
  midwicket: "Midwicket",
  longOn: "Long on",
  longOff: "Long off",
  cover: "Cover",
  point: "Point",
  third: "Third",
};
// Two rows of the field, off side to leg side. Behind the batter comes first.
export const dial: Shot[] = [
  "third",
  "point",
  "squareLeg",
  "fineLeg",
  "longOff",
  "cover",
  "midwicket",
  "longOn",
];
export const extras = {
  none: "None",
  wide: "Wide",
  noBall: "No-ball",
  bye: "Bye",
  legBye: "Leg bye",
};
export const wickets = {
  none: "None",
  bowled: "Bowled",
  caught: "Caught",
  oneTip: "One-tip-one-hand",
  runOut: "Run out",
  stumped: "Stumped",
  lbw: "LBW",
};
export const short = {
  none: "",
  wide: "Wd",
  noBall: "Nb",
  bye: "B",
  legBye: "Lb",
};
// What to call one or two batters who come in.
export const arrivals = (count: number) =>
  count === 2 ? ["On strike", "Other batter"] : ["New batter"];
// Who faces the next ball, once a wicket or the end of an over is counted.
export const onStrike = (i: Pick<Innings, "striker">, batters: string[]) =>
  i.striker < 0
    ? "The new batter is on strike next."
    : batters[i.striker] + " is on strike next.";
export const legal = (ball: Ball) =>
  ball.extra !== "noBall" && ball.extra !== "wide";
export const total = (b: Ball, s: Setup) =>
  b.runs + (b.extra === "wide" ? s.wide : b.extra === "noBall" ? s.noBall : 0);
export const overs = (n: number) => Math.floor(n / 6) + "." + (n % 6);
export const rate = (runs: number, balls: number, factor = 6) =>
  balls ? ((runs * factor) / balls).toFixed(2) : "–";
export const token = (b: Ball) =>
  [
    b.runs || "",
    b.kind === "overthrow" ? "OT" : "",
    short[b.extra],
    b.wicket === "none" ? "" : "W",
  ].join("") || "0";
export const describe = (
  b: Ball,
  setup: Setup,
  effective = false,
  fielders?: string[],
  batters?: string[],
) =>
  [
    b.kind === "completed"
      ? "Completed"
      : b.kind === "overthrow"
        ? "Overthrow + 4"
        : "",
    b.extra !== "none" && extras[b.extra],
    total(b, setup) +
      (!effective && b.kind === "overthrow" ? 4 : 0) +
      (b.kind !== "overthrow" && total(b, setup) === 1 ? " run" : " runs"),
    b.wicket !== "none" && wickets[b.wicket],
    b.out && "Non-striker out",
    b.crossed && "Batters crossed",
    b.shot && shotNames[b.shot],
    b.whole && "Over bowled by " + (fielders?.[b.bowler] ?? "someone else"),
    b.fielder !== undefined && fielders?.[b.fielder],
    batters &&
      b.batters &&
      b.batters.map((n) => batters[n]).join(" and ") + " in to bat",
  ]
    .filter(Boolean)
    .join(" · ");

// Deliveries by over, and how each batter got out.
export function inningsDetail(
  { setup, changes }: Pick<Match, "setup" | "changes">,
  score: Score,
  idx: number,
) {
  const inn = score.innings[idx],
    field = setup.teams[1 - inn.side];
  const end = score.innings[idx + 1]?.start ?? score.balls.length;
  const groups: { indexes: number[]; runs: number; bowler: number }[] = [];
  let counted = 0;
  for (let n = inn.start; n < end; n++) {
    const b = score.balls[n],
      over = Math.floor(counted / 6);
    if (b.removed) continue;
    const group = (groups[over] ??= { indexes: [], runs: 0, bowler: b.bowler });
    group.indexes.push(n);
    group.runs += total(b, setup);
    if (legal(b)) counted++;
  }
  // Name the fielder and bowler beside a dismissal when they are known.
  const fallen = new Map<number, Ball>();
  for (const f of trace(setup, changes).facings)
    if (f.innings === idx && f.ball.wicket !== "none")
      fallen.set(dismissed(f), f.ball);
  const dismissal = (slot: number, wicket: Ball["wicket"]) => {
    const b = fallen.get(slot);
    const by =
      b?.fielder === undefined ? "" : " by " + field.players[b.fielder];
    const bowled =
      b && wicket !== "runOut" ? field.players[b.bowler] : undefined;
    return (
      wickets[wicket] +
      by +
      (bowled
        ? wicket === "bowled"
          ? " by " + bowled
          : ", bowled by " + bowled
        : "")
    );
  };
  return { end, groups, dismissal };
}

function innings(setup: Setup, score: Score) {
  const idx = score.innings.length - 1;
  const tieBreak = idx >= 2;
  return {
    current: score.innings[idx],
    first: score.innings[tieBreak ? 2 : 0],
    tieBreak,
    chasing: idx % 2 === 1,
    length: tieBreak ? 1 : setup.overs,
  };
}
// One line for a list. A match from a newer version does not hide the others.
export function inShort({ setup, changes }: Pick<Match, "setup" | "changes">) {
  try {
    const s = readScore(setup, changes);
    return (
      s.result || s.innings.map((i) => i.runs + "/" + i.wickets).join(" · ")
    );
  } catch (e) {
    return (e as Error).message;
  }
}
// The line above the score.
export function boardKicker(setup: Setup, score: Score) {
  const { current, tieBreak, chasing, length } = innings(setup, score);
  const powerplay =
    !tieBreak &&
    !score.result &&
    current.legal >= ((setup.powerplayStart ?? 1) - 1) * 6 &&
    current.legal < (setup.powerplay ?? 0) * 6;
  const phase = tieBreak
    ? "Super Over"
    : powerplay && current.freeHit
      ? chasing
        ? "2nd"
        : "1st"
      : score.result
        ? score.abandoned
          ? "Abandoned"
          : "Final"
        : chasing
          ? "Second innings"
          : "First innings";
  return (
    phase +
    " · " +
    (powerplay ? "Powerplay" : length + (length === 1 ? " over" : " overs"))
  );
}
// The line below it: the result, the chase or the run rate.
export function boardText(setup: Setup, score: Score, waiting: boolean) {
  const { current, first, chasing, length } = innings(setup, score);
  const left = length * 6 - current.legal;
  const target = first.runs + 1;
  return (
    score.result ||
    (waiting
      ? "Waiting for the toss"
      : chasing
        ? "Need " +
          (target - current.runs) +
          " from " +
          left +
          " · Target " +
          target
        : "Run rate " +
          rate(current.runs, current.legal) +
          " · " +
          left +
          (left === 1 ? " ball left" : " balls left"))
  );
}

// A change that is still on this device, as the scorer made it.
export function heldBack({ setup, changes }: Match, { index, ball }: Change) {
  const { innings } = readScore(setup, changes);
  const side = innings.filter((i) => i.start <= index).at(-1)?.side ?? 0;
  return (
    `Delivery ${index + 1} · ` +
    (ball.removed
      ? "Removed"
      : describe(
          ball,
          setup,
          false,
          setup.teams[1 - side].players,
          setup.teams[side].players,
        ))
  );
}
