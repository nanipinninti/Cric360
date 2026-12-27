export type Team = { name: string; players: string[]; captain?: number };
export type Toss = { winner: 0 | 1; chose: "bat" | "bowl" };
export type Setup = {
  teams: [Team, Team];
  // Absent when nobody recorded it. Then the first team bats first.
  toss?: Toss;
  oneTip?: boolean;
  powerplay?: number;
  powerplayStart?: number;
  retireAt?: number;
  superOver?: boolean;
  overs: number;
  wide: number;
  noBall: number;
  lastMan: boolean;
  freeHit: boolean;
  maxOvers: number;
  // The organizer ended the match without a result, for this reason.
  noResult?: string;
};
// Named for a right-handed batter. The scorer picks the name, never an angle.
export const shots = [
  "fineLeg",
  "squareLeg",
  "midwicket",
  "longOn",
  "longOff",
  "cover",
  "point",
  "third",
] as const;
export type Shot = (typeof shots)[number];
export type Ball = {
  kind?: "completed" | "overthrow";
  runs: number;
  extra: "none" | "wide" | "noBall" | "bye" | "legBye";
  wicket:
    "none" | "bowled" | "caught" | "runOut" | "stumped" | "lbw" | "oneTip";
  bowler: number;
  // Who came in to bat for this delivery: the striker first, then the partner.
  // Matches scored before the scorer chose batters do not have it.
  batters?: number[];
  // For a run-out. `runs` are the runs completed before it. Without `out` it
  // was the striker, and without `crossed` they had not crossed on the next.
  out?: "partner";
  crossed?: true;
  // Recorded by mistake. It keeps its place in the log and counts for nothing.
  removed?: true;
  // In a correction: the bowler is for the whole over, not for this ball only.
  whole?: true;
  // Optional details. Absent means nobody recorded it, never a guess.
  fielder?: number;
  shot?: Shot;
};
export type Change = { id: string; index: number; ball: Ball };
export type Match = {
  id: string;
  setup: Setup;
  changes: Change[];
  canScore: boolean;
  owner: boolean;
  // Home and away logos. Null when the match is not part of a tournament.
  logos: [string | null, string | null] | null;
};
export type Batter = {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  retired?: boolean;
  out: Ball["wicket"];
};
export type Bowler = { runs: number; balls: number; wickets: number };
export type Innings = {
  side: number;
  retired: number;
  runs: number;
  legal: number;
  wickets: number;
  extras: number;
  batters: Batter[];
  bowlers: Bowler[];
  // The place in the lineup, `nobody`, or `awaited` until a batter is chosen.
  striker: number;
  partner: number;
  // Everybody who came in, in that order.
  order: number[];
  freeHit: boolean;
  bowler: number;
  start: number;
};
// Who faced each effective delivery, with innings numbered from zero.
export type Facing = {
  innings: number;
  index: number;
  striker: number;
  partner: number;
  ball: Ball;
  // Who came in for this delivery, who could have, and whether the lineup
  // decided it because the scorer did not say.
  joined: number[];
  free: boolean[];
  guessed: boolean;
};
export type Score = {
  innings: Innings[];
  result: string;
  // Ended by the organizer without a winner.
  abandoned?: true;
  // Everything recorded, also the balls that were removed.
  balls: Ball[];
  // The last ball that counts, or -1.
  last: number;
  // A new over is about to start, so a bowler has to be named.
  opening: boolean;
  adjusted?: number;
  capped?: number;
};

export const canShoot = (b: Pick<Ball, "extra" | "wicket">) =>
  (b.extra === "none" || b.extra === "noBall") &&
  ["none", "caught", "oneTip", "runOut"].includes(b.wicket);
export const canField = (b: Pick<Ball, "wicket">) =>
  ["caught", "oneTip", "runOut", "stumped"].includes(b.wicket);

// Drop optional details that no longer fit after another field changes.
export function tidy({ shot, fielder, out, crossed, ...ball }: Ball): Ball {
  const runOut = ball.wicket === "runOut";
  return {
    ...ball,
    ...(out && runOut ? { out } : {}),
    ...(crossed && runOut ? { crossed } : {}),
    ...(shot && canShoot(ball) ? { shot } : {}),
    ...(fielder !== undefined && canField(ball) ? { fielder } : {}),
  };
}

// Fours and sixes. Runs completed before a run-out were all run.
export const boundary = (b: Pick<Ball, "kind" | "runs" | "wicket">) =>
  !b.kind && b.wicket === "none" && (b.runs === 4 || b.runs === 6);
// The place of whoever got out.
export const dismissed = (f: Pick<Facing, "striker" | "partner" | "ball">) =>
  f.ball.out === "partner" ? f.partner : f.striker;

export const battingFirst = ({ toss }: Pick<Setup, "toss">): 0 | 1 =>
  !toss || (toss.winner === 0) === (toss.chose === "bat") ? 0 : 1;
// Deliveries name players by position. They mean the same people only while the
// lineups and the batting side are the same.
export const lineupsOf = ({ teams }: Pick<Setup, "teams">) =>
  teams.map((t) => t.players);
export const samePlaces = (a: Setup, b: Setup) =>
  battingFirst(a) === battingFirst(b) &&
  JSON.stringify(lineupsOf(a)) === JSON.stringify(lineupsOf(b));
export const tossText = ({ teams, toss }: Pick<Setup, "teams" | "toss">) =>
  toss
    ? teams[toss.winner].name + " won the toss and chose to " + toss.chose
    : "";

// The server and the offline scorer use the same rules. Never accept totals from a client.
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function exact(obj: object, fields: string, optional: string[] = []) {
  const keys = fields.split(" ");
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) => keys.includes(k) || optional.includes(k)) &&
      keys.every((k) => Object.hasOwn(obj, k)),
    "Invalid match fields.",
  );
}
function numberIn(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max;
}
function uniqueNames(names: string[]) {
  const seen = new Set<string>();
  for (const name of names) {
    check(
      typeof name === "string" &&
        name === name.trim() &&
        name.length > 0 &&
        name.length <= 50 &&
        !/\p{Cc}/u.test(name),
      "Use names of 1–50 characters without leading or trailing spaces.",
    );
    const key = name.normalize().toLowerCase();
    check(
      !seen.has(key),
      "Use different team names and unique player names within each team.",
    );
    seen.add(key);
  }
}
export function validateTeam(team: Team) {
  exact(team, "name players", ["captain"]);
  uniqueNames([team.name]);
  check(
    Array.isArray(team.players) && numberIn(team.players.length, 2, 15),
    "Enter 2–15 players per team.",
  );
  uniqueNames(team.players);
  check(
    team.captain === undefined ||
      numberIn(team.captain, 0, team.players.length - 1),
    "Choose a captain from the lineup.",
  );
}
function validate(setup: Setup) {
  exact(setup, "teams overs wide noBall lastMan freeHit maxOvers", [
    "toss",
    "oneTip",
    "retireAt",
    "powerplay",
    "powerplayStart",
    "superOver",
    "noResult",
  ]);
  const { teams, overs, wide, noBall, maxOvers } = setup;
  check(Array.isArray(teams) && teams.length === 2, "Choose two teams.");
  teams.forEach(validateTeam);
  if (setup.toss !== undefined) {
    exact(setup.toss, "winner chose");
    check(
      numberIn(setup.toss.winner, 0, 1) &&
        ["bat", "bowl"].includes(setup.toss.chose),
      "Choose who won the toss and what they chose.",
    );
  }
  check(
    (setup.oneTip === undefined || typeof setup.oneTip === "boolean") &&
      (setup.superOver === undefined || typeof setup.superOver === "boolean"),
    "Invalid match options.",
  );
  check(
    setup.retireAt === undefined || numberIn(setup.retireAt, 0, 999),
    "Retirement must be 0–999 runs.",
  );
  check(
    setup.powerplayStart === undefined ||
      numberIn(setup.powerplayStart, 1, setup.powerplay || 1),
    "Powerplay start must not exceed the end over.",
  );
  check(
    setup.powerplay === undefined || numberIn(setup.powerplay, 0, overs),
    "Powerplay must fit the match length.",
  );
  check(
    setup.noResult === undefined ||
      (typeof setup.noResult === "string" && setup.noResult.length <= 80),
    "Give a reason of up to 80 characters.",
  );
  uniqueNames(teams.map((t) => t.name));
  check(
    numberIn(overs, 1, 50) && numberIn(maxOvers, 0, overs),
    "Check the match length and bowler limit.",
  );
  check(
    numberIn(wide, 1, 5) && numberIn(noBall, 1, 5),
    "Wide and no-ball penalties must be 1–5 runs.",
  );
  check(
    typeof setup.lastMan === "boolean" && typeof setup.freeHit === "boolean",
    "Invalid playing rules.",
  );
  for (const team of teams)
    check(
      !maxOvers || maxOvers * team.players.length >= overs,
      "Bowler limit leaves too few overs for this team.",
    );
}

function innings(setup: Setup, side: number, start: number): Innings {
  return {
    runs: 0,
    legal: 0,
    side,
    retired: 0,
    wickets: 0,
    extras: 0,
    freeHit: false,
    bowler: -1,
    start,
    striker: awaited,
    partner: awaited,
    order: [],
    batters: setup.teams[side].players.map(() => ({
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: "none",
    })),
    bowlers: setup.teams[1 - side].players.map(() => ({
      runs: 0,
      balls: 0,
      wickets: 0,
    })),
  };
}
// Who may bowl the next over. Nobody bowls two in a row, unless the limit
// leaves nobody else, because the match has to go on.
export function nextBowlers(
  maxOvers: number,
  i: Pick<Innings, "bowler" | "bowlers">,
) {
  const left = i.bowlers.map((b) => !maxOvers || b.balls < maxOvers * 6);
  const others = left.map((ok, n) => ok && n !== i.bowler);
  return others.includes(true) ? others : left;
}
export const nobody = -1,
  awaited = -2;
// Who may come in to bat.
export const nextBatters = (
  i: Pick<Innings, "batters" | "striker" | "partner">,
) =>
  i.batters.map(
    (b, n) =>
      b.out === "none" && !b.retired && n !== i.striker && n !== i.partner,
  );
// How many batters have to be chosen before the next delivery.
export const missing = (i: Pick<Innings, "striker" | "partner">) =>
  [i.striker, i.partner].filter((n) => n === awaited).length;
// Both batters once the scorer's choice for the empty places is known.
export function seated(
  i: Pick<Innings, "striker" | "partner">,
  picks: (number | undefined)[],
) {
  let n = 0;
  const at = (slot: number) =>
    slot === awaited ? (picks[n++] ?? awaited) : slot;
  return { striker: at(i.striker), partner: at(i.partner) };
}
// The order of a batting table: those who came in, then the rest.
export const batted = (i: Pick<Innings, "order" | "batters">) => [
  ...i.order,
  ...i.batters.map((_, n) => n).filter((n) => !i.order.includes(n)),
];
// An unnamed place, or a name that a correction made impossible, goes to the
// next player in the lineup. Only the newest change must name a possible one.
function comeIn(i: Innings, named: number[] | undefined, strict: boolean) {
  const free = nextBatters(i);
  const places = (["striker", "partner"] as const).filter(
    (place) => i[place] === awaited,
  );
  const choice = free.filter(Boolean).length > 1;
  check(
    !strict ||
      (named?.length === places.length &&
        new Set(named).size === named.length &&
        named.every((n) => free[n])),
    "Choose a batter who can still come in.",
  );
  let guessed = false;
  const joined = places.map((place, n) => {
    const open = nextBatters(i);
    let slot = named?.[n] ?? nobody;
    if (!open[slot]) {
      guessed = choice;
      slot = open.findIndex((ok, k) => ok && !named?.includes(k));
      if (slot < 0) slot = open.indexOf(true);
    }
    i.order.push(slot);
    return (i[place] = slot);
  });
  return { free, joined, guessed };
}
function play(
  s: Setup,
  i: Innings,
  b: Ball,
  firstInOver: boolean,
  winning: boolean,
  chosen: boolean,
) {
  const { extra, wicket, runs, bowler } = b;
  const wide = extra === "wide",
    noBall = extra === "noBall",
    bye = extra === "bye" || extra === "legBye";
  const out = wicket !== "none";
  check(numberIn(bowler, 0, i.bowlers.length - 1), "Choose a bowler.");
  check(
    b.fielder === undefined || numberIn(b.fielder, 0, i.bowlers.length - 1),
    "Choose a fielder from the bowling side.",
  );
  check(
    wicket !== "stumped" || b.fielder !== bowler,
    "The bowler cannot complete a stumping.",
  );
  check(firstInOver || i.bowler === bowler, oneBowler);
  const bowling = i.bowlers[bowler],
    batting = i.batters[i.striker];
  check(
    !s.maxOvers || bowling.balls < s.maxOvers * 6,
    "Bowler has reached the over limit.",
  );
  check(
    !chosen || !firstInOver || nextBowlers(s.maxOvers, i)[bowler],
    "A bowler cannot bowl two overs in a row.",
  );
  check(
    wicket !== "oneTip" || s.oneTip,
    "Enable one-tip-one-hand to record this catch.",
  );
  if (out) {
    check(
      wicket === "runOut" || (runs === 0 && !bye),
      "Only a run-out can have completed runs. Record this wicket without them.",
    );
    check(
      b.out !== "partner" || i.partner !== nobody,
      "The last batter has no partner who could be out.",
    );
    check(
      !(i.freeHit || noBall) || wicket === "runOut",
      "Only a run-out is available on a free hit or no-ball.",
    );
    check(
      !wide || wicket === "runOut" || wicket === "stumped",
      "Only a stumping or run-out is available on a wide.",
    );
  }
  i.bowler = bowler;
  const penalty = wide ? s.wide : noBall ? s.noBall : 0;
  i.runs += runs + penalty;
  i.extras += penalty + (wide || bye ? runs : 0);
  bowling.runs += penalty + (bye ? 0 : runs);
  if (!wide) batting.balls++;
  if (!wide && !bye) {
    batting.runs += runs;
    if (boundary(b)) batting[runs === 4 ? "fours" : "sixes"]++;
  }
  if (noBall) i.freeHit = s.freeHit;
  if (!wide && !noBall) {
    i.legal++;
    bowling.balls++;
    i.freeHit = false;
  }
  const leaving: ("striker" | "partner")[] = [];
  if (out) {
    const place = b.out ?? "striker";
    leaving.push(place);
    i.batters[i[place]].out = wicket;
    if (wicket !== "runOut") bowling.wickets++;
    i.wickets++;
  }
  // Reaching the limit retires the striker, also when the partner is run out.
  const retire =
    !winning &&
    batting.out === "none" &&
    !!s.retireAt &&
    batting.runs >= s.retireAt;
  if (retire) {
    leaving.push("striker");
    batting.retired = true;
    i.retired++;
  }
  if (leaving.length) {
    const over = i.legal === 6 * s.overs;
    let left = over ? 0 : nextBatters(i).filter(Boolean).length;
    for (const place of leaving) i[place] = left-- > 0 ? awaited : nobody;
    // The last one bats on alone, when the rules allow it.
    if (!over && s.lastMan && i.striker === nobody) {
      i.striker = i.partner;
      i.partner = nobody;
    }
  }
  if (i.partner !== nobody && i.striker !== nobody) {
    const endOver = !wide && !noBall && i.legal % 6 === 0;
    // Crossing on an unfinished run changes ends, although it does not count.
    if (((runs + (b.crossed ? 1 : 0)) % 2 === 1) !== endOver)
      [i.striker, i.partner] = [i.partner, i.striker];
  }
}

export function score(s: Setup, changes: Change[]): Score {
  return calculate(s, changes, false);
}
// Replays the same rules and also reports who faced each delivery.
export function trace(s: Setup, changes: Change[]) {
  const facings: Facing[] = [];
  return { ...calculate(s, changes, true, facings), facings };
}

// Who faces a delivery that is being entered or corrected, and the innings
// after it if it goes on. Later deliveries play no part.
export function preview(s: Setup, changes: Change[], index: number, b: Ball) {
  const before = entered(s, changes).slice(0, index);
  const at = (ball: Ball) =>
    trace(
      s,
      [...before, ball].map((ball, index) => ({
        id: "00000000-0000-4000-8000-" + String(index).padStart(12, "0"),
        index,
        ball,
      })),
    );
  const { bowler, batters } = b;
  const plain: Ball = { runs: 0, extra: "none", wicket: "none", bowler };
  let facing: Facing;
  try {
    facing = at(batters ? { ...plain, batters } : plain).facings.at(-1)!;
  } catch {
    return undefined;
  }
  let next: Innings | undefined;
  try {
    const after = at(b);
    if (!after.result && after.innings.length === facing.innings + 1)
      next = after.innings[facing.innings];
  } catch {
    // Not a possible delivery yet. Saving it says why.
  }
  return { striker: facing.striker, partner: facing.partner, next };
}

// Who came in for a recorded delivery and who could have, if it was a choice.
export function arrival(s: Setup, changes: Change[], index: number) {
  const facing = trace(s, changes).facings.find((f) => f.index === index);
  if (!facing) return undefined;
  const { joined, free } = facing;
  return joined.length && free.filter(Boolean).length > 1
    ? { joined, free }
    : undefined;
}
// A corrected ball as it is stored. Batters nobody touched stay as recorded,
// so a correction of the runs does not claim that somebody chose them.
export function untouched(ball: Ball, shown: Ball, recorded: Ball): Ball {
  if (ball.batters?.join() !== shown.batters?.join()) return ball;
  const { batters: _, ...rest } = ball;
  return recorded.batters ? { ...rest, batters: recorded.batters } : rest;
}
// The delivery to look at again because of this change: a later one, or the one
// put back, whose new batter is only assumed now, or a later run-out that has
// become somebody else's.
export function assumed(s: Setup, changes: Change[], next: Change) {
  const was = trace(s, changes);
  const before = new Map(was.facings.map((f) => [f.index, f]));
  const back = !!was.balls[next.index]?.removed;
  return trace(s, [...changes, next]).facings.find((f) => {
    const old = before.get(f.index);
    return (
      (f.index > next.index || (back && f.index === next.index)) &&
      ((f.guessed && !old?.guessed) ||
        (f.ball.wicket === "runOut" &&
          !!old &&
          dismissed(f) !== dismissed(old)))
    );
  })?.index;
}

// Older journals may include runs after a winning penalty. Keep the original
// changes available for audit and correction, but show only the valid score.
export function readScore(s: Setup, changes: Change[]): Score {
  return calculate(s, changes, true);
}

const known = [
  "extra",
  "runs",
  "wicket",
  "bowler",
  "kind",
  "fielder",
  "shot",
  "batters",
  "out",
  "crossed",
  "removed",
  "whole",
];
// A removed ball as it is put back: with its own bowler, or with the one the
// over belongs to now.
export function restored(s: Setup, changes: Change[], index: number): Ball {
  const balls = entered(s, changes);
  const { removed: _, ...ball } = balls[index];
  const near = [
    ball,
    balls
      .slice(0, index)
      .reverse()
      .find((b) => !b.removed),
    balls.slice(index + 1).find((b) => !b.removed),
  ];
  for (const b of near)
    if (b) {
      const next = { ...ball, bowler: b.bowler };
      try {
        const id = "00000000-0000-4000-8000-000000000000";
        score(s, [...changes, { id, index, ball: next }]);
        return next;
      } catch {
        // Saving it says why, when nobody fits.
      }
    }
  return ball;
}
// Every ball as it stands after all corrections, the way it was entered.
export const entered = (s: Setup, changes: Change[]) =>
  settle(s, changes).balls;
const oneBowler = "Keep the same bowler until the over ends.";
const stays =
  "Later deliveries would no longer fit their overs or innings, so this one cannot be removed. Correct it instead.";
function calculate(
  s: Setup,
  changes: Change[],
  historical: boolean,
  facings?: Facing[],
): Score {
  validate(s);
  let state: Score;
  try {
    const { balls, named, came } = settle(s, changes);
    state = historical
      ? replay(s, balls, true, facings)
      : replay(s, balls, false, facings, named, came);
  } catch (e) {
    // The form to remove a delivery has none of the fields named here.
    check(
      !changes.at(-1)?.ball?.removed ||
        ![oneBowler, "Choose a bowler."].includes((e as Error).message),
      stays,
    );
    throw e;
  }
  // A result that was reached counts, whatever was decided before it.
  if (!state.result && s.noResult !== undefined) {
    state.result = "No result" + (s.noResult && " · " + s.noResult);
    state.abandoned = true;
  }
  return state;
}
// Which innings and over each ball that counts belongs to.
function places(s: Setup, balls: Ball[]) {
  const facings: Facing[] = [];
  replay(s, balls, true, facings);
  const legal = [0, 0, 0, 0];
  return new Map(
    facings.map(({ innings, index, ball }) => {
      const over = Math.floor(legal[innings] / 6);
      if (ball.extra !== "wide" && ball.extra !== "noBall") legal[innings]++;
      return [index, { innings, over }] as const;
    }),
  );
}
// The first ball of every over, with the bowler of the over before it.
function starts(balls: Ball[], at: ReturnType<typeof places>) {
  const list: { at: number; last: number }[] = [];
  let was: { innings: number; over: number; bowler: number } | undefined;
  for (const [n, { innings, over }] of at) {
    const same = was?.innings === innings;
    if (!same || was!.over !== over)
      list.push({ at: n, last: same ? was!.bowler : -1 });
    was = { innings, over, bowler: balls[n].bowler };
  }
  return list;
}
function settle(s: Setup, changes: Change[]) {
  check(Array.isArray(changes), "Invalid delivery history.");
  const balls: Ball[] = [];
  const ids = new Set<string>();
  // Matches scored before this rule existed keep their overs. Only a bowler
  // named by the newest change is checked against the over before.
  let named: number[] = [],
    came = -1;
  // The innings each ball had when it was last counted.
  const seats = new Map<number, number>();
  for (const change of changes) {
    exact(change, "id index ball");
    const { index, id, ball } = change;
    check(
      typeof id === "string" &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) &&
        !ids.has(id.toLowerCase()),
      "Invalid or repeated change ID.",
    );
    ids.add(id.toLowerCase());
    check(numberIn(index, 0, balls.length), "Delivery does not exist.");
    check(
      !ball ||
        typeof ball !== "object" ||
        Object.keys(ball).every((k) => known.includes(k)),
      "This match was scored with a newer version. Update the app, or reload this page.",
    );
    exact(ball, "extra runs wicket bowler", known);
    check(
      (ball.out === undefined || ball.out === "partner") &&
        (ball.crossed === undefined || ball.crossed === true) &&
        ((!ball.out && !ball.crossed) || ball.wicket === "runOut"),
      "Record who was out and whether they crossed only for a run-out.",
    );
    check(
      (ball.removed === undefined ||
        (ball.removed === true && index < balls.length)) &&
        (ball.whole === undefined ||
          (ball.whole === true && index < balls.length && !ball.removed)),
      "Only a recorded delivery can be removed or given to another bowler.",
    );
    check(
      ball.batters === undefined ||
        (Array.isArray(ball.batters) &&
          numberIn(ball.batters.length, 1, 2) &&
          ball.batters.every((n) => numberIn(n, 0, 14))),
      "Choose a batter from the lineup.",
    );
    check(
      ball.fielder === undefined || canField(ball),
      "Record a fielder only for a catch, run-out or stumping.",
    );
    check(
      ball.shot === undefined || (shots.includes(ball.shot) && canShoot(ball)),
      "Record a shot direction only when the batter hits the ball.",
    );
    check(
      ball.kind === undefined ||
        ball.kind === "completed" ||
        ball.kind === "overthrow",
      "Invalid run type.",
    );
    check(
      !ball.kind || ball.wicket === "none",
      "Choose standard runs for a dismissal.",
    );
    check(
      numberIn(ball.runs, 0, 6) &&
        ["none", "wide", "noBall", "bye", "legBye"].includes(ball.extra) &&
        [
          "none",
          "bowled",
          "caught",
          "runOut",
          "stumped",
          "lbw",
          "oneTip",
        ].includes(ball.wicket),
      "Invalid delivery.",
    );
    named = balls[index]?.bowler === ball.bowler ? [] : [index];
    came =
      !ball.batters || balls[index]?.batters?.join() === ball.batters.join()
        ? -1
        : index;
    if (index < balls.length) {
      // Keep previously recorded balls attached to the same batting side.
      const before = places(s, balls);
      const { whole, ...kept } = ball;
      const back = !!balls[index].removed && !ball.removed;
      if (whole) {
        const here = before.get(index);
        check(here, "Put this delivery back first.");
        // Its own first ball and the first one of the over after it.
        named = [];
        let over = -1;
        for (const [n, at] of before) {
          if (at.innings !== here.innings) continue;
          if (at.over !== over && [here.over, here.over + 1].includes(at.over))
            named.push(n);
          over = at.over;
          if (over === here.over)
            balls[n] = { ...balls[n], bowler: ball.bowler };
        }
      }
      balls[index] = kept;
      const after = places(s, balls);
      if (back) {
        // It can move the start of its over and of every later one.
        const old = new Map(starts(balls, before).map((x) => [x.at, x.last]));
        named = starts(balls, after)
          .filter((x) => !old.has(x.at) || old.get(x.at) !== x.last)
          .map((x) => x.at);
        // Without the balls before it, it would count for the other side.
        const seat = seats.get(index),
          now = after.get(index)?.innings;
        check(
          seat === undefined || now === undefined || now === seat,
          "Put the earlier delivery back first. This one would now count in another innings.",
        );
      }
      check(
        [...before].every(
          ([n, { innings }]) => (after.get(n)?.innings ?? innings) === innings,
        ),
        ball.removed
          ? stays
          : "This correction would move recorded deliveries between innings.",
      );
      // A correction can end a match early, and what follows does not count.
      for (const [n, at] of ball.removed ? before : after)
        seats.set(n, at.innings);
    } else balls.push(ball);
  }
  return { balls, named, came };
}
function replay(
  s: Setup,
  balls: Ball[],
  historical: boolean,
  facings?: Facing[],
  named: number[] = [],
  came = -1,
): Score {
  const opener = battingFirst(s);
  const state: Score = {
    innings: [innings(s, opener, 0)],
    result: "",
    balls,
    last: -1,
    opening: true,
  };
  let opening = true;
  const tieRules = {
    ...s,
    overs: 1,
    maxOvers: 0,
    lastMan: false,
    retireAt: 0,
    powerplay: 0,
  };
  for (const [index, delivery] of balls.entries()) {
    if (delivery.removed) continue;
    state.last = index;
    let ball = delivery;
    check(
      !state.result,
      "Correction would leave deliveries after the match ended.",
    );
    const i = state.innings.at(-1)!;
    const phase = state.innings.length - 1;
    const tieBreak = phase >= 2;
    const rules = tieBreak ? tieRules : s;
    const chasing = phase % 2 === 1;
    const target = chasing ? state.innings[phase - 1].runs + 1 : Infinity;
    const penalty =
      ball.extra === "wide" ? s.wide : ball.extra === "noBall" ? s.noBall : 0;
    const needed = target - i.runs - penalty;
    if (needed <= 0) {
      check(
        ball.wicket === "none",
        "The penalty wins the match before this wicket.",
      );
      if (ball.runs || ball.kind === "overthrow") {
        check(
          historical,
          "The penalty wins the match on delivery " +
            (index + 1) +
            ". Set its additional runs to zero and choose standard runs.",
        );
        state.adjusted = index;
        ball = { ...ball, runs: 0, kind: "completed" };
      }
    } else if (!boundary(ball) && ball.runs >= needed) {
      check(
        ball.wicket === "none",
        "The completed runs win the match before this wicket.",
      );
      if (ball.runs > needed || ball.kind === "overthrow") {
        state.capped = index;
        ball = { ...ball, runs: needed, kind: "completed" };
      }
    } else if (ball.kind === "overthrow") {
      ball = { ...ball, runs: ball.runs + 4 };
    }
    if (ball !== delivery) {
      if (state.balls === balls) state.balls = balls.slice();
      state.balls[index] = ball;
    }
    const arrival = comeIn(i, ball.batters, index === came);
    facings?.push({
      innings: phase,
      index,
      striker: i.striker,
      partner: i.partner,
      ball,
      ...arrival,
    });
    play(rules, i, ball, opening, ball.runs >= needed, named.includes(index));
    opening =
      ball.extra !== "wide" && ball.extra !== "noBall" && i.legal % 6 === 0;
    const limit = tieBreak
      ? Math.min(2, i.batters.length - 1)
      : i.batters.length - (rules.lastMan ? 0 : 1);
    const closed =
      i.wickets + i.retired >= limit || i.legal === 6 * rules.overs;
    // Nobody follows in a closed innings, and the last one left is no choice.
    if (closed) {
      if (i.striker === awaited) i.striker = nobody;
      if (i.partner === awaited) i.partner = nobody;
    } else if (nextBatters(i).filter(Boolean).length === 1)
      comeIn(i, undefined, false);
    if (chasing && i.runs >= target) {
      const left = limit - i.wickets;
      state.result =
        s.teams[i.side].name +
        " won by " +
        left +
        (left === 1 ? " wicket" : " wickets");
    } else if (closed) {
      if (!chasing) {
        state.innings.push(innings(s, 1 - i.side, index + 1));
      } else if (i.runs === target - 1 && s.superOver && !tieBreak) {
        // The chasing side bats first in a Super Over.
        state.innings.push(innings(s, 1 - opener, index + 1));
      } else {
        const margin = target - 1 - i.runs;
        state.result = margin
          ? s.teams[1 - i.side].name +
            " won by " +
            margin +
            (margin === 1 ? " run" : " runs")
          : "Match tied";
      }
      opening = true;
    }
    if (tieBreak && state.result) state.result += " (Super Over)";
  }
  state.opening = opening;
  return state;
}
