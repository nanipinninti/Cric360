import {
  accessible,
  csrfFor,
  noOverflow,
  send,
  skipToss,
  tap,
} from "./helpers";
import type { Room } from "../../packages/contracts/src/auction";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
async function client(page: Page, identity?: string) {
  let csrf = await csrfFor(page);
  async function post(path: string, data: object) {
    const res = await page.request.post("/v1" + path, {
      data,
      headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    });
    expect(res.ok()).toBeTruthy();
    return res.json();
  }
  if (identity) {
    await post("/auth/demo", { identity });
    csrf = await csrfFor(page);
  }
  return post;
}
test("auction invitation, two owners, lost reply, one sale and revoked offline access", async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await browser.newPage({
      baseURL,
      viewport: { width: 390, height: 844 },
    }),
    first = await browser.newPage({
      baseURL,
      viewport: { width: 360, height: 780 },
      hasTouch: true,
    }),
    screen = await browser.newPage({ baseURL });
  try {
    const manage = await client(page, "other"),
      enter = await client(screen);
    await client(first, "player");
    await client(second, "organizer");
    const { id } = await manage("/tournaments", {
      name: "Auction " + randomUUID().slice(0, 8),
      format: "league",
      overs: 5,
    });
    const path = "/tournaments/" + id,
      room = "/auction/" + id;
    for (const name of ["Sky", "Hill", "Ravi"]) {
      const team = name !== "Ravi";
      const entry = await enter(path + "/entries", {
        name,
        email: randomUUID() + "@example.invalid",
        kind: team ? "team" : "player",
        players: team ? ["Sam", "Jay"] : [],
      });
      await manage(path + "/entries/" + entry.id + "/review", {
        status: "approved",
      });
    }
    await page.goto(path);
    await page.getByRole("link", { name: "Set up auction" }).click();
    await button(page, "Create auction").click();
    await page.getByText("Manage access", { exact: true }).click();
    for (const [p, label] of [
      [first, "Sky"],
      [second, "Hill"],
      [page, "Auctioneer"],
    ] as const) {
      await button(page, "Invite " + label).click();
      const code = await page
        .getByRole("dialog")
        .getByLabel("Invitation code", { exact: true })
        .inputValue();
      await page.keyboard.press("Escape");
      if (p !== page) await p.goto(room);
      await p.getByText("Enter invitation code").click();
      await p.getByLabel("Invitation code", { exact: true }).fill(code);
      await button(p, "Claim role").click();
      await expect(button(p, "Claim role")).toHaveCount(0);
      if (p !== page) await expect(page.getByText(/^Expires /)).toHaveCount(0);
    }
    await button(page, "Present player").click();
    await screen.goto("/projector/" + id);
    await expect(
      screen.getByText("Ravi", { exact: true }).first(),
    ).toBeVisible();
    await expect(button(screen, "Close lot")).toHaveCount(0);
    await button(first, "Bid 500 pts").tap();
    await button(second, "Bid 500 pts").click();
    let lost = false;
    await first.route("**/v1/auctions/*", async (route) => {
      if (route.request().method() === "POST" && !lost) {
        lost = true;
        await route.fetch();
        await route.abort();
      } else await route.continue();
    });
    await button(first, "Confirm bid").tap();
    await button(first, "Retry same request").tap();
    await expect(first.getByText(/Your team is leading/)).toBeVisible();
    await expect(second.getByRole("dialog")).toHaveCount(0);
    // The interruption is explained beside the controls and does not move them.
    await expect(
      second.getByText("Room changed. Check the latest bid."),
    ).toBeVisible();
    // The price changes at once now. Another tap at the same spot within half a
    // second counts as a repeat and is ignored, so wait as a person would.
    await second.waitForTimeout(600);
    await button(second, "Bid 600 pts").click();
    // A second tap must not reach whatever the closing dialog uncovers.
    await button(second, "Confirm bid").dblclick();
    await expect(second).toHaveURL(new RegExp(room + "$"));
    await expect(screen.locator(".lotValue")).toContainText("600");
    // Projector and manager poll independently. Review access on the same revision.
    await expect(page.locator(".lotValue")).toContainText("600");
    await first.context().setOffline(true);
    await expect(first.getByText(/Offline/).first()).toBeVisible();
    await page.getByText("Manage access", { exact: true }).click();
    await button(page, "Revoke Sky").click();
    await button(page, "Revoke access").dblclick();
    await expect(page).toHaveURL(new RegExp(room + "$"));
    await expect(button(page, "Invite Sky")).toBeVisible();
    await first.context().setOffline(false);
    await expect(first.getByText(/Watch only/)).toBeVisible();
    await expect(first.getByLabel("Bid amount")).toHaveCount(0);
    await button(page, "Close lot").click();
    await button(page, "Confirm sale").click();
    await expect(button(page, "End auction")).toBeVisible();
    await screen.reload();
    const state = await (await screen.request.get("/v1/auctions/" + id)).json();
    expect(state.history.map((h: { action: string }) => h.action)).toEqual([
      "sold",
      "bid",
      "bid",
      "present",
    ]);
    expect(
      state.teams.find((t: { name: string }) => t.name === "Hill").remaining,
    ).toBe(9400);
    expect(state.access).toEqual([]);
  } finally {
    await Promise.all([first, second, screen].map((p) => p.close()));
  }
});

test("a completed auction supplies confirmed batting order through scoring and public reload", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90000);
  const viewer = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  try {
    const manage = await client(page, "other"),
      enter = await client(viewer);
    const { id } = await manage("/tournaments", {
      name: "Cup " + randomUUID().slice(0, 8),
      format: "league",
      overs: 1,
    });
    const path = "/tournaments/" + id,
      auction = "/auctions/" + id;
    const entries: Record<string, string> = {};
    for (const name of [
      "Alpha",
      "Beta",
      "Cove",
      "Ira",
      "Leo",
      "Jay",
      "Uma",
      "Vic",
      "Zoe",
    ]) {
      const team = ["Alpha", "Beta", "Cove"].includes(name);
      const entry = await enter(path + "/entries", {
        kind: team ? "team" : "player",
        name,
        email: randomUUID() + "@example.invalid",
        players: team ? ["Ava", "Tim"] : [],
      });
      entries[name] = entry.id;
      await manage(path + "/entries/" + entry.id + "/review", {
        status: "approved",
      });
    }
    const original = await manage(path + "/fixtures", {
      home: entries.Alpha,
      away: entries.Beta,
      stage: "League",
      knockout: false,
      startsAt: "2035-01-02T09:00:00.000Z",
    });
    await manage(auction, {
      action: "setup",
      mode: "physical",
      budget: 10000,
      base: 500,
      bands: [{ from: 0, step: 100 }],
      categories: [],
      retention: true,
    });
    const { code } = await manage(auction, {
      action: "invite",
      teamId: null,
      expectedVersion: 1,
    });
    await manage(auction, { action: "claim", code });
    let version = 3;
    for (const [team, player] of [
      ["Alpha", "Ira"],
      ["Alpha", "Leo"],
      ["Beta", "Uma"],
      ["Beta", "Vic"],
    ]) {
      await manage(auction, {
        action: "retain",
        version: version++,
        playerId: entries[player],
        teamId: entries[team],
        amount: 500,
      });
    }
    await page.goto(path);
    await page.getByText("Schedule fixture", { exact: true }).click();
    await expect(
      page.getByText(/Finish the auction before scheduling/),
    ).toBeVisible();
    await manage(auction, {
      action: "present",
      playerId: entries.Jay,
      version: version++,
    });
    await page.goto("/auction/" + id);
    await page
      .getByRole("group", { name: "Floor bids" })
      .getByRole("button", { name: /^Alpha/ })
      .press("Enter");
    for (const name of [
      "Close lot",
      "Confirm sale",
      "Present player",
      "Close lot",
      "Mark unsold",
      "End auction",
      "Confirm finish",
    ]) {
      // The room ignores a fast second tap on one spot, so use the keyboard.
      await expect(button(page, name)).toBeEnabled();
      await button(page, name).press("Enter");
    }
    await expect(
      page.getByText("Auction complete", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back to tournament" }).click();
    await page.getByText("Schedule fixture", { exact: true }).click();
    await page
      .getByRole("combobox", { name: "First team" })
      .selectOption(entries.Alpha);
    const away = page.getByRole("combobox", { name: "Second team" });
    await away.selectOption(entries.Cove);
    await expect(page.getByText(/Cove has 0 auction players/)).toBeVisible();
    await expect(button(page, "Review lineups")).toBeDisabled();
    await away.selectOption(entries.Beta);
    await button(page, "Play Leo").click();
    await button(page, "Move Jay up").click();
    await button(page, "Move Vic up").click();
    await page.getByLabel("Start time").fill("2035-04-14T09:00");
    await button(page, "Review lineups").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("listitem")).toHaveText([
      "Jay",
      "Ira",
      "Vic",
      "Uma",
    ]);
    await page.keyboard.press("Escape");
    await expect(button(page, "Review lineups")).toBeFocused();
    await page.keyboard.press("Enter");
    await button(page, "Confirm fixture").click();
    await expect(
      page.getByText("Fixture scheduled", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Score match" })).toHaveCount(
      2,
    );
    await page.getByRole("link", { name: "Score match" }).last().click();
    await skipToss(page);
    for (const runs of ["4", "0", "0", "0", "0", "0", "6"])
      await tap(page, runs);
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    const match = page.url().split("/").pop();
    await page.reload();
    await expect(page.locator("main")).toContainText("Jay");
    await viewer.goto("/card/" + match);
    await viewer.reload();
    await expect(viewer.locator("main")).toContainText("Jay");
    await expect(viewer.locator("main")).not.toContainText(/Ava|Tim\b|Leo|Zoe/);
    const card = async (key: string) =>
      (await viewer.request.get("/v1/quick/" + key)).json();
    const saved = await card(match!);
    expect(saved.canScore).toBe(false);
    expect(
      saved.setup.teams.map((t: { players: string[] }) => t.players),
    ).toEqual([
      ["Jay", "Ira"],
      ["Vic", "Uma"],
    ]);
    for (const [team, first, second, runs] of [
      ["Alpha", "Jay", "Ira", "4"],
      ["Beta", "Vic", "Uma", "6"],
    ]) {
      const rows = viewer
        .getByRole("table", { name: team + " batting" })
        .locator("tbody tr");
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText(first);
      await expect(rows.first().locator("td").first()).toHaveText(runs);
      await expect(rows.last()).toContainText(second);
    }
    expect(saved.changes).toHaveLength(7);
    expect(saved.changes[0].ball.runs).toBe(4);
    expect((await card(original.id)).setup.teams[0].players).toEqual([
      "Ava",
      "Tim",
    ]);
  } finally {
    await viewer.close();
  }
});

// These synthetic snapshots isolate layout and motion. The journeys above
// exercise the same projector and room against real sessions and PostgreSQL.
function broadcast(count: number, amount: number, finished = false): Room {
  const teams = Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    name:
      i === count - 1
        ? "South Harbour Championship Cricket Association"
        : "Club " + (i + 1) + " Coastal District Challengers",
    remaining: 10000,
  }));
  const leader = teams[count - 1],
    keeper = teams[0];
  const batter = randomUUID(),
    retained = randomUUID(),
    unsold = randomUUID();
  const history: Room["history"] = [];
  function event(
    action: Room["history"][number]["action"],
    playerId: string | null,
    teamId: string | null = null,
    price: number | null = null,
  ) {
    history.unshift({
      version: history.length + 2,
      action,
      playerId,
      teamId,
      amount: price,
    });
  }
  // Retention costs more than the winning bid. It belongs in total spend
  // but must not be ranked as a purchase.
  keeper.remaining -= 3100;
  event("retain", retained, keeper.id, 3100);
  event("present", unsold);
  event("unsold", unsold);
  event("present", batter);
  if (amount) event("bid", batter, leader.id, amount);
  if (finished) {
    leader.remaining -= amount;
    if (amount) event("sold", batter, leader.id, amount);
    else event("unsold", batter);
    event("finish", null);
  }
  return {
    id: randomUUID(),
    name: "Coastal Interdistrict Premier League Championship",
    version: history[0].version,
    manager: false,
    conductor: false,
    ownerTeamId: null,
    access: [],
    teams,
    finished,
    history,
    settings: {
      mode: "hybrid",
      retention: true,
      budget: 10000,
      base: 500,
      bands: [{ from: 0, step: 100 }],
    },
    players: [
      {
        id: batter,
        name: "Arjun Narayanan Krishnamurthy",
        category: "All-rounder",
        photoUrl: null,
        status: !finished ? "live" : amount ? "sold" : "unsold",
        teamId: finished && amount ? leader.id : null,
        price: finished && amount ? amount : null,
      },
      {
        id: retained,
        name: "Meera Rao",
        category: "Bowler",
        photoUrl: null,
        status: "retained",
        teamId: keeper.id,
        price: 3100,
      },
      {
        id: unsold,
        name: "Riya Sen",
        category: "Keeper",
        photoUrl: null,
        status: "unsold",
        teamId: null,
        price: null,
      },
    ],
    live: finished
      ? null
      : {
          playerId: batter,
          amount,
          teamId: amount ? leader.id : null,
          next: amount ? amount + 100 : 500,
        },
  };
}

for (const count of [2, 4, 8, 12]) {
  test(`projector fits ${count} franchises live and at close in both themes and 16:9 sizes`, async ({
    page,
  }) => {
    let room: Room;
    await page.route("**/v1/auctions/*", (route) =>
      route.fulfill({ json: room }),
    );
    for (const finished of [false, true]) {
      room = broadcast(count, 2400, finished);
      await page.goto("/projector/" + room.id);
      const venue = page.locator(".lotVenue");
      const stage = venue.locator(finished ? ".castRecap" : ".lotSpot");
      await expect(stage).toContainText(room.players[0].name);
      await expect(stage).toContainText(room.teams[count - 1].name);
      await expect(stage).toContainText("2,400");
      if (finished) {
        await expect(stage).toContainText(/top purchases/i);
        await expect(stage.locator(".castRank strong")).toHaveText([
          room.players[0].name,
        ]);
        await expect(stage.locator(".castTotal")).toContainText("5,500");
        await expect(stage.locator(".castStats strong")).toHaveText([
          "1",
          "1",
          "1",
        ]);
        await expect(stage.locator(".castStats span")).toHaveText([
          "Sold",
          "Retained",
          "Unsold",
        ]);
      } else {
        await expect(stage.locator(".castPortrait .castArt")).toBeVisible();
        await expect(
          venue.locator(".castTeam[data-leader=true] .castName"),
        ).toHaveText(room.teams[count - 1].name);
      }
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await expect(page.locator("html")).toHaveAttribute(
          "data-theme",
          colorScheme,
        );
        for (const width of [1280, 1920]) {
          await page.setViewportSize({ width, height: (width * 9) / 16 });
          await page.evaluate(() => document.fonts.ready);
          const rail = venue.locator(".lotBalances");
          const layout = await rail.evaluate((el) => {
            const root = document.documentElement;
            const stage = document.querySelector(".lotSpot,.castRecap")!;
            const bounds = stage.getBoundingClientRect();
            return {
              outsideStage: Array.from(
                stage.querySelectorAll(
                  ".castCaption,.castLeader,.lotValue,.castNext,.castStats,.castRank,.castTotal,.castEyebrow",
                ),
              )
                .filter((part) => {
                  const rect = part.getBoundingClientRect();
                  return (
                    rect.top < bounds.top - 1 ||
                    rect.bottom > bounds.bottom + 1 ||
                    rect.left < bounds.left - 1 ||
                    rect.right > bounds.right + 1
                  );
                })
                .map((part) => part.className),
              overflowX: root.scrollWidth - innerWidth,
              overflowY: root.scrollHeight - innerHeight,
              railOverflow: Math.max(
                el.scrollWidth - el.clientWidth,
                el.scrollHeight - el.clientHeight,
              ),
              teams: Array.from(el.querySelectorAll(".castTeam"), (button) => {
                const funds = button.querySelector(".castFunds")!;
                const rect = funds.getBoundingClientRect();
                return {
                  name: button.querySelector(".castName")?.textContent,
                  amount: funds.textContent,
                  visible:
                    rect.width > 0 &&
                    rect.height > 0 &&
                    rect.left >= 0 &&
                    rect.right <= innerWidth &&
                    rect.bottom <= innerHeight &&
                    rect.top >= 0 &&
                    funds.scrollWidth <= funds.clientWidth + 1,
                };
              }),
            };
          });
          const context = `${width}px ${colorScheme} finished=${finished}`;
          expect(layout.outsideStage, context).toEqual([]);
          expect(layout.overflowX, context).toBeLessThanOrEqual(0);
          expect(layout.overflowY, context).toBeLessThanOrEqual(0);
          expect(layout.railOverflow, context).toBeLessThanOrEqual(1);
          expect(layout.teams, context).toEqual(
            room.teams.map((team) => ({
              name: team.name,
              amount: team.remaining.toLocaleString("en-US"),
              visible: true,
            })),
          );
        }
      }
    }
  });
}

test("twelve-team recap with several purchases stays above the purses", async ({
  page,
}) => {
  const room = broadcast(12, 2400, true);
  for (const team of room.teams.slice(1, 5)) {
    room.players.push({
      ...room.players[0],
      id: randomUUID(),
      teamId: team.id,
      price: 1500,
    });
    team.remaining -= 1500;
  }
  await page.route("**/v1/auctions/*", (route) =>
    route.fulfill({ json: room }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/projector/" + room.id);
  await expect(page.locator(".castRank")).toHaveCount(3);
  for (const width of [1280, 1920]) {
    await page.setViewportSize({ width, height: (width * 9) / 16 });
    await page.evaluate(() => document.fonts.ready);
    const overlap = await page.evaluate(() => {
      const box = (name: string) =>
        document.querySelector(name)!.getBoundingClientRect();
      return Math.max(
        box(".castRecap").bottom - box(".castRail").top,
        box(".castRail").bottom - innerHeight,
      );
    });
    expect(overlap).toBeLessThanOrEqual(1);
  }
});

// The last lot of a set is open. close() sells it, and Bowlers come next.
function lastOfSet(count: number) {
  const room = broadcast(count, 1900);
  const [last, , unsold] = room.players;
  last.category = unsold.category = "Wicketkeepers and batters";
  const add = (name: string, over: Partial<Room["players"][number]>) =>
    room.players.push({ ...unsold, id: randomUUID(), name, ...over });
  [2150, 1450, 900, 800].forEach((price, i) =>
    add("Venkataraghavan Subramaniam " + i, {
      status: "sold",
      teamId: room.teams[i % count].id,
      price,
    }),
  );
  for (const n of [1, 2, 3])
    add("Bowler " + n, { category: "Bowlers", status: "available" });
  return {
    room,
    close() {
      const { teamId, amount } = room.live!;
      Object.assign(last, { status: "sold", teamId, price: amount });
      room.live = null;
      room.history.unshift({
        action: "sold",
        version: ++room.version,
        playerId: last.id,
        teamId,
        amount,
      });
    },
  };
}

test("projector shows the last sale, the finished set, a break and the next lot", async ({
  page,
}) => {
  test.setTimeout(75000);
  const { room, close } = lastOfSet(4);
  await page.route("**/v1/auctions/*", (route) =>
    route.fulfill({ json: room }),
  );
  await page.routeWebSocket(/\/live$/, (socket) => socket.close());
  await page.goto("/projector/" + room.id);
  const set = page.locator(".castSet"),
    lot = page.locator(".lotSpot");
  await expect(lot).toContainText("1,900");
  close();
  await expect(lot).toHaveAttribute("data-state", "sold");
  await page.waitForTimeout(4000);
  await expect(set).toHaveCount(0);
  await expect(set).toHaveAttribute("data-screen", "set", { timeout: 9000 });
  await expect(lot).toHaveCount(0);
  // The last buyer is no longer marked among the purses.
  await expect(page.locator(".castFlag")).toHaveCount(0);
  await expect(set).toContainText("Wicketkeepers and batters complete");
  await expect(set.locator(".castTotal")).toHaveText("7,200");
  await expect(set.locator(".castStats strong")).toHaveText([
    "5",
    "1",
    "1,440",
  ]);
  await expect(set.locator(".castRank b")).toHaveText([
    "2,150",
    "1,900",
    "1,450",
    "900",
  ]);
  await accessible(page);
  // An invitation changes the room, and must not start the screens again.
  room.version++;
  await expect(set).toHaveAttribute("data-screen", "break", {
    timeout: 24000,
  });
  await expect(set).toContainText("Short break");
  await expect(set).toContainText("3 players, opening at 500 pts");
  await accessible(page);
  const next = room.players.at(-1)!;
  next.status = "live";
  room.live = { playerId: next.id, amount: 0, teamId: null, next: 500 };
  room.history.unshift({
    action: "present",
    version: ++room.version,
    playerId: next.id,
    teamId: null,
    amount: null,
  });
  await expect(lot).toContainText(next.name, { timeout: 9000 });
  await expect(set).toHaveCount(0);
});

for (const count of [2, 8, 12]) {
  test(`finished set and break fit ${count} franchises, and say when the connection is lost`, async ({
    page,
  }) => {
    test.setTimeout(75000);
    const { room, close } = lastOfSet(count);
    close();
    await page.route("**/v1/auctions/*", (route) =>
      route.fulfill({ json: room }),
    );
    await page.routeWebSocket(/\/live$/, (socket) => socket.close());
    await page.goto("/projector/" + room.id);
    const set = page.locator(".castSet");
    for (const screen of ["set", "break"]) {
      await expect(set).toHaveAttribute("data-screen", screen, {
        timeout: 24000,
      });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        for (const width of [1280, 1920]) {
          await page.setViewportSize({ width, height: (width * 9) / 16 });
          await page.evaluate(() => document.fonts.ready);
          expect(
            await set.evaluate((el) => {
              const stage = el.getBoundingClientRect();
              const root = document.documentElement;
              return {
                outside: [
                  ...el.querySelectorAll(
                    "h2,h3,p,b,.castTotal,.castRank,.castStats",
                  ),
                ]
                  .filter((part) => {
                    const box = part.getBoundingClientRect();
                    return (
                      box.top < stage.top - 1 ||
                      box.bottom > stage.bottom + 1 ||
                      box.right > stage.right + 1 ||
                      (part.scrollWidth > part.clientWidth + 1 &&
                        getComputedStyle(part).display !== "inline")
                    );
                  })
                  .map((part) => part.className || part.textContent),
                x: Math.max(0, root.scrollWidth - innerWidth),
                y: Math.max(0, root.scrollHeight - innerHeight),
              };
            }),
            `${screen} ${width}px ${colorScheme}`,
          ).toEqual({ outside: [], x: 0, y: 0 });
          if (process.env.SHOTS && width === 1280)
            await page.screenshot({
              path: `${process.env.SHOTS}/${screen}-${count}-${colorScheme}.png`,
            });
        }
      }
      await page.setViewportSize({ width: 360, height: 780 });
      await noOverflow(page);
      if (process.env.SHOTS)
        await page.screenshot({
          path: `${process.env.SHOTS}/${screen}-${count}-phone.png`,
        });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.context().setOffline(true);
    await expect(page.locator(".castLost")).toBeVisible({ timeout: 12000 });
    await expect(set.locator("> *").first()).toHaveCSS("opacity", "0.4");
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/lost-${count}.png` });
  });
}

test("a lost connection is also shown where animations are off", async ({
  page,
}) => {
  const room = broadcast(4, 600);
  await page.route("**/v1/auctions/*", (route) =>
    route.fulfill({ json: room }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/projector/" + room.id);
  await expect(page.locator(".lotValue")).toContainText("600");
  await page.context().setOffline(true);
  await expect(page.locator(".castLost")).toBeVisible({ timeout: 12000 });
  for (const part of [".lotQuote", ".castRail"])
    await expect(page.locator(part)).toHaveCSS("opacity", "0.4");
});

test("no-sale recap reports retention spend without inventing a top purchase", async ({
  page,
}) => {
  const room = broadcast(4, 0, true);
  await page.route("**/v1/auctions/*", (route) =>
    route.fulfill({ json: room }),
  );
  await page.goto("/projector/" + room.id);
  const recap = page.locator(".castRecap");
  await expect(recap).toContainText("3,100");
  await expect(
    page.locator(".castTeam").first().locator(".castFunds"),
  ).toHaveText("6,900");
  await expect(recap).toContainText(/no purchases/i);
  await expect(page.locator(".castPicks").first()).toHaveText(
    "Meera Rao (kept)",
  );
  await expect(page.locator(".castPicks").nth(1)).toHaveText(
    "No players acquired",
  );
});

test("projector animates a bid only once and revalidates consent after interruption", async ({
  page,
}) => {
  const room = broadcast(4, 0),
    player = room.players[0];
  player.photoUrl = "/v1/photos/" + randomUUID();
  await page.route("**/v1/photos/*", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="30"/></svg>',
    }),
  );
  // Without live changes the page asks by itself, which this case counts.
  await page.routeWebSocket(/\/live$/, (socket) => socket.close());
  let polls = 0;
  await page.route("**/v1/auctions/*", (route) => {
    polls++;
    return route.fulfill({ json: room });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/projector/" + room.id);
  const stage = page.locator(".lotSpot"),
    value = stage.locator(".lotValue");
  await expect(value).toContainText("500");
  const portrait = stage.locator(".castPortrait img:not(.castArt)");
  await expect(portrait).toBeVisible();
  await expect(portrait).toHaveAttribute("src", player.photoUrl);
  // Even a long name leaves the face free.
  expect(
    await stage.evaluate((el) => {
      const box = (part: string) =>
        el.querySelector(part)!.getBoundingClientRect();
      return (
        (box(".castPortrait").bottom - box(".castCaption").top) /
        box(".castPortrait").height
      );
    }),
  ).toBeLessThan(0.28);
  expect((await stage.innerText()).match(/500/g)).toHaveLength(1);
  await page.evaluate(() => {
    document.addEventListener("animationstart", (event) => {
      if (
        event.animationName === "castPrice" &&
        event.target instanceof Element &&
        event.target.matches(".lotValue") &&
        !event.target.textContent?.includes("500")
      )
        performance.mark("price-animation");
    });
  });
  const motions = () =>
    page.evaluate(() => performance.getEntriesByName("price-animation").length);
  function bid(amount: number, index: number) {
    const teamId = room.teams[index].id;
    room.live = { playerId: player.id, teamId, amount, next: amount + 100 };
    room.history.unshift({
      action: "bid",
      version: ++room.version,
      playerId: player.id,
      teamId,
      amount,
    });
  }
  bid(600, 1);
  await expect(value).toContainText("600");
  await expect.poll(motions).toBe(1);
  // An invitation changes the room version, not the bid or the price.
  room.version++;
  const confirmed = polls;
  await expect
    .poll(() => polls, { timeout: 7500 })
    .toBeGreaterThanOrEqual(confirmed + 2);
  expect(await motions()).toBe(1);
  await page.context().setOffline(true);
  const venue = page.locator(".lotVenue");
  await expect(venue).toHaveAttribute("data-stale", "true");
  await expect(venue).toContainText(/offline|paused|last confirmed/i);
  // Losing the connection must not push the purses off a projected screen.
  expect(
    await venue
      .locator(".lotBalances")
      .evaluate((el) => el.getBoundingClientRect().bottom - innerHeight),
  ).toBeLessThanOrEqual(1);
  await expect(value).toContainText("600");
  await page.emulateMedia({ reducedMotion: "reduce" });
  player.photoUrl = null;
  bid(700, 2);
  await page.context().setOffline(false);
  await expect(value).toContainText("700");
  await expect(stage).toContainText(room.teams[2].name);
  await expect(portrait).toHaveCount(0);
  await expect(stage.locator(".castArt")).toBeVisible();
  await expect(venue).not.toHaveAttribute("data-stale", "true");
  await expect(value).not.toHaveCSS("animation-name", /castPrice/);
  expect(await motions()).toBe(1);
});

test("a rival bid never rewrites a custom amount during typing", async ({
  page,
}) => {
  const room = broadcast(4, 0),
    owner = room.teams[1];
  room.ownerTeamId = owner.id;
  for (const team of room.teams) team.remaining = 10000000;
  await page.route("**/v1/auctions/*", (route) =>
    route.fulfill({ json: room }),
  );
  // This room is imitated, so no socket reports its changes.
  await page.routeWebSocket(/\/live$/, (socket) => socket.close());
  await page.goto("/auction/" + room.id);
  await button(page, "Custom bid").click();
  const field = page.getByLabel("Bid amount");
  await field.fill("");
  await field.pressSequentially("1");
  function rival(amount: number) {
    const teamId = room.teams[2].id,
      playerId = room.players[0].id;
    room.live = { playerId, teamId, amount, next: amount + 100 };
    room.history.unshift({
      action: "bid",
      version: ++room.version,
      playerId,
      teamId,
      amount,
    });
  }
  rival(500);
  await expect(page.locator(".lotValue")).toContainText("500");
  await expect(page.locator(".lotRole")).toBeVisible();
  await expect(page.getByText(/Minimum · 600 pts/)).toBeVisible();
  await expect(field).toHaveValue("1");
  await field.pressSequentially("500");
  await expect(button(page, "Bid 1,500 pts")).toBeEnabled();
  // Once the field is left, an overtaken amount returns to the next valid bid.
  await field.blur();
  rival(1600);
  await expect(field).toHaveValue("1700");
  // Focus alone holds the displayed amount. Leaving moves an overtaken one on.
  await field.focus();
  rival(1700);
  await expect(page.getByText(/Minimum · 1,800 pts/)).toBeVisible();
  await expect(field).toHaveValue("1700");
  await field.blur();
  await expect(field).toHaveValue("1800");
  await expect(button(page, "Bid 1,800 pts")).toBeEnabled();
});

test("a bid appears at once through the socket, and by asking when there is none", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  const manage = await client(page, "other");
  const { id } = await manage("/tournaments", {
    name: "Socket " + randomUUID().slice(0, 6),
    format: "league",
    overs: 2,
  });
  const path = "/tournaments/" + id;
  const ids: string[] = [];
  for (const [name, kind] of [
    ["Sky", "team"],
    ["Hill", "team"],
    ["Asha", "player"],
  ]) {
    const entry = await manage(path + "/entries", {
      name,
      kind,
      email: randomUUID() + "@example.invalid",
      players: kind === "team" ? ["One", "Two"] : [],
    });
    ids.push(entry.id);
    await manage(path + "/entries/" + entry.id + "/review", {
      status: "approved",
    });
  }
  let version = 0;
  const act = async (data: object) =>
    ({ version } = await manage("/auctions/" + id, {
      ...(version ? { version } : {}),
      ...data,
    }));
  await act({
    action: "setup",
    mode: "physical",
    budget: 10000,
    base: 500,
    bands: [{ from: 0, step: 100 }],
    categories: [],
    retention: false,
  });
  const invited = await manage("/auctions/" + id, {
    action: "invite",
    teamId: null,
    expectedVersion: version,
  });
  ({ version } = await manage("/auctions/" + id, {
    action: "claim",
    code: invited.code,
  }));
  await act({ action: "present", playerId: ids[2] });

  const bid = (teamId: string, amount: number) =>
    act({ action: "bid", playerId: ids[2], teamId, amount, floor: true });

  // One viewer has a socket. The other is on a network that blocks them.
  const watch = async (blocked: boolean) => {
    const context = await browser.newContext({ baseURL });
    const viewer = await context.newPage();
    const reads: number[] = [];
    let ready = false;
    viewer.on("request", (r) => {
      if (r.method() === "GET" && r.url().endsWith("/v1/auctions/" + id))
        reads.push(Date.now());
    });
    viewer.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        if (payload === "ready") ready = true;
      }),
    );
    if (blocked)
      await viewer.routeWebSocket(/\/live$/, (socket) => socket.close());
    await viewer.goto("/projector/" + id);
    await expect(viewer.locator(".lotVenue")).toBeVisible();
    return { context, viewer, reads, ready: () => ready };
  };
  const live = await watch(false),
    asking = await watch(true);
  await expect.poll(live.ready).toBe(true);
  // Let the first answers settle, then count what a quiet room costs.
  await page.waitForTimeout(1000);
  const quiet = [live.reads.length, asking.reads.length];
  await page.waitForTimeout(6000);
  expect(live.reads.length - quiet[0]).toBeLessThanOrEqual(1);
  expect(asking.reads.length - quiet[1]).toBeGreaterThanOrEqual(3);

  const before = live.reads.length;
  await bid(ids[0], 500);
  const saved = Date.now();
  await expect.poll(() => live.reads.length).toBeGreaterThan(before);
  expect(live.reads[before] - saved).toBeLessThan(500);
  for (const { viewer } of [live, asking])
    await expect(viewer.locator(".lotValue")).toContainText("500");

  // Coming back from offline reconnects and catches up.
  await live.context.setOffline(true);
  await expect(live.viewer.locator(".lotVenue")).toHaveAttribute(
    "data-stale",
    "true",
  );
  await bid(ids[1], 600);
  await live.context.setOffline(false);
  await expect(live.viewer.locator(".lotValue")).toContainText("600");
  await live.context.close();
  await asking.context.close();
});

test("a rival bid announced while my own bid is being confirmed is not missed", async ({
  page,
}) => {
  const room = broadcast(4, 0),
    [, mine, rival] = room.teams,
    playerId = room.players[0].id;
  room.ownerTeamId = mine.id;
  for (const team of room.teams) team.remaining = 10000000;
  const lead = (teamId: string, amount: number) => {
    room.live = { playerId, teamId, amount, next: amount + 100 };
    room.history.unshift({
      action: "bid",
      version: ++room.version,
      playerId,
      teamId,
      amount,
    });
  };
  let tell = () => {};
  await page.routeWebSocket(/\/live$/, (socket) => {
    tell = () => socket.send("changed");
    socket.send("ready");
  });
  let mode = "";
  await page.route("**/v1/auctions/*", async (route) => {
    if (route.request().method() === "POST") {
      lead(mine.id, 500);
      mode = "confirming";
      return route.fulfill({ json: { version: room.version } });
    }
    const answer = JSON.stringify(room);
    if (mode === "confirming") {
      // The answer was prepared just before the rival's bid was saved.
      mode = "";
      lead(rival.id, 600);
      tell();
      await new Promise((done) => setTimeout(done, 300));
    }
    await route.fulfill({ contentType: "application/json", body: answer });
  });
  await page.goto("/auction/" + room.id);
  await button(page, "Bid 500 pts").click();
  await page.waitForTimeout(600);
  await button(page, "Confirm bid").click();
  // Well before the ten-second check that would also have found it.
  await expect(page.locator(".lotValue")).toContainText("600", {
    timeout: 4000,
  });
  await expect(button(page, "Bid 700 pts")).toBeEnabled();
});

test("one tap records a team's bid, mistakes are put right, and the organizer completes squads at any time", async ({
  page,
}) => {
  const send = async (path: string, data: object) => {
    const response = await page.request.post("/v1" + path, {
      data,
      headers: {
        "X-CSRF-Token": await csrfFor(page),
        "Idempotency-Key": randomUUID(),
      },
    });
    expect(response.status(), path).toBe(200);
    return response.json();
  };
  await page.goto("/");
  await send("/auth/demo", { identity: "admin" });
  const { id } = await send("/tournaments", {
    name: "Tap Cup",
    format: "league",
    overs: 2,
  });
  const enter = (kind: string, name: string) =>
    send(`/tournaments/${id}/entries`, { kind, name, players: [] });
  for (const name of ["Sky", "Hill", "Lake"]) await enter("team", name);
  await enter("player", "Asha");
  await send("/auctions/" + id, {
    action: "setup",
    mode: "physical",
    budget: 10000,
    base: 500,
    bands: [{ from: 0, step: 100 }],
    categories: [],
    retention: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/auction/" + id);
  await button(page, "Present player").click();
  const team = (name: string) =>
    page
      .getByRole("group", { name: "Floor bids" })
      .getByRole("button", { name: new RegExp("^" + name) });
  const leader = page.locator(".castLeader"),
    value = page.locator(".lotValue");
  // Straight away, each at the next price.
  for (const [name, price] of [
    ["Sky", "500"],
    ["Hill", "600"],
    ["Sky", "700"],
  ]) {
    await team(name).click();
    await expect(leader).toContainText(name);
    await expect(value).toContainText(price);
  }
  // The leader cannot raise itself, however often it is tapped.
  await expect(team("Sky")).toHaveAttribute("aria-disabled", "true");
  await team("Sky").dblclick({ force: true });
  await expect(value).toContainText("700");
  // A jump, and then the next step again.
  await page.getByLabel("Bid amount").fill("1,5".replace(",", ""));
  await expect(page.getByText(/^Use 800 pts/)).toBeVisible();
  await page.getByLabel("Bid amount").fill("1500");
  await team("Lake").click();
  await expect(value).toContainText("1,500");
  await expect(page.getByLabel("Bid amount")).toHaveValue("1600");
  // Half an amount never joins the next price when another bid arrives.
  await page.getByLabel("Bid amount").pressSequentially("17");
  const before: Room = await (
    await page.request.get("/v1/auctions/" + id)
  ).json();
  await send("/auctions/" + id, {
    action: "undo",
    version: before.version,
    playerId: before.live!.playerId,
  });
  await expect(page.getByLabel("Bid amount")).toHaveValue("800");
  await page.waitForTimeout(100);
  await page.keyboard.type("1500");
  await expect(page.getByLabel("Bid amount")).toHaveValue("1500");
  await team("Lake").click();
  await expect(value).toContainText("1,500");
  await button(page, "Undo last bid").click();
  await expect(leader).toContainText("Sky");
  await expect(value).toContainText("700");
  await expect(page.getByText(/took back the last bid/)).toBeVisible();
  // Wrong team and a lower price.
  await button(page, "Correct bid").click();
  await page.getByLabel("Right team").selectOption({ label: "Lake" });
  await page.getByLabel("Right amount · pts").fill("400");
  await expect(button(page, "Save correction")).toBeDisabled();
  await page.getByLabel("Right amount · pts").fill("600");
  await button(page, "Save correction").click();
  await expect(leader).toContainText("Lake");
  await expect(value).toContainText("600");

  // Someone arrives late, while the bidding goes on.
  await page.getByText(/^Add players/).click();
  await page.getByLabel("New player name").fill("Late Lee");
  await button(page, "Create and add").click();
  await expect(page.getByText("Late Lee can now be presented.")).toBeVisible();
  await team("Hill").click();
  await expect(value).toContainText("700");
  await button(page, "Close lot").click();
  await button(page, "Confirm sale").press("Enter");
  await expect(button(page, "Present player")).toBeVisible();
  await expect(page.locator(".lotPick")).toContainText("Late Lee");

  // The sale itself was wrong, and Late Lee joins a team for nothing.
  await page.getByText("Put a player in a team", { exact: true }).click();
  const place = async (player: RegExp, to: RegExp, price: string) => {
    const option = async (label: string, text: RegExp) =>
      page
        .getByRole("combobox", { name: label, exact: true })
        .selectOption(
          await page
            .getByRole("combobox", { name: label, exact: true })
            .locator("option")
            .filter({ hasText: text })
            .getAttribute("value"),
        );
    await option("Player to place", player);
    await option("Team", to);
    if (price) await page.getByLabel("Price · pts").fill(price);
    await button(page, "Review change").press("Enter");
  };
  await place(/^Asha/, /^Sky/, "550");
  await expect(page.getByText(/Hill gets 700 pts back/)).toBeVisible();
  await button(page, "Confirm change").press("Enter");
  await expect(page.getByLabel("Player to place")).toHaveValue("");
  // Taken back, nobody is shown as sold or unsold.
  await place(/^Asha/, /^No team/, "");
  await button(page, "Confirm change").press("Enter");
  await expect(page.getByLabel("Player to place")).toHaveValue("");
  await expect(page.locator(".lotStage")).not.toContainText(
    /Lot closed|No bids received|Awaiting first bid/,
  );
  await place(/^Asha/, /^Sky/, "550");
  await button(page, "Confirm change").press("Enter");
  await expect(page.getByLabel("Player to place")).toHaveValue("");
  await place(/^Late Lee/, /^Hill/, "0");
  await button(page, "Confirm change").press("Enter");
  await expect(page.getByLabel("Player to place")).toHaveValue("");
  const room: Room = await (
    await page.request.get("/v1/auctions/" + id)
  ).json();
  expect(
    Object.fromEntries(room.teams.map((t) => [t.name, t.remaining])),
  ).toEqual({ Sky: 9450, Hill: 10000, Lake: 10000 });
  await button(page, "End auction").click();
  await button(page, "Confirm finish").press("Enter");
  await expect(
    page.getByText("Auction complete", { exact: true }),
  ).toBeVisible();
  // From here on, the players and teams page is the place.
  await page.getByRole("link", { name: "Edit squads and players" }).click();
  await expect(page.getByText(/The auction has ended/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Hill" })).toContainText(
    "Late Lee",
  );
});

test("squads are locked while the auction runs and fully editable when it has ended", async ({
  page,
}) => {
  await page.goto("/");
  const send = await client(page, "admin");
  const { id } = await send("/tournaments", {
    name: "Squad Cup",
    format: "league",
    overs: 1,
  });
  const ids: Record<string, string> = {};
  for (const [name, kind] of [
    ["Sky", "team"],
    ["Hill", "team"],
    ["Asha", "player"],
    ["Bela", "player"],
    ["Chen", "player"],
    ["Dev", "player"],
  ])
    ids[name] = (
      await send(`/tournaments/${id}/entries`, { kind, name, players: [] })
    ).id;
  let version = 0;
  const act = async (data: object) =>
    ({ version } = await send("/auctions/" + id, {
      ...(version ? { version } : {}),
      ...data,
    }));
  await act({
    action: "setup",
    mode: "physical",
    budget: 1000,
    base: 100,
    bands: [{ from: 0, step: 100 }],
    categories: [],
    retention: false,
  });
  const buy = async (player: string, team: string) => {
    const playerId = ids[player];
    await act({ action: "present", playerId });
    await act({
      action: "bid",
      playerId,
      teamId: ids[team],
      amount: 100,
      floor: true,
    });
    await act({ action: "close", playerId });
  };
  await buy("Asha", "Sky");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/people/" + id);
  // Locked, with the way to the auction room.
  await expect(page.getByText(/The auction is running/)).toBeVisible();
  await expect(page.getByText("Sky · 100 pts")).toBeVisible();
  await expect(page.getByLabel("Find or add a player")).toHaveCount(0);
  for (const name of [/^Rename/, /^Remove/, /^Change team/, /^Put in a team/])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  await page.getByRole("button", { name: /^Teams/ }).click();
  const team = (name: string) =>
    page.getByRole("region", { name, exact: true });
  await expect(team("Sky")).toContainText("Asha");
  await expect(page.getByRole("button", { name: /^Add/ })).toHaveCount(0);

  await buy("Bela", "Sky");
  await buy("Chen", "Hill");
  await buy("Dev", "Hill");
  await act({ action: "finish" });
  const lineups = {
    home: [ids.Asha, ids.Bela],
    away: [ids.Chen, ids.Dev],
  };
  await send(`/tournaments/${id}/fixtures`, {
    home: ids.Sky,
    away: ids.Hill,
    startsAt: "2035-01-01T09:00:00.000Z",
    stage: "League",
    knockout: false,
    lineups,
    reviewedNames: { home: ["Asha", "Bela"], away: ["Chen", "Dev"] },
  });
  await page.reload();
  await page.getByRole("button", { name: /^Teams/ }).click();
  await expect(team("Sky")).toContainText("2 players · 800 pts left");
  const dialog = page.getByRole("dialog");
  // Move, with a new price that the purse has to cover.
  await team("Sky").getByRole("button", { name: "Change Asha" }).click();
  await dialog
    .getByLabel("Team")
    .selectOption({ label: "Hill · 800 pts left" });
  await dialog.getByLabel("Price · pts").fill("900");
  await expect(dialog.getByText("Hill has only 800 pts.")).toBeVisible();
  await expect(button(page, "Save")).toBeDisabled();
  await dialog.getByLabel("Price · pts").fill("300");
  await button(page, "Save").click();
  await expect(team("Hill")).toContainText("3 players · 500 pts left");
  await expect(team("Sky")).toContainText("1 player · 900 pts left");
  await team("Hill").getByRole("button", { name: "Rename Hill" }).click();
  await dialog.getByLabel("Name").fill("Hills");
  await button(page, "Save name").click();
  await expect(team("Hills")).toBeVisible();
  await team("Hills").getByRole("button", { name: "Rename Hills" }).click();
  await dialog.getByLabel("Name").fill("Hill");
  await button(page, "Save name").click();
  // Take someone out.
  await team("Hill").getByRole("button", { name: "Remove Dev" }).click();
  await expect(dialog).toContainText("gets 100 pts back");
  await button(page, "Remove from team").click();
  await expect(team("Hill")).toContainText("2 players · 600 pts left");
  // Add several at once: someone without a team, and a new player.
  await team("Sky").getByRole("button", { name: /^Add/ }).click();
  await dialog.getByRole("button", { name: "Add Dev" }).click();
  await expect(dialog.getByText("Dev is in Sky.")).toBeVisible();
  await dialog.getByLabel("Find or create a player").fill("Asha");
  await expect(dialog.getByText(/Asha is in Hill/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Create/ })).toHaveCount(0);
  await dialog.getByLabel("Price · pts").fill("50");
  await dialog.getByLabel("Find or create a player").fill("Esha");
  await dialog.getByRole("button", { name: /Create and add/ }).click();
  await expect(dialog.getByText("Esha is in Sky.")).toBeVisible();
  await button(page, "Done").click();
  await expect(team("Sky")).toContainText("3 players · 850 pts left");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);

  // The list of all players says where everyone is.
  await page.getByRole("button", { name: /^Players/ }).click();
  await expect(page.getByText("Hill · 300 pts")).toBeVisible();
  await expect(button(page, "In a team · 5")).toBeVisible();
  await button(page, "No team · 0").click();
  await expect(page.getByText("Nobody here.")).toBeVisible();
  await button(page, "In a team · 5").click();
  await page.getByRole("button", { name: /^Rename.*Esha/ }).click();
  await dialog.getByLabel("Name").fill("Esha Rao");
  await button(page, "Save name").click();
  await expect(button(page, "Rename Esha Rao")).toBeVisible();

  // The scheduled match still names Asha for Sky, so it asks for a change.
  await expect(page.getByText(/1 scheduled match still has/)).toBeVisible();
  await page.getByRole("link", { name: "Change lineups" }).click();
  await expect(
    page.getByText(/A player in this lineup left the team/),
  ).toBeVisible();
  await button(page, "Change lineups").click();
  await dialog.getByRole("button", { name: "Play Esha Rao" }).click();
  await expect(button(page, "Save lineups")).toBeDisabled();
  await dialog.getByRole("button", { name: "Play Asha" }).click();
  await button(page, "Save lineups").click();
  await expect(
    page.getByText(/A player in this lineup left the team/),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Score match" }).click();
  await expect(
    page.getByRole("list", { name: "Sky players" }).getByRole("listitem"),
  ).toHaveText(["Bela", "Esha Rao"]);
  await expect(
    page.getByRole("list", { name: "Hill players" }).getByRole("listitem"),
  ).toHaveText(["Chen", "Asha"]);
});

// An event whose players are already divided into sets.
async function sets(page: Page, groups: Record<string, string[]>) {
  const { id } = await send(page, "/tournaments", {
    name: "Set Cup " + randomUUID().slice(0, 4),
    format: "league",
    overs: 2,
  });
  const ids: Record<string, string> = {};
  for (const name of ["Sky", "Hill", ...Object.values(groups).flat()])
    ids[name] = (
      await send(page, `/tournaments/${id}/entries`, {
        kind: ["Sky", "Hill"].includes(name) ? "team" : "player",
        name,
        players: [],
      })
    ).id;
  const setup = {
    action: "setup",
    mode: "physical",
    budget: 10000,
    base: 500,
    bands: [{ from: 0, step: 100 }],
    categories: Object.entries(groups).flatMap(([category, names]) =>
      names.map((n) => ({ playerId: ids[n], category })),
    ),
    retention: false,
  };
  await send(page, "/auctions/" + id, setup);
  return { id, ids, setup };
}
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  for (const [width, height] of [
    [360, 780],
    [768, 1024],
    [1366, 768],
  ])
    for (const colorScheme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${process.env.SHOTS}/${name}-${width}-${colorScheme}.png`,
        fullPage: true,
      });
    }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 360, height: 780 });
};

test("the chosen set stays through lots and reloads, and unsold players wait for a re-auction", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const long = "Set 10 Emerging wicketkeepers and all-rounders U19";
  await send(page, "/auth/demo", { identity: "admin" });
  const { id, ids } = await sets(page, {
    "Set 1": ["Asha", "Bala", "Chan"],
    "Set 2": ["Dev", "Eli"],
    [long]: ["Fay"],
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/auction/" + id);
  const context = await browser.newContext({ baseURL });
  const [owner, screen] = [await context.newPage(), await context.newPage()];
  await send(owner, "/auth/demo", { identity: "player" });
  const { code } = await send(page, "/auctions/" + id, {
    action: "invite",
    teamId: ids.Sky,
    expectedVersion: 1,
  });
  await send(owner, "/auctions/" + id, { action: "claim", code });
  await owner.goto("/auction/" + id);
  await screen.goto("/projector/" + id);

  const category = page
    .locator(".lotStage")
    .getByRole("combobox", { name: "Set", exact: true });
  const player = page
    .locator(".lotStage")
    .getByRole("combobox", { name: "Player" });
  const pick = page.locator(".lotPick");
  const now = page.locator(".lotNow");
  const row = (name: string) =>
    page
      .getByRole("group", { name: "Auction sets" })
      .getByRole("row", { name: new RegExp("^" + name + " ") });
  // Everyone sees the same set and number.
  const agree = async (text: string) => {
    for (const p of [owner, screen])
      await expect(p.locator(".castCaption span")).toHaveText(text);
  };
  const lot = async (sold: boolean, action = "Present player") => {
    await button(page, action).press("Enter");
    if (sold)
      await page
        .getByRole("group", { name: "Floor bids" })
        .getByRole("button", { name: /^Hill/ })
        .press("Enter");
    if (sold) await expect(page.locator(".castLeader")).toContainText("Hill");
    await button(page, "Close lot").press("Enter");
    await button(page, sold ? "Confirm sale" : "Mark unsold").press("Enter");
    await expect(category).toBeVisible();
  };
  await expect(category.locator("option")).toHaveText([
    "All sets",
    "Set 1",
    "Set 2",
    long,
  ]);
  await category.selectOption("Set 1");
  await expect(now).toHaveText("Set 13 waiting · 0 sold · 0 unsold");
  await lot(true);
  await expect(category).toHaveValue("Set 1");
  await expect(pick).toHaveText("Bala · Set 1");
  await button(page, "Present player").press("Enter");
  await expect(button(page, "Close lot")).toBeVisible();
  // During a lot, and after a reload in the middle of it.
  await page.reload();
  await expect(now).toHaveText("Set 11 waiting · 1 sold · 0 unsold");
  await agree("Set 1 · 1 waiting");
  await shot(page, "live");
  await shot(owner, "owner");
  await shot(screen, "projector");
  await button(page, "Close lot").press("Enter");
  await button(page, "Mark unsold").press("Enter");
  await expect(category).toHaveValue("Set 1");
  await page.reload();
  await expect(category).toHaveValue("Set 1");
  await expect(row("Set 1")).toHaveAttribute("aria-current", "true");
  await expect(row("Set 1").getByRole("cell")).toHaveText(["1", "1", "1"]);

  // Bala is unsold, so only Chan can come, by suggestion, list and draw.
  await expect(pick).toHaveText("Chan · Set 1");
  await expect(player.locator("option")).toHaveText(["Chan"]);
  await expect(button(page, "Draw random")).toBeDisabled();
  await expect(button(page, "Re-auction unsold (1)")).toBeVisible();
  await shot(page, "first-pass");
  await noOverflow(page);
  await lot(false);

  // Finished, and still the chosen one.
  await expect(category).toHaveValue("Set 1");
  await expect(pick).toHaveText("Set 1 finished. 2 players unsold.");
  await expect(button(page, "Present player")).toBeDisabled();
  await shot(page, "finished-set");
  await noOverflow(page);
  await accessible(page);
  await agree("Set 1 · 0 waiting");
  await page.reload();
  await expect(category).toHaveValue("Set 1");
  await button(page, "Go to Set 2").press("Enter");
  await expect(category).toHaveValue("Set 2");
  await expect(category).toBeFocused();
  await expect(pick).toHaveText("Dev · Set 2");

  // Back to the first set, for those nobody bought.
  await category.selectOption("Set 1");
  await button(page, "Re-auction unsold (2)").press("Enter");
  await expect(button(page, "Stop re-auction")).toBeFocused();
  await expect(
    page.getByRole("heading", { name: /^Re-auction/ }),
  ).toBeVisible();
  await expect(player.locator("option")).toHaveText([
    "Bala · Unsold",
    "Chan · Unsold",
  ]);
  await shot(page, "re-auction");
  await accessible(page);
  await button(page, "Stop re-auction").press("Enter");
  await expect(pick).toHaveText("Set 1 finished. 2 players unsold.");
  await button(page, "Re-auction unsold (2)").press("Enter");
  // Someone new is announced, and does not replace the player on the desk.
  const { id: late } = await send(page, `/tournaments/${id}/entries`, {
    kind: "player",
    name: "Abe",
    players: [],
  });
  await send(page, "/auctions/" + id, {
    action: "add",
    players: [late],
    category: "Set 1",
  });
  await expect(page.getByText(/1 player not presented yet/)).toBeVisible();
  await expect(pick).toHaveText("Bala · Set 1 · Unsold");
  await lot(false, "Re-auction player");
  await page.reload();
  // Unsold again, so the other one is next and Bala is not offered twice.
  await expect(player.locator("option")).toHaveText(["Chan · Unsold"]);
  await lot(true, "Re-auction player");
  // The round is over. The new player is up, and Bala needs another press.
  await expect(pick).toHaveText("Abe · Set 1");
  await expect(button(page, "Re-auction unsold (1)")).toBeVisible();
  await lot(true);
  await expect(pick).toHaveText("Set 1 finished. 1 player unsold.");
  await button(page, "Go to Set 2").press("Enter");
  await lot(true);
  await lot(true);
  await button(page, "Go to " + long).press("Enter");
  await shot(page, "long-name");
  await noOverflow(page);
  await accessible(page);
  await lot(true);
  await category.selectOption("");
  await expect(pick).toHaveText("All sets finished. 1 player unsold.");
  await expect(button(page, "End auction")).toBeVisible();
  await context.close();
});

test("another auction, a new setup and a device without storage start with all sets", async ({
  page,
}) => {
  await send(page, "/auth/demo", { identity: "admin" });
  const groups = { "Set 1": ["Asha", "Bala"], "Set 2": ["Chan", "Dev"] };
  const cup = await sets(page, groups);
  const other = await sets(page, groups);
  const category = page
    .locator(".lotStage")
    .getByRole("combobox", { name: "Set", exact: true });
  await page.goto("/auction/" + cup.id);
  await category.selectOption("Set 2");
  await page.reload();
  await expect(category).toHaveValue("Set 2");
  await page.goto("/auction/" + other.id);
  await expect(category).toHaveValue("");

  // Set up again while this device is not looking.
  const { csrf } = await (await page.request.get("/v1/session")).json();
  const { version } = await (
    await page.request.get("/v1/auctions/" + cup.id)
  ).json();
  const reset = await page.request.delete("/v1/auctions/" + cup.id, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    data: { version },
  });
  expect(reset.ok()).toBeTruthy();
  await send(page, "/auctions/" + cup.id, cup.setup);
  await page.goto("/auction/" + cup.id);
  await expect(category).toHaveValue("");

  await page.addInitScript(() => {
    for (const name of ["getItem", "setItem", "removeItem"] as const)
      Storage.prototype[name] = () => {
        throw new Error("No storage");
      };
  });
  await page.reload();
  await category.selectOption("Set 2");
  await button(page, "Present player").press("Enter");
  await button(page, "Close lot").press("Enter");
  await button(page, "Mark unsold").press("Enter");
  await expect(category).toHaveValue("Set 2");
  await page.reload();
  await expect(category).toHaveValue("");
});

test("an organizer arranges sets before and during the auction, and a second one is asked first", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Order Cup " + randomUUID().slice(0, 4),
    format: "league",
    overs: 2,
  });
  const ids: Record<string, string> = {};
  const guests = Array.from({ length: 20 }, (_, i) => "Guest " + (i + 1));
  for (const name of ["Sky", "Hill", ...guests])
    ids[name] = (
      await send(page, `/tournaments/${id}/entries`, {
        kind: ["Sky", "Hill"].includes(name) ? "team" : "player",
        name,
        players: [],
      })
    ).id;
  await page.setViewportSize({ width: 360, height: 780 });
  const dialog = page.getByRole("dialog");
  // The narrowest phone, and letters twice as large.
  const small = async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await noOverflow(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.evaluate(
      () => (document.documentElement.style.fontSize = "200%"),
    );
    await noOverflow(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  };
  // The playing role belongs to the player, not to a set.
  await page.goto("/people/" + id);
  await button(page, "Playing role of Guest 1").click();
  await dialog
    .getByLabel("How this player plays")
    .selectOption("Wicketkeeper-batter");
  await shot(page, "web-role");
  await button(page, "Save role").click();
  await expect(page.getByText("Player · Wicketkeeper-batter")).toBeVisible();

  await page.goto("/people/" + id + "/categories");
  for (const name of ["Set 1", "Set 2", "Marquee"]) {
    await field(page, "New set").fill(name);
    await page.keyboard.press("Enter");
    await expect(page.getByText(name + " is added.")).toBeVisible();
    // Empty again, and not marked as a mistake.
    await expect(page.locator("input:user-invalid")).toHaveCount(0);
  }
  const listed = page.locator(".cats > li > strong");
  await expect(listed).toHaveText(["Marquee", "Set 1", "Set 2"]);
  // By keyboard. The focus moves with the row, and the result is announced.
  await button(page, "Change order").press("Enter");
  await button(page, "Move Marquee down").press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("Marquee is now 2 of 3.");
  await expect(button(page, "Move Marquee down")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("Marquee is now 3 of 3.");
  await expect(button(page, "Move Marquee down")).toBeFocused();
  await shot(page, "web-order");
  await small();
  await accessible(page);
  await button(page, "Save order").click();
  await expect(dialog).toHaveCount(0);
  await expect(listed).toHaveText(["Set 1", "Set 2", "Marquee"]);

  // A few chosen ones together, then everybody else with one press.
  await button(page, "Choose players for Marquee").click();
  await dialog.getByLabel("Search name or role").fill("keeper");
  await expect(dialog.getByRole("checkbox")).toHaveCount(1);
  await button(page, "Choose all").click();
  await dialog.getByLabel("Search name or role").fill("");
  await dialog.getByRole("checkbox", { name: "Guest 2", exact: true }).check();
  await shot(page, "web-choose");
  await button(page, "Save players").click();
  await expect(dialog).toHaveCount(0);
  await button(page, "Add all 18 players without a set to Set 1").click();
  await expect(page.getByText("18 players are now in Set 1.")).toBeVisible();
  await shot(page, "web-sets");
  await small();
  await accessible(page);

  await page.goto("/auction/" + id);
  const check = page.locator(".auc-check");
  await expect(check.getByRole("listitem")).toHaveText([
    "Sets without players: Set 2.",
  ]);
  await shot(page, "web-setup");
  await field(page, "Team purse · pts").fill("900");
  await button(page, "Create auction").click();
  await expect(check.getByRole("listitem")).toHaveText([
    "Sets without players: Set 2.",
    "Teams without an owner: Hill, Sky.",
    "The purse is too small for 2 players at the lowest opening price, 500 pts: Hill, Sky.",
    "All players at their opening prices cost 10,000 pts, and all purses together hold 1,800 pts. Some players will stay unsold.",
  ]);
  const tool = page.locator(".auc-access details", {
    has: page.locator("summary", { hasText: /^Auction sets$/ }),
  });
  await tool.locator("summary").click();
  await button(page, "Name and price · Marquee").click();
  await field(page, "Name").fill("Stars");
  await field(page, "Opening price · pts").fill("300");
  await shot(page, "web-price");
  await button(page, "Save set").click();
  await expect(tool.getByText("Opens at 300 pts")).toBeVisible();
  await shot(page, "web-room");
  await small();
  await accessible(page);

  // The second organizer changes the order while the first one looks at it.
  await button(page, "Change order").click();
  await button(page, "Move Stars up").click();
  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  await send(other, "/auth/demo", { identity: "admin" });
  await send(other, "/auctions/" + id, {
    action: "order_sets",
    order: ["Set 2", "Set 1", "Stars"],
  });
  await button(page, "Save order").click();
  await expect(dialog.getByRole("alert")).toContainText(
    "The order is now Set 2, Set 1, Stars.",
  );
  await shot(page, "web-conflict");
  await button(page, "Replace with mine").click();
  await expect(dialog).toHaveCount(0);
  await expect(listed).toHaveText(["Set 1", "Stars", "Set 2"]);

  // During a lot. The order everyone at the desk sees is the new one.
  const set = page
    .locator(".lotStage")
    .getByRole("combobox", { name: "Set", exact: true });
  await expect(set.locator("option")).toHaveText([
    "All sets",
    "Set 1",
    "Stars",
    "Set 2",
  ]);
  await set.selectOption("Stars");
  await button(page, "Present player").click();
  await expect(page.locator(".castCaption")).toContainText(
    "Wicketkeeper-batter",
  );
  await expect(page.locator(".lotValue")).toContainText("300");
  await shot(page, "web-stage");
  await page.goto("/projector/" + id);
  await expect(page.locator(".castCaption small")).toHaveText(
    "Wicketkeeper-batter",
  );
  await shot(page, "web-projector");
  await page.goto("/auction/" + id);
  const { version } = await (
    await page.request.get("/v1/auctions/" + id)
  ).json();
  await tool.locator("summary").click();
  await expect(tool.getByText(/its name and price stay/)).toBeVisible();
  await expect(button(page, "Name and price · Stars")).toHaveCount(0);
  await button(page, "Choose players for Set 2").click();
  await expect(
    dialog.getByRole("checkbox", { name: /^Guest 1 .*Already presented/ }),
  ).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /^Guest 2 / }).check();
  await button(page, "Save players").click();
  await expect(dialog).toHaveCount(0);
  // The bid that was being prepared still counts.
  await send(page, "/auctions/" + id, {
    action: "bid",
    playerId: ids["Guest 1"],
    teamId: ids.Sky,
    amount: 300,
    floor: true,
    version,
  });
  await button(page, "Close lot").click();
  await button(page, "Confirm sale").click();
  await expect(page.locator(".lotPick")).toHaveText(/^Stars finished/);
  await expect(button(page, "Go to Set 2")).toBeVisible();
  await expect(check).toHaveCount(0);
  await context.close();
});

test("a server that falls silent is noticed within seconds, on the projector and by an owner", async ({
  page,
  context,
}) => {
  const room = broadcast(4, 600);
  const [, mine] = room.teams;
  mine.remaining = 4350;
  let silent = false;
  const waiting: (() => void)[] = [];
  const tells: ((text: string) => void)[] = [];
  // The connection stays open, but nothing arrives any more.
  await context.routeWebSocket(/\/live$/, (socket) => {
    tells.push((text) => socket.send(text));
    if (!silent) socket.send("ready");
  });
  await context.route("**/v1/auctions/*", async (route) => {
    if (silent) await new Promise<void>((done) => waiting.push(done));
    const asOwner = route.request().frame().page() !== page;
    await route
      .fulfill({ json: { ...room, ownerTeamId: asOwner ? mine.id : null } })
      .catch(() => {});
  });
  const beat = setInterval(() => {
    if (!silent) tells.forEach((tell) => tell("beat"));
  }, 2000);
  try {
    const owner = await context.newPage();
    await owner.setViewportSize({ width: 360, height: 780 });
    await owner.goto("/auction/" + room.id);
    await page.goto("/projector/" + room.id);
    const lost = page.getByText("Connection lost. This may be out of date.");
    // Also below a name of two lines.
    const line = owner.getByText("0 players · You can bid up to 4,300 pts");
    await expect(line).toBeVisible();
    expect(
      await line.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return document
          .elementFromPoint(box.x + 5, box.bottom - 3)
          ?.isSameNode(el);
      }),
    ).toBe(true);
    await expect(button(owner, "Bid 700 pts")).toBeEnabled();
    // Quiet is not lost.
    await page.waitForTimeout(9000);
    await expect(lost).toHaveCount(0);
    silent = true;
    const since = Date.now();
    await expect(lost).toBeVisible({ timeout: 10_000 });
    await expect(button(owner, "Bid 700 pts")).toBeDisabled();
    expect(Date.now() - since).toBeLessThan(10_000);
    await expect(page.locator(".lotQuote")).toHaveCSS("opacity", "0.4");
    await expect(page.locator(".castRail")).toHaveCSS("opacity", "0.4");
    await expect(page.locator(".castLost")).toContainText("Last confirmed at");
    if (process.env.SHOTS) {
      await page.screenshot({ path: process.env.SHOTS + "/cast-lost.png" });
      await owner.screenshot({ path: process.env.SHOTS + "/owner-lost.png" });
    }
    // The purses stay on the screen.
    expect(
      await page
        .locator(".lotBalances")
        .evaluate((el) => el.getBoundingClientRect().bottom - innerHeight),
    ).toBeLessThanOrEqual(1);
    silent = false;
    waiting.forEach((done) => done());
    await expect(lost).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator(".lotQuote")).toHaveCSS("opacity", "1");
    await expect(button(owner, "Bid 700 pts")).toBeEnabled({ timeout: 10_000 });
    if (process.env.SHOTS)
      await owner.screenshot({ path: process.env.SHOTS + "/owner.png" });
  } finally {
    clearInterval(beat);
  }
});
