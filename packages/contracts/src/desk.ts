import type { LotPlayer, Room } from "./auction.ts";
import { pts, teamFor } from "./auctionDisplay.ts";
import type { Entry, Tournament } from "./tournament.ts";
// What organizers work with, the same on the website and in the app.
export const sides = ["home", "away"] as const;

// Scheduled matches that still name someone who left the team.
export const outdated = (t: Tournament) =>
  t.fixtures.filter(
    (f) =>
      !f.started &&
      f.lineups &&
      sides.some((side) =>
        f.lineups![side].some(
          (id) =>
            !t.auctionSquads.some((p) => p.id === id && p.teamId === f[side]),
        ),
      ),
  );

// A scorecard needs two players or more on a side, each with an own name.
export const playable = (names: string[]) =>
  names.length >= 2 &&
  new Set(names.map((n) => n.normalize().toLowerCase())).size === names.length;

// The players of an auction squad, and which of them play. Whoever left the
// team in the meantime is dropped.
export const squadOf = (t: Tournament, teamId: string) =>
  t.auctionSquads.filter((p) => p.teamId === teamId);
export const firstLineup = (t: Tournament, teamId: string) =>
  squadOf(t, teamId)
    .slice(0, 15)
    .map((p) => p.id);
export const stillIn = (t: Tournament, teamId: string, ids: string[]) =>
  ids.filter((id) => squadOf(t, teamId).some((p) => p.id === id));
export const lineupNames = (t: Tournament, teamId: string, ids: string[]) =>
  ids.flatMap((id) => squadOf(t, teamId).find((p) => p.id === id)?.name ?? []);
// A team that stays in the match keeps its lineup.
export const keptLineup = (
  t: Tournament,
  f: Tournament["fixtures"][number],
  teamId: string,
) => {
  const side = sides.find((s) => f[s] === teamId);
  const old = side && f.lineups?.[side];
  return old ? stillIn(t, teamId, old) : firstLineup(t, teamId);
};

// Net run rate compares runs per over, so it favours nobody only while the
// matches in one table are equally long.
export const unevenNote = (usual: number) =>
  `This tournament normally plays ${usual} ${usual === 1 ? "over" : "overs"}. Different lengths in one points table make net run rate less fair.`;

export type Seat = Pick<
  LotPlayer,
  "id" | "name" | "photoUrl" | "teamId" | "price"
>;
// Everyone who can be in a team, also players added after the auction.
export const seats = (room: Room, t: Tournament): Seat[] => [
  ...room.players,
  ...room.waiting.map((p) => ({
    ...p,
    photoUrl: t.entries.find((e) => e.id === p.id)?.photoUrl ?? null,
    teamId: null,
    price: null,
  })),
];
export const purseFor = (
  room: Room,
  player: Seat | undefined,
  teamId: string,
) => {
  const team = teamFor(room, teamId);
  if (!team) return 0;
  // Staying in the same team, the earlier price comes back first.
  return team.remaining + (player?.teamId === team.id ? player.price! : 0);
};
// What is wrong with a price for this team, or an empty text.
export function priceProblem(
  room: Room,
  player: Seat | undefined,
  teamId: string,
  price: string,
) {
  const amount = Number(price);
  if (price === "" || !Number.isSafeInteger(amount) || amount < 0)
    return "Enter a price of 0 or more.";
  const purse = purseFor(room, player, teamId);
  return amount > purse
    ? teamFor(room, teamId)!.name + " has only " + pts(purse) + "."
    : "";
}

// A waiting entry is rejected instead. Someone who left stays on record, so
// nobody adds them again.
export const removable = (
  t: Tournament,
  entry: Pick<Entry, "status" | "email">,
) =>
  entry.status !== "pending" &&
  !t.auctionRuns &&
  !(entry.status === "rejected" && !entry.email);

export const usualCategories = [
  "Batter",
  "Bowler",
  "All-rounder",
  "Wicketkeeper",
];

// "auction.finish" reads as "Auction · finish".
export const activity = (action: string) =>
  action.charAt(0).toUpperCase() +
  action.slice(1).replace(/[._]/g, (c) => (c === "." ? " · " : " "));
export const eventRoles = [
  "organizer",
  "captain",
  "owner",
  "scorer",
  "auctioneer",
] as const;
