// Wording and grouping of a scorecard, the same on the website and in the app.
import {
  trace,
  type Ball,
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
    b.shot && shotNames[b.shot],
    b.fielder !== undefined && fielders?.[b.fielder],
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
    const group = (groups[over] ??= { indexes: [], runs: 0, bowler: b.bowler });
    group.indexes.push(n);
    group.runs += total(b, setup);
    if (legal(b)) counted++;
  }
  // Name the fielder and bowler beside a dismissal when they are known.
  const fallen = new Map<number, Ball>();
  for (const f of trace(setup, changes).facings)
    if (f.innings === idx && f.ball.wicket !== "none")
      fallen.set(f.striker, f.ball);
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
