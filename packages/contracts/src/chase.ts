// A self-contained chase for visitors to play. Nothing here is saved.
export type Hit = 0 | 1 | 2 | 3 | 4 | 6 | "W";
type Batter = { name: string; runs: number; balls: number };
export type Chase = {
  runs: number;
  wickets: number;
  balls: number;
  over: Hit[];
  crease: [Batter, Batter];
  facing: 0 | 1;
};
export const chaseTarget = 105,
  chaseLimit = 60;
export const chaseStart: Chase = {
  runs: 84,
  wickets: 3,
  balls: 48,
  over: [],
  crease: [
    { name: "A. Rao", runs: 38, balls: 24 },
    { name: "S. Khan", runs: 16, balls: 9 },
  ],
  facing: 0,
};
export const chaseOver = (s: Chase) =>
  s.runs >= chaseTarget || s.balls === chaseLimit || s.wickets === 10;
export function play(s: Chase, hit: Hit): Chase {
  if (chaseOver(s)) return s;
  const runs = hit === "W" ? 0 : hit;
  const crease: Chase["crease"] = [{ ...s.crease[0] }, { ...s.crease[1] }];
  if (hit === "W") {
    // Nobody follows the tenth wicket.
    if (s.wickets < 9)
      crease[s.facing] = { name: "New batter", runs: 0, balls: 0 };
  } else {
    crease[s.facing].runs += runs;
    crease[s.facing].balls++;
  }
  const balls = s.balls + 1;
  const swaps = (runs % 2) + (balls % 6 === 0 ? 1 : 0);
  return {
    runs: s.runs + runs,
    wickets: s.wickets + (hit === "W" ? 1 : 0),
    balls,
    over: [...(s.balls % 6 === 0 ? [] : s.over), hit],
    crease,
    facing: swaps === 1 ? (s.facing === 0 ? 1 : 0) : s.facing,
  };
}
export const count = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");
export function verdict(s: Chase, home: string, away: string) {
  if (s.runs >= chaseTarget)
    return (
      `${home} win by ${count(10 - s.wickets, "wicket")}` +
      (s.balls < chaseLimit
        ? ` with ${count(chaseLimit - s.balls, "ball")} left`
        : "")
    );
  if (s.runs === chaseTarget - 1) return "Scores level. It’s a tie";
  return `${away} win by ${count(chaseTarget - 1 - s.runs, "run")}`;
}
export const chaseKeys: Hit[] = [0, 1, 2, 3, 4, 6, "W"];
