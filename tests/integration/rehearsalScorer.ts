// A second scorer and bookkeeper for the rehearsal, written from the written
// rules (docs/QUICK-CRICKET.md, packages/contracts/http.md, docs/DECISIONS.md
// and the laws of cricket). It must never import a calculation from
// packages/contracts or apps/api, because it exists to disagree with them.

// Money ---------------------------------------------------------------------

export type Step = { from: number; step: number };
export class Purses {
  balance = new Map<string, number>();
  owner = new Map<
    string,
    { team: string; price: number; how: "sold" | "retained" }
  >();
  offered = new Set<string>();
  // Bids of the open lot that still count, the highest last.
  bids: { team: string; amount: number }[] = [];
  constructor(
    teams: string[],
    budget: number,
    readonly base: number,
    readonly steps: Step[],
  ) {
    for (const team of teams) this.balance.set(team, budget);
  }
  get leader() {
    return this.bids.at(-1);
  }
  above(price: number) {
    let step = 0;
    for (const s of this.steps) if (price >= s.from) step = s.step;
    return price + step;
  }
  // The price after pressing the increment button a few extra times.
  ask(extra = 0) {
    let price = this.leader ? this.above(this.leader.amount) : this.base;
    for (let i = 0; i < extra; i++) price = this.above(price);
    return price;
  }
  correct(team: string, amount: number) {
    this.bids.pop();
    this.bids = this.bids.filter((b) => b.amount < amount);
    this.bids.push({ team, amount });
  }
  close(player: string) {
    const won = this.leader;
    this.bids = [];
    this.offered.add(player);
    if (won) this.give(player, won.team, won.amount);
    return won;
  }
  give(
    player: string,
    team: string,
    price: number,
    how: "sold" | "retained" = "sold",
  ) {
    this.take(player);
    this.owner.set(player, { team, price, how });
    this.balance.set(team, this.balance.get(team)! - price);
  }
  take(player: string) {
    const was = this.owner.get(player);
    if (was)
      this.balance.set(was.team, this.balance.get(was.team)! + was.price);
    this.owner.delete(player);
  }
  squad(team: string) {
    return [...this.owner].filter(([, o]) => o.team === team).map(([id]) => id);
  }
  status(player: string) {
    return (
      this.owner.get(player)?.how ??
      (this.offered.has(player) ? "unsold" : "available")
    );
  }
}

// Scoring -------------------------------------------------------------------

export type Delivery = {
  runs: number;
  extra: "none" | "wide" | "noBall" | "bye" | "legBye";
  wicket: "none" | "bowled" | "caught" | "runOut" | "stumped" | "lbw";
  bowler: number;
  kind?: "completed" | "overthrow";
  batters?: number[];
  out?: "partner";
  crossed?: true;
  removed?: true;
  whole?: true;
  fielder?: number;
  shot?: string;
};
export type Terms = {
  names: [string, string];
  sizes: [number, number];
  // The side that bats first.
  first: 0 | 1;
  overs: number;
  // A knockout match: a tie goes to a Super Over.
  knockout: boolean;
  // Ended by the organizer, for this reason.
  ended?: string;
};
export type Turn = {
  side: 0 | 1;
  runs: number;
  wickets: number;
  legal: number;
  extras: number;
  closed: boolean;
  batting: {
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    out: string;
    came: boolean;
  }[];
  bowling: { runs: number; balls: number; wickets: number; bowled: boolean }[];
  fielding: { catches: number; runOuts: number; stumpings: number }[];
  uncredited: number;
  // The two ends. Null waits for a new batter.
  facing: number | null;
  other: number | null;
  freeHit: boolean;
  // The next ball starts an over.
  fresh: boolean;
  lastBowler: number;
};
export type Sheet = {
  turns: Turn[];
  result: string;
  // Null for a tie, no result or an unfinished match.
  winner: 0 | 1 | null;
  tied: boolean;
  abandoned: boolean;
  // Innings and over of every ball that counts, by its index.
  places: Map<number, { turn: number; over: number }>;
};
export class Illegal extends Error {}
function law(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Illegal(why);
}

const begin = (terms: Terms, side: 0 | 1): Turn => ({
  side,
  runs: 0,
  wickets: 0,
  legal: 0,
  extras: 0,
  closed: false,
  batting: Array.from({ length: terms.sizes[side] }, () => ({
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: "none",
    came: false,
  })),
  bowling: Array.from({ length: terms.sizes[1 - side] }, () => ({
    runs: 0,
    balls: 0,
    wickets: 0,
    bowled: false,
  })),
  fielding: Array.from({ length: terms.sizes[1 - side] }, () => ({
    catches: 0,
    runOuts: 0,
    stumpings: 0,
  })),
  uncredited: 0,
  facing: null,
  other: null,
  freeHit: false,
  fresh: true,
  lastBowler: -1,
});
export const bench = (t: Turn) =>
  t.batting.flatMap((b, n) => (b.came ? [] : [n]));
const superOver = (sheet: { turns: Turn[] }) => sheet.turns.length > 2;
export const wicketLimit = (sheet: { turns: Turn[] }, t: Turn) =>
  superOver(sheet) ? Math.min(2, t.batting.length - 1) : t.batting.length - 1;
export const targetOf = (sheet: { turns: Turn[] }) =>
  sheet.turns.length % 2 ? null : sheet.turns.at(-2)!.runs + 1;

// Strict: a delivery that could not have happened like this is refused.
export function umpire(terms: Terms, log: Delivery[]): Sheet {
  const sheet: Sheet = {
    turns: [begin(terms, terms.first)],
    result: "",
    winner: null,
    tied: false,
    abandoned: false,
    places: new Map(),
  };
  log.forEach((ball, index) => {
    if (!ball.removed) deliver(terms, sheet, ball, index);
  });
  if (!sheet.result && terms.ended !== undefined) {
    sheet.result = "No result" + (terms.ended ? " · " + terms.ended : "");
    sheet.abandoned = true;
  }
  return sheet;
}

function deliver(terms: Terms, sheet: Sheet, ball: Delivery, index: number) {
  law(!sheet.result, "the match is over");
  const t = sheet.turns.at(-1)!;
  const target = targetOf(sheet);
  const { extra, wicket } = ball;
  const wide = extra === "wide",
    noBall = extra === "noBall",
    byes = extra === "bye" || extra === "legBye";
  const fair = !wide && !noBall;

  // Who bats.
  const waiting = [t.facing, t.other].filter((x) => x === null).length;
  const names = ball.batters ?? bench(t).slice(0, waiting);
  law(names.length === waiting, "name exactly the batters who come in");
  law(new Set(names).size === waiting, "two different batters");
  law(
    names.every((n) => bench(t).includes(n)),
    "only somebody who has not batted comes in",
  );
  const coming = [...names];
  t.facing ??= coming.shift()!;
  t.other ??= coming.shift()!;
  t.batting[t.facing].came = t.batting[t.other].came = true;

  // Who bowls.
  law(
    t.fresh ? ball.bowler !== t.lastBowler : ball.bowler === t.lastBowler,
    "one bowler for an over, another one for the next",
  );
  const bowler = t.bowling[ball.bowler];
  law(bowler, "no such bowler");
  law(
    ball.fielder === undefined || t.fielding[ball.fielder],
    "no such fielder",
  );
  bowler.bowled = true;
  t.lastBowler = ball.bowler;
  sheet.places.set(index, {
    turn: sheet.turns.length - 1,
    over: Math.floor(t.legal / 6),
  });

  // How somebody can get out.
  if (wicket !== "none" && wicket !== "runOut") {
    law(!ball.runs && !byes, "no runs with this wicket");
    law(!t.freeHit && !noBall, "only a run-out on a free hit or no-ball");
    law(!wide || wicket === "stumped", "only stumped or run out on a wide");
    law(
      wicket !== "stumped" || ball.fielder !== ball.bowler,
      "the bowler cannot stump",
    );
  }

  // The runs that count. A chase stops at its target, except for a boundary.
  const penalty = fair ? 0 : 1;
  const toBoundary =
    !ball.kind && wicket === "none" && (ball.runs === 4 || ball.runs === 6);
  let runs = ball.runs + (ball.kind === "overthrow" ? 4 : 0);
  if (target !== null) {
    const left = target - t.runs - penalty;
    if (left <= 0)
      law(
        !ball.runs && !ball.kind && wicket === "none",
        "the penalty has won the match",
      );
    else if (!toBoundary && ball.runs >= left) {
      law(wicket === "none", "the runs have won the match");
      runs = left;
    }
  }
  t.runs += runs + penalty;
  t.extras += penalty + (wide || byes ? runs : 0);
  bowler.runs += penalty + (byes ? 0 : runs);
  const batter = t.batting[t.facing];
  if (!wide) batter.balls++;
  if (extra === "none" || noBall) {
    batter.runs += runs;
    if (toBoundary) batter[ball.runs === 4 ? "fours" : "sixes"]++;
  }
  if (fair) {
    t.legal++;
    bowler.balls++;
  }
  // A free hit lasts until a fair ball.
  t.freeHit = noBall || (t.freeHit && wide);

  // Where the two batters are now. They change ends with every run, also with
  // an unfinished one on which they had crossed.
  const odd = (runs + (ball.crossed ? 1 : 0)) % 2 === 1;
  let near: number | null = odd ? t.other : t.facing,
    far: number | null = odd ? t.facing : t.other;
  if (wicket !== "none") {
    const gone = ball.out ? t.other : t.facing;
    t.batting[gone].out = wicket;
    t.wickets++;
    if (wicket !== "runOut") bowler.wickets++;
    if (near === gone) near = null;
    else far = null;
    if (["caught", "stumped", "runOut"].includes(wicket)) {
      const helper =
        ball.fielder === undefined ? undefined : t.fielding[ball.fielder];
      if (!helper) t.uncredited++;
      else if (wicket === "caught") helper.catches++;
      else if (wicket === "runOut") helper.runOuts++;
      else helper.stumpings++;
    }
  }
  t.fresh = fair && t.legal % 6 === 0;
  [t.facing, t.other] = t.fresh ? [far, near] : [near, far];

  // The end of an innings or of the match.
  const limit = wicketLimit(sheet, t);
  const quota = superOver(sheet) ? 6 : terms.overs * 6;
  t.closed = t.wickets >= limit || t.legal === quota;
  const suffix = superOver(sheet) ? " (Super Over)" : "";
  const say = (side: 0 | 1, n: number, what: string) => {
    sheet.winner = side;
    sheet.result = `${terms.names[side]} won by ${n} ${what}${n === 1 ? "" : "s"}${suffix}`;
  };
  if (target !== null && t.runs >= target) {
    t.closed = true;
    say(t.side, limit - t.wickets, "wicket");
  } else if (!t.closed) {
    // The last one on the bench is no choice and is in at once.
    const last = bench(t);
    if ((t.facing === null || t.other === null) && last.length === 1) {
      t.facing ??= last[0];
      t.other ??= last[0];
      t.batting[last[0]].came = true;
    }
  } else if (target === null)
    sheet.turns.push(begin(terms, (1 - t.side) as 0 | 1));
  else if (t.runs < target - 1)
    say((1 - t.side) as 0 | 1, target - 1 - t.runs, "run");
  else if (terms.knockout && !superOver(sheet))
    // Whoever batted second bats first now.
    sheet.turns.push(begin(terms, t.side));
  else {
    sheet.tied = true;
    sheet.result = "Match tied" + suffix;
  }
}

// Figures -------------------------------------------------------------------

export const blank = () => ({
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
  best: null as { wickets: number; runs: number } | null,
  catches: 0,
  runOuts: 0,
  stumpings: 0,
});
export type Figures = ReturnType<typeof blank>;

// What everybody in the two lineups did. Super Overs do not count.
export function figures(terms: Terms, sheet: Sheet): [Figures[], Figures[]] {
  const all = terms.sizes.map((n) => Array.from({ length: n }, blank)) as [
    Figures[],
    Figures[],
  ];
  if (!sheet.places.size) return all;
  for (const f of all.flat()) f.matches = 1;
  for (const t of sheet.turns.slice(0, 2)) {
    t.batting.forEach((b, n) => {
      if (!b.came) return;
      const notOut = b.out === "none";
      Object.assign(all[t.side][n], {
        innings: 1,
        notOuts: notOut ? 1 : 0,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        fifties: b.runs >= 50 && b.runs <= 99 ? 1 : 0,
        hundreds: b.runs >= 100 ? 1 : 0,
        highest: b.runs,
        highestNotOut: notOut,
      });
    });
    t.bowling.forEach((b, n) => {
      if (!b.bowled) return;
      Object.assign(all[1 - t.side][n], {
        spells: 1,
        legal: b.balls,
        conceded: b.runs,
        wickets: b.wickets,
        threes: b.wickets === 3 || b.wickets === 4 ? 1 : 0,
        fives: b.wickets >= 5 ? 1 : 0,
        best: { wickets: b.wickets, runs: b.runs },
      });
    });
    t.fielding.forEach((f, n) => Object.assign(all[1 - t.side][n], f));
  }
  return all;
}
export function sum(list: Figures[]): Figures {
  const total = blank();
  for (const f of list) {
    for (const key of Object.keys(total) as (keyof Figures)[])
      if (!["highest", "highestNotOut", "best"].includes(key))
        (total[key] as number) += f[key] as number;
  }
  const scores = list
    .filter((f) => f.innings)
    .sort(
      (a, b) =>
        b.highest - a.highest ||
        Number(b.highestNotOut) - Number(a.highestNotOut),
    );
  if (scores[0]) {
    total.highest = scores[0].highest;
    total.highestNotOut = scores[0].highestNotOut;
  }
  total.best =
    list
      .flatMap((f) => f.best ?? [])
      .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null;
  return total;
}

// The published weights, version 1.
const held = (f: Figures) => f.catches + f.runOuts + f.stumpings;
export function award(f: Figures, kind: string) {
  const batting =
    f.runs + f.fours + f.sixes * 2 + f.fifties * 10 + f.hundreds * 20;
  const bowling = f.wickets * 20 + f.threes * 10 + f.fives * 20;
  const fielding = f.catches * 8 + f.runOuts * 8 + f.stumpings * 10;
  if (kind === "batting") return batting;
  if (kind === "bowling") return bowling;
  if (kind === "fielding") return fielding;
  if (kind === "allRound" && !(f.runs && f.wickets)) return 0;
  return batting + bowling + fielding;
}
// Equal points go to the winning side, then runs, wickets, dismissals, name.
export function bestOf<T extends { name: string; f: Figures; won?: boolean }>(
  players: T[],
  kind: string,
) {
  return players
    .map((p) => ({ ...p, points: award(p.f, kind) }))
    .filter((p) => p.points > 0)
    .sort(
      (a, b) =>
        b.points - a.points ||
        Number(!!b.won) - Number(!!a.won) ||
        b.f.runs - a.f.runs ||
        b.f.wickets - a.f.wickets ||
        held(b.f) - held(a.f) ||
        a.name.localeCompare(b.name),
    )[0];
}
export function leaderboard(
  players: { name: string; f: Figures }[],
  board: "batting" | "bowling" | "fielding",
) {
  const per = (a: number, b: number, none: number) => (b ? a / b : none);
  const by = {
    batting: (f: Figures) => [f.runs, per(f.runs, f.balls, 0)],
    bowling: (f: Figures) => [
      f.wickets,
      -per(f.conceded, f.legal, Number.MAX_VALUE),
    ],
    fielding: (f: Figures) => [held(f), 0],
  }[board];
  const has = {
    batting: (f: Figures) => f.innings,
    bowling: (f: Figures) => f.spells,
    fielding: held,
  }[board];
  return players
    .filter((p) => has(p.f))
    .sort((a, b) => {
      const [x, y] = [by(a.f), by(b.f)];
      return y[0] - x[0] || y[1] - x[1] || a.name.localeCompare(b.name);
    })
    .map((p) => p.name);
}

// Table ---------------------------------------------------------------------

export type Played = { teams: [string, string]; terms: Terms; sheet: Sheet };
// Two points for a win, one for a tie or no result. Order: points, net run
// rate, wins, name. A side that is all out used its full quota of balls.
export function table(matches: Played[]) {
  const rows = new Map<
    string,
    { team: string; name: string; won: number; lost: number; tied: number } & {
      noResult: number;
      made: [number, number];
      given: [number, number];
    }
  >();
  const row = (team: string, name: string) => {
    if (!rows.has(team))
      rows.set(team, {
        team,
        name,
        won: 0,
        lost: 0,
        tied: 0,
        noResult: 0,
        made: [0, 0],
        given: [0, 0],
      });
    return rows.get(team)!;
  };
  for (const { teams, terms, sheet } of matches)
    teams.forEach((team, side) => {
      const r = row(team, terms.names[side]);
      if (!sheet.result) return;
      if (sheet.abandoned) return void r.noResult++;
      if (sheet.tied) r.tied++;
      else if (sheet.winner === side) r.won++;
      else r.lost++;
      for (const t of sheet.turns.slice(0, 2)) {
        const allOut = t.wickets === t.batting.length - 1;
        const account = t.side === side ? r.made : r.given;
        account[0] += t.runs;
        account[1] += allOut ? terms.overs * 6 : t.legal;
      }
    });
  return [...rows.values()]
    .map(({ made, given, ...r }) => ({
      ...r,
      played: r.won + r.lost + r.tied + r.noResult,
      points: 2 * r.won + r.tied + r.noResult,
      nrr:
        made[1] && given[1]
          ? (made[0] / made[1]) * 6 - (given[0] / given[1]) * 6
          : null,
    }))
    .sort((a, b) => {
      // Rates that differ only by rounding are equal.
      const gap =
        a.nrr === null || b.nrr === null
          ? Number(a.nrr === null) - Number(b.nrr === null)
          : Math.abs(b.nrr - a.nrr) < 1e-9
            ? 0
            : b.nrr - a.nrr;
      return (
        b.points - a.points ||
        gap ||
        b.won - a.won ||
        a.name.localeCompare(b.name)
      );
    });
}
