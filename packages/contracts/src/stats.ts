import {
  boundary,
  canShoot,
  shots,
  trace,
  type Change,
  type Setup,
  type Shot,
} from "./quick.ts";

// Every figure is replayed from recorded deliveries. Super Over deliveries
// decide a tie and never count toward player figures.
export type Line = {
  matches: number;
  innings: number;
  notOuts: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  highest: number;
  highestNotOut: boolean;
  spells: number;
  legal: number;
  conceded: number;
  wickets: number;
  threes: number;
  fives: number;
  // Best figures. Null until the player bowls.
  best: { wickets: number; runs: number } | null;
  catches: number;
  runOuts: number;
  stumpings: number;
};
export type Appearance = { side: 0 | 1; slot: number; line: Line };
export type Performance = Appearance & {
  key: string;
  name: string;
  teamId: string | null;
  team: string;
};

export const emptyLine = (): Line => ({
  matches: 0,
  innings: 0,
  notOuts: 0,
  runs: 0,
  balls: 0,
  fours: 0,
  sixes: 0,
  fifties: 0,
  hundreds: 0,
  highest: 0,
  highestNotOut: false,
  spells: 0,
  legal: 0,
  conceded: 0,
  wickets: 0,
  threes: 0,
  fives: 0,
  best: null,
  catches: 0,
  runOuts: 0,
  stumpings: 0,
});

// One line per lineup slot. A match without a delivery adds no appearance.
export function matchLines(setup: Setup, changes: Change[]) {
  const { innings, facings, result, abandoned } = trace(setup, changes);
  const lines = setup.teams.map((team) => team.players.map(emptyLine));
  const regular = facings.filter((f) => f.innings < 2);
  if (regular.length)
    lines.flat().forEach((line) => {
      line.matches = 1;
    });
  let uncredited = 0;
  innings.slice(0, 2).forEach((inn, n) => {
    const deliveries = regular.filter((f) => f.innings === n);
    if (!deliveries.length) return;
    const batting = lines[inn.side],
      fielding = lines[1 - inn.side];
    const crease = new Set(
      [
        ...deliveries.flatMap((f) => [f.striker, f.partner]),
        inn.striker,
        inn.partner,
      ].filter((i) => i >= 0),
    );
    for (const i of crease) {
      const bat = inn.batters[i],
        line = batting[i];
      line.innings = 1;
      line.notOuts = Number(bat.out === "none");
      line.runs = bat.runs;
      line.balls = bat.balls;
      line.fours = bat.fours;
      line.sixes = bat.sixes;
      line.hundreds = Number(bat.runs >= 100);
      line.fifties = Number(bat.runs >= 50 && bat.runs < 100);
      line.highest = bat.runs;
      line.highestNotOut = bat.out === "none";
    }
    for (const i of new Set(deliveries.map((f) => f.ball.bowler))) {
      const { balls, runs, wickets } = inn.bowlers[i],
        line = fielding[i];
      line.spells = 1;
      line.legal = balls;
      line.conceded = runs;
      line.wickets = wickets;
      line.fives = Number(wickets >= 5);
      line.threes = Number(wickets >= 3 && wickets < 5);
      line.best = { wickets, runs };
    }
    for (const { ball } of deliveries) {
      if (!["caught", "oneTip", "runOut", "stumped"].includes(ball.wicket))
        continue;
      if (ball.fielder === undefined) {
        uncredited++;
        continue;
      }
      const line = fielding[ball.fielder];
      if (ball.wicket === "runOut") line.runOuts++;
      else if (ball.wicket === "stumped") line.stumpings++;
      else line.catches++;
    }
  });
  return {
    lines,
    uncredited,
    result,
    // Nobody is best in a match without a result.
    decided: !!result && !abandoned,
    started: regular.length > 0,
  };
}

type Playing = {
  quickId: string;
  home: string;
  away: string;
  setup: Setup;
  changes: Change[];
  lineups: { home: string[]; away: string[] } | null;
};
// A confirmed auction lineup identifies players by entry. Registered rosters
// identify them by team and roster name. Equal names never merge across teams.
export function performances(game: Playing) {
  const { setup, lineups } = game;
  const match = matchLines(setup, game.changes);
  const players = match.lines.flatMap((side, n) => {
    const teamId = n ? game.away : game.home;
    const entries = lineups?.[n ? "away" : "home"];
    return side.map((line, slot): Performance => {
      const name = setup.teams[n].players[slot];
      return {
        side: n as 0 | 1,
        slot,
        line,
        name,
        teamId,
        team: setup.teams[n].name,
        key: entries
          ? "entry:" + entries[slot]
          : teamId + ":" + name.normalize().toLowerCase(),
      };
    });
  });
  return { ...match, players };
}
export type PlayerTotal = Candidate & { teamId: string | null; team: string };
// Later matches supply the current display name.
export function totals(list: Performance[]): PlayerTotal[] {
  const groups = new Map<string, Performance[]>();
  for (const p of list) groups.set(p.key, [...(groups.get(p.key) ?? []), p]);
  return [...groups].map(([key, items]) => {
    const { name, teamId, team } = items.at(-1)!;
    return {
      key,
      name,
      teamId,
      team,
      line: addLines(items.map((p) => p.line)),
    };
  });
}

const better = (a: Line["best"], b: Line["best"]) =>
  !a || !b
    ? (a ?? b)
    : b.wickets > a.wickets || (b.wickets === a.wickets && b.runs < a.runs)
      ? b
      : a;
export function addLines(lines: Line[]): Line {
  const total = emptyLine();
  for (const line of lines) {
    if (
      line.innings &&
      (!total.innings ||
        line.highest > total.highest ||
        (line.highest === total.highest && line.highestNotOut))
    ) {
      total.highest = line.highest;
      total.highestNotOut = line.highestNotOut;
    }
    total.best = better(total.best, line.best);
    for (const key of Object.keys(total) as (keyof Line)[]) {
      if (key === "highest" || key === "highestNotOut" || key === "best")
        continue;
      total[key] += line[key];
    }
  }
  return total;
}

// A missing denominator has no rate. Show a dash instead of zero or infinity.
const ratio = (a: number, b: number) => (b ? a / b : null);
export const battingAverage = (l: Line) => ratio(l.runs, l.innings - l.notOuts);
export const strikeRate = (l: Line) => ratio(l.runs * 100, l.balls);
export const economy = (l: Line) => ratio(l.conceded * 6, l.legal);
export const bowlingAverage = (l: Line) => ratio(l.conceded, l.wickets);
export const dismissals = (l: Line) => l.catches + l.runOuts + l.stumpings;

// Published versions never change. Add a new version to adjust the weights.
export const awardRules = {
  1: {
    run: 1,
    four: 1,
    six: 2,
    fifty: 10,
    hundred: 20,
    wicket: 20,
    threeWickets: 10,
    fiveWickets: 20,
    catch: 8,
    runOut: 8,
    stumping: 10,
  },
} as const;
export type AwardVersion = keyof typeof awardRules;
export type Points = {
  batting: number;
  bowling: number;
  fielding: number;
  total: number;
};
export function points(l: Line, version: AwardVersion): Points {
  const w = awardRules[version];
  const batting =
    l.runs * w.run +
    l.fours * w.four +
    l.sixes * w.six +
    l.fifties * w.fifty +
    l.hundreds * w.hundred;
  const bowling =
    l.wickets * w.wicket + l.threes * w.threeWickets + l.fives * w.fiveWickets;
  const fielding =
    l.catches * w.catch + l.runOuts * w.runOut + l.stumpings * w.stumping;
  return { batting, bowling, fielding, total: batting + bowling + fielding };
}

export const awardKinds = [
  "player",
  "batting",
  "bowling",
  "fielding",
  "allRound",
] as const;
export type AwardKind = (typeof awardKinds)[number];
export type Candidate = { key: string; name: string; line: Line };
export function awardScore(line: Line, kind: AwardKind, version: AwardVersion) {
  const p = points(line, version);
  if (kind === "player") return p.total;
  // All-round needs real contributions with both bat and ball.
  if (kind === "allRound") return line.runs && line.wickets ? p.total : 0;
  return p[kind];
}
// Highest award points first. Equal points prefer the winning side, then runs,
// wickets, dismissals and a stable identity. No contribution, no recommendation.
export function rank<T extends Candidate>(
  players: T[],
  kind: AwardKind,
  version: AwardVersion,
  winner?: (player: T) => boolean,
): (T & { score: number })[] {
  return players
    .map((p) => ({ ...p, score: awardScore(p.line, kind, version) }))
    .filter((p) => p.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(winner?.(b) ?? 0) - Number(winner?.(a) ?? 0) ||
        b.line.runs - a.line.runs ||
        b.line.wickets - a.line.wickets ||
        dismissals(b.line) - dismissals(a.line) ||
        a.name.localeCompare(b.name) ||
        a.key.localeCompare(b.key),
    );
}
// The side that won, including a Super Over. Null for a tie or a live match.
export function winningSide(setup: Setup, changes: Change[]): 0 | 1 | null {
  const { innings, result, abandoned } = trace(setup, changes);
  if (!result || abandoned) return null;
  const [first, second] = innings.slice(-2);
  if (first.runs === second.runs) return null;
  return (first.runs > second.runs ? first : second).side as 0 | 1;
}

export type OverSummary = {
  over: number;
  runs: number;
  wickets: number;
  bowler: number;
  total: number;
  fallen: number;
  // Balls completed so far, so an unfinished over keeps an honest rate.
  legal: number;
};
export type Partnership = {
  wicket: number;
  batters: { slot: number; runs: number; balls: number }[];
  runs: number;
  balls: number;
  unbroken: boolean;
};
export type InningsAnalysis = {
  side: number;
  overs: OverSummary[];
  // One point after every delivery, starting from zero.
  worm: { legal: number; runs: number; out: boolean }[];
  partnerships: Partnership[];
  wagon: {
    zones: Record<Shot, { shots: number; runs: number; boundaries: number }>;
    recorded: number;
    // Deliveries that could have a direction, including unrecorded ones.
    possible: number;
  };
  runs: number;
  wickets: number;
  legal: number;
  projected: number | null;
};
export type Chase = {
  target: number;
  needed: number;
  ballsLeft: number;
  required: number | null;
};

export function analyse(setup: Setup, changes: Change[]) {
  const { innings, facings, result } = trace(setup, changes);
  const quota = setup.overs * 6;
  const analysis = innings.slice(0, 2).map((inn, n): InningsAnalysis => {
    const overs: OverSummary[] = [];
    const worm = [{ legal: 0, runs: 0, out: false }];
    const partnerships: Partnership[] = [];
    const wagon: InningsAnalysis["wagon"] = {
      zones: Object.fromEntries(
        shots.map((s) => [s, { shots: 0, runs: 0, boundaries: 0 }]),
      ) as InningsAnalysis["wagon"]["zones"],
      recorded: 0,
      possible: 0,
    };
    let legal = 0,
      runs = 0,
      fallen = 0;
    let stand: Partnership | undefined;
    const pair = (a: number, b: number) =>
      [a, b].filter((i) => i >= 0).sort((x, y) => x - y);
    for (const f of facings.filter((f) => f.innings === n)) {
      const { ball } = f;
      const wide = ball.extra === "wide",
        noBall = ball.extra === "noBall";
      const gained =
        ball.runs + (wide ? setup.wide : noBall ? setup.noBall : 0);
      const over = Math.floor(legal / 6);
      const group = (overs[over] ??= {
        over: over + 1,
        runs: 0,
        wickets: 0,
        bowler: ball.bowler,
        total: runs,
        fallen,
        legal,
      });
      // A retirement changes the pair without a wicket, so compare members.
      const members = pair(f.striker, f.partner);
      if (stand && stand.batters.map((b) => b.slot).join() !== members.join())
        stand.unbroken = false;
      if (!stand?.unbroken)
        partnerships.push(
          (stand = {
            wicket: fallen + 1,
            batters: members.map((slot) => ({ slot, runs: 0, balls: 0 })),
            runs: 0,
            balls: 0,
            unbroken: true,
          }),
        );
      const striker = stand.batters.find((b) => b.slot === f.striker)!;
      // Balls faced, as in the batting table. Only wides are left out.
      if (!wide) {
        striker.balls++;
        stand.balls++;
      }
      if (ball.extra === "none" || noBall) striker.runs += ball.runs;
      stand.runs += gained;
      if (!wide && !noBall) legal++;
      runs += gained;
      group.runs += gained;
      const out = ball.wicket !== "none";
      if (out) {
        fallen++;
        group.wickets++;
        stand.unbroken = false;
        stand = undefined;
      }
      Object.assign(group, { total: runs, fallen, legal });
      worm.push({ legal, runs, out });
      if (canShoot(ball)) {
        wagon.possible++;
        if (ball.shot) {
          const zone = wagon.zones[ball.shot];
          wagon.recorded++;
          zone.shots++;
          zone.runs += ball.runs;
          if (boundary(ball)) zone.boundaries++;
        }
      }
    }
    const open = n === innings.length - 1 && !result;
    return {
      side: inn.side,
      overs,
      worm,
      partnerships,
      wagon,
      runs,
      wickets: fallen,
      legal,
      // A straight-line estimate. Wait for a full over before showing one.
      projected:
        open && n === 0 && legal >= 6
          ? Math.round((runs / legal) * quota)
          : null,
    };
  });
  const second = innings.length === 2 && !result ? innings[1] : undefined;
  let chase: Chase | null = null;
  if (second) {
    const target = innings[0].runs + 1,
      needed = target - second.runs,
      ballsLeft = quota - second.legal;
    chase = {
      target,
      needed,
      ballsLeft,
      required: ratio(needed * 6, ballsLeft),
    };
  }
  return { innings: analysis, chase, result };
}

export type Place = { side: 0 | 1; slot: number };
export type MatchAward = {
  rules: AwardVersion;
  // Number of organizer decisions so far. Send it back to make the next one.
  version: number;
  finished: boolean;
  manager: boolean;
  recommended: (Place & { points: number }) | null;
  chosen: Place | null;
};
// A linked lineup place. The id is present only for a public profile.
export type MatchPlayer = Place & { playerId: string | null; me: boolean };
export type Career = {
  own: boolean;
  line: Line;
  matches: {
    id: string;
    event: string | null;
    tournament: string | null;
    season: number;
    overs: number;
    played: string;
    team: string;
    opponent: string;
    result: string;
    line: Line;
  }[];
  events: { id: string; name: string }[];
  quick: boolean;
  seasons: number[];
  overs: number[];
};
export type TournamentStats = {
  id: string;
  name: string;
  manager: boolean;
  finished: boolean;
  rules: AwardVersion;
  // Catches, run-outs and stumpings recorded without a fielder.
  uncredited: number;
  players: PlayerTotal[];
  awards: {
    kind: AwardKind;
    version: number;
    chosen: string | null;
    recommended: { key: string; points: number } | null;
  }[];
  matches: {
    quickId: string;
    stage: string;
    startsAt: string;
    teams: [string, string];
    player: string | null;
    chosen: boolean;
  }[];
};
