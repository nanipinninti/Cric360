import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { first, noOverflow, record, second, send, setup } from "../e2e/helpers";

// Another account, used through the API only.
async function other(browser: Browser, baseURL?: string) {
  const page = await browser.newPage({ baseURL });
  await send(page, "/auth/demo", { identity: "other" });
  return page;
}
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .disableRules([
      "region",
      "scrollable-region-focusable",
      "landmark-one-main",
      "page-has-heading-one",
      "label-content-name-mismatch",
    ])
    .analyze();
  expect(violations.map((v) => [v.id, v.nodes[0].html])).toEqual([]);
}
const open = (
  p: Page,
  role: "link" | "tab" | "button",
  name: string | RegExp,
) =>
  p
    .getByRole(role, { name, exact: true })
    .and(p.locator(":not([inert] *)"))
    .last();
const press = (p: Page, name: string | RegExp) =>
  open(p, "button", name).click();
// Pictures for the reviewer, only when asked for.
async function shot(page: Page, name: string, height = 780) {
  if (!process.env.SHOTS) return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height });
  // Dialogs fade in.
  await page.waitForTimeout(600);
  await page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" });
  await page.setViewportSize(size);
}
async function signIn(p: Page, who: string) {
  await p.goto("/signin");
  await press(p, who);
  await expect(open(p, "button", /^Open account for/)).toBeVisible();
}
async function narrow(p: Page) {
  const size = p.viewportSize()!;
  await p.setViewportSize({ width: 360, height: 740 });
  await noOverflow(p);
  await p.setViewportSize(size);
}
async function theme(p: Page, look: "light" | "dark") {
  await p.evaluate((v) => localStorage.setItem("theme", v), look);
  await p.reload();
}
const dots = (n: number) => Array.from({ length: n }, () => ({}));

test("match analysis shows known deliveries, follows a new ball and keeps working offline", async ({
  page,
  browser,
  baseURL,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  const o = await other(browser, baseURL);
  const { id } = await send(o, "/quick", setup(2));
  await page.goto("/card/" + id);
  await expect(page.getByRole("heading", { name: "Scorecard" })).toBeVisible();
  // Nothing was bowled, so there is nothing to analyse.
  await expect(page.getByRole("tab", { name: "Analysis" })).toHaveCount(0);
  await record(o, id, [...first, ...second]);
  await page.reload();
  await open(page, "tab", "Analysis").click();
  // 28 in the first innings leaves 18 from six balls.
  await expect(page.getByLabel("Target 29", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Still needed 18 from 6 balls")).toBeVisible();
  await expect(page.getByLabel("Required run rate 18.00")).toBeVisible();
  const chart = page.getByRole("img", { name: /^Score progression/ });
  await expect(chart).toHaveAttribute(
    "aria-label",
    "Score progression. Comets 28 for 1, Ravens 11 for 1",
  );
  // 4, 1, 6, a wicket, 2 wides with 1 extra, 0 and 2, then 4, 1, 0, 0, 6, 1.
  await expect(
    page.getByRole("img", { name: "Comets runs per over: 16, 12" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Run rate. Comets 14.00, Ravens 11.00" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", {
      name: /^Runs by direction: .*Midwicket 1 from 1 shot, Long on 6 from 1 shot, .*Cover 4 from 1 shot/,
    }),
  ).toBeVisible();
  await expect(page.getByText(/^3 of 12 shots recorded/)).toBeVisible();
  await expect(
    page.getByLabel("Over 1, Finn, Runs 16, Wkts 1, Score 16/1, Rate 16.00"),
  ).toBeVisible();
  // A finger on the chart asks for the nearest value.
  const { width } = (await chart.boundingBox())!;
  await chart.click({ position: { x: width - 16, y: 100 } });
  await expect(page.getByText("28 (2.0 ov)")).toBeVisible();
  await narrow(page);
  await shot(page, "analysis-light", 3000);
  for (const look of ["light", "dark"] as const) {
    await theme(page, look);
    await open(page, "tab", "Analysis").click();
    await expect(chart).toBeVisible();
    await accessible(page);
  }
  await shot(page, "analysis-dark", 3000);
  await record(o, id, [{ runs: 6, bowler: 1 }], 19);
  await expect(chart).toHaveAttribute("aria-label", /Ravens 17 for 1/, {
    timeout: 9000,
  });
  await page.route("**/v1/**", (r) => r.abort());
  await expect(page.getByText(/Showing the last saved update/)).toBeVisible({
    timeout: 9000,
  });
  await expect(chart).toHaveAttribute("aria-label", /Ravens 17 for 1/);
  expect(failures).toEqual([]);
  await o.close();
});

test("the owner chooses player of the match once, and a spectator cannot", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await record(page, id, [...first.slice(0, 7), ...dots(6)]);
  await page.goto("/card/" + id);
  await expect(
    page.getByText("Ravens, recommended with 20 award points"),
  ).toBeVisible();
  await narrow(page);
  await shot(page, "award");

  await press(page, "Change player of the match");
  const save = page.getByRole("button", { name: "Save award" });
  await expect(save).toBeDisabled();
  await page.getByRole("radio", { name: "Hal, Ravens" }).click();
  // It becomes a dialog when it has faded in.
  await expect(page.getByRole("dialog")).toBeVisible();
  await accessible(page);
  await shot(page, "award-choose");
  // The answer is lost after the server saved the choice. Trying again adds
  // no second decision, and neither does a double tap.
  let sent = 0;
  await page.route("**/award", async (r) => {
    if (r.request().method() !== "POST") return r.continue();
    if (sent++) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await save.dblclick();
  await expect(page.getByText(/^Connection lost, so this may/)).toBeVisible();
  expect(sent).toBe(1);
  await save.click();
  await expect(page.getByText("Ravens, chosen by the organizer")).toBeVisible();
  await expect(save).toHaveCount(0);
  await page.unroute("**/award");
  const award = async () =>
    (await page.request.get("/v1/quick/" + id + "/award")).json();
  expect(await award()).toMatchObject({
    version: 1,
    chosen: { side: 1, slot: 2 },
  });

  // Somebody else decided meanwhile. This is said, then this page can go on.
  await press(page, "Change player of the match");
  await send(page, "/quick/" + id + "/award", {
    version: 1,
    player: { side: 0, slot: 0 },
  });
  await page.getByRole("radio", { name: "Dev, Comets" }).click();
  await save.click();
  await expect(page.getByText(/^Award changed\./)).toBeVisible();
  await expect(async () => {
    if (await save.count()) await save.click({ timeout: 1000 });
    await expect(save).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  expect(await award()).toMatchObject({ chosen: { side: 0, slot: 3 } });

  // A spectator reads it, shares it and cannot change it.
  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto("/card/" + id);
  await expect(
    guest.getByText("Comets, chosen by the organizer"),
  ).toBeVisible();
  await expect(guest.getByRole("button", { name: /^Change/ })).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "Link players" })).toHaveCount(
    0,
  );
  await press(guest, "Share result");
  await expect(
    guest.getByRole("img", {
      name: "Result. 1 over a side. Comets won by 16 runs. Comets 16/1, Ravens 0/0",
    }),
  ).toBeVisible();
  await expect(guest.getByRole("dialog")).toBeVisible();
  await narrow(guest);
  await accessible(guest);
  await shot(guest, "share-result");
  await press(guest, "Close");
  await press(guest, "Share image, player of the match");
  // Dev never batted, so the picture has no row of zeros.
  await expect(
    guest.getByRole("img", {
      name: /^Player of the match\. Comets v Ravens\. Dev, Comets\./,
    }),
  ).toBeVisible();
  await shot(guest, "share-player");
  await press(guest, "Close");

  // Without the award no old or guessed name is shown.
  await guest.route("**/award", (r) => r.abort());
  await guest.reload();
  await expect(
    guest.getByText("Player of the match could not load."),
  ).toBeVisible();
  await guest.unroute("**/award");
  await press(guest, "Retry");
  await expect(
    guest.getByText("Comets, chosen by the organizer"),
  ).toBeVisible();
  await guest.context().close();
});

test("a linked private player sees career figures that nobody else can", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  const { user } = await (await page.request.get("/v1/session")).json();
  const profile = {
    name: "Private Person",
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
  await send(page, "/profile", profile, "put");
  await page.goto("/settings");
  await open(page, "link", /My statistics/).click();
  await expect(page).toHaveURL("/player/" + user.id);
  await expect(page.getByText(/^No linked matches yet\./)).toBeVisible();
  await press(page, "Show my code");
  const code = await page.getByText(/^[2-9A-Z]{10}$/).innerText();

  const owner = await (await browser.newContext({ baseURL })).newPage();
  await signIn(owner, "Other");
  const short = (await send(owner, "/quick", setup(1))).id;
  const long = (await send(owner, "/quick", setup(2))).id;
  await owner.goto("/quick/" + short);
  await press(owner, "Link players");
  await press(owner, "Player in this match, Choose player");
  await owner.getByRole("radio", { name: "Ari, Comets" }).click();
  await owner.getByLabel("Player code").fill("NOTACODE22");
  await press(owner, "Link player");
  await expect(owner.getByText(/^No player has this code/)).toBeVisible();
  await owner.getByLabel("Player code").fill(code.toLowerCase());
  await press(owner, "Link player");
  await expect(owner.getByText("Ari, Comets")).toBeVisible();
  await narrow(owner);
  await accessible(owner);
  await shot(owner, "link-players");
  await press(owner, "Close");
  await record(owner, short, first.slice(0, 7));
  await send(owner, "/quick/" + long + "/players", { side: 0, slot: 0, code });
  await record(owner, long, [{ runs: 6 }]);
  // After the first ball, removing an account says what is lost.
  await owner.goto("/quick/" + long);
  await press(owner, "Link players");
  await expect(owner.getByLabel("Player code")).toHaveCount(0);
  await press(owner, "Remove Ari");
  await expect(owner.getByText(/cannot be linked again/)).toBeVisible();
  await press(owner, "Keep");
  await expect(owner.getByText("Ari, Comets")).toBeVisible();

  // Private: no page, no figures, no name or id beside the match.
  await owner.goto("/player/" + user.id);
  await expect(owner.getByText(/private or unavailable/)).toBeVisible();
  await expect(owner.getByText("Private Person")).toHaveCount(0);
  const career = "/v1/players/" + user.id + "/career";
  expect((await owner.request.get(career)).status()).toBe(404);
  const guest = await browser.newContext({ baseURL });
  const seen = await guest.request.get("/v1/quick/" + short + "/players");
  expect(await seen.json()).toEqual([]);
  await guest.close();
  expect(
    await owner.evaluate(
      (secret) =>
        Object.values(localStorage).filter((v) => v.includes(secret)).length,
      "Private Person",
    ),
  ).toBe(0);

  // The player: 4 and 1 in the short match, 6 in the long one.
  await page.reload();
  const runs = (n: number) =>
    page.getByLabel(`Batting, Runs ${n}`, { exact: true });
  await expect(runs(11)).toBeVisible();
  await expect(page.getByText("2 matches", { exact: true })).toBeVisible();
  await accessible(page);
  await narrow(page);
  await shot(page, "career", 3000);
  const format = async (from: string, to: string) => {
    await press(page, "Format, " + from);
    await page.getByRole("radio", { name: to, exact: true }).click();
  };
  await format("All formats", "2 overs");
  await expect(runs(6)).toBeVisible();
  await expect(runs(11)).toHaveCount(0);
  // A filter that cannot load never shows the earlier figures as its own.
  await page.route("**/career?*", (r) => r.abort());
  await format("2 overs", "1 over");
  await expect(page.getByText(/Can't reach Cric360/)).toBeVisible();
  await expect(page.getByLabel(/^Batting, Runs/)).toHaveCount(0);
  await page.unroute("**/career?*");
  await press(page, "Try again");
  await expect(runs(5)).toBeVisible();
  // Removing the only match behind a filter returns to every match.
  await format("1 over", "2 overs");
  await expect(runs(6)).toBeVisible();
  await press(page, "Remove Comets v Ravens");
  await expect(page.getByText(/You cannot link it again/)).toBeVisible();
  await press(page, "Remove match");
  await expect(runs(5)).toBeVisible();
  await expect(open(page, "button", "Format, All formats")).toBeVisible();
  await expect(page.getByText("1 match", { exact: true })).toBeVisible();

  // Once public, everybody can read the figures and nobody the code.
  await send(page, "/profile", { ...profile, visible: true }, "put");
  await owner.reload();
  await expect(
    owner.getByLabel("Batting, Runs 5", { exact: true }),
  ).toBeVisible();
  await expect(owner.getByText("Your player code")).toHaveCount(0);
  await expect(owner.getByRole("button", { name: /^Remove/ })).toHaveCount(0);
  await owner.context().close();
});

test("tournament leaders, awards and pictures from known deliveries", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const name = "Figures Cup " + randomUUID().slice(0, 4);
  const cup = (
    await send(page, "/tournaments", { name, format: "league", overs: 1 })
  ).id;
  const path = "/tournaments/" + cup;
  const teams: string[] = [];
  for (const team of setup(1).teams) {
    const { id } = await send(page, path + "/entries", {
      kind: "team",
      ...team,
      email: randomUUID() + "@example.invalid",
    });
    await send(page, `${path}/entries/${id}/review`, { status: "approved" });
    teams.push(id);
  }
  const fixture = await send(page, path + "/fixtures", {
    home: teams[0],
    away: teams[1],
    stage: "League",
    startsAt: "2031-02-01T10:00:00.000Z",
    knockout: false,
  });
  await page.goto(path);
  await press(page, "Statistics and awards");
  await expect(page).toHaveURL("/stats/" + cup);
  await expect(page.getByText("No statistics yet")).toBeVisible();
  await record(page, fixture.id, [...first.slice(0, 7), ...dots(6)]);
  await press(page, "Refresh");
  await expect(page.getByText("Ravens, 20 award points").first()).toBeVisible();
  // Bex: 1 became 6 with the third ball. The order follows runs.
  const rows = page.getByLabel(/, M 1, Inn 1, Runs /);
  await expect(rows.first()).toHaveAttribute(
    "aria-label",
    /^Bex, Comets, M 1, Inn 1, Runs /,
  );
  await narrow(page);
  await shot(page, "stats", 3000);
  await open(page, "tab", "Bowling").click();
  await expect(
    page.getByLabel(
      "Finn, Ravens, M 1, Overs 1.0, Runs 16, Wkts 1, Best 1/16, Avg 16.00, Econ 16.00",
    ),
  ).toBeVisible();
  await open(page, "tab", "Fielding").click();
  await expect(
    page.getByLabel(
      "Hal, Ravens, M 1, Catches 1, Run-outs 0, Stumpings 0, Total 1",
    ),
  ).toBeVisible();

  await press(page, "Change Player of the tournament");
  await page.getByRole("radio", { name: "Dev, Comets" }).click();
  await press(page, "Save award");
  await expect(page.getByText("Comets, chosen by the organizer")).toBeVisible();
  for (const look of ["light", "dark"] as const) {
    await theme(page, look);
    await expect(
      page.getByText("Comets, chosen by the organizer"),
    ).toBeVisible();
    await accessible(page);
  }
  await shot(page, "stats-dark", 3000);

  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto("/stats/" + cup);
  await expect(
    guest.getByText("Comets, chosen by the organizer"),
  ).toBeVisible();
  await expect(guest.getByRole("button", { name: /^Change/ })).toHaveCount(0);
  await guest.route("**/v1/**", (r) => r.abort());
  await press(guest, "Refresh");
  await expect(guest.getByText(/Showing the last saved update/)).toBeVisible();
  await expect(
    guest.getByText("Comets, chosen by the organizer"),
  ).toBeVisible();
  await guest.unroute("**/v1/**");
  await press(guest, "Refresh");
  await expect(guest.getByText(/Showing the last saved/)).toHaveCount(0);

  await guest.goto(path);
  await press(guest, "Share image, League standings");
  await expect(
    guest.getByRole("img", {
      name: `Standings. ${name}. Comets 2 points, Ravens 0 points`,
    }),
  ).toBeVisible();
  await shot(guest, "share-table");
  // A browser cannot hand over a file. It says so and stays usable.
  await press(guest, "Share");
  await expect(guest.getByText("Sharing did not open. Try again.")).toBeVisible(
    { timeout: 12_000 },
  );
  await press(guest, "Close");
  await noOverflow(guest);
  await shot(guest, "cup");
  await guest.context().close();
});

test("the award follows the last ball and a correction at once, and two organizers cannot overwrite each other", async ({
  page,
}) => {
  test.slow();
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  const over = [...dots(5), { runs: 6 }];
  await record(page, id, [...over, { runs: 4 }, ...dots(4)]);
  await page.goto("/quick/" + id);
  await expect(open(page, "button", "Link players")).toHaveCount(0);
  const choice = page.getByText(/recommended with/);
  await open(page, "button", "0").click();
  // Nobody waits for the next minute's reading.
  await expect(choice).toBeVisible({ timeout: 9000 });

  await press(page, "Change player of the match");
  await page.getByRole("radio", { name: "Cole" }).click();
  // Somebody else decides, and this phone happens to read that.
  const award = "/v1/quick/" + id + "/award";
  const before = await (await page.request.get(award)).json();
  const theirs = { side: 1, slot: 0 };
  await send(page, "/quick/" + id + "/award", {
    version: before.version,
    player: theirs,
  });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    const read = document.dispatchEvent(new Event("visibilitychange"));
    return read;
  });
  await page.waitForTimeout(1500);
  await press(page, "Save award");
  await expect(page.getByText(/^Award changed\./)).toBeVisible();
  expect((await (await page.request.get(award)).json()).chosen).toMatchObject(
    theirs,
  );
  // After reading that, the choice is free again.
  await press(page, "Save award");
  await expect(page.getByText(/chosen by the organizer/)).toBeVisible();
  // Their choice reads the same, so wait for the one that was just saved.
  await expect
    .poll(async () => (await (await page.request.get(award)).json()).chosen)
    .toMatchObject({ side: 0 });
});

test("linking players stays open through a lost connection, and rows are not disabled", async ({
  page,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await page.goto("/quick/" + id);
  await press(page, "Link players");
  await page.getByLabel("Player code").fill("NOTACODE22");
  await page.route("**/v1/**", (r) => r.abort());
  await page.waitForTimeout(6500);
  await expect(page.getByLabel("Player code")).toHaveValue("NOTACODE22");
  await page.unroute("**/v1/**");
  await page.goto("/card/" + id);
  await expect(page.getByLabel(/^Ari, /)).toBeVisible();
  await expect(page.locator('[aria-disabled="true"]')).toHaveCount(0);
});
