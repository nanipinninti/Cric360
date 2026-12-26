import {
  isValidBid,
  type AuctionCommand,
  type Band,
  type Mode,
  type Room,
} from "./auction.ts";
import { display, pts, teamFor, type Franchise } from "./auctionDisplay.ts";

// What owners, the auctioneer and the organizer may do and are told, on the
// website and in the app. The server checks everything again.
export type Decision = Extract<
  AuctionCommand,
  { action: "bid" | "close" | "finish" }
>;
export type Retention = Extract<AuctionCommand, { action: "retain" }>;
export type Assignment = Extract<AuctionCommand, { action: "assign" }>;

export const modes: Record<Mode, string> = {
  hybrid: "Owners bid online and the auctioneer can record floor bids.",
  online: "Only assigned owners can bid.",
  physical: "Only the auctioneer can record bids.",
};
// Without a band, the opening price is the problem.
export function setupProblem(
  budget: number,
  base: number,
  bands: Band[],
): { text: string; band?: number } | undefined {
  if (base > budget)
    return { text: "Opening price must fit within the team purse." };
  const band = bands.findIndex((b, i) => i > 0 && b.from <= bands[i - 1].from);
  if (band > 0)
    return { text: "Increase each threshold above the previous one.", band };
}

export const presented = (room: Room) =>
  room.history.some((h) => h.action === "present");
// Only before the first player. Afterwards bids and squads depend on it.
export const canReset = (room: Room) => !room.finished && !presented(room);
export const canRetain = (room: Room) =>
  room.manager &&
  !!room.settings?.retention &&
  !presented(room) &&
  room.players.some((p) => p.status === "available");
export const canFinish = (room: Room) =>
  !room.live && !room.players.some((p) => p.status === "available");

export const roleName = (room: Room, admin = false) =>
  room.conductor
    ? admin
      ? "Admin · Auctioneer"
      : "Auctioneer"
    : teamFor(room, room.ownerTeamId)
      ? "Team owner"
      : room.manager
        ? "Organizer"
        : "Watch only";
export function ownerStatus(room: Room) {
  const { live } = room;
  const owner = teamFor(room, room.ownerTeamId);
  if (!live || !owner) return null;
  if (live.teamId === owner.id) return "Leading";
  if (display(room).bids.some((b) => b.teamId === owner.id)) return "Outbid";
  if (room.settings!.mode === "physical") return "Floor bidding";
  return owner.remaining < live.next ? "Purse too low" : "Ready";
}

// Players who can be presented, and the one offered first.
export function nextUp(room: Room, category: string, selection: string) {
  const pool = room.players.filter(
    (p) => p.status === "available" || p.status === "unsold",
  );
  const eligible = pool.filter((p) => !category || category === p.category);
  const pick =
    eligible.find((p) => p.id === selection) ??
    eligible.find((p) => p.status === "available") ??
    eligible[0];
  return { pool, eligible, pick };
}

const higher = (room: Room) =>
  "Use " + pts(room.live!.next) + " or a higher bid following the increments.";
export const floorError = (room: Room, amount: number) =>
  Number.isSafeInteger(amount) &&
  amount >= room.live!.next &&
  isValidBid(room.settings!, room.live!.next, amount)
    ? ""
    : higher(room);
export const ownerError = (room: Room, owner: Franchise, amount: number) =>
  owner.remaining < room.live!.next
    ? "Insufficient purse for the next bid."
    : floorError(room, amount) ||
      (amount > owner.remaining ? "Bid exceeds the remaining purse." : "");
// A correction may go down, but never below the opening price.
export function correctionError(room: Room, team: Franchise, amount: number) {
  const { base } = room.settings!;
  return !Number.isSafeInteger(amount) || amount < base
    ? "Use " + pts(base) + " or more."
    : amount > team.remaining
      ? team.name + " has only " + pts(team.remaining) + "."
      : "";
}
// Everyone is told that the price did not move by itself.
export const correctedNote = (room: Room) =>
  ({
    undo: "The auctioneer took back the last bid.",
    correct: "The auctioneer corrected the last bid.",
  })[room.history[0]?.action as string];

// The last question before a bid, a sale or the end.
export function reviewOf(room: Room, decision: Decision) {
  const bid = decision.action === "bid";
  const finish = decision.action === "finish";
  const player = room.players.find((p) => p.id === room.live?.playerId);
  const team = teamFor(room, bid ? decision.teamId : room.live?.teamId);
  const amount = bid ? decision.amount : (room.live?.amount ?? 0);
  return {
    title: finish ? "End auction?" : bid ? "Confirm bid" : "Close lot?",
    eyebrow:
      (bid ? "Owner bid" : room.name) +
      " · Lot " +
      room.history.filter((e) => e.action === "present").length,
    player,
    team,
    lines: team
      ? [
          [bid ? "Bid" : "Sale price", pts(amount)],
          ["Current purse", pts(team.remaining)],
          ["After sale", pts(team.remaining - amount)],
        ]
      : [],
    note: finish
      ? `End bidding for ${room.name}? No more players can be presented after this step.`
      : team
        ? bid
          ? "Points are deducted only if this team wins."
          : "This assigns the player and deducts the sale price."
        : "No bids received. No points will be deducted. You can present this player again before the auction ends.",
    action: finish
      ? "Confirm finish"
      : bid
        ? "Confirm bid"
        : team
          ? "Confirm sale"
          : "Mark unsold",
  };
}

// Who holds a role. A code that nobody used yet shows until when it works.
export const grantText = (
  grant: Room["access"][number] | undefined,
  team: boolean,
  time: (date: string) => string,
) =>
  grant?.name ||
  (grant?.expiresAt
    ? Date.parse(grant.expiresAt) > Date.now()
      ? "Expires " + time(grant.expiresAt)
      : "Expired"
    : team
      ? "No owner"
      : "Unassigned");

// Everyone who can be put in a team. The live player has to be closed first.
export const placeable = (room: Room) =>
  [
    ...room.players.filter((p) => p.status !== "live"),
    ...room.waiting.map((p) => ({ ...p, teamId: null, price: null })),
  ].sort((a, b) => a.name.localeCompare(b.name));
// `team` is a team's ID, "pool" to leave the team, or nothing chosen yet.
export function placement(
  room: Room,
  playerId: string,
  team: string,
  price: string,
) {
  const player = placeable(room).find((p) => p.id === playerId);
  const from = teamFor(room, player?.teamId);
  const to = teamFor(room, team);
  // Staying in the same team, the earlier price comes back first.
  const purse = to
    ? to.remaining + (from?.id === to.id ? (player?.price ?? 0) : 0)
    : 0;
  const back = team === "pool";
  const amount = Number(price);
  const error =
    !player || !to
      ? ""
      : price === "" || !Number.isSafeInteger(amount) || amount < 0
        ? "Enter a price of 0 or more."
        : amount > purse
          ? to.name + " has only " + pts(purse) + "."
          : "";
  const same = !!from && from.id === to?.id && amount === player?.price;
  const command: Assignment | undefined =
    player && (to || (back && from)) && !error && !same
      ? {
          action: "assign",
          version: room.version,
          playerId: player.id,
          teamId: to?.id ?? null,
          amount: back ? 0 : amount,
        }
      : undefined;
  return { player, from, back, error, command };
}
export function placementText(room: Room, draft: Assignment) {
  const player = placeable(room).find((p) => p.id === draft.playerId);
  const from = teamFor(room, player?.teamId);
  const to = teamFor(room, draft.teamId);
  return (
    (to
      ? `${player?.name} joins ${to.name} for ${pts(draft.amount)}.`
      : `${player?.name} leaves ${from?.name}.`) +
    (from ? ` ${from.name} gets ${pts(player?.price ?? 0)} back.` : "")
  );
}
