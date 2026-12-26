import type { Room } from "../../../packages/contracts/src/auction";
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
