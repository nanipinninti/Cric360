import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import type { Room } from "../../packages/contracts/src/auction.js";
import {
  firstRun,
  followRun,
  nextUp,
  type Run,
} from "../../packages/contracts/src/auctionDesk.js";
import type { Feed } from "../../packages/contracts/src/engage.js";
import { leaders } from "../../packages/contracts/src/figures.js";
import {
  readScore,
  type Match,
  type Setup,
} from "../../packages/contracts/src/quick.js";
import {
  matchLines,
  type Career,
  type MatchAward,
  type TournamentStats,
} from "../../packages/contracts/src/stats.js";
import {
  decidedFinal,
  type Tournament,
} from "../../packages/contracts/src/tournament.js";
import {
  bench,
  bestOf,
  figures,
  Illegal,
  leaderboard,
  Purses,
  sum,
  table,
  targetOf,
  umpire,
  wicketLimit,
  type Delivery,
  type Figures,
  type Sheet,
  type Terms,
} from "./rehearsalScorer.js";

// One whole event through the HTTP API, checked against a second scorer and
// bookkeeper (rehearsalScorer.ts). The imports from packages/contracts above
// are what is being checked: how every screen reads the server's answers.
// Another event: REHEARSAL_SEED=7 pnpm test -t "a whole event"

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const usual = 98;
const seed = Number(process.env.REHEARSAL_SEED ?? usual);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const server = createServer(createApp(pool));
beforeAll(() => new Promise<void>((done) => server.listen(0, done)));
afterAll(async () => {
  await new Promise((done) => server.close(done));
  await pool.end();
});

const at = (where: string) => `[rehearsal seed ${seed}] ${where}`;
// The usual event has to contain everything named here. Another seed may miss
// something rare, which says nothing about the figures.
const contains = (what: string, times: number) => {
  if (seed === usual)
    expect(times, at("the event had: " + what)).toBeGreaterThan(0);
};
const same = (actual: unknown, wanted: unknown, where: string) =>
  expect(actual, at(where)).toEqual(wanted);

// Chance --------------------------------------------------------------------

function chance(start: number) {
  let state = (start * 2654435761) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (n: number) => Math.floor(next() * n);
  return {
    upTo,
    odds: (p: number) => next() < p,
    pick: <T>(list: readonly T[]) => list[upTo(list.length)],
    weighted<T>(list: readonly (readonly [T, number])[]): T {
      let left = next() * list.reduce((n, [, w]) => n + w, 0);
      return (list.find(([, w]) => (left -= w) < 0) ?? list[0])[0];
    },
    shuffle<T>(list: readonly T[]) {
      const deck = [...list];
      for (let i = deck.length - 1; i > 0; i--) {
        const j = upTo(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      return deck;
    },
  };
}
type Chance = ReturnType<typeof chance>;

// People --------------------------------------------------------------------

const secrets: string[] = [];
async function person(label: string, organizer = false) {
  const client = request.agent(server);
  const id = randomUUID(),
    token = randomUUID(),
    email = `private-${id}@example.invalid`,
    name = `Account of ${label}`;
  await pool.query(
    "INSERT INTO users(id,subject,email,name,organizer) VALUES($1,$2,$3,$4,$5)",
    [id, "test:" + id, email, name, organizer],
  );
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(token).digest("hex"), id],
  );
  secrets.push(id, email, name);
  client.set("Cookie", "cric_session=" + token);
  return { id, ...(await requests(client, label)) };
}
async function requests(
  client: ReturnType<typeof request.agent>,
  label: string,
) {
  const { csrf } = (await client.get("/v1/session").expect(200)).body;
  const send = async (
    url: string,
    body: object,
    status = 200,
    key: string = randomUUID(),
    method: "post" | "put" = "post",
  ) => {
    const reply = await client[method]("/v1" + url)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", key)
      .send(body);
    expect(
      reply.status,
      at(
        `${label} sends ${JSON.stringify(body)} to ${url}: ${JSON.stringify(reply.body).slice(0, 300)}`,
      ),
    ).toBe(status);
    return reply.body;
  };
  const read = async (url: string, status = 200) => {
    const reply = await client.get("/v1" + url);
    expect(reply.status, at(`${label} reads ${url}`)).toBe(status);
    return reply.body;
  };
  // Without an expectation, for requests that compete.
  const race = (url: string, body: object) =>
    client
      .post("/v1" + url)
      .set("X-CSRF-Token", csrf)
      .set("Idempotency-Key", randomUUID())
      .send(body);
  return { send, read, race };
}
type Person = Awaited<ReturnType<typeof requests>>;

// The event -----------------------------------------------------------------

const teamNames = [
  "Amber Kites",
  "Blue Herons",
  "Copper Foxes",
  "Dune Riders",
  "Ember Owls",
  "Frost Bears",
  "Green Comets",
  "Harbour Stags",
];
// Ten first names with ten last names. Many share a first name, and nobody
// shares a whole name.
const firstNames =
  "Arjun Bela Chetan Devi Eshan Farah Gopal Hema Imran Jaya".split(" ");
const lastNames =
  "Ash Birch Cedar Dogwood Elm Fir Ginkgo Hazel Ivy Juniper".split(" ");
const sets = ["Set 1", "Set 2", "Set 3", "Set 10", "Set 11"];
const steps = [
  { from: 0, step: 10 },
  { from: 200, step: 25 },
  { from: 500, step: 50 },
];
const budget = 1500,
  base = 50;

test("a whole event, from the auction to the champion, agrees with a second scorer", async () => {
  const r = chance(seed);
  const nameOf = new Map<string, string>();
  const spectator = await requests(request.agent(server), "spectator");
  const organizer = await person("organizer", true);
  const auctioneer = await person("auctioneer");
  const owners = await Promise.all(teamNames.map((n) => person("owner " + n)));
  const scorers = await Promise.all(
    [1, 2, 3].map((n) => person("scorer " + n)),
  );
  const open = await person("public player");
  const hidden = await person("private player");

  const cup = "Rehearsal Cup " + randomUUID();
  const { id } = await organizer.send("/tournaments", {
    name: cup,
    format: "groups",
    overs: 1,
  });
  const home = "/tournaments/" + id,
    hall = "/auctions/" + id;

  // Registration. Teams come from their owners, players from the public, from
  // two accounts and from the organizer.
  const review = (entry: string) =>
    organizer.send(`${home}/entries/${entry}/review`, { status: "approved" });
  const teams: string[] = [];
  for (const [n, name] of teamNames.entries()) {
    const entry = await owners[n].send(home + "/entries", {
      kind: "team",
      name,
      players: [],
    });
    await review(entry.id);
    teams.push(entry.id);
    nameOf.set(entry.id, name);
  }
  // The hundredth player comes late, after the auction has begun.
  const people = r
    .shuffle(firstNames.flatMap((f) => lastNames.map((l) => f + " " + l)))
    .slice(1);
  const lateName = "Zubin Late";
  const players: string[] = [];
  for (const [n, name] of people.entries()) {
    const entry = { kind: "player", name, players: [] };
    let made: { id: string };
    if (n < 2) {
      const who = n ? hidden : open;
      await who.send(
        "/profile",
        { name, dob: "1990-01-02", visible: !n, photoPublic: false },
        200,
        undefined,
        "put",
      );
      made = await who.send(home + "/entries", { ...entry, link: true });
      await review(made.id);
    } else if (n < 12) {
      const email = `private-${randomUUID()}@example.invalid`;
      secrets.push(email);
      made = await spectator.send(home + "/entries", { ...entry, email });
      await review(made.id);
    } else made = await organizer.send(home + "/entries", entry);
    players.push(made.id);
    nameOf.set(made.id, name);
  }
  const [publicPlayer, privatePlayer] = players;
  const setOf = new Map(players.map((p, n) => [p, sets[n % sets.length]]));
  for (const name of r.shuffle(sets)) {
    const made = await organizer.send(home + "/categories", { name });
    await organizer.send(`${home}/categories/${made.id}/players`, {
      add: players.filter((p) => setOf.get(p) === name),
      remove: [],
    });
  }

  // The auction ---------------------------------------------------------------

  const purses = new Purses(teams, budget, base, steps);
  const command = (who: Person, body: object, status = 200, key?: string) =>
    who.send(hall, body, status, key) as Promise<{
      version: number;
      code: string;
    }>;
  await command(organizer, {
    action: "setup",
    mode: "hybrid",
    budget,
    base,
    retention: true,
    bands: steps,
    categories: [],
  });
  const hire = async (who: Person, teamId: string | null) => {
    const { version } = (await organizer.read(hall)) as Room;
    const { code } = await command(organizer, {
      action: "invite",
      teamId,
      expectedVersion: version,
    });
    secrets.push(code);
    await command(who, { action: "claim", code });
  };
  await hire(auctioneer, null);
  for (const [n, team] of teams.entries()) await hire(owners[n], team);

  const pool100 = [...players];
  let room: Room = await auctioneer.read(hall);
  let v = room.version;
  // The room as the auctioneer sees it, against the ledger.
  const audit = async (where: string, live?: string) => {
    room = await auctioneer.read(hall);
    same(room.version, v, where + ": version");
    same(
      Object.fromEntries(room.teams.map((t) => [t.name, t.remaining])),
      Object.fromEntries(
        teams.map((t) => [nameOf.get(t), purses.balance.get(t)]),
      ),
      where + ": purses",
    );
    const line = (
      status: string,
      team?: string | null,
      price?: number | null,
    ) => `${status} ${team ? nameOf.get(team) : "-"} ${price ?? "-"}`;
    same(
      Object.fromEntries(
        room.players.map((p) => [p.name, line(p.status, p.teamId, p.price)]),
      ),
      Object.fromEntries(
        pool100.map((p) => {
          const o = purses.owner.get(p);
          return [
            nameOf.get(p),
            line(p === live ? "live" : purses.status(p), o?.team, o?.price),
          ];
        }),
      ),
      where + ": players",
    );
    same(
      room.live && {
        teamId: room.live.teamId,
        amount: room.live.amount,
        next: room.live.next,
      },
      live
        ? {
            teamId: purses.leader?.team ?? null,
            amount: purses.leader?.amount ?? 0,
            next: purses.ask(),
          }
        : null,
      where + ": live bid",
    );
  };
  const change = async (who: Person, body: object, key?: string) => {
    ({ version: v } = await command(who, { version: v, ...body }, 200, key));
  };

  const retained = players[2];
  await change(organizer, {
    action: "retain",
    playerId: retained,
    teamId: teams[0],
    amount: 300,
  });
  purses.give(retained, teams[0], 300, "retained");
  await audit("after the retention");

  const seen = {
    race: 0,
    repeat: 0,
    refused: 0,
    correct: 0,
    undo: 0,
    emptied: 0,
    jump: 0,
    recalled: 0,
  };
  const owner = (team: string) => owners[teams.indexOf(team)];
  let lots = 0;
  async function lot(playerId: string, again: boolean) {
    const n = ++lots;
    const where = `lot ${n} (${nameOf.get(playerId)}, ${setOf.get(playerId)})`;
    await change(auctioneer, { action: "present", playerId });
    const wanted = playerId === publicPlayer || playerId === privatePlayer;
    // Teams with small squads try harder.
    const rich = (price: number, except?: string) =>
      r
        .shuffle(teams)
        .filter((t) => t !== except && purses.balance.get(t)! >= price)
        .sort((a, b) => purses.squad(a).length - purses.squad(b).length)
        .slice(0, 4);
    const bid = (team: string, amount: number, floor = false) => ({
      action: "bid",
      playerId,
      teamId: team,
      amount,
      floor,
    });
    const offer = async (
      team: string,
      amount: number,
      key?: string,
      floor = r.odds(0.4),
    ) => {
      const body = { version: v, ...bid(team, amount, floor) };
      await change(floor ? auctioneer : owner(team), body, key);
      purses.bids.push({ team, amount });
      return () => command(floor ? auctioneer : owner(team), body, 200, key);
    };
    const count = wanted
      ? 2
      : r.odds(again ? 0.5 : 0.2)
        ? 0
        : 1 + r.upTo(again ? 2 : 5);
    for (let i = 0; i < count; i++) {
      const extra = r.odds(0.25) ? 1 + r.upTo(4) : 0;
      let price = purses.ask(extra);
      let [team] = rich(price, purses.leader?.team);
      if (!team) {
        price = purses.ask();
        [team] = rich(price, purses.leader?.team);
        if (!team) break;
      } else if (extra) seen.jump++;
      const key = randomUUID();
      const repeat = await offer(team, price, key);
      if (n % 9 === 1 && i === 0) {
        // The answer was lost, so the same request comes again.
        same((await repeat()).version, v, where + ": repeated bid");
        seen.repeat++;
      }
    }
    const undone = !wanted && n % 8 === 4,
      misheard = n % 7 === 3;
    // Which of the two is first is up to the server. Nothing after it may
    // depend on that, or the same seed would not repeat the same event.
    if (count && n % 6 === 2 && !undone && !misheard) {
      // Two owners press at the same moment. Whoever loses bids again, and in
      // the end the first one leads at the same price either way.
      const p1 = purses.ask(),
        p2 = purses.above(p1),
        p3 = purses.above(p2);
      const [x, y] = rich(p3, purses.leader?.team);
      if (y) {
        const replies = await Promise.all(
          [x, y].map((t) => owner(t).race(hall, { version: v, ...bid(t, p1) })),
        );
        same(
          replies.map((a) => a.status).sort(),
          [200, 409],
          where + ": two bids at once",
        );
        const won = replies[0].status === 200 ? x : y;
        v++;
        purses.bids.push({ team: won, amount: p1 });
        await audit(where + " after two bids at once", playerId);
        if (won === x) await offer(y, p2, undefined, false);
        await offer(x, p3, undefined, false);
        seen.race++;
      }
    }
    if (count && n % 5 === 0) {
      const [team] = r.shuffle(teams).filter((t) => t !== purses.leader?.team);
      let price = purses.ask();
      while (price <= purses.balance.get(team)!) price = purses.above(price);
      await command(owner(team), { version: v, ...bid(team, price) }, 409);
      seen.refused++;
    }
    if (purses.leader && misheard) {
      // Heard wrongly: another team, sometimes at a lower price.
      const amount = Math.max(
        base,
        purses.leader.amount + r.pick([-40, -10, 5, 30]),
      );
      const [team] = rich(amount, purses.leader.team);
      if (team) {
        await change(auctioneer, {
          action: "correct",
          playerId,
          teamId: team,
          amount,
        });
        purses.correct(team, amount);
        seen.correct++;
        await audit(where + " after a corrected bid", playerId);
        const [next] = rich(purses.ask(), team);
        if (next && r.odds(0.5)) await offer(next, purses.ask());
      }
    }
    if (purses.leader && undone) {
      // Sometimes every bid was a mistake.
      const all = n % 24 === 4;
      do {
        await change(auctioneer, { action: "undo", playerId });
        purses.bids.pop();
        seen.undo++;
      } while (all && purses.leader);
      if (all) seen.emptied++;
    }
    await audit(where + " before closing", playerId);
    const key = randomUUID(),
      close = { version: v, action: "close", playerId };
    await change(auctioneer, close, key);
    purses.close(playerId);
    if (n % 10 === 0)
      same(
        (await command(auctioneer, close, 200, key)).version,
        v,
        where + ": repeated closing",
      );
    await audit(where + " after closing");
  }

  // The desk decides who comes next, set by set.
  let run: Run = { set: sets[0], again: 0, version: room.version };
  const order: string[] = [];
  const offeredOnce = new Set<string>();
  for (;;) {
    run = followRun(room, run);
    const up = nextUp(room, run, "");
    same(up.again, false, "no re-auction before it is started");
    if (!up.pick) {
      if (!up.following) break;
      run = { set: up.following, again: 0, version: room.version };
      continue;
    }
    // Presented in the order of the list, or drawn.
    const next = r.odds(0.5) ? up.pick : r.pick(up.eligible);
    same(
      offeredOnce.has(next.id),
      false,
      `${next.name} comes only once in the first pass`,
    );
    offeredOnce.add(next.id);
    if (order.at(-1) !== next.category) order.push(next.category);
    await lot(next.id, false);
    if (lots === 50) {
      const late = (
        await organizer.send(home + "/entries", {
          kind: "player",
          name: lateName,
          players: [],
        })
      ).id;
      await command(organizer, {
        action: "add",
        players: [late],
        category: sets[4],
      });
      players.push(late);
      pool100.push(late);
      nameOf.set(late, lateName);
      setOf.set(late, sets[4]);
      await audit("after a late player");
    }
  }
  same(order, sets, "the order of the sets");
  same(players.length, 100, "a hundred players");
  same(offeredOnce.size, players.length - 1, "everybody was presented once");
  const left = players.filter((p) => purses.status(p) === "unsold");
  contains("unsold players", left.length);
  run = { set: "", again: room.version, version: room.version };
  const recalled: string[] = [];
  for (;;) {
    run = followRun(room, run);
    const up = nextUp(room, run, "");
    if (!up.again) break;
    recalled.push(up.pick.id);
    await lot(up.pick.id, true);
    if (purses.owner.has(up.pick.id)) seen.recalled++;
  }
  same(run, firstRun, "the re-auction ends by itself");
  same(
    recalled.sort(),
    left.sort(),
    "every unsold player is offered once more",
  );
  await change(auctioneer, { action: "finish" });
  await command(
    owners[0],
    {
      action: "bid",
      version: v,
      playerId: players[5],
      teamId: teams[0],
      amount: base,
      floor: false,
    },
    409,
  );

  // Put right after the auction: signed for nothing, signed for points, moved
  // to another team, and taken out again.
  const place = async (playerId: string, teamId: string | null, amount = 0) => {
    await change(organizer, { action: "assign", playerId, teamId, amount });
    if (teamId) purses.give(playerId, teamId, amount);
    else purses.take(playerId);
    await audit(`${nameOf.get(playerId)} assigned after the auction`);
  };
  const bySize = () =>
    [...teams].sort((a, b) => purses.squad(b).length - purses.squad(a).length);
  const spare = (team: string) =>
    purses
      .squad(team)
      .filter((p) => ![publicPlayer, privatePlayer, retained].includes(p));
  await place(r.pick(spare(bySize()[0])), null);
  const free = () => players.filter((p) => !purses.owner.has(p));
  await place(free()[0], bySize()[7]);
  const buyer = bySize()[7];
  await place(
    r.pick(spare(bySize()[0])),
    buyer,
    Math.min(35, purses.balance.get(buyer)!),
  );
  while (purses.squad(bySize()[7]).length < 7)
    await place(free()[0] ?? r.pick(spare(bySize()[0])), bySize()[7]);
  same(
    teams.map(
      (t) =>
        purses.balance.get(t)! +
        purses.squad(t).reduce((n, p) => n + purses.owner.get(p)!.price, 0),
    ),
    teams.map(() => budget),
    "every point is in a purse or was paid",
  );
  for (const [what, n] of Object.entries(seen)) contains(what, n);

  // Captains, and the squads everybody sees --------------------------------------

  const chosen = new Map<string, object>();
  for (const team of teams) {
    const [captain, viceCaptain, keeper] = r.shuffle(purses.squad(team));
    chosen.set(team, { captain, viceCaptain, keeper });
    await organizer.send(`${home}/entries/${team}/leaders`, chosen.get(team)!);
  }
  let view: Tournament = await spectator.read(home);
  same(view.auctionFinished, true, "the auction is over");
  for (const t of view.teams) {
    same(t.leaders, chosen.get(t.id), "leaders of " + t.name);
    same(
      Object.fromEntries(
        view.players
          .filter((p) => p.teamId === t.id)
          .map((p) => [p.name, p.price]),
      ),
      Object.fromEntries(
        purses
          .squad(t.id)
          .map((p) => [nameOf.get(p), purses.owner.get(p)!.price || null]),
      ),
      "squad of " + t.name,
    );
  }
  same(
    view.players.filter((p) => !p.teamId).length,
    free().length,
    "players without a team",
  );

  // Matches -------------------------------------------------------------------

  type Plan = {
    stage: string;
    home: string;
    away: string;
    overs: number;
    knockout?: boolean;
    final?: boolean;
    // What has to happen in this match.
    wishes?: Partial<Delivery>[];
    edits?: Edit[];
    tie?: boolean;
    rain?: "ends" | "resumes";
  };
  type Edit = "correct" | "remove" | "restore" | "whole" | "late";
  type Done = {
    id: string;
    plan: Plan;
    terms: Terms;
    sheet: Sheet;
    log: Delivery[];
    changes: number;
    lineups: [string[], string[]];
  };
  const done: Done[] = [];
  const happened = new Set<string>();

  async function schedule(plan: Plan, c: Chance, no: number) {
    const lineup = (team: string) => {
      const squad = purses.squad(team);
      const stars = squad.filter((p) =>
        [publicPlayer, privatePlayer].includes(p),
      );
      const rest = c.shuffle(squad.filter((p) => !stars.includes(p)));
      return c.shuffle([...stars, ...rest].slice(0, 5 + c.upTo(3)));
    };
    const lineups = { home: lineup(plan.home), away: lineup(plan.away) };
    const reviewedNames = {
      home: lineups.home.map((p) => nameOf.get(p)!),
      away: lineups.away.map((p) => nameOf.get(p)!),
    };
    const made = await organizer.send(home + "/fixtures", {
      home: plan.home,
      away: plan.away,
      stage: plan.stage,
      // The mark alone makes the final a knockout match.
      knockout: !!plan.knockout && !plan.final,
      ...(plan.final && { final: true }),
      ...(plan.overs !== 1 && { overs: plan.overs }),
      startsAt: new Date(Date.UTC(2031, 0, 1, no)).toISOString(),
      lineups,
      reviewedNames,
    });
    return { id: made.id as string, lineups, reviewedNames };
  }

  async function play(plan: Plan, scorer: Person, no: number) {
    const c = chance(seed * 1000 + no);
    const game = await schedule(plan, c, no);
    const url = "/quick/" + game.id;
    const names: [string, string] = [
      nameOf.get(plan.home)!,
      nameOf.get(plan.away)!,
    ];
    const label = `match ${no}, ${plan.stage}, ${names.join(" v ")}`;
    const { code } = await organizer.send(url + "/code", {});
    secrets.push(code);
    await scorer.send(url + "/join", { code });
    const toss = {
      winner: c.upTo(2) as 0 | 1,
      chose: c.pick(["bat", "bowl"] as const),
    };
    await scorer.send(url + "/toss", toss);
    const terms: Terms = {
      names,
      sizes: [game.lineups.home.length, game.lineups.away.length],
      first: (toss.chose === "bat" ? toss.winner : 1 - toss.winner) as 0 | 1,
      overs: plan.overs,
      knockout: !!plan.knockout,
    };
    let log: Delivery[] = [];
    let sheet = umpire(terms, log);
    let changes = 0;

    // What a screen makes of the server's answer, against the second scorer.
    const agree = (body: Match, where: string) => {
      const score = readScore(body.setup, body.changes);
      const turn = (i: (typeof score.innings)[number]) => ({
        side: i.side,
        runs: i.runs,
        wickets: i.wickets,
        balls: i.legal,
        extras: i.extras,
        batters: i.batters.map((b) =>
          [b.runs, b.balls, b.fours, b.sixes, b.out].join(" "),
        ),
        bowlers: i.bowlers.map((b) => [b.runs, b.balls, b.wickets].join(" ")),
      });
      const place = (n: number) => (n === -2 ? null : n);
      const last = score.innings.at(-1)!;
      same(
        {
          innings: score.innings.map(turn),
          result: score.result,
          abandoned: !!score.abandoned,
          atTheCrease: score.result
            ? null
            : [place(last.striker), place(last.partner), last.freeHit],
          newOver: score.result ? null : score.opening,
          changes: body.changes.length,
        },
        {
          innings: sheet.turns.map((t) => ({
            side: t.side,
            runs: t.runs,
            wickets: t.wickets,
            balls: t.legal,
            extras: t.extras,
            batters: t.batting.map((b) =>
              [b.runs, b.balls, b.fours, b.sixes, b.out].join(" "),
            ),
            bowlers: t.bowling.map((b) =>
              [b.runs, b.balls, b.wickets].join(" "),
            ),
          })),
          result: sheet.result,
          abandoned: sheet.abandoned,
          atTheCrease: sheet.result
            ? null
            : [
                sheet.turns.at(-1)!.facing,
                sheet.turns.at(-1)!.other,
                sheet.turns.at(-1)!.freeHit,
              ],
          newOver: sheet.result ? null : sheet.turns.at(-1)!.fresh,
          changes,
        },
        `${label}, ${where}\nballs: ${log.map((b) => JSON.stringify(b)).join("\n")}\n`,
      );
    };
    const post = async (
      index: number,
      ball: Delivery,
      next: Delivery[],
      after: Sheet,
      what: string,
    ) => {
      const body = {
        revision: changes,
        ...(!changes && {
          first: terms.first,
          players: [game.reviewedNames.home, game.reviewedNames.away],
        }),
        change: { id: randomUUID(), index, ball },
      };
      const saved = await scorer.send(url + "/changes", body);
      changes++;
      log = next;
      sheet = after;
      const where = `${what} of delivery ${index + 1}: ${JSON.stringify(ball)}`;
      agree(saved, where);
      if (c.odds(0.04)) {
        // The answer was lost, so the phone sends the ball again.
        agree(await scorer.send(url + "/changes", body), "repeated " + where);
        happened.add("repeated ball");
      }
    };

    // Matches between two sides that must not finish level, or have to.
    const fits = (after: Sheet) => {
      if (plan.knockout && after.tied) return false;
      if (!plan.tie) return true;
      const t = after.turns[1];
      if (!t) return after.turns[0].runs <= 20 * plan.overs;
      if (after.turns.length > 2) return true;
      if (after.tied) return true;
      if (after.result) return false;
      const needed = targetOf(after)! - 1 - t.runs,
        balls = plan.overs * 6 - t.legal;
      return (
        needed >= 0 &&
        needed <= 6 * balls &&
        t.wickets < wicketLimit(after, t) - 1
      );
    };
    const attempt = (next: Delivery[]) => {
      try {
        const after = umpire(terms, next);
        return fits(after) ? after : undefined;
      } catch (e) {
        if (e instanceof Illegal) return undefined;
        throw e;
      }
    };
    const invent = (keep?: Delivery): Delivery => {
      const t = sheet.turns.at(-1)!;
      const extra = c.weighted([
        ["none", 72],
        ["wide", 10],
        ["noBall", 6],
        ["bye", 6],
        ["legBye", 6],
      ] as const);
      const out = c.odds(0.16);
      const wicket = out
        ? c.pick(["bowled", "caught", "lbw", "stumped", "runOut"] as const)
        : "none";
      const kind =
        !out && c.odds(0.07)
          ? c.pick(["completed", "overthrow"] as const)
          : undefined;
      const runs =
        out && wicket !== "runOut"
          ? 0
          : out
            ? c.upTo(3)
            : kind === "overthrow"
              ? c.upTo(4)
              : c.weighted([
                  [0, 32],
                  [1, 32],
                  [2, 12],
                  [3, 4],
                  [4, 11],
                  [5, 1],
                  [6, 6],
                ]);
      const field = t.bowling.length;
      const bowler = keep
        ? keep.bowler
        : t.fresh
          ? c.upTo(field)
          : t.lastBowler;
      const waiting = [t.facing, t.other].filter((x) => x === null).length;
      const batters = keep
        ? keep.batters
        : waiting && c.odds(0.9)
          ? c.shuffle(bench(t)).slice(0, waiting)
          : undefined;
      return {
        runs,
        extra,
        wicket,
        bowler,
        ...(kind && { kind }),
        ...(batters && { batters }),
        ...(wicket === "runOut" && c.odds(0.5) && { out: "partner" as const }),
        ...(wicket === "runOut" && c.odds(0.5) && { crossed: true as const }),
        ...(["caught", "stumped", "runOut"].includes(wicket) &&
          c.odds(0.85) && { fielder: c.upTo(field) }),
        ...(!out &&
          (extra === "none" || extra === "noBall") &&
          c.odds(0.2) && { shot: c.pick(["cover", "longOn", "third"]) }),
      };
    };
    const note = (b: Delivery) => {
      if (b.removed) return;
      happened.add(b.extra);
      happened.add(b.wicket);
      if (b.kind) happened.add(b.kind);
      if (b.wicket === "runOut" && b.runs) happened.add("run-out with runs");
      if (b.crossed) happened.add("crossed");
      if (b.out) happened.add("non-striker out");
      if (b.fielder !== undefined) happened.add("fielder of a " + b.wicket);
      if (b.batters) happened.add("chosen batter");
      if (b.wicket === "stumped" && b.extra === "wide")
        happened.add("stumped on a wide");
    };

    // Something recorded earlier turns out to be wrong. Only what leaves a
    // match that could have happened is sent.
    const edit = async (kind: Edit): Promise<boolean> => {
      const turns = sheet.places;
      const tries = c.shuffle(
        log.flatMap((b, n) =>
          !!b.removed === (kind === "restore") ? [n] : [],
        ),
      );
      for (const n of tries.slice(0, 12)) {
        const old = log[n];
        let ball: Delivery, next: Delivery[];
        const { whole: _, ...plain } = old;
        if (kind === "whole") {
          const here = turns.get(n)!;
          const field = sheet.turns[here.turn].bowling.length;
          const bowler = c.upTo(field);
          if (bowler === old.bowler) continue;
          ball = { ...plain, bowler, whole: true };
          next = log.map((b, k) => {
            const there = turns.get(k);
            return there?.turn === here.turn && there.over === here.over
              ? { ...b, bowler }
              : b;
          });
        } else {
          if (kind === "remove") ball = { ...plain, removed: true };
          else if (kind === "restore") {
            const { removed: __, ...back } = plain;
            const near = log.slice(n + 1).find((b) => !b.removed);
            ball = { ...back, bowler: near?.bowler ?? back.bowler };
          } else ball = invent(old);
          if (JSON.stringify(ball) === JSON.stringify(old)) continue;
          next = log.map((b, k) => (k === n ? ball : b));
        }
        const after = attempt(next);
        if (!after) continue;
        // Nobody may land in another innings because of it.
        if (
          [...turns].some(
            ([k, p]) =>
              after.places.has(k) && after.places.get(k)!.turn !== p.turn,
          )
        )
          continue;
        await post(n, ball, next, after, kind);
        note(ball);
        happened.add(kind);
        if (kind === "restore" && n < log.length - 1)
          happened.add("restore an earlier ball");
        if (kind === "correct" && n < log.length - 1)
          happened.add("correct an earlier ball");
        return true;
      }
      return false;
    };

    const wishes = [...(plan.wishes ?? [])];
    const edits = [...(plan.edits ?? [])];
    const settled = () => plan.tie && sheet.turns.length === 2;
    let rain = plan.rain,
      rounds = 0;
    while (!sheet.result || edits.includes("late")) {
      if (sheet.result) {
        edits.splice(edits.indexOf("late"), 1);
        await edit("correct");
        happened.add("corrected after the end");
        continue;
      }
      expect(++rounds, at(label + " comes to an end")).toBeLessThan(300);
      let ball: Delivery | undefined, after: Sheet | undefined;
      const wish = wishes[0];
      if (wish) {
        const { runs, bowler, batters } = invent();
        const wanted: Delivery = {
          runs: wish.wicket ? 0 : runs,
          extra: "none",
          wicket: "none",
          bowler,
          ...(batters && { batters }),
          ...wish,
        };
        after = attempt([...log, wanted]);
        if (after) {
          ball = wanted;
          wishes.shift();
        }
      }
      for (let i = 0; !after && i < 60; i++) {
        ball = invent();
        after = attempt([...log, ball]);
      }
      for (let runs = 0; !after && runs <= 6; runs++) {
        const { bowler, batters } = invent();
        ball = {
          runs,
          extra: "none",
          wicket: "none",
          bowler,
          ...(batters && { batters }),
        };
        after = attempt([...log, ball]);
      }
      if (!after || !ball)
        // Only an awkward bowler was drawn. The next round draws again.
        continue;
      if (after.turns.length > 2) happened.add("Super Over");
      note(ball);
      await post(log.length, ball, [...log, ball], after, "recording");

      if (rain && log.length === 8 && !sheet.result) {
        const reason = "Rain";
        const stop = { changes, reason };
        await scorer.send(url + "/no-result", stop, 403);
        terms.ended = reason;
        sheet = umpire(terms, log);
        agree(await organizer.send(url + "/no-result", stop), "rain");
        await scorer.send(
          url + "/changes",
          {
            revision: changes,
            change: { id: randomUUID(), index: log.length, ball },
          },
          409,
        );
        happened.add("rain " + rain);
        if (rain === "ends") break;
        rain = undefined;
        delete terms.ended;
        sheet = umpire(terms, log);
        agree(
          await organizer.send(url + "/no-result", { changes, reason: null }),
          "play again",
        );
      }
      if (settled() || sheet.result) continue;
      for (const [n, kind] of edits.entries())
        if (kind !== "late" && (await edit(kind))) {
          edits.splice(n, 1);
          // The wrong ball was taken out. Otherwise it is noticed later.
          const now = edits.indexOf("restore");
          if (kind === "remove" && now >= 0 && c.odds(0.4))
            if (await edit("restore")) edits.splice(now, 1);
          break;
        }
      if (c.odds(0.05)) await edit(c.pick(["correct", "remove", "whole"]));
    }
    // A scorer of another match, and somebody without an account.
    const more = {
      revision: changes,
      change: {
        id: randomUUID(),
        index: 0,
        ball: { runs: 6, extra: "none", wicket: "none", bowler: 0 },
      },
    };
    await scorers[(scorers.indexOf(scorer as never) + 1) % 3].send(
      url + "/changes",
      more,
      403,
    );
    await spectator.send(url + "/changes", more, 401);
    if (plan.tie && !plan.knockout) same(sheet.tied, true, label + ": a tie");
    const record: Done = {
      id: game.id,
      plan,
      terms,
      sheet,
      log,
      changes,
      lineups: [game.lineups.home, game.lineups.away],
    };
    done.push(record);
    return record;
  }

  // Two groups of four. Everybody meets everybody once.
  const drawn = r.shuffle(teams);
  const groups = { "Group A": drawn.slice(0, 4), "Group B": drawn.slice(4) };
  const rounds = [
    [0, 1],
    [2, 3],
    [0, 2],
    [1, 3],
    [0, 3],
    [1, 2],
  ];
  const special: Partial<Plan>[] = [
    { wishes: [{ wicket: "caught", fielder: 1 }, { wicket: "bowled" }] },
    {
      wishes: [
        { wicket: "runOut", runs: 1, crossed: true, out: "partner" },
        { wicket: "stumped", extra: "wide" },
      ],
      edits: ["correct", "remove", "restore"],
    },
    { tie: true },
    {
      wishes: [{ wicket: "lbw" }, { runs: 2, kind: "overthrow" }],
      edits: ["whole", "late"],
    },
    { rain: "ends", overs: 2 },
    {
      wishes: [
        { wicket: "runOut", runs: 2, fielder: 0 },
        { extra: "noBall", runs: 6 },
        { wicket: "runOut", runs: 0, crossed: true, fielder: 2 },
      ],
      edits: ["remove", "restore", "whole"],
    },
    { rain: "resumes", overs: 2, edits: ["remove", "restore", "correct"] },
    {
      wishes: [
        { wicket: "stumped", fielder: 3 },
        { extra: "legBye", runs: 3 },
        { runs: 4, kind: "completed" },
      ],
      edits: ["correct", "late"],
    },
    {
      wishes: [
        { extra: "wide", runs: 4 },
        { wicket: "runOut", runs: 1, extra: "bye", fielder: 1 },
      ],
      edits: ["remove", "restore"],
    },
    { edits: ["remove", "restore"] },
    { edits: ["late", "whole"] },
    { edits: ["remove", "restore", "correct"] },
  ];
  const league = Object.entries(groups).flatMap(([stage, four], g) =>
    rounds.map(([a, b], n): Plan => ({
      stage,
      home: four[a],
      away: four[b],
      overs: 1 + ((n + g) % 2),
      ...special[g * 6 + n],
    })),
  );
  // Three scorers work at the same time, each on one match after another.
  await Promise.all(
    scorers.map(async (scorer, s) => {
      for (let n = s; n < league.length; n += 3)
        await play(league[n], scorer, n + 1);
    }),
  );
  const played = (list: Done[]) =>
    list.map((d) => ({
      teams: [d.plan.home, d.plan.away] as [string, string],
      terms: d.terms,
      sheet: d.sheet,
    }));
  const tables = Object.keys(groups).map((stage) => ({
    stage,
    rows: table(played(done.filter((d) => d.plan.stage === stage))),
  }));

  // The organizer reads the tables and picks the semi-finals.
  const [a, b] = tables.map((t) => t.rows.map((x) => x.team));
  const semis = await Promise.all([
    play(
      {
        stage: "Semi-final",
        home: a[0],
        away: b[1],
        overs: 1,
        knockout: true,
        tie: true,
      },
      scorers[0],
      13,
    ),
    play(
      {
        stage: "Semi-final",
        home: b[0],
        away: a[1],
        overs: 2,
        knockout: true,
        edits: ["correct", "whole"],
      },
      scorers[1],
      14,
    ),
  ]);
  same(
    semis[0].sheet.turns.length,
    4,
    "the first semi-final needs a Super Over",
  );
  const through = semis.map((s) =>
    s.sheet.winner ? s.plan.away : s.plan.home,
  );
  view = await spectator.read(home);
  same(decidedFinal(view), undefined, "no champion before the final");
  const last = await play(
    {
      stage: "Summit clash",
      home: through[0],
      away: through[1],
      overs: 2,
      knockout: true,
      final: true,
      edits: ["remove", "restore", "correct"],
    },
    scorers[2],
    15,
  );
  const champion = last.sheet.winner ? last.plan.away : last.plan.home;

  for (const what of [
    "wide",
    "noBall",
    "bye",
    "legBye",
    "bowled",
    "caught",
    "lbw",
    "stumped",
    "stumped on a wide",
    "runOut",
    "run-out with runs",
    "crossed",
    "non-striker out",
    "fielder of a caught",
    "fielder of a stumped",
    "fielder of a runOut",
    "chosen batter",
    "completed",
    "overthrow",
    "repeated ball",
    "correct",
    "correct an earlier ball",
    "corrected after the end",
    "remove",
    "restore",
    "restore an earlier ball",
    "whole",
    "rain ends",
    "rain resumes",
    "Super Over",
  ])
    contains(what, Number(happened.has(what)));

  // Read back without an account ------------------------------------------------

  const [tournament, stats, finalRoom, list, feed, found]: [
    Tournament,
    TournamentStats,
    Room,
    unknown,
    Feed,
    unknown,
  ] = await Promise.all([
    spectator.read(home),
    spectator.read(home + "/stats"),
    spectator.read(hall),
    spectator.read("/tournaments"),
    spectator.read("/feed"),
    spectator.read("/search?q=" + encodeURIComponent(cup)),
  ]);

  // Results and tables.
  same(
    Object.fromEntries(
      tournament.fixtures.map((f) => [
        f.quickId,
        {
          stage: f.stage,
          result: f.result,
          winner: f.winner,
          overs: f.overs,
          changes: f.changes,
          knockout: f.knockout,
          final: f.final,
        },
      ]),
    ),
    Object.fromEntries(
      done.map((d) => [
        d.id,
        {
          stage: d.plan.stage,
          result: d.sheet.result,
          winner:
            d.sheet.winner === null
              ? null
              : d.sheet.winner
                ? d.plan.away
                : d.plan.home,
          overs: d.plan.overs,
          changes: d.changes,
          knockout: !!d.plan.knockout,
          final: !!d.plan.final,
        },
      ]),
    ),
    "results",
  );
  const rate = (n: number | null) => (n === null ? null : n.toFixed(9));
  same(
    tournament.standings.map((s) => ({
      stage: s.stage,
      team: nameOf.get(s.teamId),
      played: s.played,
      won: s.won,
      lost: s.lost,
      tied: s.tied,
      noResult: s.noResult,
      points: s.points,
      nrr: rate(s.nrr),
    })),
    tables.flatMap(({ stage, rows }) =>
      rows.map((x) => ({
        stage,
        team: x.name,
        played: x.played,
        won: x.won,
        lost: x.lost,
        tied: x.tied,
        noResult: x.noResult,
        points: x.points,
        nrr: rate(x.nrr),
      })),
    ),
    "tables",
  );
  // The front page has room for the newest matches only.
  const news = feed.recent.filter((m) => m.eventId === id);
  for (const m of news) {
    const d = done.find((x) => x.id === m.id)!;
    same(
      [m.result, ...m.sides.map((s) => [s.runs, s.wickets, s.overs])],
      [
        d.sheet.result,
        ...[0, 1].map((side) => {
          const t = d.sheet.turns.slice(0, 2).find((x) => x.side === side);
          return t
            ? [t.runs, t.wickets, `${Math.floor(t.legal / 6)}.${t.legal % 6}`]
            : [null, 0, ""];
        }),
      ],
      "the feed about " + d.terms.names.join(" v "),
    );
  }
  same(
    tournament.standings.every((s) => s.played === 3),
    true,
    "everybody played three group matches",
  );
  same(
    decidedFinal(tournament)?.winner,
    champion,
    "champion " + nameOf.get(champion),
  );

  // Every match, its award and what each player did.
  const totals = new Map<string, Figures[]>();
  let uncredited = 0;
  const bestPlayers = new Map<string, string | null>();
  done.sort(
    (x, y) =>
      tournament.fixtures.findIndex((f) => f.quickId === x.id) -
      tournament.fixtures.findIndex((f) => f.quickId === y.id),
  );
  const pages: unknown[] = [];
  for (const d of done) {
    const where = `${d.plan.stage}, ${d.terms.names.join(" v ")}`;
    const [card, given, linked]: [
      Match,
      MatchAward,
      { playerId: string | null; side: 0 | 1; slot: number }[],
    ] = await Promise.all([
      spectator.read("/quick/" + d.id),
      spectator.read(`/quick/${d.id}/award`),
      spectator.read(`/quick/${d.id}/players`),
    ]);
    pages.push(card, given, linked);
    const lines = figures(d.terms, d.sheet);
    uncredited += d.sheet.turns
      .slice(0, 2)
      .reduce((n, t) => n + t.uncredited, 0);
    same(
      matchLines(card.setup as Setup, card.changes).lines,
      lines,
      where + ": player figures",
    );
    same(
      card.setup.teams.map((t) => t.players),
      d.lineups.map((side) => side.map((p) => nameOf.get(p))),
      where + ": lineups",
    );
    const all = lines.flatMap((side, s) =>
      side.map((f, slot) => {
        const entry = d.lineups[s][slot];
        totals.set(entry, [...(totals.get(entry) ?? []), f]);
        return {
          name: nameOf.get(entry)!,
          f,
          side: s,
          slot,
          won: d.sheet.winner === s,
        };
      }),
    );
    const best = d.sheet.abandoned ? undefined : bestOf(all, "player");
    same(
      given.recommended,
      best ? { side: best.side, slot: best.slot, points: best.points } : null,
      where + ": recommended player",
    );
    if (!d.sheet.abandoned) bestPlayers.set(d.id, best?.name ?? null);
    // Only the player with a public profile is linked for everybody.
    const spots = d.lineups.flatMap((side, s) =>
      side.flatMap((p, slot) =>
        p === publicPlayer ? [{ side: s, slot, playerId: open.id }] : [],
      ),
    );
    same(
      linked.map(({ side, slot, playerId }) => ({ side, slot, playerId })),
      spots,
      where + ": linked players",
    );
  }

  // The whole tournament.
  const everyone = [...totals].map(([entry, lines]) => ({
    entry,
    name: nameOf.get(entry)!,
    f: sum(lines),
  }));
  same(
    Object.fromEntries(stats.players.map((p) => [p.name, p.line])),
    Object.fromEntries(everyone.map((p) => [p.name, p.f])),
    "tournament figures",
  );
  same(
    Object.fromEntries(stats.players.map((p) => [p.name, p.teamId])),
    Object.fromEntries(
      everyone.map((p) => [p.name, purses.owner.get(p.entry)!.team]),
    ),
    "teams of the players",
  );
  same(stats.uncredited, uncredited, "dismissals without a fielder");
  same(stats.finished, true, "the event is over");
  for (const board of ["batting", "bowling", "fielding"] as const)
    same(
      leaders(stats.players, board).map((p) => p.name),
      leaderboard(everyone, board),
      board + " leaders",
    );
  same(
    stats.awards.map((x) => [x.kind, x.recommended]),
    ["player", "batting", "bowling", "fielding", "allRound"].map((kind) => {
      const best = bestOf(everyone, kind);
      return [
        kind,
        best ? { key: "entry:" + best.entry, points: best.points } : null,
      ];
    }),
    "award recommendations",
  );
  same(
    Object.fromEntries(stats.matches.map((m) => [m.quickId, m.player])),
    Object.fromEntries(bestPlayers),
    "players of the matches",
  );
  const career: Career = await spectator.read(`/players/${open.id}/career`);
  same(career.line, sum(totals.get(publicPlayer) ?? []), "a linked career");
  await spectator.read(`/players/${hidden.id}/career`, 404);
  await spectator.read(`/players/${hidden.id}`, 404);

  // The auction as spectators see it at the end.
  const count = (status: string, from: { status: string }[]) =>
    from.filter((p) => p.status === status).length;
  const mine = players.map((p) => ({ status: purses.status(p) }));
  for (const status of ["sold", "unsold", "retained", "available", "live"])
    same(
      count(status, finalRoom.players),
      count(status, mine),
      status + " players",
    );
  same(
    Object.fromEntries(finalRoom.teams.map((t) => [t.id, t.remaining])),
    Object.fromEntries(purses.balance),
    "final purses",
  );

  // Nothing private anywhere. The public player's own account ID is public.
  const profile = await spectator.read("/players/" + open.id);
  const forbidden = secrets.filter((s) => s !== open.id);
  const search = (value: unknown, path: string): void => {
    if (typeof value === "string") {
      same(/@|example\.invalid/.test(value), false, `an email at ${path}`);
      const leak = forbidden.find((s) => value.includes(s));
      same(leak, undefined, `a private value at ${path}`);
    } else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value)) {
        const here = path + "." + key;
        same(
          /email|guest|account|user|creator|actor|digest|token|dob|birth|subject|expires|requestKey|reason/i.test(
            key,
          ),
          false,
          `a private field at ${here}`,
        );
        // Lists that only organizers get, and what only they may do.
        if (
          ["entries", "auctionSquads", "categories", "mine"].includes(key) ||
          ["waiting", "access", "following"].includes(key)
        )
          same(inner, [], `an organizer's list at ${here}`);
        else if (
          ["manager", "conductor", "owner", "canScore", "me"].includes(key) ||
          ["canDelete", "canCreate", "own"].includes(key)
        )
          same(inner, false, `a right of a spectator at ${here}`);
        else if (key === "lineups" || key === "ownerTeamId")
          same(inner, null, `an organizer's detail at ${here}`);
        else search(inner, here);
      }
  };
  search(tournament, "tournament");
  search(stats, "stats");
  search(finalRoom, "auction");
  search(pages, "matches");
  search(career, "career");
  search(profile, "profile");
  // These also list events of other tests in the same database.
  for (const [name, page] of Object.entries({ list, feed, found })) {
    const text = JSON.stringify(page);
    same(
      forbidden.find((s) => text.includes(s)),
      undefined,
      "a private value in " + name,
    );
    same(text.includes("@"), false, "an email in " + name);
  }
}, 180_000);
