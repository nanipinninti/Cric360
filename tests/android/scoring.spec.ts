import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { first, noOverflow, record, second, send, setup } from "../e2e/helpers";

const signIn = async (page: Page, identity: string) =>
  void (await send(page, "/auth/demo", { identity }));
// The browser build keeps earlier pages behind the open one, switched off.
const here = (p: Page) => p.locator(":not([inert] *)");
const key = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: true }).and(here(p)).last();
const pick = (p: Page, name: string | RegExp) =>
  p.getByRole("radio", { name, exact: true }).and(here(p)).last();
const field = (p: Page, name: string) =>
  p.getByRole("textbox", { name }).and(here(p)).last();
const text = (p: Page, what: string | RegExp) =>
  p.getByText(what).and(here(p)).last();
const score = async (p: Page, id: string) =>
  (await (await p.request.get("/v1/quick/" + id)).json()) as {
    changes: {
      index: number;
      ball: { runs: number; bowler: number; batters?: number[] };
    }[];
    setup: { toss?: object; teams: { captain?: number; players: string[] }[] };
  };
const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" })
    : undefined;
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
// Nobody bats until the scorer names them.
const sendIn = async (p: Page, label: string, name: string) =>
  p
    .getByRole("radiogroup", { name: label })
    .and(here(p))
    .getByRole("radio", { name, exact: true })
    .click();
const open = async (p: Page, striker: string, other: string) => {
  await sendIn(p, "On strike", striker);
  await sendIn(p, "Other batter", other);
};
const skipToss = (p: Page) => key(p, /^Skip toss/).click();

test("a quick match from its teams to a corrected score", async ({ page }) => {
  test.slow();
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  await page.goto("/quick");
  await expect(text(page, "Sign in to score a match.")).toBeVisible();
  await signIn(page, "player");
  await page.goto("/quick");
  await key(page, "Create match").click();
  await expect(text(page, "Check the fields marked in red.")).toBeVisible();
  for (const [side, name, players] of [
    ["A", "Night Owls", ["Ina", "Uma", "Omi"]],
    ["B", "Early Birds", ["Finn", "Gio", "Hal"]],
  ] as const) {
    await field(page, "Team " + side).fill(name);
    const list = page.getByLabel(`Team ${side} players`);
    for (const [i, player] of players.entries()) {
      if (i === 2) await list.getByText("Add player").click();
      await list.getByPlaceholder("Name").nth(i).fill(player);
    }
  }
  const owls = page.getByLabel("Team A players");
  await owls.getByRole("button", { name: "Actions for Player 2" }).click();
  await owls.getByText("Make captain").click();
  await expect(owls.getByText("Captain", { exact: true })).toBeVisible();
  await key(page, "Save squad A").click();
  await expect(text(page, "Squad saved privately.")).toBeVisible();
  await field(page, "Overs").fill("0");
  await key(page, "Create match").click();
  await expect(text(page, "Enter 1 to 50.")).toBeVisible();
  await field(page, "Overs").fill("2");
  await accessible(page);
  await noOverflow(page);
  await shot(page, "quick-new");
  await key(page, "Create match").dblclick();
  await expect(page).toHaveURL(/\/quick\/[\w-]{36}$/);
  const id = page.url().split("/").at(-1)!;
  // This player also has matches from other journeys.
  const mine: { setup: { teams: { name: string }[] } }[] = await (
    await page.request.get("/v1/quick")
  ).json();
  expect(
    mine.filter((m) => m.setup.teams[0].name === "Night Owls"),
    "a double tap creates one match",
  ).toHaveLength(1);
  expect((await score(page, id)).setup.teams[0].captain).toBe(1);

  // The toss decides who bats, here the second team.
  await pick(page, "Night Owls").click();
  await pick(page, "Bowl first").click();
  await accessible(page);
  await shot(page, "quick-toss");
  await key(page, "Save · Early Birds bat first").click();
  await expect(
    text(page, "Night Owls won the toss and chose to bowl."),
  ).toBeVisible();

  // Nobody is named until the scorer does it.
  await expect(text(page, "Choose the two batters who start.")).toBeVisible();
  await expect(key(page, "0")).toHaveCount(0);
  await shot(page, "quick-bowler");
  await open(page, "Finn", "Gio");
  await expect(text(page, /^Choose who bowls over 1/)).toBeVisible();
  await pick(page, "Uma").click();
  await accessible(page);
  await noOverflow(page);
  await shot(page, "quick-pad");
  // Every button is above the bottom bar without scrolling.
  const bar = (await page.getByRole("tablist").last().boundingBox())!;
  await key(page, "4").click();
  await key(page, "1").click();
  await page.evaluate(() => scrollTo(0, 0));
  const wide = (await key(page, "Wide").boundingBox())!;
  expect(wide.y + wide.height).toBeLessThanOrEqual(bar.y);
  await shot(page, "quick-pad2");
  await key(page, "Wide").click();
  await expect(text(page, "Synced")).toBeVisible();
  await key(page, "Wicket").click();
  await pick(page, "Caught").click();
  await pick(page, "Omi").click();
  await expect(text(page, /Caught/)).toBeVisible();
  await accessible(page);
  await shot(page, "quick-wicket");
  await key(page, "Record ball").click();
  await expect(page.getByLabel(/Early Birds 6 for 1/)).toBeVisible();
  for (let i = 0; i < 3; i++) await key(page, "0").click();
  // Six legal balls. The same bowler may not go on.
  await expect(text(page, /^Choose who bowls over 2/)).toBeVisible();
  await expect(pick(page, "Uma, bowled the last over")).toBeDisabled();
  await key(page, /^Edit last/).click();
  await expect(key(page, "Save correction")).toBeDisabled();
  await pick(page, "3").click();
  await key(page, "Save correction").click();
  await expect(page.getByLabel(/Early Birds 9 for 1/)).toBeVisible();
  await expect(text(page, "Correction history")).toBeVisible();
  // An older ball is corrected from the scorecard.
  await key(page, /^Edit delivery 1\./).click();
  await pick(page, "6").click();
  await key(page, "Save correction").click();
  await expect(page.getByLabel(/Early Birds 11 for 1/)).toBeVisible();
  await expect(text(page, "Synced")).toBeVisible();
  const { changes } = await score(page, id);
  expect(changes.map((c) => [c.index, c.ball.runs])).toEqual([
    [0, 4],
    [1, 1],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
    [6, 0],
    [6, 3],
    [0, 6],
  ]);
  expect(new Set(changes.map((c) => c.ball.bowler))).toEqual(new Set([1]));
  await accessible(page);
  await noOverflow(page);
  await page.goto("/quick");
  await expect(
    page.getByRole("link", { name: /Night Owls v Early Birds/ }),
  ).toBeVisible();
  expect(failures).toEqual([]);
});

test("balls scored without a connection wait on the phone and are saved once", async ({
  page,
}) => {
  test.slow();
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(3));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await open(page, "Ari", "Bex");
  await pick(page, "Gio").click();
  await key(page, "1").click();
  await expect(text(page, "Synced")).toBeVisible();

  await page.route("**/v1/**", (r) => r.abort());
  await key(page, "2").click();
  await key(page, "4").click();
  await expect(text(page, "Offline · 2 pending")).toBeVisible();
  // The app was closed and opened again, still without a connection.
  await page.reload();
  await expect(text(page, "Offline · 2 pending")).toBeVisible();
  await expect(page.getByLabel(/7 for 0/)).toBeVisible();
  await key(page, "6").click();
  await shot(page, "quick-offline");
  await expect(text(page, "Offline · 3 pending")).toBeVisible();
  expect((await score(page, id)).changes).toHaveLength(1);

  // The connection returns, but the answer to the first ball gets lost.
  await page.unroute("**/v1/**");
  let lost = 0;
  await page.route("**/v1/quick/*/changes", async (r) => {
    if (lost++) return r.fallback();
    await r.fetch();
    await r.abort();
  });
  await expect(text(page, "Synced")).toBeVisible({ timeout: 20_000 });
  const { changes } = await score(page, id);
  expect(changes.map((c) => c.ball.runs)).toEqual([1, 2, 4, 6]);

  // Two very fast presses are two presses only when the score was seen.
  await key(page, "1").dblclick();
  await expect(text(page, "Synced")).toBeVisible();
  const after = (await score(page, id)).changes.length;
  expect([5, 6]).toContain(after);
  await expect(
    page.getByLabel(new RegExp(13 + after - 4 + " for 0")),
  ).toBeVisible();
});

test("two scorers, codes, a changed toss and an unsent ball after signing out", async ({
  page,
  browser,
  baseURL,
}) => {
  test.slow();
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(3));
  const helper = await (
    await browser.newContext({ baseURL, viewport: { width: 360, height: 780 } })
  ).newPage();
  await signIn(helper, "organizer");
  await helper.goto("/card/" + id);
  await key(helper, "Join as scorer").click();
  await expect(helper).toHaveURL("/quick/" + id);
  await expect(text(helper, /^You are watching/)).toBeVisible();
  await expect(key(helper, /^Skip toss/)).toHaveCount(0);
  await key(helper, "Join as scorer").click();
  await field(helper, "Scoring code").fill("WRONG");
  await key(helper, "Join match").click();
  await expect(text(helper, /^Invalid or expired code/)).toBeVisible();

  await page.goto("/quick/" + id);
  await key(page, "Scorer access").click();
  await key(page, "Generate code").click();
  const shown = page.getByLabel(/^Code( [0-9A-F]){10}$/);
  await expect(shown).toBeVisible();
  await accessible(page);
  await shot(page, "quick-code");
  const code = await shown.innerText();
  await key(page, "Close").last().click();
  await field(helper, "Scoring code").fill(code.toLowerCase());
  await key(helper, "Join match").click();
  await skipToss(helper);
  await open(helper, "Ari", "Bex");
  await pick(helper, "Gio").click();

  // The helper scores without a connection. Meanwhile the owner records a toss.
  await helper.route("**/v1/**", (r) => r.abort());
  await key(helper, "6").click();
  await expect(text(helper, "Offline · 1 pending")).toBeVisible();
  await pick(page, "Comets").click();
  await pick(page, "Bowl first").click();
  await key(page, /^Save · /).click();
  await expect(text(page, /won the toss and chose to bowl\.$/)).toBeVisible();
  await helper.unroute("**/v1/**");
  await expect(
    text(helper, /^The toss was recorded on another device/),
  ).toBeVisible({ timeout: 9000 });
  await expect(text(helper, /^Sync paused/)).toBeVisible();
  await expect(key(helper, "6")).toHaveCount(0);
  await accessible(helper);
  await shot(helper, "quick-conflict");
  expect((await score(page, id)).changes).toHaveLength(0);
  await key(helper, "Use server score").click();
  await key(helper, "Discard draft").click();
  await expect(text(helper, "Synced")).toBeVisible();

  // An unsent ball outlives signing out, and nobody else sees it.
  await open(page, "Finn", "Gio");
  await pick(page, "Ari").click();
  await expect(text(page, "Synced")).toBeVisible();
  await page.route("**/v1/quick/**", (r) => r.abort());
  await key(page, "4").click();
  await expect(text(page, "Offline · 1 pending")).toBeVisible();
  await page.goto("/settings");
  await key(page, "Sign out").click();
  await expect(text(page, "Sign in to see this page.")).toBeVisible();
  await page.unroute("**/v1/quick/**");
  await signIn(page, "other");
  await page.goto("/quick/" + id);
  await expect(text(page, /^You are watching/)).toBeVisible();
  await expect(page.getByLabel(/ 0 for 0/)).toBeVisible();
  await send(page, "/logout", {});
  await signIn(page, "player");
  await page.goto("/quick/" + id);
  await expect(page.getByLabel(/ 4 for 0/)).toBeVisible();
  await expect(text(page, "Synced")).toBeVisible();
  expect((await score(page, id)).changes).toHaveLength(1);

  // Removing access stops the helper at once.
  await key(page, "Scorer access").click();
  await key(page, "Revoke access").click();
  await key(page, "Remove access").click();
  await expect(text(page, "All scorers were removed.")).toBeVisible();
  await expect(text(helper, /^You are watching/)).toBeVisible({
    timeout: 9000,
  });
  await helper.close();
});

test("a finished match shows its result and can only be corrected", async ({
  page,
}) => {
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(2));
  await record(page, id, [
    ...first,
    ...second,
    ...Array.from({ length: 6 }, () => ({ bowler: 1 })),
  ]);
  await page.goto("/card/" + id);
  await key(page, "Correct score").click();
  await expect(text(page, "Synced")).toBeVisible();
  await expect(key(page, "Wicket")).toHaveCount(0);
  await expect(key(page, /^Edit delivery 1\./)).toBeVisible();
  await expect(text(page, /won by/)).toBeVisible();
});

test("a phone that cannot read or save, two open screens and an ended session lose no ball", async ({
  page,
}) => {
  test.slow();
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(3));
  await page.goto("/card/" + id);
  await key(page, "Score match").click();
  await skipToss(page);
  await open(page, "Ari", "Bex");
  await pick(page, "Gio").click();
  await key(page, "1").click();
  await expect(text(page, "Synced")).toBeVisible();
  await page.route("**/v1/**", (r) => r.abort());
  await key(page, "2").click();
  await expect(text(page, "Offline · 1 pending")).toBeVisible();

  // Another screen of the same match goes on from the same balls.
  await key(page, "Back to Back").click();
  await key(page, "Score match").click();
  await expect(text(page, "Offline · 1 pending")).toBeVisible();
  await key(page, "3").click();
  await expect(text(page, "Offline · 2 pending")).toBeVisible();

  // Reading fails once. The balls are not taken for absent.
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    let broken = !sessionStorage.length;
    Storage.prototype.getItem = function (k) {
      if (broken && k.startsWith("score1:")) {
        broken = false;
        sessionStorage.setItem("failed", "once");
        throw new Error("unreadable");
      }
      return read.call(this, k);
    };
  });
  await page.goto("/quick/" + id);
  await expect(text(page, /could not open the saved score/)).toBeVisible();
  await accessible(page);
  await key(page, "Try again").click();
  await expect(text(page, "Offline · 2 pending")).toBeVisible();

  // Saving fails. The server gets the balls all the same.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith("score1:")) throw new Error("full");
      write.call(this, k, v);
    };
  });
  await key(page, "4").click();
  await expect(text(page, /^Your phone could not save/)).toBeVisible();
  await page.unroute("**/v1/**");
  await expect
    .poll(async () => (await score(page, id)).changes.length, {
      timeout: 15_000,
    })
    .toBe(4);
  expect((await score(page, id)).changes.map((c) => c.ball.runs)).toEqual([
    1, 2, 3, 4,
  ]);

  // The session ends while a ball waits. It is still there after signing in.
  await page.goto("/quick/" + id);
  await expect(text(page, "Synced")).toBeVisible();
  await page.route("**/v1/quick/**", (r) => r.abort());
  await key(page, "6").click();
  await expect(text(page, "Offline · 1 pending")).toBeVisible();
  await page.context().clearCookies();
  await page.unroute("**/v1/quick/**");
  await expect(text(page, "Sign in to score this match.")).toBeVisible({
    timeout: 9000,
  });
  await signIn(page, "player");
  await page.goto("/quick/" + id);
  await expect(text(page, "Synced")).toBeVisible();
  expect((await score(page, id)).changes.map((c) => c.ball.runs)).toEqual([
    1, 2, 3, 4, 6,
  ]);
});

test("the scorer chooses who bats, and corrects it", async ({ page }) => {
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(3));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await pick(page, "Finn").click();
  await expect(key(page, "1")).toHaveCount(0);
  await open(page, "Dev", "Cole");
  await expect(page.getByLabel("Dev, on strike, 0 from 0")).toBeVisible();
  // A slip is put right before the ball.
  await key(page, "Change batters").click();
  await open(page, "Dev", "Bex");
  await accessible(page);
  await noOverflow(page);
  await shot(page, "quick-openers");
  await key(page, "1").click();
  await key(page, "Wicket").click();
  await key(page, "Record ball").click();
  await expect(text(page, "Choose who comes in to bat.")).toBeVisible();
  await expect(key(page, "0")).toHaveCount(0);
  await accessible(page);
  await shot(page, "quick-new-batter");
  await sendIn(page, "New batter", "Cole");
  await expect(page.getByLabel("Cole, on strike, 0 from 0")).toBeVisible();
  await key(page, "4").click();
  await expect(text(page, "Synced")).toBeVisible();
  const chosen = async () =>
    (await score(page, id)).changes.map((c) => c.ball.batters);
  expect(await chosen()).toEqual([[3, 1], undefined, [2]]);

  await key(page, /^Edit delivery 3\./).click();
  await expect(key(page, "Save correction")).toBeDisabled();
  await sendIn(page, "New batter", "Ari");
  await key(page, "Save correction").click();
  await expect(page.getByLabel("Ari, on strike, 4 from 1")).toBeVisible();
  // An earlier wicket leaves the next ball without its batter.
  await key(page, /^Edit delivery 1\./).click();
  await pick(page, "Bowled").click();
  await pick(page, "0").click();
  await key(page, "Save correction").click();
  await expect(text(page, /Check the new batter/)).toBeVisible();
  // The first form is still fading out.
  await expect(
    page.locator('[aria-modal="true"]:not([role="dialog"])'),
  ).toHaveCount(0);
  await accessible(page);
  await shot(page, "quick-ask-batter");
  await sendIn(page, "New batter", "Cole");
  await key(page, "Save correction").click();
  await expect(text(page, "Synced")).toBeVisible();
  expect((await chosen()).at(-1)).toEqual([2]);
  await noOverflow(page);
});

test("a run-out keeps its runs, and the scorer says who is out and whether they crossed", async ({
  page,
}) => {
  await page.goto("/");
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(2));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await open(page, "Ari", "Bex");
  await pick(page, "Finn").click();
  await key(page, "Wicket").click();
  await expect(text(page, "Who was out")).toHaveCount(0);
  await pick(page, "Run out").click();
  await pick(page, "1").click();
  await pick(page, "Bex (non-striker)").click();
  await expect(text(page, "The new batter is on strike next.")).toBeVisible();
  await pick(page, "Yes, before the wicket fell").click();
  await expect(text(page, "Ari is on strike next.")).toBeVisible();
  await accessible(page);
  await noOverflow(page);
  await shot(page, "quick-runout");
  await key(page, "Record ball").click();
  await expect(page.getByLabel(/Comets 1 for 1/)).toBeVisible();
  await expect(text(page, "Synced")).toBeVisible();
  const last = async () => (await score(page, id)).changes.at(-1)!.ball;
  expect(await last()).toMatchObject({
    runs: 1,
    wicket: "runOut",
    out: "partner",
    crossed: true,
  });
  await key(page, /^Edit last/).click();
  await expect(key(page, "Save correction")).toBeDisabled();
  await pick(page, "Ari (striker)").click();
  await pick(page, "No").click();
  await key(page, "Save correction").click();
  await expect(text(page, "Correction history")).toBeVisible();
  await expect.poll(async () => "out" in (await last())).toBe(false);
  expect(await last()).toMatchObject({ runs: 1, wicket: "runOut" });
  await expect(page.getByLabel(/Comets 1 for 1/)).toBeVisible();
});

test("a match from a newer version says so instead of failing", async ({
  page,
}) => {
  await page.goto("/");
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(2));
  await record(page, id, [{ runs: 1 }]);
  const newer = (match: { id: string; changes: { ball: object }[] }) =>
    match.id === id
      ? {
          ...match,
          changes: match.changes.map((c) => ({
            ...c,
            ball: { ...c.ball, invented: 1 },
          })),
        }
      : match;
  await page.route("**/v1/quick", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: (await response.json()).map(newer) });
  });
  await page.route("**/v1/quick/" + id, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: newer(await response.json()) });
  });
  await page.goto("/quick");
  // Closed when there are many matches.
  const mine = key(page, "My matches");
  if ((await mine.getAttribute("aria-expanded")) === "false")
    await mine.click();
  await expect(text(page, /scored with a newer version/)).toBeVisible();
  await expect(key(page, "Create match")).toBeVisible();
  for (const path of ["/quick/", "/card/"]) {
    await page.goto(path + id);
    await expect(text(page, /scored with a newer version/)).toBeVisible();
  }
});

test("a mistaken ball is removed and put back, and a whole over gets its real bowler", async ({
  page,
}) => {
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(3));
  await record(page, id, [
    ...[4, 1, 0, 0, 2, 0].map((runs) => ({ runs })),
    { runs: 6, bowler: 1 },
    { runs: 4, bowler: 1 },
  ]);
  await page.goto("/quick/" + id);
  await expect(page.getByLabel(/Comets 17 for 0/)).toBeVisible();
  await key(page, /^Edit last/).click();
  await key(page, "Remove this delivery").click();
  await expect(text(page, /where you can put it back/)).toBeVisible();
  await accessible(page);
  await shot(page, "app-remove");
  await key(page, "Remove delivery").click();
  await expect(page.getByLabel(/Comets 13 for 0/)).toBeVisible();
  await key(page, /^Edit delivery 3\./).click();
  await key(page, "Remove this delivery").click();
  await key(page, "Remove delivery").click();
  await expect(text(page, /cannot be removed/)).toBeVisible();
  await key(page, "Keep it").click();
  await key(page, "Cancel").click();
  await key(page, /^Edit delivery 7\./).click();
  const bowlers = page.getByRole("radiogroup", {
    name: "Bowler of the whole over",
  });
  await expect(key(page, "Save correction")).toBeDisabled();
  await bowlers.getByRole("radio", { name: "Finn" }).click();
  await key(page, "Save correction").click();
  await expect(text(page, /two overs in a row/)).toBeVisible();
  await bowlers.getByRole("radio", { name: "Hal" }).click();
  await shot(page, "app-over");
  await key(page, "Save correction").click();
  await expect(text(page, /^Over 2 · Hal/)).toBeVisible();
  await key(page, "Put back delivery 8").click();
  await key(page, "Put back").click();
  await expect(page.getByLabel(/Comets 17 for 0/)).toBeVisible();
  await expect(text(page, "Synced")).toBeVisible();
  await shot(page, "app-history");
  const { changes } = await score(page, id);
  expect(changes.at(-1)).toMatchObject({ index: 7, ball: { bowler: 2 } });
});

test("rain ends a match without a result, and a ball scored offline waits for it to resume", async ({
  page,
}) => {
  test.slow();
  await signIn(page, "player");
  const { id } = await send(page, "/quick", setup(2));
  await record(page, id, [{ runs: 4 }]);
  await page.goto("/quick/" + id);
  await key(page, "End without a result").click();
  await field(page, "Reason (optional)").fill("Rain");
  await expect(page.getByRole("dialog")).toBeVisible();
  await accessible(page);
  await shot(page, "app-end");
  await key(page, "End match").click();
  await expect(page.getByLabel(/No result · Rain/)).toBeVisible();
  await expect(key(page, "Wicket")).toHaveCount(0);
  await shot(page, "app-ended");
  await key(page, "Resume match").click();
  await expect(key(page, "Wicket")).toBeVisible();
  await expect(text(page, "Synced")).toBeVisible();

  await page.route("**/v1/quick/**", (r) => r.abort());
  await key(page, "6").click();
  await expect(text(page, "Offline · 1 pending")).toBeVisible();
  await send(page, "/quick/" + id + "/no-result", {
    changes: 1,
    reason: "Bad light",
  });
  await page.unroute("**/v1/quick/**");
  await expect(text(page, /ended this match without a result/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(text(page, "Delivery 2 · 6 runs")).toBeVisible();
  await key(page, "Resume match").click();
  await expect(text(page, "Synced")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel(/Comets 10 for 0/)).toBeVisible();
  expect((await score(page, id)).changes).toHaveLength(2);
});
