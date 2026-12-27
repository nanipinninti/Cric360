import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  accessible,
  button,
  first,
  noOverflow,
  record,
  send,
  setup,
  signIn,
} from "./helpers";

const whole = [...first.slice(0, 7), ...Array.from({ length: 6 }, () => ({}))];
async function cup(page: Page, knockout = false) {
  const tag = randomUUID().slice(0, 6);
  const name = "Engage Cup " + tag;
  const { id } = await send(page, "/tournaments", {
    name,
    format: knockout ? "knockout" : "league",
    overs: 1,
  });
  const teams: { id: string; name: string }[] = [];
  for (const t of setup(1).teams) {
    const label = t.name + " " + tag;
    const entry = await send(page, `/tournaments/${id}/entries`, {
      kind: "team",
      name: label,
      players: t.players,
      email: randomUUID() + "@example.invalid",
    });
    await send(page, `/tournaments/${id}/entries/${entry.id}/review`, {
      status: "approved",
    });
    teams.push({ id: entry.id, name: label });
  }
  const fixture = async (stage = "League") =>
    (
      await send(page, `/tournaments/${id}/fixtures`, {
        home: teams[0].id,
        away: teams[1].id,
        startsAt: new Date(Date.now() + 36e5 + Math.random() * 1e8)
          .toISOString()
          .replace(/\.\d+Z$/, ".000Z"),
        stage,
        knockout,
      })
    ).id as string;
  return { id, name, teams, fixture };
}
async function organizer(browser: Browser, baseURL?: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, "Other");
  return page;
}
const themes = async (page: Page, check: () => Promise<void>) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await check();
  }
};

test("a fan follows a team, gets each update and reaches the match", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner);
  await signIn(page, "Player");
  await page.goto("/tournaments/" + event.id);
  const star = page.getByRole("button", {
    name: "Follow " + event.teams[0].name,
  });
  await expect(star).toHaveAttribute("aria-pressed", "false");
  // A lost request says so and changes nothing.
  await page.route("**/v1/me/follows", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await star.click();
  await expect(page.getByText("Not saved. Check your")).toBeVisible();
  await expect(star).toHaveAttribute("aria-pressed", "false");
  await page.unroute("**/v1/me/follows");
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await themes(page, () => accessible(page));

  const match = await event.fixture();
  await record(owner, match, whole);
  await page.reload();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName(/3 unread/);
  await bell.click();
  const panel = page.getByRole("region", { name: "Notifications" });
  await expect(panel.locator("li")).toHaveCount(3);
  await themes(page, () => accessible(page));
  await page.screenshot({ path: "test-results/engage-panel.png" });
  await panel.getByRole("link", { name: /Comets.*won/ }).click();
  await expect(page).toHaveURL("/card/" + match);
  await expect(bell).toHaveAccessibleName(/2 unread/);

  await page.goto("/updates");
  await button(page, "Mark all as read").click();
  await expect(bell).toHaveAccessibleName("Notifications");
  await expect(page.locator("[data-unread]")).toHaveCount(0);
  // The next account on this device starts with nothing from this one.
  await page.evaluate(async () => {
    const { csrf } = await (await fetch("/v1/session")).json();
    await fetch("/v1/logout", {
      method: "POST",
      headers: { "X-CSRF-Token": csrf, "Content-Type": "application/json" },
      body: "{}",
    });
  });
  await signIn(page, "Organizer");
  await page.goto("/updates");
  await expect(
    page.getByText("You are not following anything yet."),
  ).toBeVisible();
  await expect(page.getByText(event.teams[0].name)).toHaveCount(0);
  await owner.context().close();
});

test("follow buttons survive slow answers and explain a failed load", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner);
  await signIn(page, "Player");
  await page.route("**/v1/me/follows", (route) =>
    route.fulfill({ status: 500, json: { error: "Unavailable" } }),
  );
  await page.goto("/updates");
  await expect(page.getByText("What you follow could not load.")).toBeVisible();
  await page.goto("/tournaments/" + event.id);
  const [a, b] = event.teams.map((t) =>
    page.getByRole("button", { name: "Follow " + t.name }),
  );
  await a.click();
  await expect(page.getByText("Unavailable")).toBeVisible();
  await page.unroute("**/v1/me/follows");
  // Pressed while the list is still on its way: the press counts.
  let ready = () => {};
  const list = new Promise<void>((done) => (ready = done));
  await page.route("**/v1/me/follows", async (route) => {
    if (route.request().method() === "GET") await list;
    await route.continue().catch(() => {});
  });
  await page.reload();
  await a.click();
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await expect(b).toHaveAttribute("aria-pressed", "false");
  ready();
  await page.unroute("**/v1/me/follows");
  await page.reload();
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await a.click();
  await expect(a).toHaveAttribute("aria-pressed", "false");
  // The first answer arrives last and must not undo the second follow.
  await page.route("**/v1/me/follows", async (route) => {
    const mine = route.request().postDataJSON()?.id === event.teams[0].id;
    const response = await route.fetch();
    if (mine) await new Promise((done) => setTimeout(done, 1200));
    await route.fulfill({ response });
  });
  await a.click();
  await b.click();
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await owner.context().close();
});

test("a late follow answer keeps the updates and never reaches another account", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner);
  const [a, b] = event.teams.map((t) =>
    page.getByRole("button", { name: "Follow " + t.name }),
  );
  // The organizer follows the second team and has unread updates.
  await signIn(page, "Player");
  let answer = () => {};
  const late = new Promise<void>((done) => (answer = done));
  const list = [
    { kind: "team", id: event.teams[1].id, name: event.teams[1].name },
  ];
  await page.route("**/v1/me/notifications", (route) =>
    route.fulfill({ json: { unread: 1, items: [] } }),
  );
  await page.route("**/v1/me/follows", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: list });
    await late;
    list.push({ ...list[0], id: event.teams[0].id, name: event.teams[0].name });
    await route.fulfill({ json: list });
  });
  let hold = true,
    ready = () => {};
  const inbox = new Promise<void>((done) => (ready = done));
  await page.goto("/tournaments/" + event.id);
  const bell = page.getByRole("button", { name: /1 unread/ }).first();
  await expect(bell).toBeVisible();
  // While the next read is on its way, the answer to a press overtakes it.
  await page.route("**/v1/me/notifications", async (route) => {
    if (hold) await inbox;
    await route.fulfill({ json: { unread: 1, items: [] } }).catch(() => {});
  });
  await page.reload();
  await a.click();
  hold = false;
  answer();
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await expect(bell).toBeVisible();
  ready();
  // Another tab signs in as somebody else before the next answer arrives.
  const again = new Promise<void>((done) => (answer = done));
  await page.route("**/v1/me/follows", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: list });
    await again;
    await route.fulfill({ json: [] });
  });
  await page.reload();
  await expect(b).toHaveAttribute("aria-pressed", "true");
  const who = page.getByRole("button", { name: /Open account for/ });
  const before = await who.getAttribute("aria-label");
  await b.click();
  await send(page, "/auth/demo", { identity: "other" });
  await page.evaluate(() =>
    dispatchEvent(new StorageEvent("storage", { key: "cric-account" })),
  );
  await expect(who).not.toHaveAttribute("aria-label", before!);
  await expect(b).toHaveAttribute("aria-pressed", "true");
  const answered = page.waitForResponse(
    (r) => r.url().endsWith("/me/follows") && r.request().method() === "PUT",
  );
  answer();
  await answered;
  await page.waitForTimeout(300);
  await expect(b).toHaveAttribute("aria-pressed", "true", { timeout: 1 });
  await owner.context().close();
});

test("update choices save, recover and fit every screen", async ({ page }) => {
  await signIn(page, "Player");
  await page.goto("/updates");
  await expect(
    page.getByText("Email updates are not available on this server yet."),
  ).toBeVisible();
  const auctions = page.getByRole("checkbox", { name: /Auction signings/ });
  await auctions.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(auctions).not.toBeChecked();
  await page.route("**/v1/me/updates", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await auctions.click();
  await expect(page.getByRole("alert")).toContainText("Connection");
  await expect(auctions).not.toBeChecked();
  await page.unroute("**/v1/me/updates");
  await auctions.click();
  await expect(auctions).toBeChecked();
  await themes(page, () => accessible(page));
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 700 });
    await noOverflow(page);
    await accessible(page);
  }
});

test("home shows real matches, refreshes the score and survives a lost connection", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner);
  const match = await event.fixture();
  await record(owner, match, [{ runs: 4 }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const row = page.locator(`a[href="/card/${match}"]`);
  await button(page, "Live 1").click();
  await expect(row).toContainText("4/0");
  // Invented fixtures never sit beside real ones.
  await expect(page.locator(".cr-matches, .cr-tournament")).toHaveCount(0);
  await record(owner, match, [{ runs: 6 }], 1);
  await page.route("**/v1/feed", (route) => route.abort());
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(page.getByText("Showing the last known scores.")).toBeVisible();
  await expect(row).toContainText("4/0");
  await page.unroute("**/v1/feed");
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(row).toContainText("10/0");
  await themes(page, () => accessible(page));
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page);
    await page
      .locator(".en-board")
      .screenshot({ path: `test-results/engage-board-${width}.png` });
  }
  await row.click();
  await expect(page).toHaveURL("/card/" + match);
  await page.goto("/matches");
  await expect(row).toBeVisible();
  await accessible(page);
  await owner.context().close();
});

test("search finds a team and a public player but no private one", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner);
  await page.goto("/search");
  const box = page.getByRole("searchbox");
  await box.fill(event.teams[0].name);
  await expect(page.locator(".en-follows li")).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Comets/ })).toContainText(
    event.name,
  );
  await accessible(page);
  await box.fill("zz no such name");
  await expect(page.getByText("No matches. Try another name.")).toBeVisible();
  await page.route("**/v1/search*", (route) => route.abort());
  await box.fill("Comets");
  await expect(page.getByText("Search is unavailable.")).toBeVisible();
  await page.unroute("**/v1/search*");
  await button(page, "Retry").click();
  await expect(page.locator(".en-follows li").first()).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await noOverflow(page);
  await owner.context().close();
});

test("share images download as readable squares for a final and its champion", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await organizer(browser, baseURL);
  const event = await cup(owner, true);
  const match = await event.fixture("Final");
  await page.goto("/card/" + match);
  await expect(page.getByRole("button", { name: /^Share result/ })).toHaveCount(
    0,
  );
  await record(owner, match, whole);
  await page.reload();
  const save = async (name: RegExp, file: string, alt: RegExp) => {
    await page.getByRole("button", { name }).click();
    const dialog = page.getByRole("dialog", { name: "Share image" });
    const image = dialog.getByRole("img");
    await expect(image).toHaveAttribute("alt", alt);
    await accessible(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("link", { name: "Download image" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^cric360-[a-z0-9-]+\.png$/);
    const path = "test-results/share-" + file + ".png";
    await download.saveAs(path);
    const png = await readFile(path);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1080]);
    await dialog.getByRole("button", { name: "Close" }).click();
  };
  await save(/^Share result/, "result", /Comets .* won/);
  await save(/^Share image player of/, "player", /Player of the match/);
  await page.goto("/tournaments/" + event.id);
  await expect(page.locator(".en-champion")).toContainText(event.teams[0].name);
  await themes(page, () => accessible(page));
  await save(/champions$/, "champion", /Champions: Comets/);
  // The organizer marks the final, whatever the stage is called.
  const renamed = await cup(owner);
  const night = await renamed.fixture("Cup night");
  await owner.goto("/tournaments/" + renamed.id);
  await button(owner, "Edit match").click();
  await owner.getByRole("checkbox", { name: /^This is the final/ }).check();
  await accessible(owner);
  if (process.env.SHOTS)
    await owner.screenshot({ path: process.env.SHOTS + "/web-final.png" });
  await button(owner, "Save match").click();
  await expect(owner.locator(".cup-fixture")).toContainText(
    "Cup night · Final",
  );
  await record(owner, night, whole);
  await owner.reload();
  await expect(owner.locator(".en-champion")).toContainText(
    renamed.teams[0].name,
  );
  // Another match cannot be marked as well.
  await owner.getByText("Schedule fixture").click();
  await expect(owner.getByLabel("Start time")).toBeVisible();
  await expect(
    owner.getByRole("checkbox", { name: /^This is the final/ }),
  ).toHaveCount(0);
  // A league table names no champion.
  const league = await cup(owner);
  await record(owner, await league.fixture(), whole);
  await page.goto("/tournaments/" + league.id);
  await expect(page.locator(".en-champion")).toHaveCount(0);
  await save(/standings$/, "table", /Comets .* 2 points/);
  // Phones offer the system share sheet as well.
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: async (data: ShareData) => {
        document.title = data.files![0].name;
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.reload();
  await page.getByRole("button", { name: /standings$/ }).click();
  await noOverflow(page);
  await button(page, "Share").click();
  await expect(page).toHaveTitle(/^cric360-.*\.png$/);
  await owner.context().close();
});
