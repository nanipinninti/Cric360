import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { first, noOverflow, record, send } from "../e2e/helpers";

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
// The browser build keeps earlier pages behind the open one, switched off.
const open = (
  p: Page,
  role: "link" | "tab" | "button" | "radio" | "switch" | "checkbox",
  name: string | RegExp,
) =>
  p
    .getByRole(role, { name, exact: true })
    .and(p.locator(":not([inert] *)"))
    .filter({ visible: true })
    .last();
const text = (p: Page, what: string | RegExp) =>
  p
    .getByText(what)
    .and(p.locator(":not([inert] *)"))
    .filter({ visible: true })
    .last();
const field = (p: Page, name: string | RegExp) =>
  p
    .getByRole("textbox", { name })
    .and(p.locator(":not([inert] *)"))
    .filter({ visible: true })
    .last();
const press = (p: Page, name: string | RegExp) =>
  open(p, "button", name).click();
const choose = async (p: Page, label: string, option: string | RegExp) => {
  await press(p, new RegExp("^" + label + ", "));
  await p.getByRole("radio", { name: option, exact: true }).click();
};
const shot = (page: Page, name: string) =>
  process.env.SHOTS
    ? page.screenshot({
        path: process.env.SHOTS + "/" + name + ".png",
        fullPage: false,
      })
    : undefined;
const good = async (page: Page, name: string) => {
  await noOverflow(page);
  await accessible(page);
  await shot(page, name);
};

type Who = "other" | "organizer" | "admin" | "player";
async function person(browser: Browser, baseURL: string | undefined, who: Who) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 360, height: 780 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await send(page, "/auth/demo", { identity: who });
  return page;
}
const read = async (p: Page, path: string) =>
  (await p.request.get("/v1" + path)).json();
const tag = () => randomUUID().slice(0, 4);
async function cup(o: Page, name: string, teams: string[], format = "league") {
  const { id } = await send(o, "/tournaments", { name, format, overs: 2 });
  const ids: Record<string, string> = {};
  for (const team of teams)
    ids[team] = (
      await send(o, `/tournaments/${id}/entries`, {
        kind: "team",
        name: team,
        players: ["Ari", "Bex", "Cole", "Dev"].map((n) => n + " " + team),
      })
    ).id;
  return { id: id as string, ids };
}
const fixture = async (o: Page, id: string, ids: string[], stage = "Opening") =>
  (
    await send(o, `/tournaments/${id}/fixtures`, {
      home: ids[0],
      away: ids[1],
      stage,
      startsAt: "2031-03-04T12:30:00.000Z",
      knockout: false,
    })
  ).id as string;
const stored = (p: Page) =>
  p.evaluate(() => JSON.stringify(Object.entries(localStorage)));
// A drawn picture, twice as wide as high.
async function pick(p: Page, button: string) {
  const drawn = await p.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 600;
    const d = c.getContext("2d")!;
    d.fillStyle = "#0754b3";
    d.fillRect(0, 0, 1200, 600);
    d.fillStyle = "#ffce59";
    d.fillRect(400, 100, 400, 400);
    return c.toDataURL("image/png").split(",")[1];
  });
  const chooser = p.waitForEvent("filechooser");
  await press(p, button);
  await (
    await chooser
  ).setFiles({
    name: "drawn.png",
    mimeType: "image/png",
    buffer: Buffer.from(drawn, "base64"),
  });
  await expect(text(p, "Not saved yet")).toBeVisible();
}

test("an organizer goes from a new tournament to a scheduled match", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const page = await person(browser, baseURL, "other");
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(String(e)));
  const name = "Coast Cup " + tag();
  await page.goto("/tournaments");
  await press(page, "New tournament");
  await press(page, "Create tournament");
  await expect(text(page, "Enter a name.")).toBeVisible();
  await field(page, /^Tournament name/).fill(name);
  await choose(page, "Format", "Groups");
  await field(page, "Overs").fill("51");
  await press(page, "Create tournament");
  await expect(text(page, /from 1 to 50/)).toBeVisible();
  await field(page, /^Overs/).fill("3");
  await good(page, "new-tournament");
  // The answer is lost after the server saved it, then the button is hit twice.
  let sent = 0;
  await page.route("**/v1/tournaments", async (r) => {
    if (r.request().method() !== "POST" || sent++) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await press(page, "Create tournament");
  await expect(text(page, /^Connection lost/)).toBeVisible();
  await open(page, "button", "Create tournament").dblclick();
  await expect(page).toHaveURL(/\/tournaments\/[0-9a-f-]{36}$/);
  const id = page.url().split("/").at(-1)!;
  const { items } = await read(page, "/tournaments");
  expect(items.filter((t: { name: string }) => t.name === name)).toHaveLength(
    1,
  );
  await page.unroute("**/v1/tournaments");
  await expect(text(page, "Organizer desk")).toBeVisible();
  await good(page, "desk");

  // Teams, their players, people and a category.
  await press(page, "Players and teams");
  await expect(page).toHaveURL("/people/" + id);
  await expect(text(page, "No players yet.")).toBeVisible();
  await good(page, "people-empty");
  await open(page, "tab", "Teams · 0").click();
  for (const team of ["Gulls", "Terns"]) {
    await field(page, "New team name").fill(team);
    await press(page, "Add team");
    await expect(
      text(page, new RegExp("^" + team + " is added")),
    ).toBeVisible();
    await press(page, "Add players of " + team);
    for (const player of ["Ana", "Bo", "Cy"]) {
      await field(page, "Find or add a player").fill(player + " " + team);
      await press(page, `Add “${player} ${team}”`);
      await expect(text(page, `${player} ${team} is added.`)).toBeVisible();
    }
    await field(page, "Find or add a player").fill("ana " + team);
    await press(page, `Add “ana ${team}”`);
    await expect(text(page, /is already in this team/)).toBeVisible();
    await good(page, "team-players");
    await press(page, "Save players");
    await expect(open(page, "button", "Edit players of " + team)).toBeVisible();
  }
  await field(page, "New team name").fill("gulls");
  await press(page, "Add team");
  await expect(text(page, /A team with this name is already/)).toBeVisible();
  await good(page, "teams");
  await open(page, "tab", /^Players · /).click();
  await field(page, "Find or add a player").fill("Solo Guest");
  await press(page, "Create guest player “Solo Guest”");
  await expect(text(page, "Solo Guest is added.")).toBeVisible();
  await press(page, "Rename Solo Guest");
  await field(page, "Name").fill("Solo Star");
  await press(page, "Save name");
  await expect(open(page, "button", "Rename Solo Star")).toBeVisible();
  await good(page, "players");
  await open(page, "tab", "Categories · 0").click();
  await press(page, "Add Batter");
  await expect(text(page, "Batter is added.")).toBeVisible();
  await press(page, "Choose players for Batter");
  await open(page, "checkbox", "Solo Star").click();
  await good(page, "category");
  await press(page, "Save players");
  await expect(text(page, "Solo Star")).toBeVisible();
  const after = await read(page, "/tournaments/" + id);
  expect(
    after.entries.find((e: { name: string }) => e.name === "Solo Star")
      .categoryId,
  ).toBe(after.categories[0].id);

  // Two people register. One is approved, one rejected and then removed.
  const guest = await browser.newPage({ baseURL });
  for (const who of ["Wanted", "Unwanted"])
    await send(guest, `/tournaments/${id}/entries`, {
      kind: "player",
      name: who,
      email: who.toLowerCase() + tag() + "@example.invalid",
      players: [],
    });
  await guest.close();
  await press(page, "View tournament");
  // Both pages have a Refresh button, so wait until the earlier one is away.
  await expect(text(page, /^Everyone you add joins/)).toHaveCount(0);
  await press(page, "Refresh");
  await expect(
    open(page, "button", "Review entries · 2 pending"),
  ).toBeVisible();
  await press(page, "Approve Wanted");
  await expect(
    open(page, "button", "Review entries · 1 pending"),
  ).toBeVisible();
  await press(page, "Reject Unwanted");
  await expect(
    open(page, "button", "Review entries · 0 pending"),
  ).toBeVisible();
  await expect(text(page, /@example\.invalid$/)).toBeVisible();
  await good(page, "review");
  await press(page, "Remove Unwanted");
  await press(page, "Remove player");
  await expect(open(page, "button", "Remove Unwanted")).toHaveCount(0);
  await press(page, "Close registration");
  await expect(open(page, "button", "Reopen registration")).toBeVisible();
  // Nobody's email address stays on the phone.
  expect(await stored(page)).toContain(id);
  expect(await stored(page)).not.toContain("@example.invalid");

  // The match.
  await press(page, "Schedule fixture");
  await press(page, "Add fixture");
  await expect(text(page, "Choose both teams.")).toBeVisible();
  await choose(page, "First team", "Gulls");
  await choose(page, "Second team", "Gulls");
  await press(page, "Add fixture");
  await expect(text(page, "Choose two different teams.")).toBeVisible();
  await choose(page, "Second team", "Terns");
  await field(page, "Start date").fill("31022031");
  await field(page, "Start time").fill("1830");
  await expect(field(page, "Start time")).toHaveValue("18:30");
  await press(page, "Add fixture");
  await expect(text(page, /^Enter a start like/)).toBeVisible();
  await field(page, "Start date").fill("04/03/2031");
  await field(page, "Overs per side").fill("4");
  await expect(text(page, /net run rate less fair/)).toBeVisible();
  await good(page, "schedule");
  await open(page, "button", "Add fixture").dblclick();
  await expect(text(page, "Fixture scheduled")).toBeVisible();
  await expect(open(page, "button", "Edit match, Gulls v Terns")).toBeVisible();
  let { fixtures } = await read(page, "/tournaments/" + id);
  expect(fixtures).toHaveLength(1);
  expect(fixtures[0]).toMatchObject({ stage: "Group A", overs: 4 });
  expect(new Date(fixtures[0].startsAt).getTime()).toBe(
    await page.evaluate(() => new Date(2031, 2, 4, 18, 30).getTime()),
  );
  await press(page, "Edit match, Gulls v Terns");
  await field(page, "Stage").fill("Final");
  await open(page, "switch", /^Knockout/).click();
  await good(page, "edit-match");
  await press(page, "Save match");
  await expect(text(page, /^Final · /)).toBeVisible();
  // The mark counts, whatever the stage is called.
  await press(page, "Edit match, Gulls v Terns");
  await field(page, "Stage").fill("Cup night");
  // The form for another match has its own Knockout switch.
  const knockouts = page
    .getByRole("switch", { name: /^Knockout/ })
    .and(page.locator(":not([inert] *)"));
  const before = await knockouts.count();
  await open(page, "switch", /^This is the final/).click();
  await expect(knockouts).toHaveCount(before - 1);
  await good(page, "edit-final");
  await press(page, "Save match");
  await expect(text(page, /^Cup night · Final · /)).toBeVisible();
  expect((await read(page, "/tournaments/" + id)).fixtures[0].final).toBe(true);
  await press(page, "Edit match, Gulls v Terns");
  await field(page, "Stage").fill("Final");
  await press(page, "Save match");
  await expect(text(page, /^Final · /)).toBeVisible();
  ({ fixtures } = await read(page, "/tournaments/" + id));
  expect(fixtures[0]).toMatchObject({ stage: "Final", knockout: true });

  // A changed team list reaches the match only when asked for.
  await press(page, "Edit players of Gulls");
  await field(page, /^Player 3/).fill("Di Gulls");
  await press(page, "Save players");
  await expect(open(page, "button", "Edit players of Gulls")).toBeVisible();
  await press(page, "Change lineups, Gulls v Terns");
  await expect(text(page, "3. Di Gulls")).toBeVisible();
  await good(page, "lineups");
  await press(page, "Use these lists");
  await expect(
    open(page, "button", "Change lineups, Gulls v Terns"),
  ).toBeVisible();
  const match = await read(page, "/quick/" + fixtures[0].quickId);
  expect(match.setup.teams[0].players).toContain("Di Gulls");

  // Settings, and deleting everything by name.
  await press(page, "Tournament settings");
  await field(page, "Tournament name").fill(name + " II");
  await press(page, "Save settings");
  await expect(text(page, "Settings saved")).toBeVisible();
  await press(page, "Delete tournament");
  await expect(
    text(page, /removes 2 teams, 2 players and 1 match/),
  ).toBeVisible();
  await good(page, "delete-tournament");
  await press(page, "Delete tournament");
  await expect(text(page, /^Type the current name/)).toBeVisible();
  await field(page, /^Type “/).fill(name.toUpperCase() + " ii ");
  await press(page, "Delete tournament");
  await expect(page).toHaveURL("/tournaments");
  expect((await page.request.get("/v1/tournaments/" + id)).status()).toBe(404);
  expect(failures).toEqual([]);
  await page.close();
});

test("a team gets a captain, a vice-captain and a wicketkeeper", async ({
  browser,
  baseURL,
}) => {
  const page = await person(browser, baseURL, "other");
  const { id, ids } = await cup(page, "Captain Cup " + tag(), [
    "Kites",
    "Larks",
  ]);
  await page.goto("/tournaments/" + id);
  await press(page, "Teams and players");
  await expect(open(page, "button", /^Kites, 4 players/)).toBeInViewport();
  await press(page, "Set captain of Kites");
  const choice = (label: string, name: string) =>
    page
      .getByRole("radiogroup", { name: label, exact: true })
      .getByRole("radio", { name, exact: true });
  await choice("Captain", "Cole Kites").click();
  await expect(choice("Vice-captain", "Cole Kites")).toHaveCount(0);
  await choice("Vice-captain", "Ari Kites").click();
  await choice("Wicketkeeper", "Cole Kites").click();
  await accessible(page);
  await shot(page, "captain-form");
  await press(page, "Save");
  await expect(text(page, "Captain · Wicketkeeper")).toBeVisible();
  await expect(text(page, "Vice-captain")).toBeVisible();
  await expect(open(page, "button", "Change captain of Kites")).toBeVisible();
  const team = (await read(page, "/tournaments/" + id)).teams.find(
    (t: { id: string }) => t.id === ids.Kites,
  );
  expect(team.leaders).toEqual({
    captain: "Cole Kites",
    viceCaptain: "Ari Kites",
    keeper: "Cole Kites",
  });
  await shot(page, "captain");
  // Everybody sees it. Only an organizer changes it.
  const visitor = await person(browser, baseURL, "player");
  await visitor.goto("/tournaments/" + id);
  await expect(text(visitor, "Captain · Wicketkeeper")).toBeVisible();
  await expect(open(visitor, "button", /captain of/)).toHaveCount(0);
  await visitor.close();
  await page.close();
});

test("a request is approved in the app, and two organizers change the same things", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const o = await person(browser, baseURL, "other");
  const name = "Shared Cup " + tag();
  const { id, ids } = await cup(o, name, ["Kites", "Owls"]);
  const match = await fixture(o, id, [ids.Kites, ids.Owls]);
  const kiran = await person(browser, baseURL, "organizer");
  const session = await read(kiran, "/session");

  // Before the approval nothing can be managed.
  await kiran.goto("/tournaments/" + id);
  await expect(
    text(kiran, "Kites v Owls").or(text(kiran, "Fixtures")),
  ).toBeVisible();
  await expect(kiran.getByText("Organizer desk")).toHaveCount(0);
  await kiran.goto("/tournaments");
  await press(kiran, "Organizer verification");
  await expect(kiran).toHaveURL("/organizer");
  await press(kiran, "Request verification");
  await expect(text(kiran, "Tell us about the event.")).toBeVisible();
  await field(kiran, "City").fill("Port Town");
  await field(kiran, /^Event details/).fill("Ten teams in spring");
  await good(kiran, "request");
  await open(kiran, "button", "Request verification").dblclick();
  await expect(text(kiran, "Under review")).toBeVisible();
  await expect(text(kiran, /Port Town · Ten teams in spring/)).toBeVisible();

  const admin = await person(browser, baseURL, "admin");
  await admin.goto("/admin");
  await expect(text(admin, "Operations")).toBeVisible();
  await good(admin, "admin");
  await open(admin, "tab", "Requests").click();
  await press(admin, "Approve " + session.user.name);
  await expect(text(admin, "Write a short note.")).toBeVisible();
  await choose(admin, "Event", name);
  await field(admin, /^Decision note/).fill("Welcome");
  await good(admin, "admin-requests");
  await press(admin, "Approve " + session.user.name);
  await expect(text(admin, "Decision recorded.")).toBeVisible();
  await expect(
    open(admin, "button", "Approve " + session.user.name),
  ).toHaveCount(0);
  // Accounts and their addresses are never kept on the phone.
  expect(await stored(admin)).not.toContain("@example.invalid");
  await kiran.reload();
  await expect(text(kiran, "Organizer access")).toBeVisible();
  await expect(text(kiran, /Review note · Welcome/)).toBeVisible();

  // Both open the same match. Each changes another detail, and both stay.
  const edit = "Edit match, Kites v Owls";
  for (const p of [o, kiran]) {
    await p.goto("/tournaments/" + id);
    await press(p, edit);
  }
  await field(o, "Stage").fill("Semi");
  await field(kiran, "Overs per side").fill("7");
  await press(o, "Save match");
  await expect(open(o, "button", edit)).toBeVisible();
  await press(kiran, "Save match");
  await expect(open(kiran, "button", edit)).toBeVisible();
  expect((await read(o, "/tournaments/" + id)).fixtures[0]).toMatchObject({
    stage: "Semi",
    overs: 7,
  });
  // Now the same detail. The second one sees it and decides.
  for (const p of [o, kiran]) {
    await p.goto("/tournaments/" + id);
    await press(p, edit);
  }
  await field(o, "Stage").fill("Final");
  await field(kiran, "Stage").fill("Decider");
  await press(o, "Save match");
  await expect(open(o, "button", edit)).toBeVisible();
  await press(kiran, "Save match");
  await expect(text(kiran, /The stage is now Final\./)).toBeVisible();
  await good(kiran, "conflict");
  const stage = async () =>
    (await read(o, "/tournaments/" + id)).fixtures[0].stage;
  expect(await stage()).toBe("Final");
  await press(kiran, "Replace with mine");
  await expect(open(kiran, "button", edit)).toBeVisible();
  expect(await stage()).toBe("Decider");

  // Both decide about one entry. The second one hears what happened.
  const guest = await browser.newPage({ baseURL });
  await send(guest, `/tournaments/${id}/entries`, {
    kind: "player",
    name: "Late Lee",
    email: tag() + "@example.invalid",
    players: [],
  });
  await guest.close();
  for (const p of [o, kiran]) {
    await p.goto("/tournaments/" + id);
    await expect(open(p, "button", "Approve Late Lee")).toBeVisible();
  }
  await press(o, "Reject Late Lee");
  await expect(text(o, "Rejected")).toBeVisible();
  await press(kiran, "Approve Late Lee");
  await expect(text(kiran, "Entry already reviewed")).toBeVisible();
  await expect(text(kiran, "Rejected")).toBeVisible();

  // One deletes the match while the other is still editing it.
  await press(kiran, edit);
  await field(kiran, "Stage").fill("Gone");
  await send(o, `/tournaments/${id}/fixtures`, {
    home: ids.Kites,
    away: ids.Owls,
    stage: "Second",
    startsAt: "2031-03-05T12:30:00.000Z",
    knockout: false,
  });
  await press(o, "Delete match, Kites v Owls");
  await expect(text(o, /^No ball has been recorded/)).toBeVisible();
  await press(o, "Delete match");
  await expect(text(o, "Match deleted")).toBeVisible();
  await kiran
    .getByRole("button", { name: "Save match" })
    .click({ timeout: 3000 })
    .catch(() => {});
  await expect(text(kiran, /^Second · /)).toBeVisible();
  await expect(kiran.getByText(/^Semi · /)).toHaveCount(0);
  const left = (await read(o, "/tournaments/" + id)).fixtures;
  expect(left.map((f: { quickId: string }) => f.quickId)).not.toContain(match);

  // The administrator takes the role back, and the desk is gone.
  await open(admin, "tab", "Accounts").click();
  await field(admin, "Search name or email").fill(session.user.name);
  await press(admin, new RegExp("^" + session.user.name + ", "));
  await choose(admin, "Event", name);
  await good(admin, "admin-roles");
  await press(admin, "Remove role");
  await expect(text(admin, "Role updated.")).toBeVisible();
  await press(admin, "Suspend account");
  await expect(text(admin, "Suspend this account?")).toBeVisible();
  await admin.getByRole("button", { name: "Cancel" }).click();
  await open(admin, "tab", "Audit").click();
  await expect(text(admin, "Role revoked")).toBeVisible();
  await press(kiran, "Close registration");
  await expect(kiran.getByText("Organizer desk")).toHaveCount(0);
  await kiran.goto("/people/" + id);
  await expect(text(kiran, /^Only an organizer of this/)).toBeVisible();
  for (const p of [o, admin, kiran]) await p.close();
});

test("an ordinary user and an organizer of another tournament are refused", async ({
  browser,
  baseURL,
}) => {
  // The administrator owns this one, so the other organizer has no part in it.
  const admin = await person(browser, baseURL, "admin");
  const { id, ids } = await cup(admin, "Closed Cup " + tag(), [
    "Reds",
    "Blues",
  ]);
  const match = await fixture(admin, id, [ids.Reds, ids.Blues]);
  for (const who of ["player", "other"] as const) {
    const p = await person(browser, baseURL, who);
    await p.goto("/tournaments/" + id);
    await expect(open(p, "button", "Scorecard")).toBeVisible();
    await expect(p.getByText("Organizer desk")).toHaveCount(0);
    for (const action of [/^Edit match/, /^Delete match/, /^Rename/])
      await expect(p.getByRole("button", { name: action })).toHaveCount(0);
    await p.goto("/people/" + id);
    await expect(text(p, /^Only an organizer of this/)).toBeVisible();
    await accessible(p);
    await p.goto("/guests/" + id);
    await expect(text(p, "Event unavailable or access denied.")).toBeVisible();
    await p.goto("/admin");
    await expect(text(p, "Super Admin access required.")).toBeVisible();
    await p.goto("/tournaments");
    await expect(
      open(
        p,
        "button",
        who === "other" ? "New tournament" : "Organizer verification",
      ),
    ).toBeVisible();
    const { csrf } = await read(p, "/session");
    const headers = { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() };
    const path = "/v1/tournaments/" + id;
    for (const answer of [
      await p.request.post(path, { headers, data: { name: "Taken" } }),
      await p.request.delete(path, { headers, data: { name: "Closed" } }),
      await p.request.delete(path + "/fixtures/" + match, {
        headers,
        data: { changes: 0 },
      }),
      await p.request.get(path + "/people"),
      await p.request.get("/v1/admin"),
    ])
      expect(answer.status()).toBe(403);
    expect((await read(p, "/tournaments/" + id)).entries).toEqual([]);
    await p.close();
  }
  // Nobody is signed in.
  const guest = await browser.newPage({ baseURL });
  for (const path of ["/people/" + id, "/organizer", "/admin", "/guests"]) {
    await guest.goto(path);
    await expect(text(guest, "Sign in to see this page.")).toBeVisible();
  }
  await guest.close();
  await admin.close();
});

test("deleting a match with a score asks again when the score has grown", async ({
  browser,
  baseURL,
}) => {
  const page = await person(browser, baseURL, "other");
  const { id, ids } = await cup(page, "Score Cup " + tag(), ["Elks", "Bears"]);
  const match = await fixture(page, id, [ids.Elks, ids.Bears]);
  await record(page, match, first.slice(0, 3));
  await page.goto("/tournaments/" + id);
  await expect(open(page, "button", "Score match")).toBeVisible();
  await expect(open(page, "button", /^Change lineups/)).toHaveCount(0);
  await press(page, "Edit match, Elks v Bears");
  await expect(text(page, /so its teams and overs stay/)).toBeVisible();
  await expect(field(page, "Overs per side")).toHaveCount(0);
  await press(page, "Cancel");
  await press(page, "Delete match, Elks v Bears");
  await press(page, "Delete match");
  await expect(text(page, /^Confirm first that the score/)).toBeVisible();
  await open(page, "switch", "Delete the score too").click();
  await good(page, "delete-match");
  // Somebody records another ball before this organizer presses delete.
  await record(page, match, [first[3]], 3);
  await press(page, "Delete match");
  await expect(text(page, /^The score changed/)).toBeVisible();
  await expect(open(page, "switch", "Delete the score too")).not.toBeChecked();
  expect((await page.request.get("/v1/quick/" + match)).status()).toBe(200);

  // The answer is lost after the server did it. The page finds out by itself.
  await open(page, "switch", "Delete the score too").click();
  await page.route("**/fixtures/" + match, async (r) => {
    await r.fetch();
    await r.abort();
  });
  await press(page, "Delete match");
  await expect(
    text(page, "The organizer hasn’t scheduled a match yet."),
  ).toBeVisible();
  expect((await page.request.get("/v1/quick/" + match)).status()).toBe(404);

  // Without a connection nothing pretends to be saved, and the desk of a copy
  // on the phone is not offered.
  await page.route("**/v1/**", (r) => r.abort());
  await press(page, "Close registration");
  await expect(text(page, /^Connection lost/)).toBeVisible();
  await press(page, "Refresh");
  await expect(text(page, /Showing the last saved update/)).toBeVisible();
  await expect(open(page, "button", "Players and teams")).toBeVisible();
  await page.reload();
  await expect(text(page, /^Managing needs a connection/)).toBeVisible();
  await expect(open(page, "button", "Players and teams")).toHaveCount(0);
  await page.goto("/people/" + id);
  await expect(text(page, /need a connection/)).toBeVisible();
  await page.unroute("**/v1/**");
  await press(page, "Refresh");
  await expect(open(page, "tab", "Teams · 2")).toBeVisible();
  expect((await read(page, "/tournaments/" + id)).open).toBe(true);
  await page.close();
});

test("logos are public, and a guest photo needs permission", async ({
  browser,
  baseURL,
}) => {
  const page = await person(browser, baseURL, "other");
  const { id } = await cup(page, "Photo Cup " + tag(), ["Hawks"]);
  await send(page, `/tournaments/${id}/entries`, {
    kind: "player",
    name: "Pia Guest",
    players: [],
  });
  await page.goto("/tournaments/" + id);
  await press(page, "Logos");
  await press(page, "Hawks, Add logo");
  await pick(page, "Choose logo");
  await press(page, "Upload logo");
  await expect(text(page, "Logo saved.")).toBeVisible();
  await good(page, "logo");
  const { teams } = await read(page, "/tournaments/" + id);
  const guest = await browser.newPage({ baseURL });
  await guest.goto("/");
  // A logo keeps its whole shape.
  expect(
    await guest.evaluate(async (url) => {
      const image = await createImageBitmap(await (await fetch(url)).blob());
      return [image.width, image.height];
    }, teams[0].logoUrl),
  ).toEqual([768, 384]);
  await press(page, "Remove");
  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(text(page, "Logo removed.")).toBeVisible();

  await press(page, "Manage guest photos");
  await expect(page).toHaveURL("/guests/" + id);
  await press(page, "Pia Guest, Initials only");
  await pick(page, "Choose photo");
  await press(page, "Upload photo");
  await expect(text(page, "Photograph saved.")).toBeVisible();
  await expect(open(page, "button", "Pia Guest, Private photo")).toBeVisible();
  const photo = async () => (await read(page, `/events/${id}/guests`))[0];
  const { photoUrl } = await photo();
  expect((await guest.request.get(photoUrl)).status()).toBe(404);
  await good(page, "guest-photo");
  // Neither the list nor the private photo is kept on the phone.
  expect(await stored(page)).not.toContain(photoUrl);
  const consent = open(page, "switch", /^I have permission/);
  await consent.click();
  await press(page, "Save guest");
  await expect(open(page, "button", "Pia Guest, Photo shared")).toBeVisible();
  expect((await guest.request.get(photoUrl)).status()).toBe(200);
  // Another photo starts private again.
  await pick(page, "Replace");
  await press(page, "Upload photo");
  await expect(open(page, "button", "Pia Guest, Private photo")).toBeVisible();
  await expect(consent).not.toBeChecked();
  await field(page, "Player name").fill("Extra Guest");
  await open(page, "button", "Add guest").dblclick();
  await expect(text(page, "Extra Guest is added.")).toBeVisible();
  expect(await read(page, `/events/${id}/guests`)).toHaveLength(2);
  await guest.close();
  await page.close();
});

test("after an auction squads change and lineups follow", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const page = await person(browser, baseURL, "other");
  const { id, ids } = await cup(page, "Bid Cup " + tag(), ["Sky", "Hill"]);
  const people = ["Ravi", "Omar", "Lena", "Mei", "Noor"];
  for (const name of people)
    ids[name] = (
      await send(page, `/tournaments/${id}/entries`, {
        kind: "player",
        name,
        players: [],
      })
    ).id;
  const path = "/auctions/" + id;
  const version = async () => (await read(page, path)).version as number;
  await send(page, path, {
    action: "setup",
    mode: "hybrid",
    budget: 1000,
    base: 100,
    bands: [{ from: 0, step: 100 }],
    retention: false,
    categories: people.map((p) => ({ playerId: ids[p], category: "Open" })),
  });
  const seat = async (name: string, team: string) =>
    send(page, path, {
      action: "assign",
      version: await version(),
      playerId: ids[name],
      teamId: ids[team],
      amount: 100,
    });
  await seat("Ravi", "Sky");
  await seat("Omar", "Sky");
  await seat("Lena", "Hill");
  await seat("Mei", "Hill");
  const { code } = await send(page, path, {
    action: "invite",
    expectedVersion: await version(),
    teamId: null,
  });
  await send(page, path, { action: "claim", code });
  await page.goto("/tournaments/" + id);
  await press(page, "Schedule fixture");
  await expect(text(page, /^Finish the auction before/)).toBeVisible();
  // Nobody bids for Noor.
  for (const action of ["present", "close"])
    await send(page, path, {
      action,
      version: await version(),
      playerId: ids.Noor,
    });
  await send(page, path, { action: "finish", version: await version() });

  await page.goto("/people/" + id);
  await expect(text(page, /^The auction has ended/)).toBeVisible();
  await open(page, "tab", "Teams · 2").click();
  await expect(text(page, "2 players · 800 pts left")).toBeVisible();
  await press(page, "Add players to Sky");
  await field(page, "Price · pts").fill("900");
  await expect(text(page, "Sky has only 800 pts.")).toBeVisible();
  await field(page, "Price · pts").fill("50");
  await press(page, "Add Noor");
  await expect(text(page, "Noor is in Sky.")).toBeVisible();
  await good(page, "squads");
  await press(page, "Done");

  await page.goto("/tournaments/" + id);
  await press(page, "Schedule fixture");
  await choose(page, "First team", "Sky");
  await choose(page, "Second team", "Hill");
  await field(page, "Start date").fill("04032031");
  await field(page, "Start time").fill("1000");
  await press(page, "Move Omar up");
  await good(page, "lineup");
  await press(page, "Review lineups");
  await expect(text(page, "1. Omar")).toBeVisible();
  await good(page, "confirm-lineups");
  await press(page, "Confirm fixture");
  await expect(text(page, "Fixture scheduled")).toBeVisible();
  const planned = async () =>
    (await read(page, "/tournaments/" + id)).fixtures[0];
  expect((await planned()).lineups.home).toEqual([
    ids.Omar,
    ids.Ravi,
    ids.Noor,
  ]);

  // Noor changes sides, so the match needs another look.
  await page.goto("/people/" + id);
  await press(page, "Change team of Noor");
  await choose(page, "Team", /^Hill · /);
  await press(page, "Save");
  await expect(text(page, /^1 scheduled match still has/)).toBeVisible();
  await good(page, "moved");
  await press(page, "Change lineups");
  await expect(text(page, /^A player in this lineup left/)).toBeVisible();
  await press(page, "Change lineups, Sky v Hill");
  await open(page, "checkbox", "Play Noor").click();
  await good(page, "change-lineups");
  await press(page, "Save lineups");
  await expect(page.getByText(/^A player in this lineup left/)).toHaveCount(0);
  expect((await planned()).lineups).toEqual({
    home: [ids.Omar, ids.Ravi],
    away: [ids.Lena, ids.Mei, ids.Noor],
  });

  // Another phone changes the price while this form is open.
  await page.goto("/people/" + id);
  await press(page, "Change team of Noor");
  await expect(field(page, "Price · pts")).toHaveValue("50");
  await send(page, path, {
    action: "assign",
    version: await version(),
    playerId: ids.Noor,
    teamId: ids.Hill,
    amount: 75,
  });
  await expect(text(page, /^Noor changed while this was open/)).toBeVisible({
    timeout: 20_000,
  });
  await expect(field(page, "Price · pts")).toHaveValue("75");
  await page.close();
});

test("an open form stays through a new registration and an answer for a stranger", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const page = await person(browser, baseURL, "other");
  const { id, ids } = await cup(page, "Calm Cup " + tag(), ["Kites", "Larks"]);
  await page.goto("/tournaments/" + id);
  await press(page, "Schedule fixture");
  await choose(page, "First team", "Kites");
  await choose(page, "Second team", "Larks");
  const date = field(page, "Start date");
  await date.pressSequentially("10120272");
  await expect(date).toHaveValue("10/12/0272");
  await field(page, "Start time").fill("1830");
  await press(page, "Schedule fixture");
  // The heading and the button have the same name, and the button is last.
  if (!(await date.isVisible())) await press(page, "Schedule fixture");
  await expect(date).toHaveValue("10/12/0272");
  await date.fill("10/12/2030");
  // Correcting one digit in the middle moves nothing else.
  await date.evaluate((e: HTMLInputElement) => e.setSelectionRange(1, 2));
  await date.press("Backspace");
  await expect(date).toHaveValue("1/12/2030");

  await press(page, /^Review entries · 0 pending/);
  await press(page, "Rename Kites");
  await field(page, "Name").fill("Night Kites");
  // An answer for a stranger, as after the session ended.
  let strangers = 0;
  await page.route("**/v1/tournaments/" + id, async (route) => {
    if (strangers++) return route.fallback();
    const response = await route.fetch();
    const body = { ...(await response.json()), manager: false, entries: [] };
    await route.fulfill({ response, json: body });
  });
  const visitor = await person(browser, baseURL, "player");
  await send(visitor, `/tournaments/${id}/entries`, {
    kind: "team",
    name: "Wrens",
    players: ["Uma", "Vic"],
  });
  await expect(open(page, "button", /^Review entries · 1 pending/)).toBeVisible(
    { timeout: 20_000 },
  );
  expect(strangers).toBeGreaterThan(1);
  await expect(field(page, "Name")).toHaveValue("Night Kites");
  await press(page, "Save name");
  await expect
    .poll(async () =>
      (await read(page, "/tournaments/" + id)).teams.map(
        (t: { name: string }) => t.name,
      ),
    )
    .toContain("Night Kites");
  await visitor.goto("/tournaments/" + id);
  await press(visitor, /^Follow Larks/);
  await expect
    .poll(async () =>
      (await read(visitor, "/me/follows")).map((f: { id: string }) => f.id),
    )
    .toContain(ids.Larks);
  await visitor.close();
  await page.close();
});
