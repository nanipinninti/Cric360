import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });

async function signIn(page: Page, role: string) {
  await page.goto("/signin");
  await button(page, role).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
}
// Set up long matches through the API. The tests below act through the page.
async function send(
  page: Page,
  path: string,
  data: object,
  method: "post" | "put" = "post",
) {
  const { csrf } = await (await page.request.get("/v1/session")).json();
  const response = await page.request[method]("/v1" + path, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    data,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
const setup = (overs: number) => ({
  teams: [
    { name: "Comets", players: ["Ari", "Bex", "Cole", "Dev"] },
    { name: "Ravens", players: ["Finn", "Gio", "Hal", "Ivy"] },
  ],
  overs,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
});
const ball = (fields: object) => ({
  runs: 0,
  extra: "none",
  wicket: "none",
  bowler: 0,
  ...fields,
});
async function record(page: Page, id: string, balls: object[], from = 0) {
  for (const [i, fields] of balls.entries())
    await send(page, "/quick/" + id + "/changes", {
      revision: from + i,
      change: { id: randomUUID(), index: from + i, ball: ball(fields) },
    });
}
const first = [
  { runs: 4, shot: "cover" },
  { runs: 1, shot: "midwicket" },
  { runs: 6, shot: "longOn" },
  { wicket: "caught", fielder: 2 },
  { runs: 2, extra: "wide" },
  { runs: 0 },
  { runs: 2 },
  { runs: 4, bowler: 1 },
  { runs: 1, bowler: 1 },
  { runs: 0, bowler: 1 },
  { runs: 0, bowler: 1 },
  { runs: 6, bowler: 1 },
  { runs: 1, bowler: 1 },
];
const second = [
  { runs: 6, shot: "third" },
  { wicket: "bowled" },
  { runs: 1 },
  { runs: 0 },
  { runs: 4 },
  { runs: 0 },
];
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}
async function accessible(page: Page) {
  // Colours fade between themes. Measure them once they have settled.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => [v.id, v.nodes[0].html])).toEqual([]);
}

test("a scorer adds a shot direction and fielder without slowing a basic ball", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  const latest = async () =>
    (await (await page.request.get("/v1/quick/" + id)).json()).changes;
  await page.goto("/quick/" + id);
  // One tap still records a ball, with no direction attached.
  await button(page, "1").click();
  await expect.poll(latest).toHaveLength(1);
  expect((await latest())[0].ball).not.toHaveProperty("shot");
  const toggle = page.getByRole("button", { name: "Shot direction" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await button(page, "Cover").click();
  await expect(button(page, "Cover")).toHaveAttribute("aria-pressed", "true");
  await button(page, "4").click();
  await expect.poll(latest).toHaveLength(2);
  expect((await latest())[1].ball).toMatchObject({ runs: 4, shot: "cover" });
  // The choice belongs to one ball. A wide cannot carry it.
  await expect(button(page, "Cover")).toHaveAttribute("aria-pressed", "false");
  await button(page, "Point").click();
  await button(page, "Wide").click();
  await expect.poll(latest).toHaveLength(3);
  expect((await latest())[2].ball).not.toHaveProperty("shot");
  await button(page, "Wicket").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Fielder (optional)")).toHaveCount(0);
  await dialog.getByLabel("Dismissal").selectOption("caught");
  await dialog.getByLabel("Fielder (optional)").selectOption({ label: "Hal" });
  await dialog
    .getByLabel("Shot direction (optional)")
    .selectOption({ label: "Long on" });
  await button(page, "Record ball").click();
  await expect.poll(latest).toHaveLength(4);
  await expect(page.getByText("Caught by Hal, bowled by Finn")).toBeVisible();
  // Correcting the dismissal removes a fielder that no longer fits.
  await page.getByRole("button", { name: /Edit last/ }).click();
  await dialog.getByLabel("Dismissal").selectOption("bowled");
  await button(page, "Save correction").click();
  await expect.poll(latest).toHaveLength(5);
  expect((await latest())[4].ball).toEqual(ball({ wicket: "bowled" }));
  await expect(page.getByText("Bowled by Finn")).toBeVisible();
});

test("a spectator reads the analysis with a mouse, keyboard and small screens", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(2));
  await record(page, id, [...first, ...second]);
  const context = await browser.newContext({ baseURL });
  const card = await context.newPage();
  await card.goto("/card/" + id);
  const scorecard = button(card, "Scorecard");
  await scorecard.focus();
  await card.keyboard.press("ArrowRight");
  await expect(button(card, "Analysis")).toBeFocused();
  await card.keyboard.press("Enter");
  await expect(card.getByText("Required run rate")).toBeVisible();
  // 28 in the first innings leaves 18 from six balls.
  await expect(card.locator(".st-now")).toContainText("29");
  await expect(card.locator(".st-now")).toContainText("18.00");
  const chart = card.getByRole("img", { name: /Score progression/ });
  await expect(chart).toHaveAttribute(
    "aria-label",
    "Score progression. Comets 28 for 1, Ravens 11 for 1",
  );
  await chart.hover();
  await expect(card.locator(".st-tip")).toContainText("Comets");
  await expect(
    card.getByText("3 of 12 shots recorded", { exact: false }),
  ).toBeVisible();
  await expect(
    card.getByRole("table", { name: "Comets over summary" }),
  ).toContainText("16/1");
  for (const theme of ["light", "dark"]) {
    await card.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await accessible(card);
  }
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
  ]) {
    await card.setViewportSize({ width, height });
    await noOverflow(card);
  }
  // A new ball reaches an open analysis without a reload.
  await record(page, id, [{ runs: 6, bowler: 1 }], 19);
  await expect(chart).toHaveAttribute("aria-label", /Ravens 17 for 1/, {
    timeout: 15000,
  });
  await context.close();
});

test("an owner overrides player of the match and a spectator cannot", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await record(page, id, [
    ...first.slice(0, 7),
    ...Array.from({ length: 6 }, () => ({})),
  ]);
  await page.goto("/card/" + id);
  const award = page.locator(".aw-match");
  await expect(award).toContainText("Finn");
  await expect(award).toContainText("recommended with 20 award points");
  await award.getByRole("button", { name: /Change/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(button(page, "Save award")).toBeDisabled();
  await dialog.getByLabel("Player").selectOption({ label: "Hal" });
  await accessible(page);
  // A failed save keeps the choice so the owner can retry it.
  await page.route("**/award", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await button(page, "Save award").click();
  await expect(dialog.getByRole("alert")).toContainText("Connection");
  await page.unroute("**/award");
  await button(page, "Save award").click();
  await expect(dialog).toHaveCount(0);
  await expect(award).toContainText("chosen by the organizer");
  const context = await browser.newContext({ baseURL });
  const other = await context.newPage();
  await other.goto("/card/" + id);
  await expect(other.locator(".aw-match")).toContainText("Hal");
  await expect(other.locator(".aw-match").getByRole("button")).toHaveCount(0);
  // A choice saved elsewhere is reported once, then this page can continue.
  await send(page, "/quick/" + id + "/award", {
    version: 1,
    player: { side: 0, slot: 0 },
  });
  await award.getByRole("button", { name: /Change/ }).click();
  await dialog.getByLabel("Player").selectOption({ label: "Dev" });
  await button(page, "Save award").click();
  await expect(dialog.getByRole("alert")).toContainText("Award changed");
  await expect(async () => {
    await button(page, "Save award").click({ timeout: 1000 });
    await expect(dialog).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(award).toContainText("Dev");
  await other.route("**/award", (route) => route.abort());
  await other.reload();
  await expect(
    other.getByText("Player of the match could not load."),
  ).toBeVisible();
  await other.unroute("**/award");
  await button(other, "Retry").click();
  await expect(other.locator(".aw-match")).toContainText("Dev");
  await context.close();
});

test("a player shares a code, fills career figures and leaves a match", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  const session = await (await page.request.get("/v1/session")).json();
  await send(
    page,
    "/profile",
    {
      name: "Arun Rao",
      nickname: "",
      location: "",
      batting: "",
      bowling: "",
      playingRole: "",
      jersey: "",
      dob: "",
      visible: false,
      photoPublic: false,
    },
    "put",
  );
  await page.goto("/settings");
  await page.getByRole("link", { name: /My statistics/ }).click();
  await expect(page.getByRole("heading", { name: "Arun Rao" })).toBeVisible();
  await expect(page.getByText("No linked matches yet.")).toBeVisible();
  await button(page, "Show my code").click();
  const code = await page.locator(".st-code output").innerText();
  const context = await browser.newContext({ baseURL });
  const owner = await context.newPage();
  await signIn(owner, "Other");
  const { id } = await send(owner, "/quick", setup(1));
  const longer = await send(owner, "/quick", setup(2));
  await owner.goto("/quick/" + id);
  await button(owner, "Link players").click();
  const dialog = owner.getByRole("dialog");
  await dialog
    .getByLabel("Player in this match")
    .selectOption({ label: "Ari" });
  await dialog.getByLabel("Player code").fill("NOTACODE22");
  await button(owner, "Link player").click();
  await expect(dialog.getByRole("alert")).toContainText("No player has this");
  await dialog.getByLabel("Player code").fill(code.toLowerCase());
  await button(owner, "Link player").click();
  await expect(dialog.getByText("Ari, Comets")).toBeVisible();
  await accessible(owner);
  await dialog.getByRole("button", { name: "Close" }).click();
  await record(owner, id, first.slice(0, 7));
  await send(owner, "/quick/" + longer.id + "/players", {
    side: 0,
    slot: 0,
    code,
  });
  await record(owner, longer.id, [{ runs: 6 }]);
  // Once play has started, removing an account needs a second step.
  await owner.goto("/quick/" + longer.id);
  await button(owner, "Link players").click();
  await dialog.getByRole("button", { name: /^Remove/ }).click();
  await expect(dialog.getByText(/cannot be linked again/)).toBeVisible();
  await dialog.getByRole("button", { name: "Keep" }).click();
  await expect(dialog.getByText("Ari, Comets")).toBeVisible();
  // A private profile never appears beside the public name.
  await owner.goto("/card/" + id);
  await expect(
    owner.getByText("Caught by Hal", { exact: false }),
  ).toBeVisible();
  await expect(owner.locator('a[href^="/player/"]')).toHaveCount(0);
  await owner.goto("/player/" + session.user.id);
  await expect(
    owner.getByText("This profile is private or unavailable."),
  ).toBeVisible();
  await page.reload();
  const batting = page.getByRole("region", { name: "Batting", exact: true });
  await expect(batting).toContainText("Runs11");
  await page
    .getByRole("combobox", { name: "Format" })
    .selectOption({ label: "2 overs" });
  await expect(batting).toContainText("Runs6");
  // A filter that cannot load never shows the earlier figures as its own.
  await page.route("**/career?*", (route) => route.abort());
  await page
    .getByRole("combobox", { name: "Format" })
    .selectOption({ label: "1 over" });
  await expect(page.getByRole("alert")).toContainText("Connection");
  await expect(batting).toHaveCount(0);
  await page.unroute("**/career?*");
  await button(page, "Retry").click();
  await expect(batting).toContainText("Runs5");
  // Removing the only match behind a filter returns to every match.
  await page
    .getByRole("combobox", { name: "Format" })
    .selectOption({ label: "2 overs" });
  await expect(batting).toContainText("Runs6");
  await page.getByRole("button", { name: /^Remove/ }).click();
  await button(page, "Remove match").click();
  await expect(batting).toContainText("Runs5");
  await page
    .getByRole("combobox", { name: "Format" })
    .selectOption({ label: "1 over" });
  await expect(page.getByText("1 match", { exact: true })).toBeVisible();
  await accessible(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await noOverflow(page);
  await page.getByRole("button", { name: /^Remove/ }).click();
  await button(page, "Remove match").click();
  await expect(page.getByText("No linked matches yet.")).toBeVisible();
  await context.close();
});

test("tournament leaders and awards update, recover and stay read-only for spectators", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const cup = await send(page, "/tournaments", {
    name: "Stats Cup " + randomUUID().slice(0, 6),
    format: "league",
    overs: 1,
  });
  const path = "/tournaments/" + cup.id;
  const teams = [];
  for (const { name, players } of setup(1).teams) {
    const entry = await send(page, path + "/entries", {
      kind: "team",
      name,
      players,
      email: randomUUID() + "@example.invalid",
    });
    await send(page, path + "/entries/" + entry.id + "/review", {
      status: "approved",
    });
    teams.push(entry.id);
  }
  const fixture = await send(page, path + "/fixtures", {
    home: teams[0],
    away: teams[1],
    stage: "League",
    startsAt: "2031-02-01T10:00:00.000Z",
    knockout: false,
  });
  const stats = "/stats/" + cup.id;
  await page.goto(path);
  await page.getByRole("link", { name: "Statistics and awards" }).click();
  await expect(page).toHaveURL(stats);
  await expect(
    page.getByRole("heading", { name: "No statistics yet" }),
  ).toBeVisible();
  await record(page, fixture.id, [
    ...first.slice(0, 7),
    ...Array.from({ length: 6 }, () => ({})),
  ]);
  await button(page, "Refresh").click();
  const lead = page.locator(".aw-lead");
  await expect(lead).toContainText("Finn");
  const table = page.getByRole("table", { name: "batting statistics" });
  await expect(table.getByRole("row").nth(1)).toContainText("Bex");
  await button(page, "Fielding").click();
  await expect(
    page.getByRole("table", { name: "fielding statistics" }),
  ).toContainText("Hal");
  await lead.getByRole("button", { name: /Change/ }).click();
  await page
    .getByRole("combobox", { name: "Player" })
    .selectOption({ label: "Dev" });
  await button(page, "Save award").click();
  await expect(lead).toContainText("Dev");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    await accessible(page);
  }
  for (const [width, height] of [
    [320, 568],
    [768, 1024],
  ]) {
    await page.setViewportSize({ width, height });
    await noOverflow(page);
    await accessible(page);
  }
  const context = await browser.newContext({ baseURL });
  const visitor = await context.newPage();
  await visitor.goto(stats);
  await expect(visitor.locator(".aw-lead")).toContainText("chosen by");
  await expect(visitor.getByRole("button", { name: /Change/ })).toHaveCount(0);
  await visitor.route("**/stats", (route) => route.abort());
  await button(visitor, "Refresh").click();
  await expect(visitor.getByRole("alert")).toContainText(
    "Showing last known statistics.",
  );
  await expect(visitor.locator(".aw-lead")).toContainText("Dev");
  await visitor.unroute("**/stats");
  await button(visitor, "Refresh").click();
  await expect(visitor.getByRole("alert")).toHaveCount(0);
  await context.close();
});
