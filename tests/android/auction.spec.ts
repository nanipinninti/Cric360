import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Room } from "../../packages/contracts/src/auction";
import { noOverflow, send } from "../e2e/helpers";

const phone = { viewport: { width: 360, height: 780 }, hasTouch: true };
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  for (const context of opened.splice(0)) await context.close();
});
async function person(browser: Browser, baseURL?: string, identity?: string) {
  const context = await browser.newContext({ baseURL, ...phone });
  opened.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  if (identity) await send(page, "/auth/demo", { identity });
  return page;
}
// Approved teams and players, entered through the API.
async function cup(o: Page, teams: string[], players: string[]) {
  const name = "Gavel Cup " + randomUUID().slice(0, 4);
  const { id } = await send(o, "/tournaments", {
    name,
    format: "league",
    overs: 2,
  });
  const ids: Record<string, string> = {};
  for (const n of [...teams, ...players])
    ids[n] = (
      await send(o, `/tournaments/${id}/entries`, {
        kind: teams.includes(n) ? "team" : "player",
        name: n,
        players: [],
      })
    ).id;
  return { id, ids, name };
}
const state = async (page: Page, id: string): Promise<Room> =>
  (await page.request.get("/v1/auctions/" + id)).json();
const rules = {
  action: "setup",
  mode: "hybrid",
  budget: 10000,
  base: 500,
  bands: [{ from: 0, step: 100 }],
  retention: false,
  categories: [],
};
// Gives a role through the API: a team's owner, or the auctioneer without one.
async function claim(o: Page, who: Page, id: string, teamId: string | null) {
  const { code } = await send(o, "/auctions/" + id, {
    action: "invite",
    expectedVersion: (await state(o, id)).version,
    teamId,
  });
  await send(who, "/auctions/" + id, { action: "claim", code });
}
async function room(
  browser: Browser,
  baseURL: string | undefined,
  settings: object = {},
  players = ["Ravi", "Omar"],
) {
  const [desk, sky, hill] = await Promise.all(
    ["other", "player", "organizer"].map((who) =>
      person(browser, baseURL, who),
    ),
  );
  const event = await cup(desk, ["Sky", "Hill"], players);
  const { id, ids } = event;
  await send(desk, "/auctions/" + id, { ...rules, ...settings });
  await claim(desk, desk, id, null);
  await claim(desk, sky, id, ids.Sky);
  await claim(desk, hill, id, ids.Hill);
  const act = async (data: object) =>
    send(desk, "/auctions/" + id, {
      version: (await state(desk, id)).version,
      ...data,
    });
  return { ...event, desk, sky, hill, act };
}
const button = (p: Page, name: string | RegExp) =>
  p
    .getByRole("button", { name, exact: true })
    .and(p.locator(":not([inert] *)"))
    .last();
const press = (p: Page, name: string | RegExp) => button(p, name).click();
// A window that has just opened ignores taps for half a second.
async function confirm(p: Page, name: string) {
  await expect(button(p, name)).toBeVisible();
  await p.waitForTimeout(600);
  await press(p, name);
}
async function choose(p: Page, label: string, option: string | RegExp) {
  await p.waitForTimeout(600);
  await press(p, new RegExp("^" + label + ", "));
  await p.getByRole("radio", { name: option }).click();
  await p.waitForTimeout(600);
}
async function accessible(page: Page) {
  // Windows fade in. Measure colours when they have settled.
  await page.waitForTimeout(400);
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
const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({
        path: process.env.SHOTS + "/" + name + ".png",
        fullPage: false,
      })
    : undefined;
const bids = (r: Room) =>
  r.history
    .filter((h) => h.action === "bid")
    .map((h) => [r.teams.find((t) => t.id === h.teamId)!.name, h.amount]);

test("a whole auction in the app, from setup to finish", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const [desk, sky, hill] = await Promise.all(
    ["other", "player", "organizer"].map((who) =>
      person(browser, baseURL, who),
    ),
  );
  const failures: string[] = [];
  for (const p of [desk, sky, hill])
    p.on("pageerror", (e) => failures.push(String(e)));
  const { id, name } = await cup(
    desk,
    ["Sky", "Hill"],
    ["Asha", "Ravi", "Zed"],
  );

  // Nobody else sees the way to set one up.
  await sky.goto("/tournaments/" + id);
  await expect(sky.getByText(name)).toBeVisible();
  await expect(button(sky, "Set up auction")).toHaveCount(0);
  await sky.goto("/auction/" + id);
  await expect(
    sky.getByText("This tournament has no auction yet."),
  ).toBeVisible();

  await desk.goto("/auctions");
  await expect(
    desk.getByRole("link", { name: new RegExp(name + ".*Set up auction") }),
  ).toBeVisible();
  await desk.goto("/tournaments/" + id);
  await press(desk, "Set up auction");
  await expect(desk.getByText("Rules & pricing")).toBeVisible();
  await shot(desk, "setup");
  await noOverflow(desk);
  await accessible(desk);
  await desk.getByLabel(/^Opening price · pts/).fill("20,000");
  await press(desk, "Create auction");
  await expect(
    desk.getByText("Opening price must fit within the team purse."),
  ).toBeVisible();
  await desk.getByLabel(/^Opening price · pts/).fill("1.5");
  await expect(
    desk.getByText("Enter a whole number from 1 to 100,000,000."),
  ).toBeVisible();
  await desk.getByLabel(/^Opening price · pts/).fill("500");
  await press(desk, "Add threshold");
  await press(desk, "Add threshold");
  await desk.getByLabel(/^From · pts 2/).fill("2000");
  await desk.getByLabel(/^Raise by · pts 2/).fill("200");
  await desk.getByLabel(/^From · pts 3/).fill("1500");
  await desk.getByLabel(/^Raise by · pts 3/).fill("300");
  await press(desk, "Create auction");
  await expect(
    desk.getByText("Increase each threshold above the previous one."),
  ).toBeVisible();
  await accessible(desk);
  await press(desk, "Remove threshold");
  await desk
    .getByRole("switch", { name: "Allow retention before bidding starts" })
    .click();
  await button(desk, "Create auction").dblclick();
  await expect(desk.getByText("Waiting for the auctioneer")).toBeVisible();
  expect((await state(desk, id)).settings).toEqual({
    mode: "hybrid",
    budget: 10000,
    base: 500,
    retention: true,
    bands: [
      { from: 0, step: 100 },
      { from: 2000, step: 200 },
    ],
  });
  await noOverflow(desk);

  // Private codes. A wrong one is refused, a used one gives the role.
  await sky.goto("/auction/" + id);
  await press(sky, "Enter invitation code");
  await sky.getByLabel(/^Invitation code/).fill("12");
  await press(sky, "Claim role");
  await expect(
    sky.getByText("Enter the 24 character invitation code."),
  ).toBeVisible();
  await sky.getByLabel(/^Invitation code/).fill("A".repeat(24));
  await press(sky, "Claim role");
  await expect(
    sky.getByText("This code is invalid, expired or already used."),
  ).toBeVisible();
  await press(sky, "Dismiss");
  await hill.goto("/auction/" + id);
  await press(hill, "Enter invitation code");
  await press(desk, "Manage access");
  await accessible(desk);
  await shot(desk, "access");
  for (const [who, role] of [
    [sky, "Sky"],
    [hill, "Hill"],
    [desk, "Auctioneer"],
  ] as const) {
    await press(desk, "Invite " + role);
    const spoken = desk.getByLabel(/^Invitation code, ([0-9A-F] ?){24}$/);
    const code = (await spoken.innerText()).trim();
    if (role === "Sky") {
      await accessible(desk);
      await shot(desk, "code");
    }
    // Not kept on the phone.
    expect(
      await desk.evaluate(
        (code) => JSON.stringify(localStorage).includes(code),
        code,
      ),
    ).toBe(false);
    await confirm(desk, "Close");
    await desk.waitForTimeout(600);
    if (who === desk) await press(desk, "Enter invitation code");
    await who.getByLabel(/^Invitation code/).fill(" " + code.toLowerCase());
    await press(who, "Claim role");
    await expect(button(who, "Claim role")).toHaveCount(0);
  }
  await expect(sky.getByText("Team owner")).toBeVisible();
  await expect(
    desk.getByText("Auctioneer", { exact: true }).first(),
  ).toBeVisible();
  await expect(button(desk, "Replace Sky")).toBeVisible();
  // Names of other people's accounts are not kept on the phone either.
  const saved = await desk.evaluate(
    (id) =>
      Object.entries(localStorage).find(([k]) => k.endsWith("/auctions/" + id)),
    id,
  );
  expect(saved![1]).toContain('"teams"');
  expect(saved![1]).not.toContain('"access"');

  // One player stays with a team before the bidding.
  await press(desk, "Retain player");
  await choose(desk, "Retaining team", "Hill");
  await choose(desk, "Retained player", "Zed");
  await desk.getByLabel("Retention cost · pts").fill("1200");
  await expect(desk.getByText(/8,800 pts after retention/)).toBeVisible();
  await press(desk, "Review retention");
  await confirm(desk, "Confirm retention");
  await expect(desk.getByLabel(/^Retained by\. Zed/)).toBeVisible();
  await expect(
    hill.getByRole("button", { name: "Hill, 1 in squad, 8,800 pts" }),
  ).toBeVisible();

  // The first player, bid for by both owners and in the hall.
  await expect(button(desk, "Reset setup")).toBeVisible();
  await choose(desk, "Player", "Ravi");
  await shot(desk, "present");
  await press(desk, "Present player");
  await expect(button(desk, "Reset setup")).toHaveCount(0);
  await expect(button(sky, "Bid 500 pts")).toBeVisible();
  await shot(sky, "owner");
  await noOverflow(sky);
  await accessible(sky);
  await press(sky, "Bid 500 pts");
  await expect(sky.getByText("9,500 pts", { exact: true })).toBeVisible();
  await accessible(sky);
  await shot(sky, "review");
  // A second tap reaches nothing.
  let posts = 0;
  sky.on("request", (r) => void (r.method() === "POST" && posts++));
  await sky.waitForTimeout(600);
  await button(sky, "Confirm bid").dblclick();
  await expect(sky.getByText(/^Your team is leading/)).toBeVisible();
  expect(posts).toBe(1);
  await expect(button(hill, "Bid 600 pts")).toBeEnabled();
  await press(hill, "Custom bid");
  await hill.getByLabel("Bid amount").fill("650");
  await expect(hill.getByText(/^Use 600 pts or a higher bid/)).toBeVisible();
  await hill.getByLabel("Bid amount").fill("900");
  await press(hill, "Bid 900 pts");
  await confirm(hill, "Confirm bid");
  await expect(sky.getByText("Outbid")).toBeVisible();

  const team = (name: string) =>
    desk.getByRole("button", {
      name: new RegExp("^" + name + ", (?!\\d+ in)"),
    });
  await expect(team("Hill")).toBeDisabled();
  await shot(desk, "floor");
  await noOverflow(desk);
  await accessible(desk);
  await team("Sky").click();
  await expect(
    desk.getByLabel(/^Leading bid\. Ravi.* 1000 points\. Sky/),
  ).toBeVisible();
  await press(desk, "Undo last bid");
  await expect(desk.getByLabel(/ 900 points\. Hill/)).toBeVisible();
  await expect(sky.getByText(/took back the last bid/)).toBeVisible();
  await desk.waitForTimeout(600);
  await press(desk, "Correct bid");
  await choose(desk, "Right team", "Sky");
  await desk.getByLabel(/^Right amount/).fill("400");
  await expect(desk.getByText("Use 500 pts or more.")).toBeVisible();
  await expect(button(desk, "Save correction")).toBeDisabled();
  await desk.getByLabel(/^Right amount/).fill("700");
  await accessible(desk);
  await shot(desk, "correct");
  await press(desk, "Save correction");
  await expect(desk.getByLabel(/ 700 points\. Sky/)).toBeVisible();
  await expect(sky.getByText(/corrected the last bid/)).toBeVisible();
  await desk.waitForTimeout(600);
  await press(desk, "Close lot");
  await expect(desk.getByText("Sale price", { exact: true })).toBeVisible();
  await confirm(desk, "Confirm sale");
  await expect(
    sky.getByLabel(/^Sold to\. Ravi.* 700 points\. Sky/),
  ).toBeVisible();

  // Somebody arrives late. The answer about it is lost once.
  await press(desk, /^Add players/);
  await desk.getByLabel("New player name").fill("Late Lee");
  let lost = 0;
  await desk.route("**/entries", async (r) => {
    if (lost++) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await desk.waitForTimeout(600);
  await press(desk, "Create and add");
  await expect(desk.getByText(/^Connection lost\./)).toBeVisible();
  await press(desk, "Create and add");
  await expect(desk.getByText("Late Lee can now be presented.")).toBeVisible();
  expect(
    (await state(desk, id)).players.filter((p) => p.name === "Late Lee"),
  ).toHaveLength(1);

  // Asha gets no bid, is offered again, and is placed by the organizer.
  const present = async (who: string, again = false) => {
    if (again) {
      await desk.waitForTimeout(600);
      await press(desk, /^Re-auction unsold/);
    }
    await choose(desk, "Player", new RegExp("^" + who));
    await press(desk, again ? "Re-auction player" : "Present player");
    await expect(
      desk.getByLabel(new RegExp("Opening bid\\. " + who)),
    ).toBeVisible();
    await press(desk, "Close lot");
    await confirm(desk, "Mark unsold");
    await expect(
      desk.getByLabel(new RegExp("^Lot closed\\. " + who)),
    ).toBeVisible();
  };
  await present("Asha");
  await expect(button(desk, "End auction")).toHaveCount(0);
  await present("Late Lee");
  await present("Asha", true);
  await press(desk, "Put a player in a team");
  await choose(desk, "Player to place", /^Asha/);
  await choose(desk, "Team", /^Sky/);
  await desk.getByLabel(/^Price · pts/).fill("99999");
  await expect(desk.getByText("Sky has only 9,300 pts.")).toBeVisible();
  await desk.getByLabel(/^Price · pts/).fill("300");
  await shot(desk, "assign");
  await press(desk, "Review change");
  await expect(desk.getByText("Asha joins Sky for 300 pts.")).toBeVisible();
  await confirm(desk, "Confirm change");
  await expect(button(desk, "Player to place, Select player")).toBeVisible();
  await noOverflow(desk);
  await accessible(desk);

  await desk.waitForTimeout(600);
  await press(desk, "End auction");
  await confirm(desk, "Confirm finish");
  for (const p of [desk, sky, hill])
    await expect(p.getByText("Auction complete")).toBeVisible();
  await accessible(desk);
  await shot(desk, "finished");
  const end = await state(desk, id);
  expect(end.finished).toBe(true);
  expect(
    Object.fromEntries(end.teams.map((t) => [t.name, t.remaining])),
  ).toEqual({ Hill: 8800, Sky: 9000 });
  expect(failures).toEqual([]);
});

test("two owners bid at the same moment: one leads, the other is told why not", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, hill, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  for (const p of [sky, hill]) {
    await p.goto("/auction/" + id);
    await press(p, "Bid 500 pts");
  }
  // Both requests are on their way before either is answered.
  let waiting: (() => void)[] = [];
  for (const p of [sky, hill])
    await p.route("**/v1/auctions/*", async (r) => {
      if (r.request().method() === "POST")
        await new Promise<void>((go) => {
          waiting.push(go);
          if (waiting.length === 2) waiting.forEach((done) => done());
        });
      await r.continue();
    });
  await sky.waitForTimeout(600);
  await Promise.all([press(sky, "Confirm bid"), press(hill, "Confirm bid")]);
  // Before the answer nobody is told that they lead.
  const leads = (p: Page) => p.getByText(/^Your team is leading/);
  await expect
    .poll(async () => (await leads(sky).count()) + (await leads(hill).count()))
    .toBe(1);
  const loser = (await leads(sky).count()) ? hill : sky;
  await expect(
    loser.getByText(
      "The auction changed. Refresh and check the current player and price.",
    ),
  ).toBeVisible();
  await expect(leads(loser)).toHaveCount(0);
  await expect(button(loser, "Bid 600 pts")).toBeEnabled();
  await shot(loser, "too-late");
  await accessible(loser);
  expect(bids(await state(sky, id))).toEqual([
    [loser === hill ? "Sky" : "Hill", 500],
  ]);
});

test("a review closes when a rival bid arrives first", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  await sky.goto("/auction/" + id);
  await press(sky, "Bid 500 pts");
  await expect(button(sky, "Confirm bid")).toBeVisible();
  await act({
    action: "bid",
    playerId: ids.Ravi,
    teamId: ids.Hill,
    amount: 500,
    floor: true,
  });
  await expect(button(sky, "Confirm bid")).toHaveCount(0);
  await expect(
    sky.getByText("Room changed. Check the latest bid."),
  ).toBeVisible();
  await expect(button(sky, "Bid 600 pts")).toBeEnabled();
});

test("a lost answer never becomes a second bid", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  await sky.goto("/auction/" + id);
  const keys: (string | undefined)[] = [];
  await sky.route("**/v1/auctions/*", async (r) => {
    if (r.request().method() !== "POST") return r.continue();
    keys.push(r.request().headers()["idempotency-key"]);
    if (keys.length > 1) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await press(sky, "Bid 500 pts");
  await confirm(sky, "Confirm bid");
  await expect(
    sky.getByText("Unconfirmed bid. Check the room before retrying."),
  ).toBeVisible();
  await shot(sky, "unconfirmed");
  // The room already shows the truth.
  await expect(sky.getByText(/^Your team is leading/)).toBeVisible();
  await sky.waitForTimeout(600);
  await button(sky, "Retry same request").dblclick();
  await expect(sky.getByText(/^Unconfirmed/)).toHaveCount(0);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(bids(await state(sky, id))).toEqual([["Sky", 500]]);
});

test("the purse is the limit, in the app and on the server", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL, { budget: 1000 });
  await act({ action: "present", playerId: ids.Ravi });
  await sky.goto("/auction/" + id);
  await press(sky, "Custom bid");
  await sky.getByLabel("Bid amount").fill("1100");
  await expect(sky.getByText("Bid exceeds the remaining purse.")).toBeVisible();
  await expect(button(sky, "Bid")).toBeDisabled();
  const refused = async (data: object) => {
    const { csrf } = await (await sky.request.get("/v1/session")).json();
    const { version } = await state(sky, id);
    const answer = await sky.request.post("/v1/auctions/" + id, {
      headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
      data: { action: "bid", version, floor: false, teamId: ids.Sky, ...data },
    });
    return [answer.status(), (await answer.json()).error];
  };
  expect(await refused({ playerId: ids.Ravi, amount: 1100 })).toEqual([
    409,
    "Insufficient points in this team’s purse.",
  ]);
  await sky.getByLabel("Bid amount").fill("800");
  await press(sky, "Bid 800 pts");
  await confirm(sky, "Confirm bid");
  await expect(sky.getByText(/^Your team is leading/)).toBeVisible();
  await act({ action: "close", playerId: ids.Ravi });
  await act({ action: "present", playerId: ids.Omar });
  await expect(
    sky.getByText("Insufficient purse for the next bid."),
  ).toBeVisible();
  await expect(sky.getByText("Purse too low")).toBeVisible();
  await expect(button(sky, "Bid")).toBeDisabled();
  await noOverflow(sky);
});

test("a lost connection during a lot locks bidding until the room is known again", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  let cut = false;
  const lines: { close(): Promise<void> }[] = [];
  await sky.routeWebSocket(/\/live$/, (socket) => {
    if (cut) return void socket.close();
    lines.push(socket);
    socket.connectToServer();
  });
  await sky.goto("/auction/" + id);
  await expect(button(sky, "Bid 500 pts")).toBeEnabled();
  await expect.poll(() => lines.length).toBeGreaterThan(0);
  cut = true;
  await sky.route("**/v1/**", (r) => r.abort());
  await Promise.all(lines.map((l) => l.close()));
  await expect(sky.getByText("Reconnecting", { exact: true })).toBeVisible();
  await expect(sky.getByText(/Showing the last saved update/)).toBeVisible();
  await expect(sky.getByLabel(/^Last confirmed · Opening bid/)).toBeVisible();
  await expect(button(sky, "Bid 500 pts")).toBeDisabled();
  await shot(sky, "offline");
  await accessible(sky);
  await act({
    action: "bid",
    playerId: ids.Ravi,
    teamId: ids.Hill,
    amount: 700,
    floor: true,
  });
  await sky.unroute("**/v1/**");
  cut = false;
  await expect(button(sky, "Bid 800 pts")).toBeEnabled({ timeout: 9000 });
  await expect(sky.getByText("Connected", { exact: true })).toBeVisible();
  await press(sky, "Bid 800 pts");
  await confirm(sky, "Confirm bid");
  await expect(sky.getByText(/^Your team is leading/)).toBeVisible();
  expect(bids(await state(sky, id))).toEqual([
    ["Sky", 800],
    ["Hill", 700],
  ]);
});

test("a server that falls silent is noticed within seconds", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  let silent = false;
  await sky.routeWebSocket(/\/live$/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((text) => {
      if (!silent) socket.send(text);
    });
  });
  await sky.route("**/v1/auctions/*", async (route) => {
    while (silent) await new Promise((done) => setTimeout(done, 100));
    await route.continue().catch(() => {});
  });
  await sky.goto("/auction/" + id);
  await expect(button(sky, "Bid 500 pts")).toBeEnabled();
  await expect(
    sky.getByText(/^0 players · You can bid up to [\d,]+ pts$/),
  ).toBeVisible();
  await noOverflow(sky);
  await shot(sky, "owner-line");
  // The first beat of the live line has been heard.
  await sky.waitForTimeout(6000);
  silent = true;
  await expect(sky.getByText("Reconnecting", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  await expect(button(sky, "Bid 500 pts")).toBeDisabled();
  await sky.waitForTimeout(800);
  await shot(sky, "silent");
  await accessible(sky);
  silent = false;
  await expect(button(sky, "Bid 500 pts")).toBeEnabled({ timeout: 10_000 });
});

test("silence is noticed as fast where live lines are blocked", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  let silent = false;
  await sky.routeWebSocket(/\/live$/, (socket) => socket.close({ code: 1013 }));
  await sky.route("**/v1/auctions/*", async (route) => {
    while (silent) await new Promise((done) => setTimeout(done, 100));
    await route.continue().catch(() => {});
  });
  await sky.goto("/auction/" + id);
  await expect(button(sky, "Bid 500 pts")).toBeEnabled();
  silent = true;
  // At most 2.5 seconds to the next question, and 5 for its answer.
  await expect(sky.getByText("Reconnecting", { exact: true })).toBeVisible({
    timeout: 9000,
  });
  await expect(button(sky, "Bid 500 pts")).toBeDisabled();
  silent = false;
  await expect(button(sky, "Bid 500 pts")).toBeEnabled({ timeout: 10_000 });
});

test("news keeps coming often after the live line is lost for good", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  let lose = () => {},
    lines = 0;
  await sky.routeWebSocket(/\/live$/, (socket) => {
    if (lines++) return void socket.close({ code: 1013 });
    socket.send("ready");
    lose = () => void socket.close({ code: 1013 });
  });
  await sky.goto("/auction/" + id);
  await expect(button(sky, "Bid 500 pts")).toBeEnabled();
  await sky.waitForTimeout(1000);
  lose();
  // The question asked at once must not be the last one for half a minute.
  await sky.waitForTimeout(1500);
  await act({
    action: "bid",
    playerId: ids.Ravi,
    teamId: ids.Hill,
    amount: 500,
    floor: true,
  });
  await expect(button(sky, "Bid 600 pts")).toBeEnabled({ timeout: 6000 });
});

test("an owner who is outbid after a custom bid can bid at once", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  await sky.goto("/auction/" + id);
  await press(sky, "Custom bid");
  // A phone does not say that a field lost the focus when it is taken away.
  await sky.evaluate(() =>
    window.addEventListener(
      "focusout",
      (e) => e.stopImmediatePropagation(),
      true,
    ),
  );
  await sky.getByLabel("Bid amount").fill("800");
  await press(sky, "Bid 800 pts");
  await confirm(sky, "Confirm bid");
  await expect(sky.getByText(/^Your team is leading/)).toBeVisible();
  await act({
    action: "bid",
    playerId: ids.Ravi,
    teamId: ids.Hill,
    amount: 900,
    floor: true,
  });
  await expect(button(sky, "Bid 1,000 pts")).toBeEnabled();
});

test("outsiders and a revoked owner cannot bid", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, desk, sky, act } = await room(browser, baseURL);
  await act({ action: "present", playerId: ids.Ravi });
  // A visitor only watches, and is offered to sign in.
  const guest = await person(browser, baseURL);
  await guest.goto("/auction/" + id);
  await expect(guest.getByText(/Watch only/)).toBeVisible();
  await expect(button(guest, "Sign in to join")).toBeVisible();
  await expect(button(guest, /^(Bid|Close lot|Manage access)/)).toHaveCount(0);
  await accessible(guest);
  await shot(guest, "guest");
  await press(guest, "Sign in to join");
  await expect(guest).toHaveURL("/signin");

  // The owner's screen still shows the bid button when the role is taken away.
  await sky.goto("/auction/" + id);
  await press(sky, "Bid 500 pts");
  await expect(button(sky, "Confirm bid")).toBeVisible();
  await sky.route("**/v1/auctions/*", (r) =>
    r.request().method() === "GET" ? new Promise(() => {}) : r.continue(),
  );
  await desk.goto("/auction/" + id);
  await press(desk, "Manage access");
  await press(desk, "Revoke Sky");
  await expect(
    desk.getByText("This immediately cancels the existing code or assignment."),
  ).toBeVisible();
  await accessible(desk);
  await confirm(desk, "Revoke access");
  await expect(button(desk, "Invite Sky")).toBeVisible();
  await confirm(sky, "Confirm bid");
  await sky.unroute("**/v1/auctions/*");
  await expect(
    sky.getByText("You cannot bid for this team in this auction."),
  ).toBeVisible();
  await expect(sky.getByText(/Watch only/)).toBeVisible({ timeout: 20_000 });
  await expect(button(sky, /^Bid/)).toHaveCount(0);
  expect(bids(await state(sky, id))).toEqual([]);
});

test("a floor-only room, and starting the setup again", async ({
  browser,
  baseURL,
}) => {
  const { id, ids, desk, sky, act } = await room(browser, baseURL, {
    mode: "physical",
  });
  await desk.goto("/auction/" + id);
  await sky.goto("/auction/" + id);
  await expect(sky.getByText("Waiting for the auctioneer")).toBeVisible();
  await press(desk, "Reset setup");
  await expect(desk.getByText("Reset auction setup?")).toBeVisible();
  await accessible(desk);
  await desk.waitForTimeout(600);
  // The second is in the window, the first is on the page behind it.
  await press(desk, "Reset setup");
  await expect(desk.getByText("Rules & pricing")).toBeVisible();
  await expect(
    sky.getByText("This tournament has no auction yet."),
  ).toBeVisible();
  await desk.waitForTimeout(600);
  await desk.getByRole("radio", { name: "Physical" }).click();
  await expect(
    desk.getByText(/^Only the auctioneer can record bids\./),
  ).toBeVisible();
  await press(desk, "Create auction");
  await expect(desk.getByText("Waiting for the auctioneer")).toBeVisible();
  await claim(desk, desk, id, null);
  await claim(desk, sky, id, ids.Sky);
  await act({ action: "present", playerId: ids.Ravi });
  await expect(
    sky.getByText("Only the auctioneer can enter floor bids in this room."),
  ).toBeVisible();
  await expect(button(sky, /^Bid/)).toHaveCount(0);
  await expect(sky.getByText("Floor bidding")).toBeVisible();
  // Dark, with everything the auctioneer has.
  await desk.emulateMedia({ colorScheme: "dark" });
  await expect(button(desk, "Close lot")).toBeVisible();
  await accessible(desk);
  await shot(desk, "floor-dark");
});

test("the chosen set stays through lots and restarts, and unsold players wait for a re-auction", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const desk = await person(browser, baseURL, "admin");
  const guest = await person(browser, baseURL);
  const long = "Set 10 Emerging wicketkeepers and all-rounders U19";
  const groups = {
    "Set 1": ["Asha", "Bala", "Chan"],
    "Set 2": ["Dev", "Eli"],
    [long]: ["Fay"],
  };
  const { id, ids } = await cup(
    desk,
    ["Sky", "Hill"],
    Object.values(groups).flat(),
  );
  const setup = {
    ...rules,
    mode: "physical",
    categories: Object.entries(groups).flatMap(([category, names]) =>
      names.map((n) => ({ playerId: ids[n], category })),
    ),
  };
  await send(desk, "/auctions/" + id, setup);
  await desk.goto("/auction/" + id);
  await guest.goto("/auction/" + id);
  const both = async (name: string) => {
    if (!process.env.SHOTS) return;
    for (const colorScheme of ["light", "dark"] as const) {
      await desk.emulateMedia({ colorScheme });
      for (const [width, height] of [
        [360, 1500],
        [768, 1300],
        [1366, 1300],
      ]) {
        await desk.setViewportSize({ width, height });
        await desk.waitForTimeout(300);
        await shot(desk, `app-${name}-${width}-${colorScheme}`);
      }
    }
    await desk.emulateMedia({ colorScheme: "light" });
    await desk.setViewportSize(phone.viewport);
  };
  const chosen = (set: string) =>
    expect(button(desk, "Set, " + set)).toBeEnabled();
  const up = (who: string) =>
    expect(button(desk, "Player, " + who)).toBeVisible();
  const counts = (text: string) =>
    expect(desk.getByLabel(text, { exact: true })).toBeVisible();
  const lot = async (sold: boolean, action = "Present player") => {
    await desk.waitForTimeout(600);
    await press(desk, action);
    if (sold) await press(desk, /^Hill, (?!\d+ in)/);
    if (sold)
      await expect(desk.getByLabel(/^Leading bid.* Hill/)).toBeVisible();
    await desk.waitForTimeout(600);
    await press(desk, "Close lot");
    await confirm(desk, sold ? "Confirm sale" : "Mark unsold");
    await expect(button(desk, /^Set, /)).toBeVisible();
  };
  await chosen("All sets");
  await choose(desk, "Set", /^Set 1$/);
  await lot(true);
  await chosen("Set 1");
  await up("Bala");
  await desk.waitForTimeout(600);
  await press(desk, "Present player");
  await expect(button(desk, "Close lot")).toBeVisible();
  await desk.reload();
  await counts("Set 1, 1 waiting · 1 sold · 0 unsold, current");
  // A visitor sees the same number.
  await expect(guest.getByLabel(/Bala, Set 1 · 1 waiting/)).toBeVisible();
  await both("live");
  await press(desk, "Close lot");
  await confirm(desk, "Mark unsold");
  await chosen("Set 1");
  await desk.reload();
  await chosen("Set 1");
  await up("Chan");
  await expect(button(desk, "Draw random")).toBeDisabled();
  await both("first-pass");
  await lot(false);
  await chosen("Set 1");
  await expect(
    desk.getByText("Set 1 finished. 2 players unsold."),
  ).toBeVisible();
  await expect(button(desk, "Present player")).toBeDisabled();
  await noOverflow(desk);
  await accessible(desk);
  await both("finished-set");
  await desk.waitForTimeout(600);
  await press(desk, "Re-auction unsold (2)");
  await expect(desk.getByText("Re-auction", { exact: true })).toBeVisible();
  await up("Bala · Unsold");
  await both("re-auction");
  await accessible(desk);
  await lot(false, "Re-auction player");
  await desk.reload();
  await up("Chan · Unsold");
  await desk.waitForTimeout(600);
  await press(desk, "Stop re-auction");
  await up("No players left");
  await desk.waitForTimeout(600);
  await press(desk, "Go to Set 2");
  await chosen("Set 2");
  await up("Dev");
  await lot(true);
  await lot(true);
  await desk.waitForTimeout(600);
  await press(desk, "Go to " + long);
  await chosen(long);
  await noOverflow(desk);
  await both("long-name");

  // Another auction does not inherit it, and neither does a new setup.
  const second = await cup(desk, ["Sky", "Hill"], ["Asha", "Dev"]);
  const again = {
    ...rules,
    categories: [
      { playerId: second.ids.Asha, category: "Set 1" },
      { playerId: second.ids.Dev, category: "Set 2" },
    ],
  };
  await send(desk, "/auctions/" + second.id, again);
  await desk.goto("/auction/" + second.id);
  await chosen("All sets");
  await choose(desk, "Set", /^Set 2$/);
  await desk.reload();
  await chosen("Set 2");
  await desk.goto("/auctions");
  const { csrf } = await (await desk.request.get("/v1/session")).json();
  const reset = await desk.request.delete("/v1/auctions/" + second.id, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    data: { version: (await state(desk, second.id)).version },
  });
  expect(reset.ok()).toBeTruthy();
  await send(desk, "/auctions/" + second.id, again);
  await desk.goto("/auction/" + second.id);
  await chosen("All sets");
});

test("sets are arranged on a phone, before and during the auction, and two organizers do not undo each other", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const page = await person(browser, baseURL, "admin");
  const guests = Array.from({ length: 8 }, (_, i) => "Guest " + (i + 1));
  const { id, ids } = await cup(page, ["Sky", "Hill"], guests);
  const text = (words: string | RegExp) =>
    page.getByText(words, { exact: true }).and(page.locator(":visible"));
  const good = async (name: string) => {
    await page.setViewportSize({ width: 320, height: 780 });
    await noOverflow(page);
    await page.setViewportSize(phone.viewport);
    await accessible(page);
    if (!process.env.SHOTS) return;
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const [width, height] of [
        [360, 1500],
        [1366, 1300],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        await shot(page, `app-${name}-${width}-${colorScheme}`);
      }
    }
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize(phone.viewport);
  };
  await page.goto("/people/" + id);
  await press(page, "Playing role of Guest 1");
  await choose(page, "How this player plays", "Wicketkeeper-batter");
  await press(page, "Save role");
  await expect(text("Player · Wicketkeeper-batter")).toBeVisible();
  await page.getByRole("tab", { name: "Sets · 0" }).click();
  for (const name of ["Set 1", "Set 2", "Marquee"]) {
    await page.getByLabel("New set", { exact: true }).fill(name);
    await press(page, "Add set");
    await expect(text(name + " is added.")).toBeVisible();
  }
  await press(page, "Change order");
  await press(page, "Move Marquee down");
  await expect(text("Marquee is now 2 of 3.")).toBeVisible();
  await press(page, "Move Marquee down");
  await expect(text("Marquee is now 3 of 3.")).toBeVisible();
  await good("order");
  await press(page, "Save order");
  await expect(text("The new order is saved.")).toBeVisible();
  await press(page, "Choose players for Marquee");
  await page.getByRole("checkbox", { name: /^Guest 1,/ }).click();
  await page.getByRole("checkbox", { name: "Guest 2", exact: true }).click();
  await good("choose");
  await press(page, "Save players");
  await press(page, "Add all 6 players without a set to Set 1");
  await expect(text("6 players are now in Set 1.")).toBeVisible();
  await good("sets");

  await page.goto("/auction/" + id);
  await expect(text("Sets without players: Set 2.")).toBeVisible();
  await good("setup");
  await press(page, "Create auction");
  await expect(text("Teams without an owner: Hill, Sky.")).toBeVisible();
  expect((await state(page, id)).sets?.map((s) => s.name)).toEqual([
    "Set 1",
    "Set 2",
    "Marquee",
  ]);
  await press(page, "Auction sets");
  await press(page, "Name and price · Marquee");
  await page.getByLabel("Name", { exact: true }).fill("Stars");
  await page.getByLabel("Opening price · pts", { exact: true }).fill("300");
  await good("price");
  await press(page, "Save set");
  await expect(text("Opens at 300 pts")).toBeVisible();
  await press(page, "Change order");
  await press(page, "Move Stars up");
  await send(page, "/auctions/" + id, {
    action: "order_sets",
    order: ["Set 2", "Set 1", "Stars"],
  });
  await press(page, "Save order");
  await expect(
    page.getByText(/The order is now Set 2, Set 1, Stars\./),
  ).toBeVisible();
  await good("conflict");
  await press(page, "Replace with mine");
  await expect(text("The new order is saved.")).toBeVisible();
  expect((await state(page, id)).sets?.map((s) => s.name)).toEqual([
    "Set 1",
    "Stars",
    "Set 2",
  ]);

  await choose(page, "Set", /^Stars$/);
  await press(page, "Present player");
  await expect(
    page.getByLabel(/Guest 1, Stars\. Wicketkeeper-batter\. 300 points/),
  ).toBeVisible();
  if (process.env.SHOTS) {
    await page.evaluate(() => scrollTo(0, 0));
    await page
      .getByLabel(/Guest 1, Stars/)
      .evaluate((e) => e.scrollIntoView({ block: "center" }));
    await shot(page, "app-lot-360-light");
  }
  const { version } = await state(page, id);
  // Its fold stayed open. Guest 1 is on the stage and cannot move any more.
  await expect(
    text("Its players are coming up, so its name and price stay."),
  ).toBeVisible();
  await press(page, "Choose players for Set 2");
  await expect(
    page.getByRole("checkbox", { name: /^Guest 1, .*Already presented$/ }),
  ).toBeDisabled();
  await page.getByRole("checkbox", { name: /^Guest 2,/ }).click();
  await good("stage");
  await press(page, "Save players");
  await expect
    .poll(async () =>
      (await state(page, id)).players
        .filter((p) => p.category === "Set 2")
        .map((p) => p.name),
    )
    .toEqual(["Guest 2"]);
  // The next bid knows the version from before the change.
  await send(page, "/auctions/" + id, {
    action: "bid",
    playerId: ids["Guest 1"],
    teamId: ids.Sky,
    amount: 300,
    floor: true,
    version,
  });
  await expect(page.getByLabel(/^Leading bid.* Sky/)).toBeVisible();
});
