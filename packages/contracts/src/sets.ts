import type { LotPlayer, Room } from "./auction.ts";
import { pts } from "./auctionDisplay.ts";
import type { Tournament } from "./tournament.ts";

// Auction sets on the website, in the app and on the server. A set decides when
// a player comes up. How the player plays is the playing role, another thing.
export const playingRoles = [
  "Batter",
  "Bowler",
  "All-rounder",
  "Wicketkeeper-batter",
] as const;
export type PlayingRole = (typeof playingRoles)[number];

// Players without a set are listed under this name.
export const openSet = "Open";
export const isOpen = (name: string) =>
  name.trim().toLowerCase() === openSet.toLowerCase();

// "Set 2" comes before "Set 10".
const chunks = (name: string) => name.toLowerCase().split(/(\d+)/);
export function natural(a: string, b: string) {
  const x = chunks(a),
    y = chunks(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const order =
      i % 2 ? Number(x[i]) - Number(y[i]) : x[i].localeCompare(y[i]);
    if (order) return order;
  }
  return x.length - y.length || a.localeCompare(b);
}
// Those the organizer put in order, then the others by name.
export const arrange = (ordered: string[], names: string[]) => [
  ...ordered,
  ...[...new Set(names)].filter((n) => !ordered.includes(n)).sort(natural),
];
// A server or a saved copy from before sets had an order sends only players.
export const setNames = (room: Pick<Room, "sets" | "players">) =>
  arrange(
    (room.sets ?? []).map((s) => s.name),
    room.players.map((p) => p.category),
  );
// Where the bidding for a player starts.
export const openingPrice = (
  room: Room,
  player?: Pick<LotPlayer, "category">,
) =>
  room.sets?.find((s) => s.name === player?.category)?.base ??
  room.settings!.base;

const people = (n: number) => n + (n === 1 ? " player" : " players");
const have = (n: number) => people(n) + (n === 1 ? " has" : " have");

export type DeskPlayer = {
  id: string;
  name: string;
  photoUrl: string | null;
  playingRole: string | null;
  // The key of the set, or null without one.
  set: string | null;
  // Presented already, so the set can no longer change.
  presented: boolean;
  // Approved, but not in the auction yet.
  waiting: boolean;
};
export type DeskSet = {
  key: string;
  name: string;
  // Null uses the opening price of the auction.
  base: number | null;
  members: DeskPlayer[];
  // One of its players was presented, so its name and price stay.
  started: boolean;
};
export type Ask = { path: string; body: object; method: "POST" | "DELETE" };
// What the set manager shows and sends. Before the auction is set up the sets
// belong to the tournament, afterwards to the auction.
export type SetDesk = {
  sets: DeskSet[];
  players: DeskPlayer[];
  loose: DeskPlayer[];
  // Everything that has a place in the order.
  order: { key: string; name: string }[];
  // The opening price of the auction. Null before it is set up.
  base: number | null;
  add: (name: string) => Ask;
  // `seen` is what the sender had on the screen.
  fill: (
    set: string,
    add: string[],
    remove: string[],
    seen: Record<string, string | null>,
  ) => Ask;
  edit: (
    set: string,
    change: { name?: string; base?: number | null },
    seen: { name: string; base: number | null },
  ) => Ask;
  arrange: (order: string[], seen: string[]) => Ask;
  drop: (set: string, seen: number) => Ask;
};
const ask = (path: string, body: object): Ask => ({
  path,
  body,
  method: "POST",
});
const group = (
  players: DeskPlayer[],
  sets: Pick<DeskSet, "key" | "name" | "base">[],
) => ({
  players,
  loose: players.filter((p) => p.set === null && !p.presented),
  sets: sets.map((s) => {
    const members = players.filter((p) => p.set === s.key);
    return { ...s, members, started: members.some((p) => p.presented) };
  }),
});

export function tournamentSets(t: Tournament): SetDesk {
  const path = "/tournaments/" + t.id + "/categories";
  const order = t.categories.map((c) => ({ key: c.id, name: c.name }));
  return {
    ...group(
      t.entries
        .filter((e) => e.kind === "player" && e.status === "approved")
        .map((e) => ({
          id: e.id,
          name: e.name,
          photoUrl: e.photoUrl,
          playingRole: e.playingRole ?? null,
          set: e.categoryId,
          presented: false,
          waiting: false,
        })),
      order.map((s) => ({ ...s, base: null })),
    ),
    order,
    base: null,
    add: (name) => ask(path, { name }),
    fill: (set, add, remove, seen) =>
      ask(`${path}/${set}/players`, { add, remove, seen }),
    edit: (set, { name }, seen) =>
      ask(`${path}/${set}/name`, { name, seen: seen.name }),
    arrange: (order, seen) => ask(path + "/order", { order, seen }),
    drop: (set) => ({ path: `${path}/${set}`, body: {}, method: "DELETE" }),
  };
}

export function auctionSets(room: Room): SetDesk {
  const path = "/auctions/" + room.id;
  const offered = new Set(
    room.history.filter((h) => h.action === "present").map((h) => h.playerId),
  );
  const names = setNames(room);
  const players: DeskPlayer[] = [
    ...room.players.map((p) => ({
      id: p.id,
      name: p.name,
      photoUrl: p.photoUrl,
      playingRole: p.playingRole ?? null,
      set: p.category === openSet ? null : p.category,
      presented: offered.has(p.id),
      waiting: false,
    })),
    ...room.waiting.map((p) => ({
      id: p.id,
      name: p.name,
      photoUrl: p.photoUrl ?? null,
      playingRole: p.playingRole ?? null,
      set: null,
      presented: false,
      waiting: true,
    })),
  ];
  return {
    ...group(
      players,
      names
        .filter((n) => n !== openSet)
        .map((name) => ({
          key: name,
          name,
          base: room.sets?.find((s) => s.name === name)?.base ?? null,
        })),
    ),
    order: names.map((name) => ({ key: name, name })),
    base: room.settings!.base,
    add: (name) => ask(path, { action: "add_set", name }),
    fill: (set, add, remove, seen) =>
      ask(path, { action: "fill_set", set, add, remove, seen }),
    edit: (set, change, seen) =>
      ask(path, {
        action: "edit_set",
        set,
        ...change,
        ...(change.base !== undefined && { seen: { base: seen.base } }),
      }),
    arrange: (order, seen) => ask(path, { action: "order_sets", order, seen }),
    drop: (set, seen) => ask(path, { action: "delete_set", set, seen }),
  };
}

// One step up or down. The same list when there is no room.
export function step<T>(list: T[], at: number, by: 1 | -1) {
  const to = at + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(at, 1));
  return next;
}
export const placeText = (name: string, at: number, of: number) =>
  `${name} is now ${at + 1} of ${of}.`;
export const looseText = ({ loose }: SetDesk) => {
  const outside = loose.filter((p) => p.waiting).length;
  return (
    `${have(loose.length)} no set.` +
    (outside
      ? ` ${outside === loose.length ? (outside === 1 ? "It is" : "They are") : outside + (outside === 1 ? " is" : " are")} not in the auction yet and will join it.`
      : "")
  );
};
export const allLoose = ({ loose }: SetDesk) =>
  loose.length === 1
    ? "Add the player without a set"
    : `Add all ${loose.length} players without a set`;
export const joined = (n: number, set: string) =>
  `${people(n)} ${n === 1 ? "is" : "are"} now in ${set}.`;
export const memberText = (p: DeskPlayer, here: string, sets: DeskSet[]) =>
  [
    p.playingRole,
    p.presented
      ? "Already presented"
      : p.waiting
        ? "Not in the auction yet"
        : p.set && p.set !== here
          ? "Now in " + sets.find((s) => s.key === p.set)?.name
          : "",
  ]
    .filter(Boolean)
    .join(" · ");
// Typed words find a name or a playing role.
export const finds = (p: DeskPlayer, q: string) =>
  [p.name, p.playingRole ?? ""].some((text) =>
    text.toLowerCase().includes(q.trim().toLowerCase()),
  );

// What an organizer may have forgotten, from what the room says. It informs and
// never blocks. A lineup needs two players, and there is no other squad size.
export const squadNeeds = 2;
export function checklist(room: Room): string[] {
  const { settings, teams, players } = room;
  const notes: string[] = [];
  const names = (list: { name: string }[]) =>
    list.map((x) => x.name).join(", ");
  const sets = setNames(room)
    .filter((n) => n !== openSet)
    .map((name) => ({ name }));
  const loose = players.filter((p) => p.category === openSet);
  if (sets.length && loose.length)
    notes.push(
      `${have(loose.length)} no set and ${loose.length === 1 ? "is" : "are"} listed as ${openSet}.`,
    );
  const empty = sets.filter((s) => !players.some((p) => p.category === s.name));
  if (empty.length) notes.push(`Sets without players: ${names(empty)}.`);
  if (room.waiting.length)
    notes.push(
      `${people(room.waiting.length)} of the tournament ${room.waiting.length === 1 ? "is" : "are"} not in the auction yet.`,
    );
  if (teams.length && players.length < teams.length * squadNeeds)
    notes.push(
      `${people(players.length)} for ${teams.length} teams. A match needs ${squadNeeds} on each side.`,
    );
  // A copy saved on a phone does not hold who has which role.
  if (!settings || !room.access) return notes;

  const holds = (teamId: string | null) =>
    room.access.some((g) => g.teamId === teamId && g.name);
  if (!room.conductor && !holds(null))
    notes.push("Nobody has the auctioneer role yet.");
  // On the floor only the auctioneer records bids.
  const alone = teams.filter((t) => !holds(t.id));
  if (settings.mode !== "physical" && alone.length)
    notes.push(`Teams without an owner: ${names(alone)}.`);

  const free = players.filter((p) => p.status === "available");
  if (!free.length) return notes;
  const prices = free.map((p) => openingPrice(room, p));
  const lowest = Math.min(...prices);
  const poor = teams.filter((t) => {
    const missing =
      squadNeeds - players.filter((p) => p.teamId === t.id).length;
    return missing > 0 && t.remaining < missing * lowest;
  });
  if (poor.length)
    notes.push(
      `The purse is too small for ${squadNeeds} players at the lowest opening price, ${pts(lowest)}: ${names(poor)}.`,
    );
  const most = Math.max(...teams.map((t) => t.remaining));
  const dear = sets.filter((s) =>
    free.some((p) => p.category === s.name && openingPrice(room, p) > most),
  );
  if (dear.length)
    notes.push(`No team can pay the opening price of: ${names(dear)}.`);
  const all = prices.reduce((a, b) => a + b, 0);
  const purses = teams.reduce((sum, t) => sum + t.remaining, 0);
  if (all > purses)
    notes.push(
      `All players at their opening prices cost ${pts(all)}, and all purses together hold ${pts(purses)}. Some players will stay unsold.`,
    );
  return notes;
}
// Under the list, or instead of it.
export const checkText = (notes: string[]) =>
  notes.length
    ? "You can start anyway."
    : "Nothing is missing. The auction can start.";
