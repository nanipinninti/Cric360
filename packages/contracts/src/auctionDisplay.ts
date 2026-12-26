import type { Room } from "./auction.ts";
export type Franchise = Room["teams"][number];
export const number = new Intl.NumberFormat("en-US");
export const pts = (value: number) => number.format(value) + " pts";
export const teamFor = (room: Room, id?: string | null) =>
  room.teams.find((t) => t.id === id);

// Snapshots include grants in their version but only gameplay in history.
// Use the actual lot event to drive motion and discard bids from previous lots.
export function display(room: Room) {
  const { history, live, players } = room;
  const presentations = history.filter((e) => e.action === "present");
  const start = presentations[0]?.version ?? 0;
  const bids = history.filter((e) => e.action === "bid" && e.version > start);
  const last = history.find(
    (e) =>
      e.action === "sold" ||
      e.action === "unsold" ||
      e.action === "retain" ||
      e.action === "assign",
  );
  const shown = players.find(
    (p) => p.id === (live?.playerId ?? last?.playerId),
  );
  // Taken back out of a team, the player's last result no longer holds.
  const player =
    !live && last && last.action !== "unsold" && !shown?.teamId
      ? undefined
      : shown;
  const team = teamFor(room, live ? live.teamId : player?.teamId);
  const price = live ? (team ? live.amount : live.next) : player?.price;
  const state = room.finished
    ? "finished"
    : live
      ? team
        ? "bid"
        : "opening"
      : (player?.status ?? "waiting");
  const recalled =
    !!live &&
    presentations.some(
      (e) => e.playerId === live.playerId && e.version < start,
    );
  const band = room
    .settings!.bands.filter((b) => b.from <= (live?.next ?? 0))
    .at(-1)!;
  return {
    player,
    team,
    price,
    state,
    bids,
    lot: presentations.length,
    recalled,
    step: band.step,
    key: history[0]?.version ?? 0,
    assigned: players.filter((p) => p.teamId).length,
    counts: room.teams.map((t) => {
      const squad = players
        .filter((p) => p.teamId === t.id)
        .sort((a, b) => b.price! - a.price!);
      return { team: t, squad };
    }),
  };
}
export function totals(room: Room) {
  const sales = room.players
    .filter((p) => p.status === "sold")
    .sort((a, b) => b.price! - a.price!);
  const kept = room.players.filter((p) => p.status === "retained");
  const unsold = room.players.filter((p) => p.status === "unsold").length;
  const spend = room.teams.reduce(
    (sum, t) => sum + room.settings!.budget - t.remaining,
    0,
  );
  return { sales, kept, unsold, spend };
}

// Everything the stage says about the lot, on the website and in the app.
export function stage(room: Room, stale = false) {
  const now = display(room);
  const { team, state, bids, recalled, step } = now;
  const label = {
    opening: "Opening bid",
    bid: "Leading bid",
    retained: "Retained by",
    sold: "Sold to",
    unsold: "Lot closed",
    waiting: "Auction ready",
    live: "Live",
    available: "Available",
    finished: "Auction complete",
  }[state];
  const sold = state === "sold" || state === "retained";
  const waiting = state === "waiting";
  const capped =
    room.live &&
    !room.teams.some(
      (t) => t.id !== team?.id && t.remaining >= room.live!.next,
    );
  const sub = capped
    ? team
      ? "No higher bid possible"
      : "No team can afford the opening bid"
    : state === "bid"
      ? "Next bid"
      : state === "opening"
        ? "Bid increment"
        : sold
          ? "Remaining purse"
          : state === "unsold"
            ? "Back in the pool"
            : "Players in the pool";
  const inSet = room.players.filter(
    (p) => p.category === now.player?.category && p.status === "available",
  ).length;
  return {
    ...now,
    // The auctioneer has all the counts beside it.
    // Not said twice when the set has the same name.
    role:
      now.player?.playingRole &&
      now.player.playingRole.toLowerCase() !== now.player.category.toLowerCase()
        ? now.player.playingRole
        : "",
    set: !now.player
      ? "Player auction"
      : now.player.category + (room.conductor ? "" : ` · ${inSet} waiting`),
    eyebrow:
      (stale ? "Last confirmed · " : "") +
      (recalled ? "Re-auction · " : "") +
      label,
    leader: team
      ? team.name
      : waiting
        ? "Waiting for the auctioneer"
        : state === "unsold"
          ? "No bids received"
          : "Awaiting first bid",
    sub,
    next: String(
      capped
        ? ""
        : room.live
          ? state === "opening"
            ? "+" + pts(step)
            : pts(room.live.next)
          : team
            ? pts(team.remaining)
            : waiting
              ? room.players.length
              : "",
    ),
    note:
      state === "bid"
        ? bids.length + (bids.length === 1 ? " bid" : " bids")
        : state === "sold"
          ? "Sold"
          : state === "retained"
            ? "Retained"
            : "",
  };
}
