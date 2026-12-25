import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function client(page: Page, identity?: string) {
  const session = async () =>
    (await (await page.request.get("/v1/session")).json()).csrf;
  let csrf = await session();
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
    csrf = await session();
  }
  return post;
}
test("auction invitation, two owners, lost reply, one sale and revoked offline access", async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await browser.newPage({ baseURL }),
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
    await page.getByText("Manage access").click();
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
    await button(second, "Bid 600 pts").click();
    await button(second, "Confirm bid").click();
    await expect(screen.locator(".lotValue")).toContainText("600");
    // Projector and manager poll independently. Review access on the same revision.
    await expect(page.locator(".lotValue")).toContainText("600");
    await first.context().setOffline(true);
    await expect(first.getByText(/Offline/).first()).toBeVisible();
    await page.getByText("Manage access").click();
    await button(page, "Revoke Sky").click();
    await button(page, "Revoke access").click();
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
    await page.getByLabel("Floor team").selectOption(entries.Alpha);
    for (const name of [
      "Call floor bid",
      "Confirm bid",
      "Close lot",
      "Confirm sale",
      "Present player",
      "Close lot",
      "Mark unsold",
      "End auction",
      "Confirm finish",
    ])
      await button(page, name).click();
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
    for (const runs of ["4", "0", "0", "0", "0", "0", "6"])
      await button(page, runs).click();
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
