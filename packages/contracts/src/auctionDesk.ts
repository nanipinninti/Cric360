import {
  highestBid,
  isValidBid,
  type AuctionCommand,
  type Band,
  type LotPlayer,
  type Mode,
  type Room,
} from "./auction.ts";
import { display, pts, teamFor, type Franchise } from "./auctionDisplay.ts";
import { openingPrice, setNames } from "./sets.ts";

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
        : room.finished
          ? "Auction ended"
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
// Beside the purse: the squad so far, and how far the owner can go for this
// player. No limit is said for a squad, because an auction has none.
export function ownerLine(room: Room, owner: Franchise) {
  const { live, settings, players, finished } = room;
  const squad = players.filter((p) => p.teamId === owner.id).length;
  const most =
    live && !finished && settings!.mode !== "physical"
      ? live.teamId === owner.id
        ? null
        : highestBid(settings!, live.next, owner.remaining)
      : null;
  return (
    squad +
    (squad === 1 ? " player" : " players") +
    (most === null ? "" : " · You can bid up to " + pts(most))
  );
}

// A set is a group of players that is auctioned together.
const count = (name: string, players: LotPlayer[]) => {
  const of = (status: LotPlayer["status"]) =>
    players.filter((p) => p.status === status).length;
  return {
    name,
    waiting: of("available"),
    sold: of("sold"),
    unsold: of("unsold"),
    retained: of("retained"),
  };
};
export type SetCount = ReturnType<typeof count>;
export const setCounts = (room: Room) =>
  setNames(room).map((name) =>
    count(
      name,
      room.players.filter((p) => p.category === name),
    ),
  );
export const setText = (c: SetCount) =>
  `${c.waiting} waiting · ${c.sold} sold · ${c.unsold} unsold` +
  (c.retained ? ` · ${c.retained} retained` : "");

// What the auctioneer works through. An empty name means all sets.
// "again" is the version at which the re-auction of unsold players was started,
// or 0. "version" tells this auction from one before its setup was reset.
export type Run = { set: string; again: number; version: number };
export const firstRun: Run = { set: "", again: 0, version: 0 };
export const runKey = (id: string) => "auction-set:" + id;

// Versions continue after a reset, and a reset is possible only before the
// first player. So a choice belongs to this auction if nothing happened between
// it and the first player, or if it was made later.
function holds(room: Room, run: Run) {
  const lots = room.history.filter((h) => h.action === "present");
  const first = lots.length ? lots[lots.length - 1].version : room.version + 1;
  return run.version >= first - 1;
}
// Without a chosen set, the organizer's order of the sets counts.
function inSet(room: Room, set: string) {
  if (set) return room.players.filter((p) => p.category === set);
  const place = new Map(setNames(room).map((name, i) => [name, i]));
  return [...room.players].sort(
    (a, b) => place.get(a.category)! - place.get(b.category)!,
  );
}
// Unsold players who were not offered in this re-auction yet. Someone who goes
// unsold again waits for the next one, so nobody comes round in a circle.
const round = (room: Room, run: Run) =>
  inSet(room, run.set).filter(
    (p) =>
      p.status === "unsold" &&
      !room.history.some(
        (h) =>
          h.action === "unsold" && h.playerId === p.id && h.version > run.again,
      ),
  );
// The choice after news from the room, or the same object without a change.
export function followRun(room: Room, run: Run): Run {
  if (!run.set && !run.again) return run;
  // Its last player can move away, and another one can come.
  if (run.set && !setNames(room).includes(run.set)) return firstRun;
  // The last one was offered. Only the auctioneer starts another re-auction.
  const over = !!run.again && !round(room, run).length;
  if (over && !run.set) return firstRun;
  return over || !holds(room, run)
    ? { ...run, again: over ? 0 : run.again, version: room.version }
    : run;
}
// What this device remembered, if it is still about this auction.
export function recallRun(room: Room, saved: string | null): Run {
  try {
    const { set, again, version } = JSON.parse(saved ?? "") as Run;
    const run = { set, again, version };
    if (
      typeof set === "string" &&
      Number.isSafeInteger(again) &&
      Number.isSafeInteger(version) &&
      holds(room, run)
    )
      return followRun(room, run);
  } catch {
    // Unreadable means nothing was chosen.
  }
  return firstRun;
}

// The following set with new players. After the last one, an earlier one.
function setAfter(sets: SetCount[], name: string) {
  const at = sets.findIndex((s) => s.name === name);
  return [...sets.slice(at + 1), ...sets.slice(0, Math.max(at, 0))].find(
    (s) => s.waiting,
  );
}
// The set whose last new player was just closed, for the projector. It ends
// with the next lot. A re-auction of unsold players does not end a set again.
export function closedSet(room: Room) {
  if (room.live || room.finished) return null;
  const last = room.history.find((h) =>
    ["present", "sold", "unsold"].includes(h.action),
  );
  const lots = room.history.filter(
    (h) => h.action === "present" && h.playerId === last?.playerId,
  );
  const name = room.players.find((p) => p.id === last?.playerId)?.category;
  if (!last || last.action === "present" || lots.length !== 1 || !name)
    return null;
  const sets = setCounts(room);
  const set = sets.find((s) => s.name === name)!;
  if (set.waiting) return null;
  const sales = room.players
    .filter((p) => p.category === name && p.status === "sold" && p.teamId)
    .sort((a, b) => b.price! - a.price!);
  const spend = sales.reduce((sum, p) => sum + p.price!, 0);
  const next = setAfter(sets, name);
  return {
    version: last.version,
    name,
    sales,
    spend,
    average: sales.length ? Math.round(spend / sales.length) : 0,
    unsold: set.unsold,
    next: next && {
      name: next.name,
      text: `${next.waiting} ${next.waiting === 1 ? "player" : "players"}, opening at ${pts(openingPrice(room, { category: next.name }))}`,
    },
  };
}
export type ClosedSet = NonNullable<ReturnType<typeof closedSet>>;

// Players who can be presented, and the one offered first. Unsold players stay
// out until the auctioneer starts a re-auction.
export function nextUp(room: Room, run: Run, selection: string) {
  const members = inSet(room, run.set);
  const fresh = members.filter((p) => p.status === "available");
  const unsold = members.filter((p) => p.status === "unsold");
  const again = !!run.again && round(room, run).length > 0;
  const eligible = again ? round(room, run) : fresh;
  const pick = eligible.find((p) => p.id === selection) ?? eligible[0];
  const following =
    run.set && !pick ? setAfter(setCounts(room), run.set)?.name : undefined;
  const people = (n: number) => n + (n === 1 ? " player" : " players");
  return {
    // Whether anybody is left to present at all.
    left: room.players.some(
      (p) => p.status === "available" || p.status === "unsold",
    ),
    unsold: unsold.length,
    again,
    eligible,
    pick,
    following,
    text: pick
      ? pick.name + " · " + pick.category + (again ? " · Unsold" : "")
      : `${run.set || "All sets"} finished. ` +
        (unsold.length ? people(unsold.length) + " unsold." : "Nobody unsold."),
    note: again
      ? "Only unsold players are offered now." +
        (fresh.length
          ? ` ${people(fresh.length)} not presented yet. Stop the re-auction to present them.`
          : "")
      : "",
  };
}
export const draw = (players: LotPlayer[]) =>
  players[Math.floor(Math.random() * players.length)].id;

// The set on the auctioneer's desk. During a lot it is the player's own, which
// is what everyone else sees too.
export function currentSet(room: Room, run: Run) {
  const live = room.players.find((p) => p.id === room.live?.playerId);
  const set = live?.category ?? run.set;
  return { set, ...count(set || "All sets", inSet(room, set)) };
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
  const base = openingPrice(
    room,
    room.players.find((p) => p.id === room.live?.playerId),
  );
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
