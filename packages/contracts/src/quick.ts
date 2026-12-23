export type Team = { name: string; players: string[] };
export type Setup = {
  teams: [Team, Team];
  overs: number;
  wide: number;
  noBall: number;
  lastMan: boolean;
  freeHit: boolean;
  maxOvers: number;
};
export type Ball = {
  runs: number;
  extra: "none" | "wide" | "noBall" | "bye" | "legBye";
  wicket: "none" | "bowled" | "caught" | "runOut" | "stumped" | "lbw";
  bowler: number;
};
export type Change = { id: string; index: number; ball: Ball };
export type Match = {
  id: string;
  setup: Setup;
  changes: Change[];
  canScore: boolean;
  owner: boolean;
};
export type Batter = {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: Ball["wicket"];
};
export type Bowler = { runs: number; balls: number; wickets: number };
export type Innings = {
  runs: number;
  legal: number;
  wickets: number;
  extras: number;
  batters: Batter[];
  bowlers: Bowler[];
  striker: number;
  partner: number;
  freeHit: boolean;
  bowler: number;
  start: number;
};
export type Score = {
  innings: Innings[];
  result: string;
  balls: Ball[];
  adjusted?: number;
};

// The server and the offline scorer use the same rules. Never accept totals from a client.
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function exact(obj: object, fields: string) {
  const keys = fields.split(" ");
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length &&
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
function validate(setup: Setup) {
  exact(setup, "teams overs wide noBall lastMan freeHit maxOvers");
  const { teams, overs, wide, noBall, maxOvers } = setup;
  check(Array.isArray(teams) && teams.length === 2, "Choose two teams.");
  for (const team of teams) {
    exact(team, "name players");
    check(
      Array.isArray(team.players) && numberIn(team.players.length, 2, 15),
      "Enter 2–15 players per team.",
    );
    uniqueNames(team.players);
  }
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
    wickets: 0,
    extras: 0,
    freeHit: false,
    bowler: -1,
    start,
    striker: 0,
    partner: 1,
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
function play(s: Setup, i: Innings, b: Ball, firstInOver: boolean) {
  const { extra, wicket, runs, bowler } = b;
  const wide = extra === "wide",
    noBall = extra === "noBall",
    bye = extra === "bye" || extra === "legBye";
  const out = wicket !== "none";
  check(numberIn(bowler, 0, i.bowlers.length - 1), "Choose a bowler.");
  check(
    firstInOver || i.bowler === bowler,
    "Keep the same bowler until the over ends.",
  );
  const bowling = i.bowlers[bowler],
    batting = i.batters[i.striker];
  check(
    !s.maxOvers || bowling.balls < s.maxOvers * 6,
    "Bowler has reached the over limit.",
  );
  if (out) {
    check(runs === 0 && !bye, "Record wickets without additional runs.");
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
    if (runs === 4) batting.fours++;
    if (runs === 6) batting.sixes++;
  }
  if (noBall) i.freeHit = s.freeHit;
  if (!wide && !noBall) {
    i.legal++;
    bowling.balls++;
    i.freeHit = false;
  }
  if (out) {
    batting.out = wicket;
    if (wicket !== "runOut") bowling.wickets++;
    i.wickets++;
    const next = i.wickets + 1;
    if (i.legal === 6 * s.overs) i.striker = -1;
    else if (next < i.batters.length) i.striker = next;
    else if (s.lastMan) {
      i.striker = i.partner;
      i.partner = -1;
    } else i.striker = -1;
  }
  if (i.partner !== -1 && i.striker !== -1) {
    const endOver = !wide && !noBall && i.legal % 6 === 0;
    if ((runs % 2 === 1) !== endOver)
      [i.striker, i.partner] = [i.partner, i.striker];
  }
}

export function score(s: Setup, changes: Change[]): Score {
  return calculate(s, changes, false);
}

// Older journals may include runs after a winning penalty. Keep the original
// changes available for audit and correction, but show only the valid score.
export function readScore(s: Setup, changes: Change[]): Score {
  return calculate(s, changes, true);
}

function calculate(s: Setup, changes: Change[], historical: boolean): Score {
  validate(s);
  check(Array.isArray(changes), "Invalid delivery history.");
  const balls: Ball[] = [];
  const ids = new Set<string>();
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
    exact(ball, "extra runs wicket bowler");
    check(
      numberIn(ball.runs, 0, 6) &&
        ["none", "wide", "noBall", "bye", "legBye"].includes(ball.extra) &&
        ["none", "bowled", "caught", "runOut", "stumped", "lbw"].includes(
          ball.wicket,
        ),
      "Invalid delivery.",
    );
    if (index < balls.length) {
      // Keep previously recorded balls attached to the same batting side.
      const before = replay(s, balls, true).innings[1]?.start ?? balls.length;
      balls[index] = ball;
      const after = replay(s, balls, true).innings[1]?.start ?? balls.length;
      check(
        before === after,
        "This correction would move recorded deliveries between innings.",
      );
    } else balls.push(ball);
  }
  return replay(s, balls, historical);
}
function replay(s: Setup, balls: Ball[], historical: boolean): Score {
  const state: Score = { innings: [innings(s, 0, 0)], result: "", balls };
  let opening = true;
  for (const [index, delivery] of balls.entries()) {
    let ball = delivery;
    check(
      !state.result,
      "Correction would leave deliveries after the match ended.",
    );
    const i = state.innings.at(-1)!;
    if (state.innings.length === 2) {
      const penalty =
        ball.extra === "wide" ? s.wide : ball.extra === "noBall" ? s.noBall : 0;
      if (i.runs + penalty > state.innings[0].runs) {
        check(
          ball.wicket === "none",
          "The penalty wins the match before this wicket.",
        );
        if (ball.runs) {
          check(
            historical,
            "The penalty wins the match on delivery " +
              (index + 1) +
              ". Set its additional runs to zero.",
          );
          state.adjusted = index;
          state.balls = balls.slice();
          state.balls[index] = ball = { ...ball, runs: 0 };
        }
      }
    }
    play(s, i, ball, opening);
    opening =
      ball.extra !== "wide" && ball.extra !== "noBall" && i.legal % 6 === 0;
    const limit = i.batters.length - (s.lastMan ? 0 : 1);
    const closed = i.wickets >= limit || i.legal === 6 * s.overs;
    const target = state.innings[0].runs;
    if (state.innings.length === 1) {
      if (closed) {
        state.innings.push(innings(s, 1, index + 1));
        opening = true;
      }
    } else if (i.runs > target) {
      const left = limit - i.wickets;
      state.result =
        s.teams[1].name +
        " won by " +
        left +
        (left === 1 ? " wicket" : " wickets");
    } else if (closed) {
      const margin = target - i.runs;
      state.result = margin
        ? s.teams[0].name +
          " won by " +
          margin +
          (margin === 1 ? " run" : " runs")
        : "Match tied";
    }
  }
  return state;
}
