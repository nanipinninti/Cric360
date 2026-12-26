import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import request from "supertest";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { createApp } from "../../apps/api/src/app.js";
import { startMail } from "../../apps/api/src/mail.js";
import {
  isValidBid,
  type Settings,
} from "../../packages/contracts/src/auction.js";
import { rank, type Line } from "../../packages/contracts/src/stats.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test" ||
  process.env.CRIC_DEMO !== "1"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = createApp(pool);
afterAll(() => pool.end());
const mail = ["CRIC_SMTP_URL", "CRIC_MAIL_FROM", "CRIC_PUBLIC_URL"];
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  mail.forEach((k) => delete process.env[k]);
});

type Method = "get" | "post" | "put" | "patch" | "delete";
// Every account is new, so other test files cannot sign it out.
async function visitor(kind: "guest" | "member" | "organizer" | "admin") {
  const client = request.agent(app);
  const id = randomUUID();
  if (kind !== "guest") {
    const sid = randomUUID();
    await pool.query(
      "INSERT INTO users(id,subject,name,email,admin,organizer) VALUES($1,$2,$3,$4,$5,$6)",
      [
        id,
        "test:" + id,
        "Test " + kind,
        id + "@example.invalid",
        kind === "admin",
        kind === "organizer",
      ],
    );
    await pool.query(
      "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [createHash("sha256").update(sid).digest("hex"), id],
    );
    client.jar.setCookie("cric_session=" + sid + "; Path=/v1", "127.0.0.1");
  }
  const { csrf } = (await client.get("/v1/session").expect(200)).body;
  const call = (method: Method, url: string, data?: unknown, token = csrf) => {
    const sent = client[method]("/v1" + url).set(
      "Idempotency-Key",
      randomUUID(),
    );
    if (method === "get") return sent;
    return (token ? sent.set("X-CSRF-Token", token) : sent).send(
      (data ?? {}) as object,
    );
  };
  return { id, call };
}
const setup = {
  teams: [
    { name: "Comets", players: ["Ari", "Bex"] },
    { name: "Ravens", players: ["Finn", "Gio"] },
  ],
  overs: 1,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
};
// One tournament, match and guest that belong to somebody else.
async function property() {
  const owner = await visitor("organizer");
  const made = async (url: string, data: object) =>
    (await owner.call("post", url, data).expect(200)).body.id as string;
  const event = await made("/tournaments", {
    name: "Access " + randomUUID().slice(0, 8),
    format: "league",
    overs: 1,
  });
  const entry = await made(`/tournaments/${event}/entries`, {
    kind: "team",
    name: "Comets",
    players: ["Ari", "Bex"],
    email: "team@example.invalid",
  });
  const match = await made("/quick", setup);
  const guest = await made(`/events/${event}/guests`, { name: "Dev" });
  return { owner, event, entry, match, guest };
}
type Property = Awaited<ReturnType<typeof property>>;
const profile = {
  name: "Asha",
  nickname: "",
  location: "",
  batting: "",
  bowling: "",
  playingRole: "",
  jersey: "",
  dob: "",
  visible: false,
  photoPublic: false,
};
// open: anyone. member: any account. owner: only whoever runs that record.
type Rule = "open" | "member" | "owner" | "admin";
const rules = (
  p: Property,
): Record<string, [rule: Rule, url: string, body?: object]> => {
  const { event, entry, match, guest } = p;
  const e = "/tournaments/" + event,
    q = "/quick/" + match,
    g = `/events/${event}/guests`;
  const ball = { runs: 1, extra: "none", wicket: "none", bowler: 0 };
  return {
    "get /quick-squads": ["member", "/quick-squads"],
    "put /quick-squads": ["member", "/quick-squads", setup.teams[0]],
    "get /quick": ["member", "/quick"],
    "get /quick/:id": ["open", q],
    "post /quick": ["member", "/quick", setup],
    "post /quick/:id/changes": [
      "owner",
      q + "/changes",
      { revision: 0, change: { id: randomUUID(), index: 0, ball } },
    ],
    "post /quick/:id/toss": ["owner", q + "/toss", { winner: 0, chose: "bat" }],
    "post /quick/:id/no-result": [
      "owner",
      q + "/no-result",
      { changes: 0, reason: "Rain" },
    ],
    "post /quick/:id/code": ["owner", q + "/code"],
    "delete /quick/:id/code": ["owner", q + "/code"],
    "post /quick/:id/join": ["owner", q + "/join", { code: "WRONGCODE1" }],
    "get /auctions/:id": ["open", "/auctions/" + event],
    "post /auctions/:id": [
      "owner",
      "/auctions/" + event,
      {
        action: "setup",
        mode: "hybrid",
        budget: 1000,
        base: 100,
        bands: [{ from: 0, step: 10 }],
        categories: [],
        retention: false,
      },
    ],
    "get /tournaments": ["open", "/tournaments"],
    "post /tournaments": [
      "owner",
      "/tournaments",
      { name: "Not allowed", format: "league", overs: 5 },
    ],
    "get /tournaments/:id": ["open", e],
    "post /tournaments/:id/open": ["owner", e + "/open", { open: false }],
    "post /tournaments/:id/entries": [
      "open",
      e + "/entries",
      {
        kind: "player",
        name: "Walk in",
        players: [],
        email: randomUUID() + "@example.invalid",
      },
    ],
    "post /tournaments/:id/entries/:entryId/review": [
      "owner",
      `${e}/entries/${entry}/review`,
      { status: "approved" },
    ],
    "delete /tournaments/:id/entries/:entryId": [
      "owner",
      `${e}/entries/${entry}`,
    ],
    // Only for the player themselves, and only when an organizer added them.
    "post /tournaments/:id/entries/:entryId/leave": [
      "owner",
      `${e}/entries/${entry}/leave`,
    ],
    "post /tournaments/:id/entries/:entryId/name": [
      "owner",
      `${e}/entries/${entry}/name`,
      { name: "Changed" },
    ],
    "post /tournaments/:id/categories": [
      "owner",
      e + "/categories",
      { name: "Batter" },
    ],
    "post /tournaments/:id/categories/:categoryId/name": [
      "owner",
      `${e}/categories/${randomUUID()}/name`,
      { name: "Bowler" },
    ],
    "post /tournaments/:id/categories/:categoryId/players": [
      "owner",
      `${e}/categories/${randomUUID()}/players`,
      { add: [], remove: [] },
    ],
    "post /tournaments/:id/categories/order": [
      "owner",
      e + "/categories/order",
      { order: [randomUUID()] },
    ],
    "post /tournaments/:id/entries/:entryId/role": [
      "owner",
      `${e}/entries/${entry}/role`,
      { role: "Batter" },
    ],
    "delete /tournaments/:id/categories/:categoryId": [
      "owner",
      `${e}/categories/${randomUUID()}`,
    ],
    "get /tournaments/:id/people": ["owner", e + "/people?q=as"],
    "post /tournaments/:id/entries/:entryId/players": [
      "owner",
      `${e}/entries/${entry}/players`,
      { players: ["Changed", "Names"] },
    ],
    "post /tournaments/:id/entries/:entryId/leaders": [
      "owner",
      `${e}/entries/${entry}/leaders`,
      { captain: null, viceCaptain: null, keeper: null },
    ],
    "post /tournaments/:id/fixtures": [
      "owner",
      e + "/fixtures",
      {
        home: entry,
        away: randomUUID(),
        stage: "League",
        knockout: false,
        startsAt: "2035-01-02T09:00:00.000Z",
      },
    ],
    // A quick match outside the tournament is not found, even for its organizer.
    "post /tournaments/:id/fixtures/:matchId/overs": [
      "owner",
      `${e}/fixtures/${match}/overs`,
      { overs: 3 },
    ],
    "post /tournaments/:id": ["owner", e, { name: "Changed" }],
    "delete /tournaments/:id": ["owner", e, { name: "Changed" }],
    "delete /auctions/:id": ["owner", "/auctions/" + event, { version: 1 }],
    "post /tournaments/:id/fixtures/:matchId": [
      "owner",
      `${e}/fixtures/${match}`,
      { stage: "Changed" },
    ],
    "delete /tournaments/:id/fixtures/:matchId": [
      "owner",
      `${e}/fixtures/${match}`,
      { changes: 0 },
    ],
    "delete /quick/:id": ["owner", q, { changes: 0 }],
    "post /tournaments/:id/fixtures/:matchId/lineups": [
      "owner",
      `${e}/fixtures/${match}/lineups`,
      {},
    ],
    "get /quick/:id/award": ["open", q + "/award"],
    "post /quick/:id/award": ["owner", q + "/award", { player: null }],
    "get /quick/:id/players": ["open", q + "/players"],
    "post /quick/:id/players": [
      "owner",
      q + "/players",
      { side: 0, slot: 0, code: null },
    ],
    "delete /me/matches/:id": ["member", "/me/matches/" + match],
    "post /me/code": ["member", "/me/code", { replace: false }],
    "get /players/:id/career": ["open", `/players/${p.owner.id}/career`],
    "get /tournaments/:id/stats": ["open", e + "/stats"],
    "post /tournaments/:id/awards": [
      "owner",
      e + "/awards",
      { kind: "player", player: null },
    ],
    "get /feed": ["open", "/feed"],
    "get /search": ["open", "/search?q=access"],
    "get /me/follows": ["member", "/me/follows"],
    "put /me/follows": [
      "member",
      "/me/follows",
      { kind: "event", id: event, follow: true },
    ],
    "get /me/notifications": ["member", "/me/notifications"],
    "post /me/notifications/read": ["member", "/me/notifications/read"],
    "get /me/updates": ["member", "/me/updates"],
    "put /me/updates": [
      "member",
      "/me/updates",
      { matches: true, auctions: true, email: false },
    ],
    "get /session": ["open", "/session"],
    "post /auth/demo": ["open", "/auth/demo", { identity: "nobody" }],
    "post /auth/google": ["open", "/auth/google", { credential: "forged" }],
    "post /logout": ["open", "/logout"],
    "get /me": ["member", "/me"],
    "put /profile": ["member", "/profile", profile],
    "get /players/:id": ["open", "/players/" + p.owner.id],
    "post /applications": [
      "member",
      "/applications",
      { note: "Local community league organizer" },
    ],
    "get /health": ["open", "/health"],
    "get /admin": ["admin", "/admin"],
    "post /admin/emails/:id": ["admin", "/admin/emails/" + randomUUID()],
    "post /admin/applications/:id": [
      "admin",
      "/admin/applications/" + randomUUID(),
      { status: "approved", note: "" },
    ],
    "put /admin/users/:id": [
      "admin",
      "/admin/users/" + p.owner.id,
      { active: false },
    ],
    "get /events/:eventId/guests": ["owner", g],
    "post /events/:eventId/guests": ["owner", g, { name: "Intruder" }],
    "patch /events/:eventId/guests/:id": [
      "owner",
      g + "/" + guest,
      { name: "Intruder", photoPublic: false },
    ],
    "post /profile/photo": ["member", "/profile/photo"],
    "delete /profile/photo": ["member", "/profile/photo"],
    "post /events/:eventId/guests/:id/photo": ["owner", `${g}/${guest}/photo`],
    "delete /events/:eventId/guests/:id/photo": [
      "owner",
      `${g}/${guest}/photo`,
    ],
    "get /photos/:id": ["open", "/photos/" + randomUUID()],
    "post /tournaments/:id/logo": ["owner", e + "/logo"],
    "delete /tournaments/:id/logo": ["owner", e + "/logo"],
    "post /tournaments/:id/teams/:teamId/logo": [
      "owner",
      `${e}/teams/${entry}/logo`,
    ],
    "delete /tournaments/:id/teams/:teamId/logo": [
      "owner",
      `${e}/teams/${entry}/logo`,
    ],
    "get /logos/:id": ["open", "/logos/" + randomUUID()],
  };
};
// Everything a refused request could have changed.
const record = async (p: Property) =>
  (
    await pool.query(
      `SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.event_id) FROM tournaments t WHERE event_id=$1) AS event,
        (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM tournament_entries x WHERE event_id=$1) AS entries,
        (SELECT count(*) FROM tournament_fixtures WHERE event_id=$1) AS fixtures,
        (SELECT count(*) FROM auctions WHERE event_id=$1) AS auctions,
        (SELECT count(*) FROM logos WHERE event_id=$1) AS logos,
        (SELECT count(*) FROM tournament_categories WHERE event_id=$1) AS categories,
        (SELECT count(*) FROM quick_changes WHERE match_id=$2) AS changes,
        (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM guests x WHERE event_id=$1) AS guests,
        (SELECT suspended FROM users WHERE id=$3) AS suspended`,
      [p.event, p.match, p.owner.id],
    )
  ).rows[0];

test("every server action has an access rule, and nobody gets past theirs", async () => {
  const p = await property();
  const table = rules(p);
  // A new route fails here until somebody decides who may use it.
  type Layer = {
    route?: { path: string; methods: Record<string, boolean> };
    handle?: { stack?: Layer[] };
  };
  const found: string[] = [];
  const walk = (stack: Layer[]) =>
    stack.forEach((layer) => {
      if (layer.route)
        for (const m of Object.keys(layer.route.methods))
          found.push(m + " " + layer.route.path);
      else if (layer.handle?.stack) walk(layer.handle.stack);
    });
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack);
  expect(found.sort()).toEqual(Object.keys(table).sort());

  const guest = await visitor("guest"),
    member = await visitor("member");
  const before = await record(p);
  for (const [name, [rule, url, body]] of Object.entries(table)) {
    const method = name.split(" ")[0] as Method;
    if (method !== "get") {
      // A forged cross-site request carries cookies but not the token.
      const forged = await member.call(method, url, body, "");
      expect(forged.status, name + " without its token").toBe(403);
    }
    if (rule === "open") continue;
    expect(
      (await guest.call(method, url, body)).status,
      name + " signed out",
    ).toBe(401);
    if (rule === "member") continue;
    expect([403, 404], name + " as an unrelated member").toContain(
      (await member.call(method, url, body)).status,
    );
  }
  expect(await record(p)).toEqual(before);
  // Public pages and registration must never start asking for an account.
  const answers: Record<string, number> = {
    "get /players/:id": 404,
    "get /players/:id/career": 404,
    "get /photos/:id": 404,
    "get /logos/:id": 404,
    "post /auth/demo": 400,
    "post /auth/google": 503,
  };
  for (const [name, [rule, url, body]] of Object.entries(table)) {
    if (rule !== "open") continue;
    const passer = await visitor("guest");
    const { status } = await passer.call(
      name.split(" ")[0] as Method,
      url,
      body,
    );
    expect(status, name + " in public").toBe(answers[name] ?? 200);
  }
  // The rules refuse strangers, not the person in charge.
  await p.owner.call("get", `/events/${p.event}/guests`).expect(200);
  await p.owner
    .call("post", `/tournaments/${p.event}/open`, { open: false })
    .expect(200);
});

test("broken requests are refused politely and never crash the server", async () => {
  const p = await property();
  // The administrator passes most access checks, so requests get further in.
  const admin = await visitor("admin");
  const junk: unknown[] = [
    {},
    [],
    { id: null, name: 5, code: {}, players: "x", action: "close" },
    { name: "x".repeat(5000), note: "\u0000", players: Array(500).fill("") },
    { status: "approved", revision: -1, change: { index: 1e9, ball: null } },
    { side: 9, slot: -1, code: "' OR 1=1 --", kind: "event", follow: "yes" },
  ];
  const before = await record(p);
  for (const [name, [, url, body]] of Object.entries(rules(p))) {
    const method = name.split(" ")[0] as Method;
    if (name === "post /logout") continue;
    if (method !== "get")
      for (const data of junk)
        expect(
          (await admin.call(method, url, data)).status,
          name + " " + JSON.stringify(data).slice(0, 60),
        ).not.toBe(500);
    // A damaged link is not found or not valid.
    if (/[a-f0-9]{8}-/.test(url))
      for (const id of ["nope", "%00", "1'%20OR%201", randomUUID()]) {
        const wrong = url.replace(/[a-f0-9]{8}-[a-f0-9-]{27}/g, id);
        const { status } = await admin.call(method, wrong, body);
        expect(status, method + " " + wrong).not.toBe(500);
        if (id === "nope" && !/photo|logo/.test(name))
          expect(status, method + " " + wrong).toBeGreaterThanOrEqual(400);
      }
  }
  for (const [type, text, status] of [
    ["application/json", '{"name":', 400],
    ["application/json", JSON.stringify({ name: "x".repeat(40000) }), 400],
  ] as const) {
    const client = request.agent(app);
    const { csrf } = (await client.get("/v1/session")).body;
    await client
      .post("/v1/auth/demo")
      .set("X-CSRF-Token", csrf)
      .set("Content-Type", type)
      .send(text)
      .expect(status);
  }
  await admin.call("get", "/nothing/here").expect(404, { error: "Not found" });
  expect((await record(p)).changes).toBe(before.changes);
  expect((await record(p)).guests).toEqual(before.guests);
  // Several hundred requests, so allow for a busy machine.
}, 30_000);

test("a match place can be cleared by its owner and stays clear", async () => {
  const p = await property();
  const player = await visitor("member");
  await player.call("put", "/profile", profile).expect(200);
  const { code } = (
    await player.call("post", "/me/code", { replace: false }).expect(200)
  ).body;
  const url = `/quick/${p.match}/players`;
  const link = (value: string | null) =>
    p.owner.call("post", url, { side: 0, slot: 1, code: value });
  expect((await link(code).expect(200)).body).toHaveLength(1);
  expect((await link(null).expect(200)).body).toEqual([]);
  // Clearing an empty place is harmless and leaves no second record.
  expect((await link(null).expect(200)).body).toEqual([]);
  const { rows } = await pool.query(
    "SELECT action FROM audit WHERE actor_id=$1 AND action='Match player unlinked'",
    [p.owner.id],
  );
  expect(rows).toHaveLength(1);
});

test("a repeated auction invitation claim answers once and stops after removal", async () => {
  const p = await property();
  const second = (
    await p.owner
      .call("post", `/tournaments/${p.event}/entries`, {
        kind: "team",
        name: "Ravens",
        players: ["Finn", "Gio"],
        email: "ravens@example.invalid",
      })
      .expect(200)
  ).body.id;
  const lot = (
    await p.owner
      .call("post", `/tournaments/${p.event}/entries`, {
        kind: "player",
        name: "Ravi",
        players: [],
        email: "ravi@example.invalid",
      })
      .expect(200)
  ).body.id;
  for (const id of [p.entry, second, lot])
    await p.owner
      .call("post", `/tournaments/${p.event}/entries/${id}/review`, {
        status: "approved",
      })
      .expect(200);
  const url = "/auctions/" + p.event;
  const [, , body] = rules(p)["post /auctions/:id"];
  await p.owner.call("post", url, body).expect(200);
  const invite = await p.owner
    .call("post", url, {
      action: "invite",
      teamId: p.entry,
      expectedVersion: 1,
    })
    .expect(200);
  const bidder = await visitor("member");
  const key = randomUUID();
  const claim = () =>
    bidder
      .call("post", url, { action: "claim", code: invite.body.code })
      .set("Idempotency-Key", key);
  const firstAnswer = (await claim().expect(200)).body;
  // The first answer was lost on the way. Asking again must not claim twice.
  expect((await claim().expect(200)).body).toEqual(firstAnswer);
  const { access } = (await p.owner.call("get", url).expect(200)).body;
  expect(access).toHaveLength(1);
  await pool.query("UPDATE auction_grants SET revoked=true WHERE event_id=$1", [
    p.event,
  ]);
  const refused = await claim().expect(403);
  expect(refused.body.error).toBe("This assignment was revoked.");
});

test("bids follow every price band and equal award points settle in a fixed order", () => {
  const settings = {
    bands: [
      { from: 0, step: 100 },
      { from: 1000, step: 250 },
      { from: 3000, step: 500 },
    ],
  } as Settings;
  const valid = (price: number, amounts: number[]) =>
    amounts.filter((a) => isValidBid(settings, price, a));
  expect(valid(800, [700, 800, 850, 900, 1000, 1100, 1250, 3500])).toEqual([
    800, 900, 1000, 1250, 3500,
  ]);
  expect(valid(1000, [900, 1100, 1250, 3000, 3250, 3500])).toEqual([
    1250, 3000, 3500,
  ]);
  expect(isValidBid({ ...settings, bands: [] }, 0, 100)).toBe(false);

  const blank = {
    innings: 1,
    balls: 0,
    runs: 0,
    fours: 0,
    sixes: 0,
    fifties: 0,
    hundreds: 0,
    wickets: 0,
    threes: 0,
    fives: 0,
    catches: 0,
    runOuts: 0,
    stumpings: 0,
  } as unknown as Line;
  const line = (part: Partial<Line>) => ({ ...blank, ...part });
  const names = (list: { key: string; name: string; line: Line }[]) =>
    rank(list, "player", 1 as never, (p) => p.key === "w").map((p) => p.key);
  const same = line({ runs: 20 });
  expect(
    names([
      { key: "d", name: "Same", line: same },
      { key: "b", name: "Bex", line: same },
      { key: "c", name: "Same", line: same },
      { key: "wicket", name: "Aaa", line: line({ wickets: 1 }) },
      { key: "none", name: "None", line: blank },
      { key: "w", name: "Zed", line: same },
    ]),
  ).toEqual(["w", "b", "c", "d", "wicket"]);
});

test("the email timer waits for settings, survives a failure and never overlaps", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  let calls = 0,
    finish = () => {};
  const slow = {
    query: () => {
      calls++;
      return new Promise((_, stop) => {
        finish = () => stop(new Error("Database restarted"));
      });
    },
  } as unknown as Pool;
  startMail(slow)();
  vi.advanceTimersByTime(60_000);
  expect(calls).toBe(0);
  process.env.CRIC_SMTP_URL = "smtp://127.0.0.1:1";
  process.env.CRIC_MAIL_FROM = "updates@cric.invalid";
  process.env.CRIC_PUBLIC_URL = "https://cric.invalid";
  const stop = startMail(slow);
  vi.advanceTimersByTime(30_000);
  expect(calls).toBe(1);
  finish();
  await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1));
  vi.advanceTimersByTime(10_000);
  expect(calls).toBe(2);
  stop();
  finish();
  await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(2));
  vi.advanceTimersByTime(60_000);
  expect(calls).toBe(2);
});
