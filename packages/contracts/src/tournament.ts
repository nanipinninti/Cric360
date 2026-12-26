import type { Setup, Change } from "./quick.ts";
export const formats = [
  "league",
  "round-robin",
  "groups",
  "knockout",
  "custom",
] as const;
// Typed to confirm a deletion. A phone keyboard may add spaces or curly quotes.
export const plainName = (name: string) =>
  name
    .normalize()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
export type Summary = {
  id: string;
  name: string;
  format: (typeof formats)[number];
  overs: number;
  open: boolean;
  logoUrl: string | null;
  manager: boolean;
  auction: boolean;
};
export type Entry = {
  id: string;
  kind: "player" | "team";
  name: string;
  // Null when an organizer added the entry. Rejected as well: the player left.
  email: string | null;
  players: string[];
  status: "pending" | "approved" | "rejected";
  guestId: string | null;
  // The auction set, and how the player plays. Two separate things.
  categoryId: string | null;
  playingRole?: string | null;
  // The photo spectators see.
  photoUrl: string | null;
};
export type Person = {
  // The public profile, or null for a name used before.
  id: string | null;
  name: string;
  detail: string;
  photoUrl: string | null;
  // Already a player in this tournament.
  added: boolean;
};
export type Fixture = {
  quickId: string;
  home: string;
  away: string;
  startsAt: string;
  stage: string;
  knockout: boolean;
  // Its winner is the champion. A page saved on a phone earlier has none.
  final?: boolean;
  overs: number;
  // For organizers, after an auction. Entry IDs in batting order.
  lineups: Lineups | null;
  // A started match keeps its overs and lineups.
  started: boolean;
  // Recorded deliveries and corrections. Deleting names the number seen.
  changes: number;
  result: string;
  // Null for a tie or an unfinished match.
  winner: string | null;
};
export type Standing = {
  teamId: string;
  stage: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  // Abandoned matches. One point for each side.
  noResult: number;
  points: number;
  nrr: number | null;
};
export type Acquisition = {
  id: string;
  teamId: string;
  name: string;
  retained: boolean;
};
// A player of the team: the entry's ID after an auction, or else the name.
export type Leaders = {
  captain: string | null;
  viceCaptain: string | null;
  keeper: string | null;
};
export const leaderNames: { [role in keyof Leaders]: string } = {
  captain: "Captain",
  viceCaptain: "Vice-captain",
  keeper: "Wicketkeeper",
};
// The squad of one team as everybody sees it, its leaders first.
export type SquadPlayer = {
  key: string;
  // An individual entry, which has a photo and can be renamed.
  id: string | null;
  name: string;
  photoUrl: string | null;
  price: number | null;
  roles: string[];
};
// A page saved on a phone before teams had leaders has none.
const nobody: Leaders = { captain: null, viceCaptain: null, keeper: null };
export const leadersOf = (team: { leaders?: Leaders }): Leaders =>
  team.leaders ?? nobody;
export function squadList(
  t: Pick<Tournament, "players">,
  team: Tournament["teams"][number],
): SquadPlayer[] {
  const leaders = leadersOf(team);
  const signed = t.players.filter((p) => p.teamId === team.id);
  const keys = Object.keys(leaderNames) as (keyof Leaders)[];
  const list = (
    signed.length
      ? signed.map((p) => ({ ...p, key: p.id as string, id: p.id as string }))
      : team.players.map((name) => ({
          key: name,
          id: null,
          name,
          photoUrl: null,
          price: null,
        }))
  ).map((p) => ({
    key: p.key,
    id: p.id,
    name: p.name,
    photoUrl: p.photoUrl,
    price: p.price ?? null,
    roles: keys
      .filter((role) => leaders[role] === p.key)
      .map((role) => leaderNames[role]),
  }));
  const rank = (p: SquadPlayer) => {
    const first = keys.findIndex((role) => leaders[role] === p.key);
    return first < 0 ? keys.length : first;
  };
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map(({ p }) => p);
}
export type Lineups = { home: string[]; away: string[] };
export type Tournament = Summary & {
  // The creator, while still an organizer, or an administrator.
  canDelete: boolean;
  auctionFinished: boolean;
  // From the first player presented until the end. Entries are locked then.
  auctionRuns: boolean;
  auctionSquads: Acquisition[];
  entries: Entry[];
  // For organizers only, like the entries.
  categories: { id: string; name: string }[];
  // What the signed-in person entered here, waiting or approved.
  // An entry an organizer added can be left.
  mine: (Pick<Entry, "id" | "kind" | "name" | "status"> & { added: boolean })[];
  // `players` are the names a team registered. Empty once there is an auction,
  // because the squads come from there.
  teams: {
    id: string;
    name: string;
    logoUrl: string | null;
    players: string[];
    leaders: Leaders;
  }[];
  // `teamId` is the team that signed the player in the auction.
  players: {
    id: string;
    name: string;
    photoUrl: string | null;
    teamId: string | null;
    // What the team paid. Null when it signed the player without points.
    price: number | null;
  }[];
  fixtures: Fixture[];
  standings: Standing[];
};
export type Game = Omit<
  Fixture,
  "result" | "winner" | "overs" | "started" | "lineups" | "changes"
> & {
  lineups?: Lineups | null;
  setup: Setup;
  changes: Change[];
};

import { readScore, type Innings } from "./quick.ts";

type Totals = {
  row: Standing;
  forRuns: number;
  forBalls: number;
  againstRuns: number;
  againstBalls: number;
};

// Use aggregate legal balls, never decimal overs or averages of match rates.
// A side bowled out early consumes its quota. An extras-only chase with no
// legal balls has no defined rate until the aggregate denominator is positive.
function denominator(i: Innings, s: Setup) {
  return i.wickets >= i.batters.length - (s.lastMan ? 0 : 1)
    ? s.overs * 6
    : i.legal;
}
export function summarize(games: Game[]): {
  fixtures: Fixture[];
  standings: Standing[];
} {
  const tables = new Map<string, Totals>();
  function get(stage: string, teamId: string) {
    const key = JSON.stringify([stage, teamId]);
    let totals = tables.get(key);
    if (!totals) {
      totals = {
        row: {
          stage,
          teamId,
          played: 0,
          won: 0,
          lost: 0,
          tied: 0,
          noResult: 0,
          points: 0,
          nrr: null,
        },
        forRuns: 0,
        forBalls: 0,
        againstRuns: 0,
        againstBalls: 0,
      };
      tables.set(key, totals);
    }
    return totals;
  }
  const fixtures = games.map(({ setup, changes, ...fixture }) => {
    const { result, innings, abandoned } = readScore(setup, changes);
    if (!fixture.knockout) {
      const teams = [fixture.home, fixture.away];
      const deciding = innings.slice(-2);
      teams.forEach((id, side) => {
        const t = get(fixture.stage, id);
        if (!result) return;
        // It has no part in the net run rate.
        if (abandoned) {
          t.row.played++;
          t.row.noResult++;
          t.row.points++;
          return;
        }
        // The toss decides who batted first, not the order in the fixture.
        const own = innings.slice(0, 2).find((i) => i.side === side)!,
          opponent = innings.slice(0, 2).find((i) => i.side !== side)!;
        t.forRuns += own.runs;
        t.forBalls += denominator(own, setup);
        t.againstRuns += opponent.runs;
        t.againstBalls += denominator(opponent, setup);
        t.row.played++;
        if (deciding[0].runs === deciding[1].runs) {
          t.row.tied++;
          t.row.points++;
        } else if (
          (deciding[0].runs > deciding[1].runs ? deciding[0] : deciding[1])
            .side === side
        ) {
          t.row.won++;
          t.row.points += 2;
        } else t.row.lost++;
      });
    }
    const [first, second] = innings.slice(-2);
    const winner =
      result && !abandoned && first.runs !== second.runs
        ? (first.runs > second.runs ? first : second).side
        : null;
    return {
      ...fixture,
      lineups: fixture.lineups ?? null,
      overs: setup.overs,
      started: changes.length > 0,
      changes: changes.length,
      result,
      winner: winner === null ? null : winner ? fixture.away : fixture.home,
    };
  });
  const standings = [...tables.values()]
    .map((t) => {
      if (t.forBalls && t.againstBalls)
        t.row.nrr =
          6 * (t.forRuns / t.forBalls - t.againstRuns / t.againstBalls);
      return t.row;
    })
    .sort(
      (a, b) =>
        a.stage.localeCompare(b.stage) ||
        b.points - a.points ||
        (a.nrr === null || b.nrr === null
          ? Number(a.nrr === null) - Number(b.nrr === null)
          : b.nrr - a.nrr) ||
        b.won - a.won ||
        teamName(a).localeCompare(teamName(b)) ||
        a.teamId.localeCompare(b.teamId),
    );
  function teamName(row: Standing) {
    const game = games.find(
      (g) => g.home === row.teamId || g.away === row.teamId,
    )!;
    return game.setup.teams[game.home === row.teamId ? 0 : 1].name;
  }
  return { fixtures, standings };
}

export const labels: Record<Summary["format"], string> = {
  league: "League",
  "round-robin": "Round robin",
  groups: "Groups",
  knockout: "Knockout",
  custom: "Custom",
};
export const length = (overs: number) =>
  overs + (overs === 1 ? " over" : " overs");
export const description = (t: Summary) =>
  labels[t.format] + " · " + length(t.overs) + " per side";

export const finalOf = (t: Pick<Tournament, "fixtures">) =>
  t.fixtures.find((f) => f.final);
export const finalLabel = "This is the final · its winner is the champion";
// Why this match cannot be marked as the final.
export function finalBlock(t: Tournament, f?: Fixture) {
  const other = finalOf(t);
  if (other && other.quickId !== f?.quickId) {
    const name = (id: string) => t.teams.find((x) => x.id === id)?.name ?? "?";
    return `${name(other.home)} v ${name(other.away)} is marked as the final.`;
  }
  return f?.started && !f.knockout
    ? "This match has started and counts for the standings, so it cannot become the final."
    : "";
}
export const stageOf = (f: Fixture) =>
  f.stage + (f.final && !/final/i.test(f.stage) ? " · Final" : "");
// The match the organizer marked as the final makes the champion. Without a
// mark, only one decided match named Final does. A points table does not,
// because the organizer may still plan a knockout stage.
export function decidedFinal(t: Pick<Tournament, "fixtures">) {
  const marked = finalOf(t);
  if (marked) return marked.winner ? marked : undefined;
  const finals = t.fixtures.filter(
    (f) => f.knockout && /^(the |grand )?finals?$/i.test(f.stage.trim()),
  );
  return finals.length === 1 && finals[0].winner ? finals[0] : undefined;
}

// What a form showed when it opened, sent along so that the server notices a
// change made by somebody else meanwhile.
// After a refusal, the saved values the sender was told about count as seen.
// Whatever else the form shows still has to match.
const parts = (v: unknown): v is object =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const nowSeen = (seen: unknown, told: unknown) =>
  parts(seen) && parts(told) ? { ...seen, ...told } : told;
export const matchSeen = (f: Fixture) => ({
  home: f.home,
  away: f.away,
  startsAt: f.startsAt,
  stage: f.stage,
  knockout: f.knockout,
  final: !!f.final,
  overs: f.overs,
  lineups: f.lineups ?? null,
});
export const placesOf = (
  ids: string[],
  places: Record<string, string | null | undefined>,
) => Object.fromEntries(ids.map((id) => [id, places[id] ?? null]));
