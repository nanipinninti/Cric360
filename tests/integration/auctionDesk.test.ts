import { expect, test } from "vitest";
import {
  highestBid,
  isValidBid,
  type LotPlayer,
  type Room,
} from "../../packages/contracts/src/auction.js";
import {
  closedSet,
  correctionError,
  currentSet,
  draw,
  firstRun,
  followRun,
  nextUp,
  ownerLine,
  recallRun,
  roleName,
  setCounts,
  setText,
  type Run,
} from "../../packages/contracts/src/auctionDesk.js";
import { stage } from "../../packages/contracts/src/auctionDisplay.js";

// A small stand-in for the server: only what the desk reads.
function hall(sets: Record<string, string[]>) {
  const player = (name: string, category: string): LotPlayer => ({
    id: name,
    name,
    category,
    photoUrl: null,
    status: "available",
    teamId: null,
    price: null,
  });
  const room: Room = {
    id: "cup",
    name: "Cup",
    version: 1,
    settings: {
      mode: "physical",
      budget: 1000,
      base: 100,
      bands: [{ from: 0, step: 100 }],
      retention: false,
    },
    finished: false,
    manager: true,
    conductor: true,
    ownerTeamId: null,
    teams: [{ id: "sky", name: "Sky", remaining: 1000, logoUrl: null }],
    players: Object.entries(sets).flatMap(([set, names]) =>
      names.map((n) => player(n, set)),
    ),
    live: null,
    history: [],
    waiting: [],
    access: [],
  };
  const find = (id: string) => room.players.find((p) => p.id === id)!;
  const log = (action: Room["history"][number]["action"], playerId: string) =>
    room.history.unshift({
      version: ++room.version,
      action,
      playerId,
      teamId: null,
      amount: null,
    });
  return {
    room,
    present(id: string) {
      log("present", id);
      find(id).status = "live";
      room.live = { playerId: id, amount: 0, teamId: null, next: 100 };
    },
    close(id: string, sold: boolean) {
      log(sold ? "sold" : "unsold", id);
      Object.assign(find(id), {
        status: sold ? "sold" : "unsold",
        teamId: sold ? "sky" : null,
        price: sold ? 100 : null,
      });
      room.live = null;
    },
    lot(id: string, sold = false) {
      this.present(id);
      this.close(id, sold);
    },
    // A sale taken back. The server then calls the player unsold.
    release(id: string) {
      log("release", id);
      Object.assign(find(id), { status: "unsold", teamId: null, price: null });
    },
    add: (name: string, set: string) => room.players.unshift(player(name, set)),
    choose: (set: string, again = false): Run => ({
      set,
      again: again ? room.version : 0,
      version: room.version,
    }),
    names: (run: Run) => nextUp(room, run, "").eligible.map((p) => p.id),
  };
}
const saved = (run: Run) => JSON.stringify(run);

test("sets come in natural order with their counts", () => {
  const h = hall({ "Set 10": ["A"], "Set 2": ["B", "C", "D"], Open: ["E"] });
  h.lot("B", true);
  h.lot("C");
  expect(setCounts(h.room).map((s) => [s.name, setText(s)])).toEqual([
    ["Open", "1 waiting · 0 sold · 0 unsold"],
    ["Set 2", "1 waiting · 1 sold · 1 unsold"],
    ["Set 10", "1 waiting · 0 sold · 0 unsold"],
  ]);
  h.room.players.find((p) => p.id === "D")!.status = "retained";
  expect(setText(setCounts(h.room)[1])).toBe(
    "0 waiting · 1 sold · 1 unsold · 1 retained",
  );
});

test("unsold players stay out of the first pass, also of the draw", () => {
  const h = hall({ "Set 1": ["A", "B", "C"], "Set 2": ["D"] });
  h.lot("A");
  for (const run of [firstRun, h.choose("Set 1")]) {
    const next = nextUp(h.room, run, "A");
    expect(next.eligible.map((p) => p.id)).not.toContain("A");
    expect(next).toMatchObject({ again: false, unsold: 1 });
    expect(next.pick.id).toBe("B");
    for (let i = 0; i < 50; i++) expect(draw(next.eligible)).not.toBe("A");
  }
});

test("a finished set stays chosen and offers the next one with new players", () => {
  const h = hall({
    "Set 1": ["A"],
    "Set 2": ["B", "C"],
    "Set 3": ["D"],
    "Set 10": ["E"],
  });
  h.lot("D", true);
  h.lot("B");
  h.lot("C", true);
  const run = h.choose("Set 2");
  expect(followRun(h.room, run)).toBe(run);
  expect(nextUp(h.room, run, "")).toMatchObject({
    left: true,
    eligible: [],
    following: "Set 10",
    text: "Set 2 finished. 1 player unsold.",
  });
  // After the last set, an earlier one.
  h.lot("E", true);
  expect(nextUp(h.room, h.choose("Set 10"), "")).toMatchObject({
    following: "Set 1",
    text: "Set 10 finished. Nobody unsold.",
  });
  h.lot("A");
  expect(nextUp(h.room, h.choose("Set 10"), "").following).toBeUndefined();
  expect(nextUp(h.room, firstRun, "").text).toBe(
    "All sets finished. 2 players unsold.",
  );
});

test("a re-auction offers everyone once and ends by itself", () => {
  const h = hall({ "Set 1": ["A", "B"], "Set 2": ["C"] });
  for (const id of ["A", "B", "C"]) h.lot(id);
  expect(h.names(firstRun)).toEqual([]);
  expect(h.names(h.choose("Set 1", true))).toEqual(["A", "B"]);
  let run = h.choose("", true);
  expect(h.names(run)).toEqual(["A", "B", "C"]);
  expect(nextUp(h.room, run, "")).toMatchObject({
    again: true,
    text: "A · Set 1 · Unsold",
  });
  // Unsold again: the others first, and not a second time.
  h.lot("A");
  expect(h.names(run)).toEqual(["B", "C"]);
  h.lot("B", true);
  h.present("C");
  expect((run = followRun(h.room, run))).toEqual(firstRun);
  h.close("C", false);
  expect(h.names(run)).toEqual([]);
  expect(nextUp(h.room, run, "")).toMatchObject({ again: false, unsold: 2 });
  expect(h.names(h.choose("", true))).toEqual(["A", "C"]);
});

test("a late player is announced during a re-auction but never mixed in", () => {
  const h = hall({ "Set 1": ["B", "C"] });
  h.lot("B");
  h.lot("C");
  const run = h.choose("Set 1", true);
  h.add("A", "Set 1");
  expect(h.names(run)).toEqual(["B", "C"]);
  expect(nextUp(h.room, run, "").note).toMatch(/1 player not presented yet/);
  h.lot("B");
  h.lot("C");
  // Over, so the new player is next without another press.
  const after = followRun(h.room, run);
  expect(after).toMatchObject({ set: "Set 1", again: 0 });
  expect(h.names(after)).toEqual(["A"]);
});

test("a reversed sale waits for a re-auction, or joins the one that is on", () => {
  const h = hall({ "Set 1": ["A", "B", "C"] });
  h.lot("A", true);
  h.release("A");
  expect(h.names(h.choose("Set 1"))).toEqual(["B", "C"]);
  h.lot("B");
  h.lot("C");
  const run = h.choose("Set 1", true);
  h.lot("A", true);
  h.release("A");
  expect(h.names(run)).toEqual(["A", "B", "C"]);
  // It does not start one again that has ended.
  h.lot("B");
  h.lot("C");
  h.lot("A", true);
  const after = followRun(h.room, run);
  h.release("A");
  expect(h.names(after)).toEqual([]);
});

test("the choice outlives lots and reloads, but not a reset, a lost set or damage", () => {
  const h = hall({ "Set 1": ["A", "B"], "Set 2": ["C"] });
  let run = h.choose("Set 1");
  expect(recallRun(h.room, saved(run))).toEqual(run);
  // Roles are given before the first player. The open desk keeps up.
  h.room.version += 2;
  expect(recallRun(h.room, saved(run))).toEqual(firstRun);
  run = followRun(h.room, run);
  expect(run.version).toBe(h.room.version);
  h.present("A");
  expect(recallRun(h.room, saved(run))).toEqual(run);
  h.close("A", false);
  expect(recallRun(h.room, saved(run))).toEqual(run);
  const again = h.choose("Set 1", true);
  expect(recallRun(h.room, saved(again))).toEqual(again);

  // Set up again: the versions go on, the choice does not.
  const next = hall({ "Set 1": ["A", "B"] });
  next.room.version = again.version + 1;
  expect(recallRun(next.room, saved(again))).toEqual(firstRun);
  next.lot("A");
  expect(recallRun(next.room, saved(again))).toEqual(firstRun);

  expect(recallRun(h.room, saved(h.choose("Gone")))).toEqual(firstRun);
  for (const text of [
    null,
    "",
    "{",
    "null",
    "3",
    '{"set":1}',
    '{"set":"Set 1"}',
  ])
    expect(recallRun(h.room, text)).toEqual(firstRun);
});

test("the desk, the owners and the projector name the same set and number", () => {
  const h = hall({ "Set 1": ["A", "B", "C"], "Set 2": ["D"] });
  h.lot("A");
  const run = h.choose("");
  expect(currentSet(h.room, run)).toMatchObject({
    set: "",
    name: "All sets",
    waiting: 3,
  });
  h.present("B");
  expect(currentSet(h.room, run)).toMatchObject({ set: "Set 1", waiting: 1 });
  expect(stage({ ...h.room, conductor: false }).set).toBe("Set 1 · 1 waiting");
  expect(stage(h.room).set).toBe("Set 1");
});

test("an ended auction does not ask anybody to watch", () => {
  const { room } = hall({ "Set 1": ["A"] });
  const guest = { ...room, manager: false, conductor: false };
  expect(roleName(guest)).toBe("Watch only");
  expect(roleName({ ...guest, finished: true })).toBe("Auction ended");
  expect(roleName({ ...room, finished: true })).toBe("Auctioneer");
});

test("the organizer's order decides which set comes next, and an empty set stays chosen", () => {
  const h = hall({ "Set 1": ["A"], "Set 2": ["B"], "Set 3": ["C"] });
  h.room.sets = ["Set 3", "Set 1", "Later", "Set 2"].map((name) => ({
    name,
    base: null,
  }));
  expect(setCounts(h.room).map((s) => s.name)).toEqual([
    "Set 3",
    "Set 1",
    "Later",
    "Set 2",
  ]);
  // Also without a chosen set.
  expect(nextUp(h.room, firstRun, "").eligible.map((p) => p.name)).toEqual([
    "C",
    "A",
    "B",
  ]);
  const run = h.choose("Set 3");
  h.lot("C", true);
  expect(nextUp(h.room, run, "").following).toBe("Set 1");
  // Reordered in the middle of the auction. A set without players is skipped.
  h.room.sets = ["Set 3", "Later", "Set 2", "Set 1"].map((name) => ({
    name,
    base: null,
  }));
  expect(nextUp(h.room, run, "").following).toBe("Set 2");
  expect(followRun(h.room, h.choose("Later")).set).toBe("Later");
});

test("a set's own price limits a correction, and the stage names the playing role once", () => {
  const h = hall({ Batter: ["A"], Open: ["B"] });
  h.room.sets = [{ name: "Batter", base: 40 }];
  h.present("A");
  const sky = h.room.teams[0];
  expect(correctionError(h.room, sky, 30)).toBe("Use 40 pts or more.");
  expect(correctionError(h.room, sky, 40)).toBe("");
  const player = h.room.players.find((p) => p.id === "A")!;
  expect(stage(h.room).role).toBe("");
  player.playingRole = "Batter";
  expect(stage(h.room).role).toBe("");
  player.playingRole = "All-rounder";
  expect(stage(h.room).role).toBe("All-rounder");
});

test("an owner is told the last bid the purse allows, which the increments can step over", () => {
  const { room } = hall({ Batters: ["Ari", "Bex"] });
  const settings = {
    ...room.settings!,
    mode: "hybrid" as const,
    bands: [
      { from: 0, step: 70 },
      { from: 500, step: 90 },
      { from: 900, step: 400 },
    ],
  };
  // Against trying every amount.
  for (let price = 100; price <= 1500; price += 70)
    for (let purse = 0; purse <= 2000; purse += 130) {
      let best: number | null = null;
      for (let bid = price; bid <= purse; bid++)
        if (isValidBid(settings, price, bid)) best = bid;
      expect(highestBid(settings, price, purse), price + " " + purse).toBe(
        best,
      );
    }
  const [sky] = room.teams;
  Object.assign(room.players[1], { status: "sold", teamId: "sky", price: 50 });
  expect(ownerLine(room, sky)).toBe("1 player");
  room.live = { playerId: "Ari", amount: 100, teamId: null, next: 100 };
  // Only the auctioneer records bids here.
  expect(ownerLine(room, sky)).toBe("1 player");
  room.settings = { ...settings, bands: [{ from: 0, step: 300 }] };
  sky.remaining = 950;
  expect(ownerLine(room, sky)).toBe("1 player · You can bid up to 700 pts");
  room.live.teamId = "sky";
  expect(ownerLine(room, sky)).toBe("1 player");
  room.live = { playerId: "Ari", amount: 900, teamId: "hill", next: 1200 };
  expect(ownerLine(room, sky)).toBe("1 player");
});

test("a set is finished with its last new player, until the next lot", () => {
  const h = hall({ Batters: ["Asha", "Bela"], Bowlers: ["Chitra", "Devi"] });
  expect(closedSet(h.room)).toBeNull();
  h.lot("Asha", true);
  expect(closedSet(h.room)).toBeNull();
  h.present("Bela");
  expect(closedSet(h.room)).toBeNull();
  h.close("Bela", false);
  expect(closedSet(h.room)).toMatchObject({
    name: "Batters",
    spend: 100,
    average: 100,
    unsold: 1,
    next: { name: "Bowlers", text: "2 players, opening at 100 pts" },
  });
  // The organizer puts someone into a team during the break.
  const { version } = closedSet(h.room)!;
  h.room.history.unshift({
    version: ++h.room.version,
    action: "assign",
    playerId: "Chitra",
    teamId: "sky",
    amount: 0,
  });
  expect(closedSet(h.room)!.version).toBe(version);
  // A late player opens the set again.
  h.add("Esha", "Batters");
  expect(closedSet(h.room)).toBeNull();
  h.lot("Esha");
  expect(closedSet(h.room)!.unsold).toBe(2);
  h.present("Devi");
  expect(closedSet(h.room)).toBeNull();
});

test("a re-auction does not finish a set again, and the last set has no next one", () => {
  const h = hall({ Batters: ["Asha"], Bowlers: ["Chitra"] });
  h.room.sets = [
    { name: "Bowlers", base: 300 },
    { name: "Batters", base: null },
  ];
  h.lot("Asha");
  // After the last set, an earlier one with new players and its own price.
  expect(closedSet(h.room)!.next).toEqual({
    name: "Bowlers",
    text: "1 player, opening at 300 pts",
  });
  h.lot("Asha", true);
  expect(closedSet(h.room)).toBeNull();
  h.lot("Chitra");
  expect(closedSet(h.room)).toMatchObject({
    name: "Bowlers",
    sales: [],
    spend: 0,
    average: 0,
    next: undefined,
  });
  h.room.finished = true;
  expect(closedSet(h.room)).toBeNull();
});
