import { accessible, noOverflow, send, skipToss, tap } from "./helpers";
import { roster } from "./roster";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
async function signIn(page: Page, role: string) {
  await page.goto("/signin");
  await button(page, role).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await page.goto("/tournaments");
}
async function create(page: Page) {
  await signIn(page, "Other");
  await page.getByText("New tournament", { exact: true }).click();
  await field(page, "Tournament name").fill(
    "Hill Cup " + randomUUID().slice(0, 7),
  );
  await field(page, "Overs").fill("1");
  await button(page, "Create tournament").click();
  await expect(page).toHaveURL(/\/tournaments\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: "Organizer desk" }),
  ).toBeVisible();
  const url = page.url();
  return { url, registration: url.replace("/tournaments/", "/register/") };
}

test("an unverified player cannot create tournaments through the UI or API", async ({
  page,
}) => {
  await signIn(page, "Player");
  await expect(
    page.getByRole("heading", { name: "Tournaments", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("New tournament", { exact: true })).toHaveCount(
    0,
  );
  const session = await (await page.request.get("/v1/session")).json();
  const denied = await page.request.post("/v1/tournaments", {
    headers: { "X-CSRF-Token": session.csrf, "Idempotency-Key": randomUUID() },
    data: { name: "Unverified Cup", format: "league", overs: 1 },
  });
  expect(denied.status()).toBe(403);
});

test("the tournament directory searches, filters and opens an event", async ({
  page,
}) => {
  await create(page);
  const closed = await page.locator("h1").innerText();
  await button(page, "Close registration").click();
  await expect(page.getByText("Registration closed")).toBeVisible();
  await page.goto("/tournaments");
  await page.getByText("New tournament", { exact: true }).click();
  const name = "Éclair " + randomUUID().slice(0, 7);
  await field(page, "Tournament name").fill(name);
  await field(page, "Overs").fill("1");
  await button(page, "Create tournament").click();
  await expect(page).toHaveURL(/\/tournaments\/[0-9a-f-]+$/);
  const url = page.url();
  await page.goto("/tournaments");
  const search = field(page, "Search tournaments");
  await search.fill(name.replace("É", "e"));
  const card = page.getByRole("link", { name });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Registration open");
  const filters = page.getByRole("group", { name: "Filter tournaments" });
  await search.fill("");
  await expect(page.getByRole("link", { name: closed })).toBeVisible();
  await filters.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("link", { name: closed })).toHaveCount(0);
  await expect(card).toBeVisible();
  await search.fill("No such event");
  await expect(
    page.getByRole("heading", { name: "No matching tournaments" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("0 tournaments found");
  await search.fill(name);
  await card.click();
  await expect(page).toHaveURL(url);
  // The address changes a moment before the page does.
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.goBack();
  await expect(search).toHaveValue(name);
  await expect(
    filters.getByRole("button", { name: "Open", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(card).toHaveCount(1);
  await expect(card).toBeFocused();
});

async function submitWithLostResponse(player: Page, registration: string) {
  await player.goto(registration);
  const email = randomUUID() + "@example.invalid";
  await field(player, "Display name").fill("Rowan");
  await field(player, "Email").fill(email);
  await player.route(
    "**/v1/tournaments/*/entries",
    async (route) => {
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  await button(player, "Register player").tap();
  await expect(player.getByRole("alert")).toBeVisible();
  await expect(field(player, "Email")).toHaveValue(email);
  return email;
}

test("a mobile player retries a lost response without login, the organizer closes registration and manages the guest photo", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  // Force clipboard denial and use the accessible manual sharing path.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await button(page, "Copy registration link").click();
  await expect(field(page, "Registration link")).toHaveValue(registration);
  await page.keyboard.press("Escape");
  await expect(button(page, "Copy registration link")).toBeFocused();
  const player = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  try {
    const email = await submitWithLostResponse(player, registration);
    await button(page, "Close registration").click();
    await expect(button(page, "Reopen registration")).toBeVisible();
    await button(player, "Register player").tap();
    await expect(
      player.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    await player.reload();
    await expect(
      player.getByText("Registration closed", { exact: true }),
    ).toBeVisible();
    await expect(button(player, "Register player")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toHaveCount(1);
    await button(page, "Approve").click();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Manage guest photos" }).click();
    await expect(page).toHaveURL(/\/guests\//);
    await page.getByRole("button", { name: /Rowan/ }).click();
    await page.locator("input[type=file]").setInputFiles({
      name: "player.png",
      mimeType: "image/png",
      buffer: await page.locator("h1").screenshot(),
    });
    await button(page, "Upload photo").click();
    const consent = page.getByLabel(
      "I have permission to show this photo publicly",
    );
    await expect(consent).toBeVisible();
    await expect(consent).not.toBeChecked();
    await player.goto(url);
    await expect(player.getByText(/Rowan/)).toBeVisible();
    await expect(player.locator('img[src^="/v1/photos/"]')).toHaveCount(0);
    await expect(player.locator("body")).not.toContainText(email);
    await consent.check();
    await button(page, "Save guest").click();
    await expect(page.getByText("Photo shared", { exact: true })).toBeVisible();
    await player.reload();
    await expect(player.locator('img[src^="/v1/photos/"]')).toBeVisible();
  } finally {
    await player.close();
  }
});

test("team applications become an M2 fixture and the public table follows a scorer correction", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  const visitor = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  try {
    for (const team of ["Dunes", "Waves"]) {
      await visitor.goto(registration);
      await button(visitor, "Team entry").click();
      await field(visitor, "Team name").fill(team);
      await roster(visitor).enter([team + " One", team + " Two"]);
      await field(visitor, "Email").fill(randomUUID() + "@example.invalid");
      await button(visitor, "Register team").click();
      await expect(
        visitor.getByRole("heading", { name: "Entry submitted" }),
      ).toBeVisible();
    }
    await page.reload();
    for (const name of ["Dunes", "Waves"]) {
      const review = page.getByRole("article").filter({ hasText: name });
      await review.getByRole("button", { name: "Approve" }).click();
      await expect(review).toContainText("Approved");
    }
    await page.getByText("Schedule fixture", { exact: true }).click();
    for (const [name, label] of [
      ["First team", "Dunes"],
      ["Second team", "Waves"],
    ]) {
      await page.getByRole("combobox", { name }).selectOption({ label });
    }
    await field(page, "Start time").fill("2035-05-11T08:00");
    await field(page, "Stage").fill("North");
    await button(page, "Add fixture").click();
    await page.getByRole("link", { name: "Score match" }).click();
    await skipToss(page);
    for (const runs of ["4", "0", "0", "0", "0", "0", "6"])
      await tap(page, runs);
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    await visitor.goto(url);
    const table = visitor.getByRole("table", { name: "North standings" });
    const waves = table.getByRole("row").filter({ hasText: "Waves" });
    await expect(waves).toContainText("32.000");
    await expect(
      visitor.getByRole("link", { name: "Correct score" }),
    ).toHaveCount(0);
    await button(page, "Edit delivery 7").click();
    await page
      .getByRole("combobox", { name: "Runs", exact: true })
      .selectOption("4");
    await button(page, "Save correction").click();
    for (let i = 0; i < 5; i++) await tap(page, "0");
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    await visitor.reload();
    await expect(
      visitor.getByText("Match tied", { exact: true }),
    ).toBeVisible();
    await expect(waves).toContainText("0.000");
    await expect(waves.getByRole("cell").last()).toHaveText("1");
    await visitor.getByRole("link", { name: "Scorecard" }).click();
    await expect(visitor.locator(".qc-board")).toContainText("Match tied");
    await expect(button(visitor, "Edit delivery 7")).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});

test("a reconnect and in-page refresh after closure preserve the unconfirmed entry for a single idempotent check", async ({
  page,
  browser,
}) => {
  const { registration } = await create(page);
  const player = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  try {
    const keys: string[] = [];
    player.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/entries"))
        keys.push(request.headers()["idempotency-key"]);
    });
    const email = await submitWithLostResponse(player, registration);
    await player.context().setOffline(true);
    await button(page, "Close registration").click();
    await expect(button(page, "Reopen registration")).toBeVisible();
    await player.context().setOffline(false);
    await player.bringToFront();
    await button(player, "Refresh").tap();
    await expect(
      player.getByText("Registration closed", { exact: true }),
    ).toBeVisible();
    await expect(button(player, "Register player")).toHaveCount(0);
    await button(player, "Check submission").tap();
    await expect(
      player.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toHaveCount(1);
    await expect(button(page, "Approve")).toHaveCount(1);
  } finally {
    await player.close();
  }
});

test("a mobile team draft survives entry changes, offline submission and simultaneous retry without publishing contact data", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  const visitor = await browser.newPage({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
  });
  const email = randomUUID() + "@example.invalid";
  const order = roster(visitor);
  try {
    await visitor.goto(registration);
    await button(visitor, "Team entry").tap();
    await field(visitor, "Team name").fill("River XI");
    await field(visitor, "Email").fill(email);
    await order.enter(["Mira, Jr.", "MIRA, JR."]);
    const submit = button(visitor, "Register team");
    await submit.tap();
    await expect(order.player(2)).toBeFocused();
    await expect(
      visitor.getByText("Already listed as player 1.", { exact: true }),
    ).toBeVisible();
    await order.player(2).fill("నది");
    await order.add.tap();
    await order.player(3).fill("Dawn");
    await order.actions(3).tap();
    await button(visitor, "Move up").tap();
    await order.actions(1).tap();
    await visitor.keyboard.press("Escape");
    await expect(order.actions(1)).toBeFocused();
    await expect(button(visitor, "Remove")).toBeHidden();
    await button(visitor, "Player entry").tap();
    await expect(order.player(1)).toBeHidden();
    await button(visitor, "Team entry").tap();
    await expect(field(visitor, "Team name")).toHaveValue("River XI");
    const names = ["Mira, Jr.", "Dawn", "నది"];
    for (const [i, name] of names.entries())
      await expect(order.player(i + 1)).toHaveValue(name);
    await visitor.context().setOffline(true);
    await submit.tap();
    await expect(
      visitor.getByRole("alert").filter({ hasText: "Connection interrupted" }),
    ).toBeVisible();
    await button(page, "Close registration").click();
    await expect(button(page, "Reopen registration")).toBeVisible();
    await visitor.context().setOffline(false);
    await visitor.bringToFront();
    await button(visitor, "Refresh").tap();
    await expect(
      visitor.getByText("Registration closed", { exact: true }),
    ).toBeVisible();
    await expect(submit).toBeHidden();
    await expect(button(visitor, "Check submission")).toBeVisible();
    await button(page, "Reopen registration").click();
    await expect(button(page, "Close registration")).toBeVisible();
    await visitor.bringToFront();
    await button(visitor, "Refresh").tap();
    await expect(submit).toBeVisible();
    await expect(field(visitor, "Team name")).toHaveValue("River XI");
    await expect(field(visitor, "Email")).toHaveValue(email);
    for (const [i, name] of names.entries())
      await expect(order.player(i + 1)).toHaveValue(name);

    // Deliver the same browser request twice concurrently, then lose both acknowledgements.
    const keys: string[] = [];
    const responses: { id: string }[] = [];
    await visitor.route("**/v1/tournaments/*/entries", async (route) => {
      keys.push(route.request().headers()["idempotency-key"]);
      if (keys.length > 1) return route.continue();
      const pair = await Promise.all([route.fetch(), route.fetch()]);
      for (const response of pair) {
        expect(response.status()).toBe(200);
        responses.push(await response.json());
      }
      await route.abort();
    });
    await submit.tap();
    await expect.poll(() => responses.length).toBe(2);
    await expect(
      visitor.getByRole("alert").filter({ hasText: "Connection interrupted" }),
    ).toBeVisible();
    await expect(field(visitor, "Email")).toHaveValue(email);
    for (const [i, name] of names.entries())
      await expect(order.player(i + 1)).toHaveValue(name);
    await submit.tap();
    await expect(
      visitor.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    expect(keys).toEqual([expect.any(String), keys[0]]);
    expect(responses[0].id).toBeTruthy();
    expect(responses[1].id).toBe(responses[0].id);
    await page.reload();
    const entry = page.getByRole("article").filter({ hasText: email });
    await expect(entry).toHaveCount(1);
    await expect(entry.locator("ol li")).toHaveText(names);
    await entry.getByRole("button", { name: "Approve" }).click();
    await expect(entry).toContainText("Approved");
    await visitor.goto(url);
    await expect(visitor.getByText("River XI", { exact: true })).toBeVisible();
    await expect(visitor.locator("body")).not.toContainText(email);
  } finally {
    await visitor.close();
  }
});

test("an organizer adds people by name, and someone who signs in registers without typing an email", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  const cup = page.url();
  await page.goto(registration);
  await expect(field(page, "Email")).toHaveCount(0);
  for (const name of ["Asha", "Bela"]) {
    await field(page, "Display name").fill(name);
    await page.keyboard.press("Enter");
    await expect(page.getByText(name + " is added.")).toBeVisible();
    // Ready for the next name.
    await expect(field(page, "Display name")).toHaveValue("");
    await expect(field(page, "Display name")).toBeFocused();
  }
  // Typing ahead on a slow connection cannot be lost: the field waits.
  await page.route("**/entries", async (route) => {
    await new Promise((done) => setTimeout(done, 600));
    await route.continue();
  });
  await field(page, "Display name").fill("Chen");
  await page.keyboard.press("Enter");
  await expect(field(page, "Display name")).not.toBeEditable();
  await expect(page.getByText("Chen is added.")).toBeVisible();
  await expect(field(page, "Display name")).toBeEditable();
  await page.unroute("**/entries");
  await button(page, "Team entry").click();
  for (const name of ["Sky", "Hill"]) {
    await field(page, "Team name").fill(name);
    await button(page, "Add team").click();
    await expect(page.getByText(name + " is added.")).toBeVisible();
  }
  await page.goto(cup);
  await page.getByText(/^Review entries/).click();
  await expect(page.getByText("Approved", { exact: true })).toHaveCount(5);
  await expect(button(page, "Approve")).toHaveCount(0);
  await button(page, "Add players of Sky").first().click();
  await roster(page).enter(["Chen", "Dev"]);
  await button(page, "Save players").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Squad · 2 players")).toBeVisible();
  await expect(button(page, "Edit players of Sky")).toHaveCount(2);
  await button(page, "Remove Chen").click();
  await button(page, "Cancel").click();
  await button(page, "Remove Chen").click();
  await button(page, "Remove player").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Remove Chen")).toHaveCount(0);
  await expect(page.getByText("Approved", { exact: true })).toHaveCount(4);

  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
  });
  const player = await context.newPage();
  try {
    await player.goto(registration);
    await expect(field(player, "Email")).toBeVisible();
    await player.getByRole("link", { name: "sign in", exact: true }).click();
    await button(player, "Player").click();
    // Straight back to the form, with nothing left to type.
    await expect(player).toHaveURL(registration);
    await expect(player.getByText(/^Registering with /)).toBeVisible();
    await expect(field(player, "Email")).toHaveCount(0);
    await expect(field(player, "Display name")).not.toHaveValue("");
    await button(player, "Register player").click();
    await expect(
      player.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    await player.goto(url);
    await expect(player.getByText("Asha")).toBeVisible();
    // Registered once, so nothing offers it again.
    const register = player.getByRole("link", {
      name: "Register",
      exact: true,
    });
    await expect(
      player.getByText("Your entry is waiting for approval"),
    ).toBeVisible();
    await expect(register).toHaveCount(0);
    await expect(
      player.getByRole("link", { name: "Enter a team too" }),
    ).toBeVisible();
    await player.goto(registration);
    await expect(player.getByText(/^You are registered as/)).toBeVisible();
    await expect(button(player, "Register player")).toBeHidden();
    await button(player, "Team entry").click();
    await expect(button(player, "Register team")).toBeVisible();
  } finally {
    await context.close();
  }
  await page.reload();
  await expect(button(page, "Approve")).toHaveCount(1);
});

test("an organizer finds existing players, creates guests, fills a team and renames, and a picked player can leave", async ({
  page,
  browser,
}) => {
  // Somebody with a public profile of their own.
  const context = await browser.newContext({
    viewport: { width: 390, height: 780 },
  });
  const player = await context.newPage();
  try {
    await player.goto("/signin");
    await button(player, "Player").click();
    await expect(player).not.toHaveURL(/signin/);
    const { csrf } = await (await player.request.get("/v1/session")).json();
    const saved = await player.request.put("/v1/profile", {
      headers: { "X-CSRF-Token": csrf },
      data: {
        name: "Zubin Pickle",
        nickname: "",
        location: "Pune",
        batting: "",
        bowling: "",
        playingRole: "",
        jersey: "",
        dob: "",
        visible: true,
        photoPublic: true,
      },
    });
    expect(saved.status()).toBe(200);

    const { url } = await create(page);
    await page.getByRole("link", { name: "Players and teams" }).click();
    const finder = field(page, "Find or add a player");
    for (const name of ["Asha", "Bela"]) {
      await finder.fill(name);
      await page.keyboard.press("Enter");
      await expect(page.getByText(name + " is added.")).toBeVisible();
      await expect(finder).toHaveValue("");
      await expect(finder).toBeFocused();
    }
    await finder.fill("Zubin");
    await button(page, "Add Zubin Pickle").click();
    await expect(page.getByText("Zubin Pickle is added.")).toBeVisible();
    await expect(button(page, "Players · 3")).toBeVisible();
    // Already here, so only the list below shows them.
    await finder.fill("Zubin");
    await expect(button(page, "Rename Asha")).toHaveCount(0);
    await expect(button(page, "Rename Zubin Pickle")).toBeVisible();
    await expect(button(page, "Add Zubin Pickle")).toHaveCount(0);
    await finder.fill("");

    await button(page, "Rename Asha").click();
    await field(page, "Name").fill("Asha Rao");
    await button(page, "Save name").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(button(page, "Rename Asha Rao")).toBeVisible();

    await page.getByRole("button", { name: /^Teams/ }).click();
    await field(page, "New team name").fill("Sky");
    await button(page, "Add team").click();
    await button(page, "Add players of Sky").click();
    const dialog = page.getByRole("dialog");
    await button(page, "Add Bela").click();
    await expect(field(page, "Player 1")).toHaveValue("Bela");
    await dialog.getByLabel("Find or add a player").fill("bela");
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText("already in this");
    // It stays after the list has answered.
    await page.waitForTimeout(700);
    await expect(dialog.getByRole("alert")).toContainText("already in this");
    await dialog.getByLabel("Find or add a player").fill("Newcomer");
    await page.keyboard.press("Enter");
    await expect(field(page, "Player 2")).toHaveValue("Newcomer");
    await button(page, "Save players").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("Squad · 2 players")).toBeVisible();

    // The picked player hears about it, and leaves.
    await player.goto(url);
    await expect(player.getByText("You are registered")).toBeVisible();
    await button(player, "Leave tournament").click();
    await button(player, "Leave").click();
    await expect(player.getByRole("dialog")).toHaveCount(0);
    await expect(
      player.getByRole("link", { name: "Register", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText("Left", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("an organizer makes sets once, puts players in them, and the auction uses them", async ({
  page,
}) => {
  await create(page);
  await page.getByRole("link", { name: "Players and teams" }).click();
  const finder = field(page, "Find or add a player");
  for (const name of ["Asha", "Bela", "Chen"]) {
    await finder.fill(name);
    await page.keyboard.press("Enter");
    await expect(page.getByText(name + " is added.")).toBeVisible();
  }
  await page.getByRole("button", { name: /^Teams/ }).click();
  for (const name of ["Sky", "Hill"]) {
    await field(page, "New team name").fill(name);
    await button(page, "Add team").click();
    await expect(page.getByText(name + " is added.")).toBeVisible();
  }
  await page.getByRole("button", { name: /^Sets/ }).click();
  await button(page, "Batter").click();
  await expect(button(page, "Choose players for Batter")).toBeVisible();
  await field(page, "New set").fill("batter");
  await button(page, "Add set").click();
  await expect(page.getByRole("alert")).toContainText("already exists");
  await field(page, "New set").fill("Pace");
  await button(page, "Add set").click();

  const dialog = page.getByRole("dialog");
  await button(page, "Choose players for Batter").click();
  await button(page, "Choose all").click();
  await dialog.getByRole("checkbox", { name: "Chen" }).uncheck();
  await expect(dialog.getByText("2 chosen")).toBeVisible();
  await button(page, "Save players").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Asha, Bela")).toBeVisible();
  // Bela moves, and the list says where from.
  await button(page, "Choose players for Pace").click();
  await expect(dialog.getByText("Now in Batter")).toHaveCount(2);
  await dialog.getByLabel("Search by name or playing role").fill("bel");
  await page.keyboard.press("Enter");
  await dialog.getByRole("checkbox", { name: /^Bela/ }).check();
  await button(page, "Save players").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/^1 player has no set/)).toBeVisible();
  await button(page, "Rename Pace").click();
  await field(page, "Name").fill("Bowler");
  await button(page, "Save name").click();
  await expect(button(page, "Rename Bowler")).toBeVisible();

  const id = page.url().match(/[a-f0-9-]{36}/)![0];
  await page.goto("/auction/" + id);
  const row = (name: string) =>
    page.locator(".auc-row").filter({ hasText: name });
  await expect(row("Asha")).toContainText("Batter");
  await expect(row("Bela")).toContainText("Bowler");
  await expect(row("Chen")).toContainText("Open");
  // The rules typed here survive a visit to the sets.
  await field(page, "Team purse · pts").fill("7000");
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: /^Manage sets/ }).click();
  const tab = await opened;
  await button(tab, "Delete Bowler").click();
  await button(tab, "Delete set").click();
  await expect(tab.getByText("Bowler is deleted.")).toBeVisible();
  await expect(field(tab, "New set")).toBeFocused();
  await expect(button(tab, "Delete Bowler")).toHaveCount(0);
  await tab.close();
  await expect(field(page, "Team purse · pts")).toHaveValue("7000");
  await expect(row("Bela")).toContainText("Open", { timeout: 15000 });
  await button(page, "Create auction").click();
  await expect(button(page, "Create auction")).toHaveCount(0);
  await page.goto("/people/" + id + "/categories");
  await page
    .getByRole("link", { name: "Change the sets in the auction room" })
    .click();
  await expect(page).toHaveURL("/auction/" + id);
});

test("a ball scored offline on an old lineup is not given to someone else", async ({
  page,
}) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Lineup Cup",
    format: "league",
    overs: 1,
  });
  const base = "/tournaments/" + id;
  const enter = (name: string, players: string[]) =>
    send(page, base + "/entries", { kind: "team", name, players });
  const home = (await enter("Sky", ["Ari", "Bex"])).id;
  const away = (await enter("Hill", ["Finn", "Gio"])).id;
  const match = (
    await send(page, base + "/fixtures", {
      home,
      away,
      startsAt: "2035-01-01T09:00:00.000Z",
      stage: "League",
      knockout: false,
    })
  ).id;
  await page.goto("/quick/" + match);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.route("**/v1/quick/**", (route) => route.abort());
  await skipToss(page);
  await tap(page, "4");
  await expect(page.getByText(/1 pending/).first()).toBeVisible();
  await send(page, `${base}/entries/${away}/players`, {
    players: ["Hal", "Gio", "Finn"],
  });
  await send(page, `${base}/fixtures/${match}/lineups`, {});
  await page.unroute("**/v1/quick/**");
  await expect(page.getByText(/The lineups were changed/)).toBeVisible({
    timeout: 15000,
  });
  await button(page, "Use server score").click();
  await button(page, "Discard draft").click();
  await expect(page.getByLabel("Bowler").locator("option")).toHaveText([
    "Choose the bowler",
    "Hal",
    "Gio",
    "Finn",
  ]);
  const saved = await (await page.request.get("/v1/quick/" + match)).json();
  expect(saved.changes).toEqual([]);

  // Without an auction the organizer takes over the team list in one step.
  await send(page, `${base}/entries/${home}/players`, {
    players: ["Ari", "Cole"],
  });
  await page.goto(base);
  await button(page, "Change lineups").click();
  await expect(page.getByRole("dialog")).toContainText("Cole");
  await button(page, "Use these lists").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/quick/" + match);
  await expect(
    page.getByRole("list", { name: "Sky players" }).getByRole("listitem"),
  ).toHaveText(["Ari", "Cole"]);
});

test("an organizer edits a match, then deletes matches with and without a score", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Edit Cup",
    format: "groups",
    overs: 1,
  });
  const base = "/tournaments/" + id;
  const ids: string[] = [];
  for (const name of ["Sky", "Hill", "Lake"])
    ids.push(
      (
        await send(page, base + "/entries", {
          kind: "team",
          name,
          players: [name + " One", name + " Two"],
        })
      ).id,
    );
  await send(page, base + "/entries", {
    kind: "team",
    name: "Empty",
    players: [],
  });
  const schedule = async (startsAt: string) =>
    (
      await send(page, base + "/fixtures", {
        home: ids[0],
        away: ids[1],
        startsAt,
        stage: "Group A",
        knockout: false,
      })
    ).id;
  const first = await schedule("2035-01-01T09:00:00.000Z");
  await schedule("2035-02-01T09:00:00.000Z");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  const card = page.locator(".cup-fixture");
  const dialog = page.getByRole("dialog");
  await button(card.first(), "Edit match").click();
  await expect(button(dialog, "Save match")).toBeDisabled();
  await dialog.getByLabel("Second team").selectOption({ label: "Sky" });
  await expect(dialog.getByText("Choose two different teams.")).toBeVisible();
  await dialog.getByLabel("Second team").selectOption({ label: "Empty" });
  await expect(dialog.getByText(/Empty needs at least two/)).toBeVisible();
  await expect(button(dialog, "Save match")).toBeDisabled();
  await dialog.getByLabel("Second team").selectOption({ label: "Lake" });
  await dialog.getByLabel("Start time").fill("2035-03-04T18:30");
  await dialog.getByLabel("Stage").fill("Semi-final");
  await dialog.getByLabel(/Knockout/).check();
  await button(dialog, "Save match").click();
  await expect(dialog).toHaveCount(0);
  // It is the later match now.
  await expect(card.last()).toContainText("Semi-final");
  await expect(card.last()).toContainText("Lake");
  await expect(card.last()).toContainText(/Mar 4, 2035/);

  // The other one is called off before it began.
  await button(card.first(), "Delete match").click();
  await expect(dialog).toContainText("Sky v Hill");
  await expect(dialog).toContainText("No ball has been recorded.");
  await button(dialog, "Keep match").click();
  await expect(card).toHaveCount(2);
  await button(card.first(), "Delete match").click();
  await button(dialog, "Delete match").click();
  await expect(card).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Fixtures" })).toBeFocused();

  // A score arrives while the question is open, so it is asked again.
  const context = await browser.newContext({ baseURL });
  const scorer = await context.newPage();
  await scorer.goto("/");
  await send(scorer, "/auth/demo", { identity: "admin" });
  await scorer.goto("/quick/" + first);
  await expect(scorer.getByText("Synced", { exact: true })).toBeVisible();
  await button(card, "Delete match").click();
  await skipToss(scorer);
  await tap(scorer, "4");
  await expect(scorer.getByText("Synced", { exact: true })).toBeVisible();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/v1/quick/" + first)).json()).changes
          .length,
    )
    .toBe(1);
  await button(dialog, "Delete match").click();
  await expect(dialog.getByText(/The score changed/)).toBeVisible();
  await expect(dialog.getByText(/has a recorded score/)).toBeVisible();
  await expect(button(dialog, "Delete match")).toBeDisabled();
  await dialog.getByLabel("Delete the score too").check();
  await button(dialog, "Delete match").click();
  await expect(card).toHaveCount(0);
  // Nothing can be recorded into it, and the scorer can clear it away.
  await expect(scorer.getByText(/This match was deleted/)).toBeVisible({
    timeout: 15000,
  });
  await expect(button(scorer, "4")).toHaveCount(0);
  await button(scorer, "Remove from this device").click();
  await expect(scorer).toHaveURL(/\/quick$/);
  expect(
    await scorer.evaluate(
      (match) =>
        Object.keys(localStorage).filter((key) => key.endsWith(match)).length,
      first,
    ),
  ).toBe(0);
  await context.close();
});

test("a quick match can be deleted by its creator", async ({ page }) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/quick", {
    teams: [
      { name: "Oak", players: ["Ari", "Bex"] },
      { name: "Elm", players: ["Cy", "Di"] },
    ],
    overs: 1,
    wide: 1,
    noBall: 1,
    freeHit: true,
    lastMan: false,
    maxOvers: 0,
    superOver: false,
  });
  await page.goto("/quick/" + id);
  await skipToss(page);
  await tap(page, "4");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await button(page, "Delete match").click();
  const dialog = page.getByRole("dialog");
  await expect(button(dialog, "Delete match")).toBeDisabled();
  await dialog.getByLabel("Delete the score too").check();
  await button(dialog, "Delete match").click();
  await expect(page).toHaveURL(/\/quick$/);
  expect((await page.request.get("/v1/quick/" + id)).status()).toBe(404);
  await expect(page.getByText("Oak v Elm")).toHaveCount(0);
});

test("an organizer edits the tournament, resets its auction and deletes it by name", async ({
  page,
}) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "First Cup",
    format: "league",
    overs: 5,
  });
  for (const [kind, name] of [
    ["team", "Sky"],
    ["team", "Hill"],
    ["player", "Asha"],
  ])
    await send(page, `/tournaments/${id}/entries`, { kind, name, players: [] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/tournaments/" + id);
  const fold = page.locator("details", { hasText: "Tournament settings" });
  await fold.locator("summary").click();
  await fold.getByLabel("Tournament name").fill("Second Cup");
  await fold.getByLabel("Format").selectOption("knockout");
  await fold.getByLabel("Default overs").fill("8");
  await button(page, "Save settings").click();
  await expect(page.getByText("Settings saved")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Second Cup",
  );
  await expect(page.getByText("Knockout · 8 overs per side")).toBeVisible();

  // A wrong purse is noticed before the first player.
  await page.goto("/auction/" + id);
  await page
    .getByLabel(/purse|budget/i)
    .first()
    .fill("700");
  await page.getByLabel("Opening price · pts").fill("50");
  await page
    .getByRole("button", { name: /Create auction|Set up|Start/ })
    .click();
  await expect(page.getByText(/700 pts per team/)).toBeVisible();
  await button(page, "Reset setup").click();
  const dialog = page.getByRole("dialog");
  await button(dialog, "Reset setup").click();
  await expect(page.getByText("Auction setup").first()).toBeVisible();
  await expect(page.getByLabel("Opening price · pts")).toBeVisible();

  await page.goto("/tournaments/" + id);
  await fold.locator("summary").click();
  await button(page, "Delete tournament").click();
  await expect(dialog).toContainText("2 teams, 1 player and 0 matches");
  const confirm = button(dialog, "Delete tournament");
  // Someone else renames it meanwhile. The dialog then asks for the new name.
  await send(page, "/tournaments/" + id, { name: "Final  Founder's Cup" });
  await dialog.getByRole("textbox").fill("Second Cup");
  await confirm.click();
  await expect(dialog.getByText(/Type the current name/)).toBeVisible();
  await expect(dialog).toContainText("Final Founder's Cup");
  await dialog.getByRole("textbox").fill("First Cup");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("final founder’s cup ");
  await confirm.click();
  await expect(page).toHaveURL(/\/tournaments$/);
  await expect(page.getByText("Founder's Cup")).toHaveCount(0);
  expect((await page.request.get("/v1/tournaments/" + id)).status()).toBe(404);
});

test("the tournament page shows who plays for which team and the organizer renames them there", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const cup = async (name: string) =>
    (await send(page, "/tournaments", { name, format: "league", overs: 5 })).id;
  const enter = async (
    id: string,
    kind: string,
    name: string,
    players: string[] = [],
  ) =>
    (await send(page, `/tournaments/${id}/entries`, { kind, name, players }))
      .id;
  const list = (tab: Page, name: string) =>
    tab.getByRole("list", { name, exact: true }).getByRole("listitem");
  await page.setViewportSize({ width: 390, height: 844 });

  // Without an auction the teams bring their own players.
  const plain = await cup("Plain Cup");
  await enter(plain, "team", "Sky", ["Asha", "Bela"]);
  await enter(plain, "team", "Hill");
  await enter(plain, "player", "Gest One");
  await page.goto("/tournaments/" + plain);
  await expect(list(page, "Sky players")).toHaveText([/Asha$/, /Bela$/]);
  await expect(page.getByText("No players yet.")).toBeVisible();
  await button(page, "Rename Gest One").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill("Guest One");
  await button(dialog, "Save name").click();
  await expect(dialog).toHaveCount(0);
  await expect(list(page, "Players")).toHaveText([/Guest One$/]);
  await button(page, "Edit players of Sky").click();
  await expect(dialog).toContainText("Team players");
  await page.keyboard.press("Escape");
  await button(page, "Set captain of Sky").click();
  await dialog
    .getByRole("combobox", { name: "Captain", exact: true })
    .selectOption("Bela");
  await dialog
    .getByRole("combobox", { name: "Wicketkeeper" })
    .selectOption("Asha");
  // One player cannot be both.
  await expect(
    dialog
      .getByRole("combobox", { name: "Vice-captain" })
      .locator("option", { hasText: "Bela" }),
  ).toBeDisabled();
  await accessible(page);
  await button(dialog, "Save").click();
  await expect(dialog).toHaveCount(0);
  await expect(list(page, "Sky players")).toHaveText([
    /BelaCaptain$/,
    /AshaWicketkeeper$/,
  ]);

  // After one, each player stands with the team that signed them.
  const id = await cup("Auction Cup");
  const sky = await enter(id, "team", "Sky", ["Old Name", "Older Name"]);
  await enter(id, "team", "Hill");
  const asha = await enter(id, "player", "Asha");
  await enter(id, "player", "Bela");
  const room = "/auctions/" + id;
  await send(page, room, {
    action: "setup",
    mode: "hybrid",
    budget: 1000,
    base: 100,
    retention: false,
    bands: [{ from: 0, step: 50 }],
    categories: [],
  });
  await send(page, room, {
    action: "assign",
    version: 1,
    playerId: asha,
    teamId: sky,
    amount: 300,
  });
  await page.goto("/tournaments/" + id);
  await expect(list(page, "Sky players")).toHaveText([/Asha300 pts$/]);
  await button(page, "Set captain of Sky").click();
  await dialog
    .getByRole("combobox", { name: "Captain", exact: true })
    .selectOption({ label: "Asha" });
  await button(dialog, "Save").click();
  await expect(list(page, "Players without a team")).toHaveText([/Bela$/]);
  await button(page, "Rename Asha").click();
  await dialog.getByLabel("Name").fill("Asha Rao");
  await button(dialog, "Save name").click();
  await expect(list(page, "Sky players")).toHaveText([
    /Asha RaoCaptain300 pts$/,
  ]);
  await noOverflow(page);
  await accessible(page);
  // The button at the top leads to the teams, for a keyboard as well.
  await page.evaluate(() => scrollTo(0, 0));
  await button(page, "Teams and players").press("Enter");
  await expect(page.locator("#teams")).toBeFocused();
  await expect(page.locator("#teams")).toBeInViewport();
  const fold = page.getByRole("button", { name: /^Sky.*1 player/ });
  await expect(fold).toContainText("300 pts spent");
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(fold).toContainText("Captain Asha Rao");
  await expect(list(page, "Sky players")).toHaveCount(0);

  // Everyone reads it. Only an organizer can change it.
  const other = await browser.newContext();
  const guest = await other.newPage();
  await guest.goto(new URL("/tournaments/" + id, page.url()).href);
  await expect(list(guest, "Sky players")).toHaveText([
    /Asha RaoCaptain300 pts$/,
  ]);
  await expect(
    guest.getByRole("button", { name: /Rename|captain/ }),
  ).toHaveCount(0);
  if (process.env.SHOTS)
    for (const width of [390, 1366])
      for (const [who, tab] of [
        ["guest", guest],
        ["organizer", page],
      ] as const) {
        await tab.setViewportSize({ width, height: 900 });
        await tab.screenshot({
          path: `${process.env.SHOTS}/${who}-${width}.png`,
          fullPage: true,
        });
      }
  await other.close();
});

test("two organizers change one team list, and the second one decides", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Other");
  const { id } = await send(page, "/tournaments", {
    name: "Shared list Cup",
    format: "league",
    overs: 5,
  });
  await send(page, `/tournaments/${id}/entries`, {
    kind: "team",
    name: "Sky",
    players: ["Asha", "Bela"],
  });
  const context = await browser.newContext({
    baseURL: new URL("/", page.url()).href,
  });
  const admin = await context.newPage();
  await admin.goto("/");
  await send(admin, "/auth/demo", { identity: "admin" });
  for (const tab of [page, admin]) {
    await tab.goto("/tournaments/" + id);
    await button(tab, "Set captain of Sky").click();
  }
  const captain = (tab: Page) =>
    tab.getByRole("combobox", { name: "Captain", exact: true });
  await captain(page).selectOption("Asha");
  await captain(admin).selectOption("Bela");
  await button(page, "Save").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(admin, "Save").click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText(
    "Now captain is Asha, vice-captain is nobody",
  );
  await accessible(admin);
  if (process.env.SHOTS)
    await dialog.screenshot({ path: process.env.SHOTS + "/web-conflict.png" });
  const saved = async () =>
    (await (await page.request.get("/v1/tournaments/" + id)).json()).teams[0]
      .leaders.captain;
  expect(await saved()).toBe("Asha");
  await button(admin, "Replace with mine").click();
  await expect(dialog).toHaveCount(0);
  expect(await saved()).toBe("Bela");
  await context.close();
});
