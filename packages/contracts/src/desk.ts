import type { LotPlayer, Room } from "./auction.ts";
import type { components } from "./index.ts";
import { pts, teamFor } from "./auctionDisplay.ts";
import {
  labels,
  leaderNames,
  type Entry,
  type Tournament,
} from "./tournament.ts";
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
  (action.charAt(0).toUpperCase() + action.slice(1))
    .replace(/[._]/g, (c) => (c === "." ? " · " : " "))
    // Sets had this name before.
    .replace("Player categories", "Auction sets")
    .replace("Player category", "Auction set");
export const eventRoles = [
  "organizer",
  "captain",
  "owner",
  "scorer",
  "auctioneer",
] as const;

type Admin = components["schemas"]["Admin"];
type StuckEmail = Admin["emails"]["items"][number];

type Tone = "normal" | "live" | "positive";
// How open auction rooms learn of a new bid.
const liveWords: Record<Admin["live"], [string, Tone, string]> = {
  redis: ["Connected", "positive", "New bids appear at once."],
  local: ["Connected", "positive", "New bids appear at once."],
  none: [
    "Not set up",
    "normal",
    "Auction rooms check for new bids themselves.",
  ],
  down: [
    "Not connected",
    "live",
    "Auction rooms check for new bids themselves.",
  ],
};
// What works, in one line each.
export function healthOf({ live, emails }: Pick<Admin, "live" | "emails">) {
  const stuck = emails.items.length;
  const mail: [string, Tone, string] = [
    stuck ? "Needs a look" : emails.ready ? "On" : "Not set up",
    stuck ? "live" : emails.ready ? "positive" : "normal",
    !stuck
      ? "No email is stuck."
      : stuck === 1
        ? "1 email did not leave."
        : stuck + " emails did not leave.",
  ];
  return (
    [
      ["Live auctions", liveWords[live]],
      ["Email", mail],
    ] as const
  ).map(([title, [state, tone, detail]]) => ({ title, state, tone, detail }));
}
export const emailKinds: Record<StuckEmail["kind"], string> = {
  match: "Match update",
  auction: "Auction update",
  account: "Account update",
};
const reasons: Record<string, string> = {
  EAUTH: "The mail server refused our sign-in.",
  EENVELOPE: "The mail server refused this address.",
  EMESSAGE: "The mail server refused the message.",
  ETIMEDOUT: "The mail server did not answer in time.",
  ECONNECTION: "The mail server could not be reached.",
  ECONNREFUSED: "The mail server could not be reached.",
  ESOCKET: "The connection to the mail server broke.",
  EDNS: "The mail server was not found.",
  ETLS: "No safe connection to the mail server.",
  STOPPED: "Sending stopped before it finished.",
};
export const emailReason = (e: Pick<StuckEmail, "reason">) =>
  e.reason
    ? (reasons[e.reason] ?? "The mail server refused it.")
    : "It has not been sent yet.";
export const emailState = (e: StuckEmail, ready: boolean) =>
  (e.attempts === 1 ? "Tried once" : `Tried ${e.attempts} times`) +
  " · " +
  (!e.failed
    ? "Still waiting"
    : e.again || !ready
      ? "Given up"
      : "Not needed any more");

// In the order to read them. The database keeps none.
const fields: Record<string, string> = {
  name: "Name",
  format: "Format",
  teams: "Teams",
  team: "Team",
  amount: "Points",
  playingRole: "Playing role",
  order: "Order",
  openingPrice: "Opening price",
  startsAt: "Start",
  stage: "Stage",
  knockout: "Knockout match",
  final: "The final",
  noResult: "Ended without a result",
  overs: "Overs",
  toss: "Toss",
  firstLineup: "First lineup",
  secondLineup: "Second lineup",
  players: "Players",
  ...leaderNames,
  role: "Role",
  access: "Access",
  scorers: "Scorers",
  status: "Status",
  active: "Account is active",
  photoPublic: "Photo is public",
};
const text = (key: string, value: unknown, when: (date: string) => string) =>
  value === null || value === undefined || value === ""
    ? "none"
    : typeof value === "boolean"
      ? value
        ? "yes"
        : "no"
      : key === "startsAt"
        ? when(String(value))
        : key === "format"
          ? (labels[value as keyof typeof labels] ?? String(value))
          : Array.isArray(value)
            ? value.join(", ") || "nobody"
            : // Older records name a player of an auction by number only.
              /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(String(value))
              ? "a player"
              : String(value);
// One activity record in words: what it was about, and every detail that
// changed. Older records have no details.
export function history(
  { target, details }: Admin["audit"][number],
  { users, events }: Pick<Admin, "users" | "events">,
  when: (date: string) => string,
) {
  const row = (value: unknown) =>
    (value && typeof value === "object" ? value : {}) as Record<
      string,
      unknown
    >;
  const before = row(details.before),
    after = row(details.after);
  const about = [
    users.find((u) => u.id === (details.userId ?? target))?.name ??
      details.about,
    events.find((e) => e.id === (details.eventId ?? target))?.name,
  ]
    .filter((x) => typeof x === "string")
    .join(" · ");
  const changes = Object.keys(fields)
    .filter(
      (key) =>
        key in after &&
        JSON.stringify(before[key]) !== JSON.stringify(after[key]),
    )
    .map((key) => {
      const old = before[key],
        now = after[key];
      const name = fields[key] + ": ";
      if (Array.isArray(old) && Array.isArray(now)) {
        const added = now.filter((x) => !old.includes(x)),
          gone = old.filter((x) => !now.includes(x));
        // A list that is mostly the same says only what is different.
        if (gone.length < old.length && (added.length || gone.length))
          return (
            name +
            [
              added.length && "added " + added.join(", "),
              gone.length && "removed " + gone.join(", "),
            ]
              .filter(Boolean)
              .join("; ")
          );
      }
      return `${name}from ${text(key, old, when)} to ${text(key, now, when)}`;
    });
  return { about, changes };
}
