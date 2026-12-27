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
// The browser build keeps earlier pages behind the open one, switched off.
const open = (
  p: Page,
  role: "link" | "tab" | "button",
  name: string | RegExp,
) =>
  p
    .getByRole(role, { name, exact: true })
    .and(p.locator(":not([inert] *)"))
    .last();
// Until these have arrived a tap on Follow only loads them again.
const accountLoaded = (p: Page) =>
  Promise.all(
    ["/me", "/me/follows", "/me/notifications"].map(async (path) =>
      (await p.waitForResponse("**/v1" + path)).finished(),
    ),
  );
const link = (p: Page, name: RegExp) => open(p, "link", name);
const tab = (p: Page, name: string) => open(p, "tab", name);
// Pictures for the reviewer, only when asked for.
const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({ path: process.env.SHOTS + "/" + name + ".png" })
    : undefined;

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
  await noOverflow(page);
  await accessible(page);
  await shot(page, "home");
  await tab(page, "Upcoming").click();
  await expect(
    link(page, /^Harbour Cup .*, Second\. .*2:00.pm$/i),
  ).toBeVisible();
  await tab(page, "Live 1").click();
  await link(page, /^Live\. Harbour Cup/).click();
  await expect(page).toHaveURL("/card/" + match);
  await expect(page.getByText(/^Caught by Cole Ravens/)).toBeVisible();
  await shot(page, "card");
  await noOverflow(page);
  await accessible(page);

  // A ball scored elsewhere arrives by itself.
  const chase = page.getByText(/^Need \d+ from \d+ · Target \d+$/);
  const before = await chase.innerText();
  await record(o, match, [{ runs: 4, bowler: 1 }], first.length);
  await expect(chase).not.toHaveText(before, { timeout: 9000 });

  // Without a connection the last score stays, and says so.
  await page.route("**/v1/**", (r) => r.abort());
  await expect(page.getByText(/Showing the last saved update/)).toBeVisible({
    timeout: 9000,
  });
  await expect(page.getByLabel(/^Second innings · 2 overs\. /)).toBeVisible();
  // The old score is never called live, on Home either.
  await page.goto("/");
  await expect(
    page.getByLabel(/^Harbour Cup .*Last known score$/),
  ).toBeVisible();
  await expect(page.getByLabel(/^Live\./)).toHaveCount(0);
  await page.goto("/card/" + match);
  await expect(page.getByText(/Showing the last saved update/)).toBeVisible();
  await expect(chase).toBeVisible();
  // Something never opened before has nothing to show.
  await page.goto("/tournaments/" + id);
  await expect(page.getByText(/Can't reach Cric360/)).toBeVisible();
  await page.unroute("**/v1/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/^Opening · /)).toBeVisible();
  await expect(page.getByText(/^Second · .*2:00.pm$/i)).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "cup");
  await expect(page.getByLabel(/^Comets, P 0, W 0/).first()).toBeVisible();
  await noOverflow(page);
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
  // The practice chase: 21 needed, so a six leaves 15. Undo brings it back.
  await page.getByRole("button", { name: "6 runs" }).click();
  await expect(page.getByText("15 runs needed from 11 balls")).toBeVisible();
  await page.getByRole("button", { name: "Undo last ball" }).click();
  await expect(page.getByText("21 runs needed from 12 balls")).toBeVisible();
  for (let i = 0; i < 4; i++)
    await page.getByRole("button", { name: "6 runs" }).click();
  await expect(page.getByText(/^Home side win by 7 wickets/)).toBeVisible();
  await page.getByRole("button", { name: "Play again" }).click();
  await tab(page, "Matches").click();
  await expect(page).toHaveURL(/\/matches$/);
  // Home has the same heading and filters. Wait until its page is switched off.
  await expect(
    page
      .getByRole("heading", { name: "Matches" })
      .and(page.locator(":not([inert] *)")),
  ).toHaveCount(1);
  await tab(page, "Results").click();
  await expect(tab(page, "Results")).toHaveAttribute("aria-selected", "true");
  await noOverflow(page);
  await tab(page, "Tournaments").click();
  const search = page.getByLabel("Search tournaments");
  await search.fill("malaga");
  await expect(link(page, new RegExp("^" + name))).toBeVisible();
  await search.fill("nothing like this");
  await expect(page.getByText("No matching tournaments")).toBeVisible();
  await tab(page, "More").click();
  await tab(page, "Dark").click();
  await accessible(page);
  await shot(page, "dark");
  await page.reload();
  await expect(tab(page, "Dark")).toHaveAttribute("aria-selected", "true");
  // Search is on every page and finds more than tournaments.
  await open(page, "button", "Search").click();
  await page.getByLabel("Search teams, players and tournaments").fill("malaga");
  await expect(link(page, new RegExp("^" + name))).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await tab(page, "More").click();
  await link(page, /^Auction$/).click();
  await expect(page.getByText("Follow live bids, team purses")).toBeVisible();
  await noOverflow(page);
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
  await page.getByRole("button", { name: "Auction room" }).click();
  await expect(page.getByText("Waiting for the auctioneer")).toBeVisible();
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
  await expect(page.getByLabel(/^Opening bid\. Ravi/)).toBeVisible({
    timeout: 2000,
  });
  await bid("Ravi", "Sky", 500);
  await bid("Ravi", "Hill", 600);
  await expect(
    page.getByLabel(
      "Leading bid. Ravi, Batter. 600 points. Hill. Next bid 700 pts",
    ),
  ).toBeVisible({ timeout: 2000 });
  await shot(page, "auction");
  await noOverflow(page);
  await accessible(page);
  await command({
    action: "close",
    version: await version(),
    playerId: ids.Ravi,
  });
  await expect(page.getByLabel(/^Sold to\. Ravi/)).toBeVisible({
    timeout: 2000,
  });
  await expect(
    page.getByRole("button", { name: "Hill, 1 in squad, 9,400 pts" }),
  ).toBeVisible();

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
  await expect(plain.getByLabel(/^Sold to\. Ravi/)).toBeVisible();
  await present("Omar");
  await expect(plain.getByLabel(/^Opening bid\. Omar/)).toBeVisible({
    timeout: 6000,
  });
  await plain.close();
  await o.close();
});

test("sign in, profile, privacy, following and updates", async ({
  page,
  browser,
  baseURL,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  const press = (name: string | RegExp) => open(page, "button", name).click();
  const o = await organizer(browser, baseURL);
  const name = "Follow Cup " + randomUUID().slice(0, 4);
  const { id, ids } = await cup(o, name, ["Kites", "Owls"], []);

  // Signing in from a page returns to that page.
  await page.goto("/tournaments/" + id);
  await press("Sign in to follow");
  await expect(page).toHaveURL("/signin");
  await accessible(page);
  await shot(page, "signin");
  const account = accountLoaded(page);
  await press("Player");
  await expect(page).toHaveURL("/tournaments/" + id);
  await account;
  await press("Follow " + name);
  await expect(open(page, "button", "Following " + name)).toBeVisible();
  await noOverflow(page);
  await shot(page, "cup-signed-in");

  // The organizer schedules a match. It is on Home and in the updates.
  await send(o, `/tournaments/${id}/fixtures`, {
    home: ids.Kites,
    away: ids.Owls,
    stage: "Opening",
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
    knockout: false,
  });
  await page.goto("/");
  await expect(tab(page, "Following")).toHaveAttribute("aria-selected", "true");
  await expect(link(page, new RegExp("^" + name + ", Opening"))).toBeVisible();
  await press(/^Updates, \d+ unread$/);
  await expect(link(page, /Kites.*unread$/).first()).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "updates");
  await press("Mark all as read");
  await expect(open(page, "button", "Mark all as read")).toHaveCount(0);
  await expect(open(page, "button", "Updates")).toBeVisible();
  const auctions = page.getByRole("switch", { name: /^Auction signings/ });
  await expect(auctions).toBeChecked();
  await auctions.click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await expect(auctions).not.toBeChecked();
  await auctions.click();
  await expect(auctions).toBeChecked();

  // The profile. Leaving with unsaved changes asks first.
  await page.goto("/settings");
  await expect(page.getByText("Sign-in and roles")).toBeVisible();
  await accessible(page);
  await shot(page, "settings");
  await press(/^(Edit profile|Create player profile)$/);
  const nick = "Swift " + randomUUID().slice(0, 4);
  await page.getByLabel("Full name").fill(" ");
  await page.getByLabel("Date of birth (private)").fill("31022000");
  await expect(page.getByLabel("Date of birth (private)")).toHaveValue(
    "31/02/2000",
  );
  await press(/^(Save changes|Create profile)$/);
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByText(/^Enter the date as/)).toBeVisible();
  await page.getByLabel(/^Full name/).fill("Mira Rao");
  await page.getByLabel("Nickname").fill(nick);
  await page.getByLabel(/^Date of birth/).fill("28/02/2000");
  await expect(page.getByText(/^Enter (your name|the date)/)).toHaveCount(0);
  await page.getByRole("textbox", { name: "Jersey number" }).fill("9");
  await press("Increase jersey number");
  await page.getByRole("radio", { name: "Bowler" }).click();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "profile");
  await press(/^Back to /);
  await expect(page.getByText("Discard profile changes?")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await press(/^(Save changes|Create profile)$/);
  await expect(page.getByText("Player profile saved.")).toBeVisible();
  const { user } = await (await page.request.get("/v1/session")).json();
  const { profile } = await (await page.request.get("/v1/me")).json();
  expect(profile).toMatchObject({
    name: "Mira Rao",
    nickname: nick,
    dob: "2000-02-28",
    jersey: "10",
    playingRole: "Bowler",
    visible: true,
  });

  // Everybody sees a public profile, and nobody a private one.
  const guest = await (await browser.newContext({ baseURL })).newPage();
  await guest.goto("/player/" + user.id);
  await expect(guest.getByText(nick + " · Bowler · #10")).toBeVisible();
  await expect(guest.getByText("2000")).toHaveCount(0);
  await accessible(guest);
  await shot(guest, "player");
  await page.goto("/settings");
  await press("Edit profile");
  await page.getByLabel("Nickname").fill("Not this one");
  await press(/^Back to /);
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(page.getByText("Discard profile changes?")).toHaveCount(0);
  await page.goto("/privacy");
  await page.getByRole("switch", { name: /^Show my public/ }).click();
  await press("Save visibility");
  await expect(page.getByText("Your player page is private.")).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(/private or unavailable/)).toBeVisible();
  await guest.context().close();
  // Its owner still can.
  await page.goto("/player/" + user.id);
  await expect(page.getByText(nick + " · Bowler · #10")).toBeVisible();
  await page.goto("/privacy");
  await page.getByRole("switch", { name: /^Show my public/ }).click();
  await press("Save visibility");
  await expect(page.getByText("Your player page is public.")).toBeVisible();

  // Without a connection the account stays, and nothing pretends to be saved.
  await page.goto("/tournaments/" + id);
  await expect(open(page, "button", "Following " + name)).toBeVisible();
  await page.route("**/v1/**", (r) => r.abort());
  await press("Following " + name);
  await expect(page.getByText(/^Not saved\. Check/)).toBeVisible();
  await page.reload();
  await expect(open(page, "button", /^Open account for/)).toBeVisible();
  await page.unroute("**/v1/**");

  // Signing out leaves nothing of the account on the phone.
  await page.goto("/more");
  await expect(open(page, "button", "Sign out")).toBeVisible();
  await shot(page, "more-signed-in");
  await press("Sign out");
  await expect(link(page, /^Sign in$/)).toBeVisible();
  expect(
    await page.evaluate(
      (id) =>
        Object.keys(localStorage).filter(
          (k) => k === "account" || k.includes(id),
        ),
      user.id,
    ),
  ).toEqual([]);
  expect((await page.request.get("/v1/me")).status()).toBe(401);
  await page.goto("/updates");
  await expect(page.getByText("Sign in to see this page.")).toBeVisible();
  expect(failures).toEqual([]);
  await o.close();
});

test("a session that ended signs out, and a new account starts empty", async ({
  page,
  browser,
  baseURL,
}) => {
  const o = await organizer(browser, baseURL);
  const name = "Handover Cup " + randomUUID().slice(0, 4);
  const { id } = await cup(o, name, [], []);
  await o.close();
  const enter = async (who: string) => {
    await page.goto("/signin");
    await open(page, "button", who).click();
    await expect(open(page, "button", /^Open account for/)).toBeVisible();
  };
  await enter("Player");
  // The page being left may still be asking. That answer never arrives.
  await page.goto("/tournaments/" + id, { waitUntil: "commit" });
  const account = accountLoaded(page);
  await account;
  await open(page, "button", "Follow " + name).click();
  await expect(open(page, "button", "Following " + name)).toBeVisible();
  // The server no longer knows this session.
  await page.context().clearCookies();
  await open(page, "button", "Following " + name).click();
  await expect(open(page, "button", "Sign in to follow")).toBeVisible();
  await enter("Organizer");
  await page.goto("/tournaments/" + id);
  await expect(open(page, "button", "Follow " + name)).toBeVisible();
});

test("following before the list has loaded does not lose the updates", async ({
  page,
  browser,
  baseURL,
}) => {
  const o = await organizer(browser, baseURL);
  const name = "Early Cup " + randomUUID().slice(0, 4);
  const { id } = await cup(o, name, [], []);
  await o.close();
  await send(page, "/auth/demo", { identity: "player" });
  let ready = () => {};
  const list = new Promise<void>((done) => (ready = done));
  await page.route("**/v1/me/notifications", (route) =>
    route.fulfill({ json: { unread: 1, items: [] } }),
  );
  await page.route("**/v1/me/follows", async (route) => {
    if (route.request().method() === "GET") await list;
    await route.continue().catch(() => {});
  });
  await page.goto("/tournaments/" + id);
  await open(page, "button", "Follow " + name).click();
  await expect(open(page, "button", "Following " + name)).toBeVisible();
  ready();
  await expect(page.getByLabel(/1 unread/).first()).toBeVisible();
  await expect(open(page, "button", "Following " + name)).toBeVisible();
});

test("register a player and a team, once each, with and without an account", async ({
  page,
  browser,
  baseURL,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  const press = (name: string | RegExp) => open(page, "button", name).click();
  const o = await organizer(browser, baseURL);
  const name = "Entry Cup " + randomUUID().slice(0, 4);
  const { id } = await cup(o, name, [], []);
  type Sent = { id: string; name: string; players: string[]; email: string };
  const entries = async (): Promise<Sent[]> =>
    (await (await o.request.get("/v1/tournaments/" + id)).json()).entries;

  // A visitor. What is missing is named, and nothing is sent.
  await page.goto("/tournaments/" + id);
  await press("Register");
  await expect(page).toHaveURL("/register/" + id);
  await press("Register player");
  await expect(page.getByText("Enter a name.")).toBeVisible();
  await expect(page.getByText(/^Enter an email address/)).toBeVisible();
  await noOverflow(page);
  await accessible(page);
  await shot(page, "register");
  expect(await entries()).toEqual([]);
  await page.getByLabel(/^Display name/).fill("Guest Star");
  const email = randomUUID() + "@example.invalid";
  await page.getByLabel(/^Email/).fill(email);

  // The answer is lost after the server saved it. Trying again adds nobody.
  let lost = 0;
  await page.route("**/entries", async (r) => {
    if (lost++) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await press("Register player");
  await expect(page.getByText(/^Connection lost/)).toBeVisible();
  await expect(page.getByLabel(/^Display name/)).toHaveValue("Guest Star");
  await press("Register player");
  await expect(page.getByText("Entry submitted")).toBeVisible();
  expect(lost).toBe(2);
  expect((await entries()).map((e) => [e.name, e.email])).toEqual([
    ["Guest Star", email],
  ]);
  await page.unroute("**/entries");

  // Someone with an account enters a team and then as a player.
  await page.goto("/signin");
  await press("Player");
  await expect(open(page, "button", /^Open account for/)).toBeVisible();
  await page.goto("/register/" + id);
  await page.getByRole("radio", { name: "Team entry" }).click();
  await page.getByLabel(/^Team name/).fill("Night Owls");
  const player = (n: number) =>
    page.getByRole("textbox", { name: new RegExp("^Player " + n + "(\\.|$)") });
  await player(1).fill("Ina");
  await player(1).press("Enter");
  await expect(player(2)).toBeFocused();
  await player(2).fill("ina");
  await expect(page.getByText("Already listed as player 1.")).toBeVisible();
  await press("Register team");
  await expect(page.getByText(/^Check the fields/)).toBeVisible();
  await player(2).fill("Omi");
  await player(2).press("Enter");
  await expect(player(3)).toBeFocused();
  await player(3).fill("Uma");
  await press("Actions for Player 3");
  await press("Move up");
  await expect(player(2)).toHaveValue("Uma");
  await press("Remove");
  await expect(player(2)).toHaveValue("Omi");
  await press("Undo: Uma removed");
  await expect(player(2)).toHaveValue("Uma");
  await noOverflow(page);
  await accessible(page);
  await shot(page, "register-team");
  await press("Register team");
  await expect(page.getByText("Entry submitted")).toBeVisible();
  expect((await entries()).find((e) => e.name === "Night Owls")).toMatchObject({
    players: ["Ina", "Uma", "Omi"],
  });
  await press("View tournament");
  await expect(
    page.getByText("Your entry is waiting for approval"),
  ).toBeVisible();
  await noOverflow(page);
  await shot(page, "cup-entered");
  await press("Enter as a player too");
  await page.getByRole("radio", { name: "Team entry" }).click();
  await expect(
    page.getByText(/^Your team Night Owls is registered\. It is waiting/),
  ).toBeVisible();

  // Closing registration keeps what was typed and stops new entries.
  await page.getByRole("radio", { name: "Player entry" }).click();
  await page.getByLabel(/^Display name/).fill("Late Entry");
  await send(o, `/tournaments/${id}/open`, { open: false });
  await press("Register player");
  await expect(page.getByText("Registration is closed.")).toBeVisible();
  await page.goto("/register/" + id);
  await expect(page.getByText("Registration closed")).toBeVisible();
  await expect(open(page, "button", "Register player")).toHaveCount(0);
  // No email address of an entry stays on the organizer's phone.
  const desk = o;
  await desk.goto("/tournaments/" + id);
  await expect(open(desk, "button", "Players and teams")).toBeVisible();
  await expect
    .poll(() =>
      desk.evaluate(
        (id) =>
          Object.entries(localStorage)
            .filter(([k]) => k.includes("/tournaments/" + id))
            .map(([, v]) => v.includes("@example.invalid")),
        id,
      ),
    )
    .toEqual([false]);
  // The organizer adds somebody at once.
  await open(desk, "button", "Players and teams").click();
  await open(desk, "button", "Add myself").click();
  await desk.getByLabel(/^Display name/).fill("Added Here");
  await open(desk, "button", "Add player").click();
  await expect(desk.getByText("Added Here is added.")).toBeVisible();
  expect((await entries()).map((e) => e.name)).toContain("Added Here");
  expect(failures).toEqual([]);
  await o.close();
});

test("a player photo, private and public, and leaving a tournament", async ({
  page,
  browser,
  baseURL,
}) => {
  const press = (name: string | RegExp) => open(page, "button", name).click();
  await page.goto("/signin");
  await press("Organizer");
  await expect(open(page, "button", /^Open account for/)).toBeVisible();
  const { user, csrf } = await (await page.request.get("/v1/session")).json();
  const profile = {
    name: "Photo Person",
    visible: true,
    photoPublic: false,
  };
  const saved = await page.request.put("/v1/profile", {
    headers: { "X-CSRF-Token": csrf },
    data: profile,
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/photo");
  await expect(page.getByText("Initials only")).toBeVisible();
  // A drawn picture, wider than high.
  const drawn = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 1000;
    const d = c.getContext("2d")!;
    d.fillStyle = "#0754b3";
    d.fillRect(0, 0, 1600, 1000);
    d.fillStyle = "#ffce59";
    d.beginPath();
    d.arc(800, 500, 300, 0, 7);
    d.fill();
    return c.toDataURL("image/png").split(",")[1];
  });
  const chooser = page.waitForEvent("filechooser");
  await press("Choose photo");
  await (
    await chooser
  ).setFiles({
    name: "drawn.png",
    mimeType: "image/png",
    buffer: Buffer.from(drawn, "base64"),
  });
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await accessible(page);
  await shot(page, "photo");
  await press("Upload photo");
  await expect(page.getByText("Photograph saved.")).toBeVisible();
  const me = async () =>
    (await (await page.request.get("/v1/me")).json()).profile;
  const { photoUrl } = await me();
  expect(photoUrl).toMatch(/^\/v1\/photos\//);
  // It is a square, and only its owner can read it.
  const size = await page.evaluate(async (url) => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    return [image.width, image.height];
  }, photoUrl);
  expect(size).toEqual([768, 768]);
  const guest = await browser.newContext({ baseURL });
  expect((await guest.request.get(photoUrl)).status()).toBe(404);
  await guest.close();
  await press("Remove");
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Photograph removed.")).toBeVisible();
  expect((await me()).photoUrl).toBeNull();

  // Another organizer adds this public player, who then leaves.
  const o = await organizer(browser, baseURL);
  const name = "Leave Cup " + randomUUID().slice(0, 4);
  const { id } = await cup(o, name, [], []);
  await send(o, "/tournaments/" + id + "/entries", {
    kind: "player",
    name: "x",
    players: [],
    person: user.id,
  });
  await page.goto("/tournaments/" + id);
  await expect(page.getByText("You are registered")).toBeVisible();
  await press("Leave tournament");
  await page.getByRole("button", { name: "Leave", exact: true }).click();
  await expect(open(page, "button", "Register")).toBeVisible();
  await o.close();
});
