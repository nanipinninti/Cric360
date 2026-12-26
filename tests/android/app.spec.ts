import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { first, noOverflow, record, send } from "../e2e/helpers";

// Data is entered through the API. Everything below looks at the app only.
async function organizer(browser: Browser, baseURL?: string) {
  const page = await browser.newPage({ baseURL });
  await send(page, "/auth/demo", { identity: "other" });
  return page;
}
async function cup(o: Page, name: string, teams: string[], players: string[]) {
  const { id } = await send(o, "/tournaments", {
    name,
    format: "league",
    overs: 2,
  });
  const ids: Record<string, string> = {};
  for (const n of [...teams, ...players]) {
    const team = teams.includes(n);
    const entry = await send(o, "/tournaments/" + id + "/entries", {
      name: n,
      email: randomUUID() + "@example.invalid",
      kind: team ? "team" : "player",
      players: team
        ? ["Ari", "Bex", "Cole", "Dev"].map((p) => p + " " + n)
        : [],
    });
    await send(o, `/tournaments/${id}/entries/${entry.id}/review`, {
      status: "approved",
    });
    ids[n] = entry.id;
  }
  return { id, ids };
}
// Names, roles and contrast. Page landmarks and keyboard scrolling belong to
// websites, and the phone app has neither.
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .disableRules([
      "region",
      "scrollable-region-focusable",
      "landmark-one-main",
      "page-has-heading-one",
      // A row is read as one sentence: "versus", and overs in words.
      "label-content-name-mismatch",
    ])
    .analyze();
  expect(violations.map((v) => [v.id, v.nodes[0].html])).toEqual([]);
}
// The browser build keeps the previous tab stacked behind the open one.
const link = (p: Page, name: RegExp) => p.getByRole("link", { name }).last();
// Pictures for the reviewer, only when asked for.
const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" })
    : undefined;
const tab = (p: Page, name: string) =>
  p.getByRole("tab", { name, exact: true });

test("live score, scorecard, tournament and saved data without a connection", async ({
  page,
  browser,
  baseURL,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  const o = await organizer(browser, baseURL);
  const name = "Harbour Cup " + randomUUID().slice(0, 4);
  const { id, ids } = await cup(o, name, ["Comets", "Ravens"], ["Solo Star"]);
  const at = (hours: number) => {
    const day = new Date(Date.now() + 86_400_000);
    day.setHours(hours, 0, 0, 0);
    return day.toISOString();
  };
  for (const [i, stage] of ["Opening", "Second"].entries())
    await send(o, `/tournaments/${id}/fixtures`, {
      home: ids.Comets,
      away: ids.Ravens,
      stage,
      startsAt: at(10 + 4 * i),
      knockout: false,
    });
  const { fixtures } = await (
    await o.request.get("/v1/tournaments/" + id)
  ).json();
  const match = fixtures.find(
    (f: { stage: string }) => f.stage === "Opening",
  ).quickId;
  await record(o, match, first);

  await page.goto("/");
  await expect(page.getByLabel(/^Live\. Harbour Cup/)).toBeVisible();
  await expect(page.getByText("Upcoming matches")).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "home");
  await page.getByRole("button", { name: "Full scorecard" }).click();
  await expect(page).toHaveURL("/card/" + match);
  await tab(page, "Comets").click();
  await expect(page.getByText(/^Caught by Cole Ravens/)).toBeVisible();
  await shot(page, "card");
  await noOverflow(page);
  await accessible(page);

  // A ball scored elsewhere arrives by itself.
  const chase = page.getByText(/needed off \d+ balls?$/).last();
  const before = await chase.innerText();
  await record(o, match, [{ runs: 4, bowler: 1 }], first.length);
  await expect(chase).not.toHaveText(before, { timeout: 9000 });

  // Without a connection the last score stays, and says so.
  await page.route("**/v1/**", (r) => r.abort());
  await expect(page.getByText(/Showing the last saved update/)).toBeVisible({
    timeout: 9000,
  });
  await expect(
    page.getByLabel(/^2 overs a side\. Second innings/),
  ).toBeVisible();
  // The old score is never called live, on Home either.
  await page.goto("/");
  await expect(page.getByLabel(/^Harbour Cup .*Second innings/)).toBeVisible();
  await expect(page.getByLabel(/^Live\./)).toHaveCount(0);
  await page.goto("/card/" + match);
  await expect(page.getByText(/Showing the last saved update/)).toBeVisible();
  await expect(chase).toBeVisible();
  // Something never opened before has nothing to show.
  await page.goto("/tournaments/" + id);
  await expect(page.getByText(/Can't reach Cric360/)).toBeVisible();
  await page.unroute("**/v1/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(link(page, /^Opening\. Comets versus Ravens/)).toBeVisible();
  await expect(link(page, /^Second\. .*Tomorrow, 2:00 pm/)).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "cup");
  await tab(page, "Table").click();
  await expect(page.getByLabel(/^Comets, P 0, W 0/).first()).toBeVisible();
  await noOverflow(page);
  await shot(page, "table");
  await tab(page, "Teams").click();
  await expect(page.getByText("Ari Comets")).toBeVisible();
  await expect(page.getByText("Solo Star")).toBeVisible();
  await page.getByRole("button", { name: /^Comets, 4 players/ }).click();
  await expect(page.getByText("Ari Comets")).toHaveCount(0);
  await accessible(page);
  expect(failures).toEqual([]);
  await o.close();
});

test("tabs, search, appearance and pages that do not exist", async ({
  page,
  browser,
  baseURL,
}) => {
  const o = await organizer(browser, baseURL);
  const name = "Málaga Trophy " + randomUUID().slice(0, 4);
  await cup(o, name, [], []);
  await o.close();
  await page.goto("/");
  await page.getByRole("tab", { name: "Matches" }).click();
  await page.getByRole("tab", { name: "Results", exact: true }).click();
  await expect(tab(page, "Results")).toHaveAttribute("aria-selected", "true");
  await noOverflow(page);
  await page.getByRole("tab", { name: "Tournaments" }).click();
  const search = page.getByLabel("Search tournaments");
  await search.fill("malaga");
  await expect(link(page, new RegExp("^" + name))).toBeVisible();
  await search.fill("nothing like this");
  await expect(page.getByText(/No tournament matches/)).toBeVisible();
  await page.getByRole("tab", { name: "Profile" }).click();
  await tab(page, "Dark").click();
  await accessible(page);
  await shot(page, "dark");
  await page.reload();
  await expect(tab(page, "Dark")).toHaveAttribute("aria-selected", "true");
  await page.goto("/tournaments/" + randomUUID());
  await expect(page.getByText("Tournament not found")).toBeVisible();
  await page.goto("/card/nonsense");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.goto("/nowhere/at/all");
  await page.getByRole("button", { name: "Go to Home" }).click();
  await expect(page).toHaveURL("/");
});

test("an auction moves by itself, with and without the live line", async ({
  page,
  browser,
  baseURL,
}) => {
  const o = await organizer(browser, baseURL);
  const name = "Bay Auction " + randomUUID().slice(0, 4);
  const players = ["Ravi", "Omar"];
  const { id, ids } = await cup(o, name, ["Sky", "Hill"], players);
  const path = "/auctions/" + id;
  const command = (data: object) => send(o, path, data);
  const version = async () =>
    (await (await o.request.get("/v1" + path)).json()).version as number;
  await command({
    action: "setup",
    mode: "hybrid",
    budget: 10000,
    base: 500,
    bands: [{ from: 0, step: 100 }],
    retention: false,
    categories: players.map((p) => ({ playerId: ids[p], category: "Batter" })),
  });
  const { code } = await command({
    action: "invite",
    expectedVersion: await version(),
    teamId: null,
  });
  await command({ action: "claim", code });

  await page.goto("/tournaments/" + id);
  await page.getByRole("button", { name: "Player auction" }).click();
  await expect(page.getByText("Waiting for the first player")).toBeVisible();
  const present = async (p: string) =>
    command({ action: "present", version: await version(), playerId: ids[p] });
  const bid = async (p: string, team: string, amount: number) =>
    command({
      action: "bid",
      version: await version(),
      playerId: ids[p],
      teamId: ids[team],
      amount,
      floor: true,
    });
  await present("Ravi");
  // Without the live line the next question is up to 30 seconds away.
  await expect(page.getByLabel(/^Opening price\. Ravi/)).toBeVisible({
    timeout: 2000,
  });
  await bid("Ravi", "Sky", 500);
  await bid("Ravi", "Hill", 600);
  await expect(
    page.getByLabel("Highest bid. Ravi, Batter. 600 points. Hill"),
  ).toBeVisible({ timeout: 2000 });
  await shot(page, "auction");
  await noOverflow(page);
  await accessible(page);
  await command({
    action: "close",
    version: await version(),
    playerId: ids.Ravi,
  });
  await expect(page.getByLabel(/^Sold\. Ravi/)).toBeVisible({ timeout: 2000 });
  await expect(page.getByText("1 player, 9,400 pts left")).toBeVisible();

  // A phone that cannot keep the line open asks instead.
  const plain = await browser.newPage({ baseURL });
  await plain.addInitScript(() => {
    (window as { WebSocket: unknown }).WebSocket = class {
      constructor() {
        setTimeout(() => (this as any).onerror?.(), 50);
      }
      close() {}
    };
  });
  await plain.goto("/auction/" + id);
  await expect(plain.getByLabel(/^Sold\. Ravi/)).toBeVisible();
  await present("Omar");
  await expect(plain.getByLabel(/^Opening price\. Omar/)).toBeVisible({
    timeout: 6000,
  });
  await plain.close();
  await o.close();
});
