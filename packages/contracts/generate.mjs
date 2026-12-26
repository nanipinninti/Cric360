// The same portable wire definitions drive browser types and the Android handoff.
import { stringify } from "yaml";
import { writeFile, readFile } from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";
const str = { type: "string" },
  bool = { type: "boolean" },
  id = { ...str, format: "uuid" };
const ref = (name) => ({ $ref: "#/components/schemas/" + name });
const list = (items) => ({ type: "array", items });
const nullable = (s) => ({ anyOf: [s, { type: "null" }] });
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const choice = (...values) => ({ ...str, enum: values });
const user = { id, name: str, email: str, admin: bool, active: bool };
const photo = { name: str, photoPublic: bool, photoUrl: nullable(str) };
const player = {
  ...photo,
  nickname: str,
  location: str,
  batting: str,
  bowling: str,
  playingRole: str,
  jersey: str,
  visible: bool,
};

const role = {
  eventId: id,
  role: choice("organizer", "owner", "captain", "auctioneer", "scorer"),
};
const bounded = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const nonnegative = { type: "integer", minimum: 0 };
const displayName = { ...str, minLength: 1, maxLength: 50 };
const exact = (properties, optional = {}) => ({
  ...obj(properties),
  properties: { ...properties, ...optional },
  additionalProperties: false,
});
const live = choice("redis", "local", "none", "down");
const schemas = {
  QuickTeam: exact(
    {
      name: displayName,
      players: {
        ...list(displayName),
        minItems: 2,
        maxItems: 15,
        uniqueItems: true,
      },
    },
    { captain: bounded(0, 14) },
  ),
  QuickSetup: exact(
    {
      teams: {
        type: "array",
        prefixItems: [ref("QuickTeam"), ref("QuickTeam")],
        minItems: 2,
        maxItems: 2,
      },
      overs: bounded(1, 50),
      wide: bounded(1, 5),
      noBall: bounded(1, 5),
      lastMan: bool,
      freeHit: bool,
      maxOvers: bounded(0, 50),
    },
    {
      powerplay: bounded(0, 50),
      powerplayStart: bounded(1, 50),
      oneTip: bool,
      retireAt: bounded(0, 999),
      superOver: bool,
      toss: ref("QuickToss"),
      noResult: { type: "string", maxLength: 80 },
    },
  ),
  QuickToss: exact({ winner: bounded(0, 1), chose: choice("bat", "bowl") }),
  QuickBall: exact(
    {
      runs: bounded(0, 6),
      extra: choice("none", "wide", "noBall", "bye", "legBye"),
      wicket: choice(
        "none",
        "bowled",
        "caught",
        "runOut",
        "stumped",
        "lbw",
        "oneTip",
      ),
      bowler: bounded(0, 14),
    },
    {
      kind: choice("completed", "overthrow"),
      batters: { ...list(bounded(0, 14)), minItems: 1, maxItems: 2 },
      out: choice("partner"),
      crossed: { type: "boolean", const: true },
      removed: { type: "boolean", const: true },
      whole: { type: "boolean", const: true },
      fielder: bounded(0, 14),
      shot: choice(
        "fineLeg",
        "squareLeg",
        "midwicket",
        "longOn",
        "longOff",
        "cover",
        "point",
        "third",
      ),
    },
  ),
  QuickChange: exact({ id, index: nonnegative, ball: ref("QuickBall") }),
  QuickMatch: obj({
    id,
    setup: ref("QuickSetup"),
    changes: list(ref("QuickChange")),
    canScore: bool,
    owner: bool,
  }),
  User: obj(user),
  Session: obj({
    user: nullable(ref("User")),
    googleClientId: nullable(str),
    demo: bool,
    csrf: str,
  }),
  Role: obj(role),
  Tournament: obj({ id, name: str }),
  Photo: obj(photo),
  Profile: obj({ ...player, dob: str }),
  PublicProfile: obj(player),
  Guest: obj({ id, ...photo }),
  Application: obj({
    id,
    userId: id,
    name: str,
    reason: str,
    status: choice("pending", "approved", "rejected"),
    note: str,
  }),
  Me: obj({
    profile: nullable(ref("Profile")),
    application: nullable(ref("Application")),
    roles: list(ref("Role")),
    events: list(ref("Tournament")),
  }),
  Admin: obj({
    users: list(obj({ ...user, roles: list(ref("Role")) })),
    applications: list(ref("Application")),
    events: list(ref("Tournament")),
    audit: list(
      obj({
        action: str,
        createdAt: str,
        actor: id,
        target: nullable(id),
        // What changed is in `before` and `after`, in names and words.
        details: { type: "object", additionalProperties: true },
      }),
    ),
    live,
    emails: obj({
      ready: bool,
      items: list(
        obj({
          id,
          kind: choice("match", "auction", "account"),
          address: str,
          failed: bool,
          attempts: nonnegative,
          reason: nullable(str),
          createdAt: str,
          again: bool,
        }),
      ),
    }),
  }),
};
const json = (schema) => ({ "application/json": { schema } });
const paths = {};
function route(method, path, result = obj({ ok: bool }), body) {
  const parameters = Array.from(path.matchAll(/\{(\w+)\}/g), (m) => ({
    in: "path",
    name: m[1],
    required: true,
    schema: id,
  }));
  if (method !== "get")
    parameters.push({
      in: "header",
      name: "X-CSRF-Token",
      required: true,
      schema: str,
    });
  if (method === "post" && path.endsWith("/guests"))
    parameters.push({
      in: "header",
      name: "Idempotency-Key",
      schema: { ...str, maxLength: 128 },
    });
  if (
    method === "post" &&
    [
      "/auctions/{id}",
      "/quick",
      "/tournaments",
      "/tournaments/{id}/entries",
      "/tournaments/{id}/fixtures",
    ].includes(path)
  )
    parameters.push({
      in: "header",
      name: "Idempotency-Key",
      required: true,
      schema: id,
    });
  const upload = { ...str, format: "binary" };
  const operation = {
    parameters,
    responses: {
      200: {
        description: "Success",
        content:
          result === "image"
            ? { "image/webp": { schema: upload } }
            : json(result),
      },
      default: {
        description: "Error",
        content: json({
          ...obj({ error: str }),
          properties: { error: str, changed: {} },
        }),
      },
    },
  };
  if (body)
    operation.requestBody = {
      required: true,
      content:
        body === "file"
          ? { "multipart/form-data": { schema: obj({ photo: upload }) } }
          : json(body),
    };
  (paths[path] ??= {})[method] = operation;
}
route("get", "/session", ref("Session"));
route(
  "post",
  "/auth/google",
  obj({ user: ref("User") }),
  obj({ credential: str }),
);
route(
  "post",
  "/auth/demo",
  obj({ user: ref("User") }),
  obj({ identity: choice("organizer", "player", "admin", "other") }),
);
route("post", "/logout");
route("get", "/me", ref("Me"));
route("put", "/profile", undefined, obj({ ...player, dob: str }));
route("get", "/players/{id}", ref("PublicProfile"));
route("post", "/applications", obj({ id }), obj({ reason: str }));
route("get", "/admin", ref("Admin"));
route("get", "/health", obj({ ok: bool, database: bool, live }));
route("post", "/admin/emails/{id}");
route(
  "post",
  "/admin/applications/{id}",
  undefined,
  obj({ status: choice("approved", "rejected"), note: str, eventId: str }),
);
route("put", "/admin/users/{id}", undefined, {
  oneOf: [obj({ active: bool }), obj({ ...role, grant: bool })],
});
const guests = "/events/{eventId}/guests";
route("get", guests, list(ref("Guest")));
route("post", guests, ref("Guest"), obj({ name: str }));
// Without photoPublic only the name changes.
route("patch", guests + "/{id}", ref("Guest"), {
  ...obj(photo),
  required: ["name"],
});
for (const path of ["/profile/photo", guests + "/{id}/photo"]) {
  for (const method of ["post", "delete"])
    route(
      method,
      path,
      obj({ photoUrl: nullable(str) }),
      method === "post" ? "file" : undefined,
    );
}
route("get", "/photos/{id}", "image");
const quick = "/quick/{id}";
const match = ref("QuickMatch");
route("get", "/quick-squads", list(ref("QuickTeam")));
route("put", "/quick-squads", ref("QuickTeam"), ref("QuickTeam"));
route("get", "/quick", list(match));
route("post", "/quick", match, ref("QuickSetup"));
route("get", quick, match);
route(
  "post",
  quick + "/changes",
  match,
  exact(
    { revision: nonnegative, change: ref("QuickChange") },
    {
      first: bounded(0, 1),
      players: { ...list(list(str)), minItems: 2, maxItems: 2 },
    },
  ),
);
route("delete", quick, obj({ id }), exact({ changes: nonnegative }));
route("post", quick + "/toss", match, ref("QuickToss"));
route(
  "post",
  quick + "/no-result",
  match,
  exact({
    changes: nonnegative,
    reason: nullable({ type: "string", maxLength: 80 }),
  }),
);
route("post", quick + "/code", obj({ code: str }));
route("delete", quick + "/code", match);
route("post", quick + "/join", match, obj({ code: str }));
const competition = "/tournaments";
const cup = competition + "/{id}";
const settings = {
  name: { ...str, minLength: 1, maxLength: 80 },
  format: choice("league", "round-robin", "groups", "knockout", "custom"),
  overs: bounded(1, 50),
};
const summary = { id, ...settings, open: bool, manager: bool, auction: bool };
const decision = choice("approved", "rejected");
const submission = {
  kind: choice("player", "team"),
  name: displayName,
  players: { ...list(displayName), maxItems: 15 },
};
const email = { ...str, format: "email", maxLength: 254 };
const account = { link: bool, email, person: id };
const schedule = {
  home: id,
  away: id,
  stage: displayName,
  startsAt: { ...str, format: "date-time" },
  knockout: bool,
};
const final = { final: bool };
schemas.TournamentSummary = obj(summary);
const playingRole = nullable(
  choice("Batter", "Bowler", "All-rounder", "Wicketkeeper-batter"),
);
schemas.TournamentEntry = obj({
  ...submission,
  email: nullable(email),
  id,
  status: choice("pending", "approved", "rejected"),
  guestId: nullable(id),
  categoryId: nullable(id),
  playingRole,
  photoUrl: nullable(str),
});
schemas.Fixture = obj({
  ...schedule,
  ...final,
  quickId: id,
  result: str,
  overs: bounded(1, 50),
  started: bool,
  changes: nonnegative,
  winner: nullable(id),
  lineups: nullable(obj({ home: list(id), away: list(id) })),
});
schemas.Standing = obj({
  teamId: id,
  stage: str,
  played: nonnegative,
  won: nonnegative,
  lost: nonnegative,
  tied: nonnegative,
  noResult: nonnegative,
  points: nonnegative,
  nrr: nullable({ type: "number" }),
});
const leaders = {
  captain: nullable(str),
  viceCaptain: nullable(str),
  keeper: nullable(str),
};
schemas.TournamentDetail = obj({
  ...summary,
  canDelete: bool,
  auctionFinished: bool,
  auctionRuns: bool,
  auctionSquads: list(obj({ id, teamId: id, name: str, retained: bool })),
  entries: list(ref("TournamentEntry")),
  categories: list(obj({ id, name: displayName })),
  mine: list(
    obj({
      id,
      kind: submission.kind,
      name: str,
      status: choice("pending", "approved"),
      added: bool,
    }),
  ),
  teams: list(
    obj({
      id,
      name: str,
      logoUrl: nullable(str),
      players: list(str),
      leaders: obj(leaders),
    }),
  ),
  players: list(
    obj({
      id,
      name: str,
      photoUrl: nullable(str),
      teamId: nullable(id),
      price: nullable(nonnegative),
    }),
  ),
  fixtures: list(ref("Fixture")),
  standings: list(ref("Standing")),
});
route(
  "get",
  competition,
  obj({ canCreate: bool, items: list(ref("TournamentSummary")) }),
);
route("post", competition, obj({ id }), exact(settings));
route("get", cup, ref("TournamentDetail"));
route("post", cup, obj({ id }), exact({}, settings));
route("delete", cup, obj({ id }), exact({ name: str }));
route("post", cup + "/entries", obj({ id }), exact(submission, account));
route(
  "post",
  cup + "/entries/{entryId}/review",
  obj({ id }),
  exact({ status: decision }),
);
route("delete", cup + "/entries/{entryId}", obj({ id }));
const category = cup + "/categories/{categoryId}";
route("post", cup + "/categories", obj({ id }), exact({ name: displayName }));
// What the sender had on the screen. A 409 answers with what is saved now.
route(
  "post",
  category + "/name",
  obj({ id }),
  exact({ name: displayName }, { seen: str }),
);
route(
  "post",
  category + "/players",
  obj({ id }),
  exact(
    {
      add: { ...list(id), maxItems: 400 },
      remove: { ...list(id), maxItems: 400 },
    },
    { seen: { type: "object", additionalProperties: nullable(id) } },
  ),
);
route(
  "post",
  cup + "/categories/order",
  obj({ id }),
  exact(
    { order: { ...list(id), minItems: 1, maxItems: 100 } },
    { seen: { ...list(id), maxItems: 100 } },
  ),
);
route("delete", category, obj({ id }));
route(
  "post",
  cup + "/entries/{entryId}/role",
  obj({ id }),
  exact({ role: playingRole }, { seen: playingRole }),
);
route("post", cup + "/entries/{entryId}/leave", obj({ id }));
route(
  "post",
  cup + "/entries/{entryId}/name",
  obj({ id }),
  exact({ name: displayName }, { seen: str }),
);
route(
  "get",
  cup + "/people",
  list(
    obj({
      id: nullable(id),
      name: str,
      detail: str,
      photoUrl: nullable(str),
      added: bool,
    }),
  ),
);
route(
  "post",
  cup + "/entries/{entryId}/players",
  obj({ id }),
  exact({ players: submission.players }, { seen: list(str) }),
);
route(
  "post",
  cup + "/entries/{entryId}/leaders",
  obj({ id }),
  exact(leaders, { seen: exact(leaders) }),
);
route("post", cup + "/open", obj({ id }), exact({ open: bool }));
const names = { ...list(displayName), minItems: 2, maxItems: 15 };
const side = { ...list(id), minItems: 2, maxItems: 15, uniqueItems: true };
const matchSeen = {
  seen: exact(
    {},
    {
      ...schedule,
      ...final,
      overs: bounded(1, 50),
      lineups: nullable(exact({ home: side, away: side })),
    },
  ),
};
route("post", cup + "/fixtures", obj({ id }), {
  oneOf: [
    exact(schedule, { ...final, overs: bounded(1, 50) }),
    exact(
      {
        ...schedule,
        lineups: exact({ home: side, away: side }),
        reviewedNames: exact({ home: names, away: names }),
      },
      { ...final, overs: bounded(1, 50) },
    ),
  ],
});
route(
  "post",
  cup + "/fixtures/{matchId}",
  obj({ id }),
  exact(
    {},
    {
      ...schedule,
      ...final,
      overs: bounded(1, 50),
      lineups: exact({ home: side, away: side }),
      reviewedNames: exact({ home: names, away: names }),
      ...matchSeen,
    },
  ),
);
route(
  "delete",
  cup + "/fixtures/{matchId}",
  obj({ id }),
  exact({ changes: nonnegative }),
);
route("post", cup + "/fixtures/{matchId}/lineups", obj({ id }), {
  oneOf: [
    exact({}),
    exact(
      {
        lineups: exact({ home: side, away: side }),
        reviewedNames: exact({ home: names, away: names }),
      },
      matchSeen,
    ),
  ],
});
const auctionPath = "/auctions/{id}";
const points = bounded(1, 100000000);
const auctionSettings = {
  mode: choice("physical", "online", "hybrid"),
  budget: points,
  base: points,
  bands: {
    ...list(exact({ from: bounded(0, 100000000), step: points })),
    minItems: 1,
    maxItems: 20,
  },
  retention: bool,
};
const versioned = { version: nonnegative };
const lot = { ...versioned, playerId: id };
const assignment = { ...lot, teamId: id, amount: points };
schemas.AuctionRoom = obj({
  id,
  name: str,
  ...versioned,
  settings: nullable(obj(auctionSettings)),
  finished: bool,
  manager: bool,
  conductor: bool,
  ownerTeamId: nullable(id),
  teams: list(obj({ id, name: str, remaining: nonnegative })),
  players: list(
    obj({
      id,
      name: str,
      photoUrl: nullable(str),
      playingRole: nullable(str),
      category: str,
      status: choice("available", "live", "sold", "unsold", "retained"),
      teamId: nullable(id),
      price: nullable(nonnegative),
    }),
  ),
  sets: list(obj({ name: str, base: nullable(points) })),
  live: nullable(
    obj({
      playerId: id,
      teamId: nullable(id),
      amount: nonnegative,
      next: nonnegative,
    }),
  ),
  history: list(
    obj({
      ...versioned,
      action: choice(
        "present",
        "bid",
        "sold",
        "unsold",
        "retain",
        "finish",
        "undo",
        "correct",
        "assign",
        "release",
      ),
      playerId: nullable(id),
      teamId: nullable(id),
      amount: nullable(nonnegative),
    }),
  ),
  waiting: list(
    obj({
      id,
      name: str,
      photoUrl: nullable(str),
      playingRole: nullable(str),
    }),
  ),
  access: list(
    obj({
      id,
      teamId: nullable(id),
      name: nullable(str),
      expiresAt: nullable(str),
    }),
  ),
});
schemas.AuctionCommand = {
  oneOf: [
    exact({
      action: choice("setup"),
      ...auctionSettings,
      categories: list(exact({ playerId: id, category: displayName })),
    }),
    exact(
      {
        action: choice("invite", "revoke"),
        expectedVersion: nonnegative,
        teamId: nullable(id),
      },
      { seen: nullable(id) },
    ),
    exact({ action: choice("claim"), code: str }),
    exact({ action: choice("present", "close"), ...lot }),
    exact({ action: choice("bid"), ...assignment, floor: bool }),
    exact({ action: choice("retain"), ...assignment }),
    exact({ action: choice("finish"), ...versioned }),
    exact({ action: choice("undo"), ...lot }),
    exact({ action: choice("correct"), ...assignment }),
    exact(
      {
        action: choice("add"),
        players: { ...list(id), minItems: 1, maxItems: 400 },
      },
      { category: displayName },
    ),
    exact({ action: choice("add_set"), name: displayName }),
    exact(
      { action: choice("edit_set"), set: displayName },
      {
        name: displayName,
        base: nullable(points),
        seen: exact({ base: nullable(points) }),
      },
    ),
    exact(
      { action: choice("delete_set"), set: displayName },
      { seen: nonnegative },
    ),
    exact(
      {
        action: choice("order_sets"),
        order: { ...list(displayName), minItems: 1, maxItems: 500 },
      },
      { seen: { ...list(displayName), maxItems: 500 } },
    ),
    exact(
      {
        action: choice("fill_set"),
        set: displayName,
        add: { ...list(id), maxItems: 400 },
        remove: { ...list(id), maxItems: 400 },
      },
      { seen: { type: "object", additionalProperties: nullable(displayName) } },
    ),
    exact({
      action: choice("assign"),
      ...lot,
      teamId: nullable(id),
      amount: bounded(0, 100000000),
    }),
  ],
};
schemas.AuctionReceipt = exact(versioned, { code: str });
route("get", auctionPath, ref("AuctionRoom"));
route("delete", auctionPath, obj({ id }), exact(versioned));
route("post", auctionPath, ref("AuctionReceipt"), ref("AuctionCommand"));
const sideIndex = { type: "integer", enum: [0, 1] };
const place = { side: sideIndex, slot: bounded(0, 14) };
const awardKind = choice(
  "player",
  "batting",
  "bowling",
  "fielding",
  "allRound",
);
schemas.StatLine = obj({
  ...Object.fromEntries(
    "matches innings notOuts runs balls fours sixes fifties hundreds highest spells legal conceded wickets threes fives catches runOuts stumpings"
      .split(" ")
      .map((key) => [key, nonnegative]),
  ),
  highestNotOut: bool,
  best: nullable(obj({ wickets: nonnegative, runs: nonnegative })),
});
schemas.MatchAward = obj({
  rules: nonnegative,
  version: nonnegative,
  finished: bool,
  manager: bool,
  recommended: nullable(obj({ ...place, points: nonnegative })),
  chosen: nullable(obj(place)),
});
schemas.MatchPlayer = obj({ ...place, playerId: nullable(id), me: bool });
schemas.Career = obj({
  own: bool,
  line: ref("StatLine"),
  matches: list(
    obj({
      id,
      event: nullable(id),
      tournament: nullable(str),
      season: nonnegative,
      overs: bounded(1, 50),
      played: str,
      team: str,
      opponent: str,
      result: str,
      line: ref("StatLine"),
    }),
  ),
  events: list(obj({ id, name: str })),
  quick: bool,
  seasons: list(nonnegative),
  overs: list(nonnegative),
});
schemas.TournamentStats = obj({
  id,
  name: str,
  manager: bool,
  finished: bool,
  rules: nonnegative,
  uncredited: nonnegative,
  players: list(
    obj({
      key: str,
      name: str,
      teamId: nullable(id),
      team: str,
      line: ref("StatLine"),
    }),
  ),
  awards: list(
    obj({
      kind: awardKind,
      version: nonnegative,
      chosen: nullable(str),
      recommended: nullable(obj({ key: str, points: nonnegative })),
    }),
  ),
  matches: list(
    obj({
      quickId: id,
      stage: str,
      startsAt: str,
      teams: { ...list(str), minItems: 2, maxItems: 2 },
      player: nullable(str),
      chosen: bool,
    }),
  ),
});
route("get", quick + "/award", ref("MatchAward"));
route(
  "post",
  quick + "/award",
  ref("MatchAward"),
  exact({ version: nonnegative, player: nullable(exact(place)) }),
);
route("get", quick + "/players", list(ref("MatchPlayer")));
route(
  "post",
  quick + "/players",
  list(ref("MatchPlayer")),
  exact({ ...place, code: nullable(str) }, { name: str }),
);
route("delete", "/me/matches/{id}");
route("post", "/me/code", obj({ code: str }), exact({ replace: bool }));
route("get", "/players/{id}/career", ref("Career"));
for (const [name, schema] of [
  ["event", { anyOf: [id, choice("quick")] }],
  ["season", bounded(2000, 2100)],
  ["overs", bounded(1, 50)],
])
  paths["/players/{id}/career"].get.parameters.push({
    in: "query",
    name,
    schema,
  });
paths[cup + "/people"].get.parameters.push({
  in: "query",
  name: "q",
  schema: { ...str, maxLength: 80 },
});
route("get", cup + "/stats", ref("TournamentStats"));
route(
  "post",
  cup + "/awards",
  ref("TournamentStats"),
  exact({ kind: awardKind, version: nonnegative, player: nullable(str) }),
);
const spec = {
  openapi: "3.1.0",
  info: { title: "Cric360 local API", version: "1.0.0" },
  servers: [{ url: "/v1" }],
  paths,
  components: { schemas },
};
for (const [file, content] of [
  ["openapi.yaml", stringify(spec, { aliasDuplicateObjects: false })],
  ["src/index.ts", astToString(await openapiTS(spec))],
]) {
  const url = new URL(file, import.meta.url);
  if (process.argv.includes("--check")) {
    if ((await readFile(url, "utf8")) !== content)
      throw Error("Regenerate " + file);
  } else await writeFile(url, content);
}
