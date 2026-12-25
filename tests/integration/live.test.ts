import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createClient } from "redis";
import { WebSocket } from "ws";
import { createApp } from "../../apps/api/src/app.js";
import {
  attachLive,
  memoryBus,
  redisBus,
  type Bus,
} from "../../apps/api/src/live.js";

if (
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/) ||
  process.env.NODE_ENV !== "test"
)
  throw new Error("Use tooling/test.sh with a disposable database");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const stops: (() => unknown)[] = [];
const servers = new Map<string, Server>();
async function serve(bus: Bus, options = {}) {
  const server: Server = createServer(
    createApp(pool, null, undefined, bus) as never,
  );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const stop = attachLive(server, bus, options);
  stops.push(() => (stop(), server.close()));
  const at = "127.0.0.1:" + (server.address() as AddressInfo).port;
  servers.set(at, server);
  return at;
}
let id: string, headers: Record<string, string>;
beforeAll(async () => {
  const sid = randomUUID(),
    csrf = randomUUID();
  const owner = (
    await pool.query(
      "INSERT INTO users(subject,email,name,organizer) VALUES($1,'o@example.invalid','Owner',true) RETURNING id",
      ["fixture:" + randomUUID()],
    )
  ).rows[0].id;
  await pool.query(
    "INSERT INTO sessions(hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
    [createHash("sha256").update(sid).digest("hex"), owner],
  );
  headers = {
    "Content-Type": "application/json",
    Cookie: `cric_session=${sid}; cric_csrf=${csrf}`,
    "X-CSRF-Token": csrf,
  };
  id = await cup();
});
// An auction needs two approved teams and a player.
async function cup() {
  const at = await serve(memoryBus());
  const send = async (path: string, data: object) => {
    const answer = await fetch(`http://${at}/v1/tournaments${path}`, {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": randomUUID() },
      body: JSON.stringify(data),
    });
    expect(answer.status).toBe(200);
    return (await answer.json()).id as string;
  };
  const made = await send("", { name: "Live Cup", format: "league", overs: 2 });
  for (const name of ["Sky", "Hill", "Asha"]) {
    const team = name !== "Asha";
    const entry = await send(`/${made}/entries`, {
      kind: team ? "team" : "player",
      name,
      email: randomUUID() + "@example.invalid",
      players: team ? ["One", "Two"] : [],
    });
    await send(`/${made}/entries/${entry}/review`, { status: "approved" });
  }
  return made;
}
afterAll(async () => {
  for (const stop of stops) await stop();
  await pool.end();
});

function listen(at: string, room = id, origin = "http://" + at) {
  const heard: string[] = [];
  const socket = new WebSocket(`ws://${at}/v1/auctions/${room}/live`, {
    origin,
  });
  socket.on("message", (data) => {
    if (String(data) !== "beat") heard.push(String(data));
  });
  const closed = new Promise<number>((done) => socket.on("close", done));
  const refused = new Promise<number>((done) => {
    socket.on("error", () => {});
    socket.on("unexpected-response", (_, res) => {
      done(res.statusCode!);
      socket.terminate();
    });
  });
  return { heard, socket, closed, refused };
}
const act = (at: string, data: object, key: string = randomUUID()) =>
  fetch(`http://${at}/v1/auctions/${id}`, {
    method: "POST",
    headers: { ...headers, "Idempotency-Key": key },
    body: JSON.stringify(data),
  }).then((r) => r.status);

async function twoServers(first: Bus, second: Bus) {
  id = await cup();
  const a = await serve(first),
    b = await serve(second);
  const near = listen(a),
    far = listen(b),
    other = listen(b, randomUUID());
  for (const one of [near, far, other])
    await expect.poll(() => one.heard).toEqual(["ready"]);
  const setup = {
    action: "setup",
    mode: "hybrid",
    budget: 100,
    base: 40,
    retention: false,
    bands: [{ from: 0, step: 5 }],
    categories: [],
  };
  const key = randomUUID();
  // Refused, then saved, then repeated after a lost answer.
  expect(await act(a, { ...setup, base: 0 })).toBe(400);
  expect(await act(a, setup, key)).toBe(200);
  await expect.poll(() => far.heard).toEqual(["ready", "changed"]);
  await expect.poll(() => near.heard).toEqual(["ready", "changed"]);
  expect(await act(a, setup, key)).toBe(200);
  expect(await act(a, setup)).toBe(409);
  // One person leaving does not silence the others in the room.
  const stays = listen(b);
  await expect.poll(() => stays.heard).toEqual(["ready"]);
  far.socket.close();
  await far.closed;
  await first.publish(id);
  await expect.poll(() => stays.heard).toEqual(["ready", "changed"]);
  await expect.poll(() => near.heard).toHaveLength(3);
  // Only saved changes were announced, and only to this room.
  expect(far.heard).toEqual(["ready", "changed"]);
  expect(other.heard).toEqual(["ready"]);
}

test("a saved auction change reaches people on every server, and nothing else does", async () => {
  const bus = memoryBus();
  await twoServers(bus, bus);
});

// tooling/test.sh has no Redis. Set this to an empty local one to include it.
const redis = process.env.CRIC_TEST_REDIS;
test.skipIf(!redis)(
  "two servers pass auction changes through Redis",
  async () => {
    await twoServers(redisBus(redis!), redisBus(redis!));
    // A cut connection hears nothing more. Everyone must be sent back.
    const bus = redisBus(redis!);
    const at = await serve(bus, { beat: 50 });
    const before = listen(at);
    await expect.poll(() => before.heard).toEqual(["ready"]);
    const admin = createClient({ url: redis! });
    await admin.connect();
    await admin.sendCommand(["CLIENT", "KILL", "TYPE", "pubsub"]);
    admin.destroy();
    expect(await before.closed).toBe(1013);
    const after = listen(at);
    await expect.poll(() => after.heard).toEqual(["ready"]);
    await bus.publish(id);
    await expect.poll(() => after.heard).toEqual(["ready", "changed"]);
    // Closing is final, even for a bid that is saved a moment later.
    bus.close();
    await expect(bus.publish(id)).rejects.toThrow("Closed");
  },
);

test("live auction connections refuse other sites, and close when changes cannot be heard", async () => {
  let broken = false;
  const bus = {
    ...memoryBus(),
    healthy: async () => {
      if (broken) throw new Error("down");
    },
  };
  const at = await serve(bus, { beat: 50, limit: 2 });
  expect(await listen(at, id, "https://elsewhere.example").refused).toBe(403);
  expect(await listen(at, id, "").refused).toBe(403);
  expect(await listen(at, "nothing").refused).toBe(404);
  const one = listen(at),
    two = listen(at);
  await expect.poll(() => two.heard).toEqual(["ready"]);
  expect(await listen(at).refused).toBe(503);
  // A browser cannot say anything here. Large messages end the connection.
  one.socket.send("x".repeat(1000));
  expect(await one.closed).toBe(1009);
  broken = true;
  expect(await two.closed).toBe(1013);
  // Someone who vanished without a goodbye does not hold the room back.
  broken = false;
  const gone = listen(at);
  await expect.poll(() => gone.heard).toEqual(["ready"]);
  gone.socket.pause();
  broken = true;
  await new Promise((done) => setTimeout(done, 150));
  broken = false;
  const back = listen(at);
  await expect.poll(() => back.heard).toEqual(["ready"]);
  await bus.publish(id);
  await expect.poll(() => back.heard).toEqual(["ready", "changed"]);
  gone.socket.terminate();
  // A refused visitor cannot keep the line open.
  const [host, port] = at.split(":");
  const raw = connect({ host, port: Number(port), allowHalfOpen: true });
  raw.write(
    `GET /v1/none HTTP/1.1\r\nHost: ${at}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`,
  );
  raw.resume();
  await new Promise((done) => raw.once("end", done));
  const lines = () =>
    new Promise<number>((done) =>
      servers.get(at)!.getConnections((_, count) => done(count)),
    );
  gone.socket.terminate();
  back.socket.terminate();
  await expect.poll(lines).toBe(0);
  raw.destroy();
  const missing = await serve(redisBus("redis://127.0.0.1:1"));
  expect(await listen(missing).closed).toBe(1013);
  // The auction itself works without the announcement.
  expect(await act(missing, { action: "setup" })).toBe(400);
  // Planned restarts tell the browser to come straight back.
  const short = await serve(memoryBus(), { lifetime: 100 });
  expect(await listen(short).closed).toBe(1012);
});
