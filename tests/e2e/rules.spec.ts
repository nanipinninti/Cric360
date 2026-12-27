import {
  accessible,
  ball,
  button,
  noOverflow,
  record,
  send,
  setup,
  signIn,
  skipToss,
  tap,
} from "./helpers";
import { roster } from "./roster";
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("reuse a private squad, select the XI, retire a batter and share a one-tip dismissal", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const team = "Harbor " + randomUUID().slice(0, 6);
  await page.goto("/quick");
  await button("Other").click();
  await field("Team A").fill(team);
  await roster(page, "A").enter(["River", "Ash", "Willow", "Reserve"]);
  await button("Save squad A").click();
  await expect(page.getByText("Full squad saved privately")).toBeVisible();
  await page.reload();
  await page
    .getByRole("combobox", { name: "Reuse squad A" })
    .selectOption(team);
  await roster(page, "A").act(4, "Move to bench");
  await roster(page, "A").act(2, "Make captain");
  await field("Team B").fill("North");
  await roster(page, "B").enter(["Birch", "Oak", "Elm"]);
  await field("Overs").fill("1");
  await page.getByText("Local rules", { exact: true }).click();
  await page.locator('[name="retireAt"]').fill("4");
  await page.locator('[name="powerplay"]').fill("1");
  await page.getByText("One-tip-one-hand catches", { exact: true }).click();
  await button("Create match").click();
  await expect(page.locator(".qc-board")).toContainText("Powerplay");
  await skipToss(page);
  await tap(page, "4");
  await expect(page.getByText("Retired", { exact: true })).toBeVisible();
  await tap(page, "Wicket");
  await page
    .getByRole("combobox", { name: "Dismissal" })
    .selectOption("oneTip");
  await button("Record ball").click();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  const card = await browser.newPage();
  try {
    await card.goto(page.url().replace("/quick/", "/card/"));
    const batting = card.getByRole("table", { name: team + " batting" });
    await expect(batting).toContainText("Ash (c)");
    await expect(batting).toContainText("One-tip-one-hand");
    await expect(batting).toContainText("Retired");
    await expect(batting).not.toContainText("Reserve");
  } finally {
    await card.close();
  }
});

test("a pending squad save cannot omit a team from creation", async ({
  page,
}) => {
  let finish!: () => void;
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route("**/v1/quick-squads", async (route) => {
    if (route.request().method() === "PUT") await release;
    await route.continue();
  });
  await page.goto("/quick");
  await page.getByRole("button", { name: "Other", exact: true }).click();
  for (const [name, value] of Object.entries({
    "Team A": "Lake " + randomUUID().slice(0, 6),
    "Team B": "Park",
  }))
    await page.getByLabel(name, { exact: true }).fill(value);
  await roster(page, "A").enter(["Blue", "Red"]);
  await roster(page, "B").enter(["Green", "Gold"]);
  const create = page.getByRole("button", { name: "Create match" });
  try {
    await page.getByRole("button", { name: "Save squad A" }).click();
    await expect(create).toBeDisabled();
    await expect(roster(page, "A").player(1)).toBeDisabled();
    await expect(roster(page, "A").add).toBeDisabled();
    await expect(roster(page, "B").player(1)).toBeEnabled();
  } finally {
    finish();
  }
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.locator(".qc-board")).toContainText("Lake");
});

test("player validation, composition and fast keyboard entry recover at a full squad", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/quick");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Player").click();
  const team = "Rapid " + randomUUID().slice(0, 6);
  await page.getByLabel("Team A", { exact: true }).fill(team);
  const a = roster(page, "A");
  const save = button("Save squad A");
  await save.click();
  await expect(a.player(1)).toBeFocused();
  await a.player(1).fill("Élan");
  await a.player(2).fill("  ");
  await save.click();
  await expect(a.player(2)).toBeFocused();
  await expect(
    page.getByText("Enter a player name.", { exact: true }),
  ).toBeVisible();
  await a.player(2).fill(" e\u0301LAN ");
  await save.click();
  await expect(
    page.getByText("Already listed as player 1.", { exact: true }),
  ).toBeVisible();
  await a.player(2).fill("Z".repeat(51));
  await save.click();
  await expect(
    page.getByText("Use 50 characters or fewer.", { exact: true }),
  ).toBeVisible();
  await expect(a.player(1)).toHaveValue("Élan");
  await a.player(2).fill("浜田");
  await a.player(2).evaluate((input) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "One\nTwo");
    input.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(a.player(2)).toHaveAccessibleDescription(/without line breaks/);
  await expect(a.player(2)).toHaveValue("浜田");
  await a.player(2).fill("");
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", {
    text: "浜田",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await page.keyboard.press("Enter");
  await expect(a.player(2)).toBeFocused();
  await expect(a.player(3)).toHaveCount(0);
  await ime.send("Input.insertText", { text: "浜田" });
  await expect(a.player(2)).toHaveValue("浜田");
  await ime.detach();
  await a.add.click();
  await expect(a.player(3)).toBeFocused();
  const names = [
    "Élan",
    "浜田",
    "Z".repeat(50),
    ...Array.from({ length: 12 }, (_, i) => "Batter " + (i + 4)),
  ];
  for (const name of names.slice(2)) {
    await page.keyboard.insertText(name);
    await page.keyboard.press("Enter");
  }
  await expect(a.add).toBeDisabled();
  await expect(a.player(16)).toHaveCount(0);
  await expect(a.player(15)).toHaveValue(names[14]);
  await save.click();
  await expect(page.getByText("Full squad saved privately")).toBeVisible();
  await page.reload();
  await page
    .getByRole("combobox", { name: "Reuse squad A" })
    .selectOption(team);
  for (const [i, name] of names.entries())
    await expect(a.player(i + 1)).toHaveValue(name);
  await expect(a.add).toBeDisabled();
});

test("reordering, renaming and undo preserve captain and bench, later squad edits leave past matches intact", async ({
  page,
  browser,
}) => {
  const team = "Kites " + randomUUID().slice(0, 6);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const a = roster(page, "A");
  await page.goto("/quick");
  await button("Other").click();
  await page.getByLabel("Team A", { exact: true }).fill(team);
  await a.enter(["River", "Sky", "Bay"]);
  await a.act(2, "Make captain");
  await a.player(2).fill("Sky, Jr.");
  await a.act(2, "Move up");
  await a.act(1, "Remove");
  await expect(page.getByText("Captain Sky, Jr. removed.")).toBeVisible();
  await expect(a.player(1)).toHaveValue("River");
  await button("Undo").click();
  await expect(a.player(1)).toHaveValue("Sky, Jr.");
  await button("Save squad A").click();
  await expect(page.getByText("Full squad saved privately")).toBeVisible();
  const reuse = page.getByRole("combobox", { name: "Reuse squad A" });
  await page.reload();
  await reuse.selectOption(team);
  await expect(a.player(1)).toHaveValue("Sky, Jr.");
  await a.act(3, "Move to bench");
  await a.player(3).fill("Shore");
  await a.act(3, "Move up");
  await expect(a.player(2)).toHaveValue("Shore");
  await page.getByLabel("Team B", { exact: true }).fill("Owls");
  await roster(page, "B").enter(["Rain", "Ash"]);
  await a.act(3, "Move to bench");
  await button("Create match").click();
  await expect(a.actions(2)).toBeFocused();
  await expect(
    page.getByText("At least two players must be playing."),
  ).toBeVisible();
  await a.act(3, "Return to play");
  await button("Create match").click();
  await expect(page.locator(".qc-board")).toContainText(team);
  await skipToss(page);
  const cardURL = page.url().replace("/quick/", "/card/");
  await tap(page, "1");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.goto("/quick");
  await reuse.selectOption(team);
  await a.player(1).fill("Draft captain");
  await reuse.selectOption(team);
  await button("Keep editing").click();
  await expect(a.player(1)).toHaveValue("Draft captain");
  await reuse.selectOption(team);
  await button("Load squad").click();
  await expect(a.player(1)).toHaveValue("Sky, Jr.");
  await a.player(1).fill("New captain");
  await button("Update squad A").click();
  await expect(page.getByText("Full squad saved privately")).toBeVisible();
  await page.reload();
  await reuse.selectOption(team);
  await expect(a.player(1)).toHaveValue("New captain");
  const reader = await browser.newPage();
  try {
    await reader.goto(cardURL);
    const batting = reader.getByRole("table", { name: team + " batting" });
    await expect(batting.getByRole("row")).toHaveCount(3);
    await expect(batting.getByRole("row").nth(1)).toContainText("Sky, Jr. (c)");
    await expect(batting.getByRole("row").nth(2)).toContainText("River");
    await expect(batting).not.toContainText(/New captain|Shore|Bay/);
  } finally {
    await reader.close();
  }
});

test("the toss puts the other team in first, on every screen", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", {
    ...setup(1),
    teams: [
      { name: "Comets", players: ["Ari", "Bex"] },
      { name: "Ravens", players: ["Finn", "Gio"] },
    ],
  });
  const press = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/quick/" + id);
  const board = page.locator(".qc-board");
  await expect(board).toContainText("Waiting for the toss");
  // Nothing can be scored for the wrong team by accident.
  await expect(page.getByRole("button", { name: "4" })).toHaveCount(0);
  const reader = await browser.newPage();
  await reader.goto("/card/" + id);
  await expect(reader.locator(".qc-board")).toContainText(
    "Waiting for the toss",
  );
  await expect(reader.getByText("Who won the toss?")).toHaveCount(0);
  await expect(
    reader.getByRole("list", { name: "Ravens players" }),
  ).toContainText("Finn");
  await expect(page.getByRole("button", { name: "Save toss" })).toBeDisabled();
  await press("Ravens");
  await press("Bowl first");
  await expect(
    page.getByRole("button", { name: "Save · Comets bat first" }),
  ).toBeVisible();
  await accessible(page);
  await noOverflow(page);
  await press("Save · Comets bat first");
  await expect(page.getByLabel("On strike")).toBeFocused();
  await page.getByLabel("On strike").selectOption({ index: 1 });
  await page.getByLabel("Bowler").selectOption({ label: "Gio" });
  // It was heard wrong, so it is put right before the first ball.
  await press("Change toss");
  await press("Comets");
  await press("Save · Ravens bat first");
  const line = "Comets won the toss and chose to bowl.";
  await expect(page.getByText(line)).toBeVisible();
  await expect(board.locator(".qc-score")).toContainText("Ravens");
  // So are the batters.
  await expect(page.getByLabel("On strike")).toHaveValue("");
  await page.getByLabel("On strike").selectOption({ label: "Finn" });
  await expect(page.locator(".qc-bats")).toContainText("Finn *");
  await expect(page.getByLabel("Bowler").locator("option")).toHaveText([
    "Choose the bowler",
    "Ari",
    "Bex",
  ]);
  // The bowler chosen from the other team is forgotten.
  await expect(page.getByLabel("Bowler")).toHaveValue("");
  await tap(page, "4");
  await expect(page.getByRole("button", { name: "Change toss" })).toHaveCount(
    0,
  );
  for (let i = 0; i < 5; i++) await tap(page, "0");
  await expect(board.locator(".qc-score")).toContainText("Comets");
  await expect(board).toContainText("Need 5 from 6");
  await tap(page, "6");
  await expect(board).toContainText("Comets won by 1 wicket");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await reader.reload();
  await expect(reader.getByText(line)).toBeVisible();
  await expect(reader.locator(".qc-board")).toContainText(
    "Comets won by 1 wicket",
  );
  await reader.close();
});

test("a ball scored offline is not moved when another scorer records the toss", async ({
  page,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await page.goto("/quick/" + id);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  // Only this page loses its connection.
  await page.route("**/v1/quick/**", (route) => route.abort());
  await skipToss(page);
  await tap(page, "4");
  await expect(page.getByText(/1 pending/).first()).toBeVisible();
  await send(page, "/quick/" + id + "/toss", { winner: 1, chose: "bat" });
  await page.unroute("**/v1/quick/**");
  await expect(page.getByText(/changed who bats first/)).toBeVisible({
    timeout: 15000,
  });
  const match = async () => (await page.request.get("/v1/quick/" + id)).json();
  expect((await match()).changes).toEqual([]);
  await page.getByRole("button", { name: "Use server score" }).click();
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.locator(".qc-score")).toContainText("Ravens");
  await tap(page, "4");
  await expect.poll(async () => (await match()).changes.length).toBe(1);
});

test("a wicket form left open does not count for the other team after a toss", async ({
  page,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await tap(page, "Wicket");
  await send(page, "/quick/" + id + "/toss", { winner: 1, chose: "bat" });
  await expect(page.locator(".qc-score")).toContainText("Ravens", {
    timeout: 12000,
  });
  const save = page.getByRole("dialog").getByRole("button", {
    name: "Record ball",
  });
  if (await save.isEnabled()) await save.click();
  const match = await (await page.request.get("/v1/quick/" + id)).json();
  expect(match.changes).toEqual([]);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("the scorer names every bowler and nobody bowls two overs in a row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(3));
  await page.goto("/quick/" + id);
  await skipToss(page);
  const bowler = page.getByRole("combobox", { name: "Bowler" });
  const key = (name: string) => page.getByRole("button", { name, exact: true });
  const dot = async (count: number) => {
    for (let i = 0; i < count; i++) await key("0").click();
  };
  await expect(bowler).toHaveValue("");
  await expect(page.getByText(/^Choose who bowls over 1/)).toBeVisible();
  for (const name of ["0", "6", "Wide", "No-ball", "Wicket", "More extras"])
    await expect(key(name)).toBeDisabled();
  await accessible(page);
  await noOverflow(page);
  await page.getByLabel("On strike").selectOption({ label: "Ari" });
  await page.getByLabel("Other batter").selectOption({ label: "Bex" });
  await bowler.selectOption({ label: "Gio" });
  // An over that opens with a wide stays with its bowler.
  await key("Wide").click();
  await expect(bowler).toBeDisabled();
  await dot(5);
  await key("0").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Choose who bowls over 2/)).toBeVisible();
  await expect(bowler).toBeFocused();
  await expect(key("0")).toBeDisabled();
  await expect(bowler.locator("option")).toHaveText([
    "Choose the bowler",
    "Finn",
    "Gio · bowled the last over",
    "Hal",
    "Ivy",
  ]);
  await expect(bowler.locator("option").nth(2)).toBeDisabled();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  // The server refuses it as well, whatever the page shows.
  const refused = await page.request.post(`/v1/quick/${id}/changes`, {
    headers: {
      "X-CSRF-Token": (await (await page.request.get("/v1/session")).json())
        .csrf,
      "Idempotency-Key": randomUUID(),
    },
    data: {
      revision: 7,
      change: { id: randomUUID(), index: 7, ball: ball({ bowler: 1 }) },
    },
  });
  expect(refused.ok()).toBe(false);
  // A reload forgets a name that has no ball yet, never a ball.
  await bowler.selectOption({ label: "Hal" });
  await page.reload();
  await expect(bowler).toHaveValue("");
  await bowler.selectOption({ label: "Hal" });
  await dot(6);
  await expect(page.getByText(/^Choose who bowls over 3/)).toBeVisible();
  await expect(bowler.locator("option")).toHaveText([
    "Choose the bowler",
    "Finn",
    "Gio",
    "Hal · bowled the last over",
    "Ivy",
  ]);
  await bowler.selectOption({ label: "Gio" });
  await key("4").click();
  await expect(page.locator(".qc-score")).toContainText("5/0");
});

test("the scorer chooses the openers and who comes in after a wicket", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(3));
  await page.goto("/quick/" + id);
  await skipToss(page);
  const list = (name: string) => page.getByRole("combobox", { name });
  const key = (name: string) => page.getByRole("button", { name, exact: true });
  const bats = page.locator(".qc-bats");
  const saved = async () =>
    (await (await page.request.get("/v1/quick/" + id)).json()).changes.map(
      (c: { ball: { batters?: number[] } }) => c.ball.batters,
    );
  await expect(
    page.getByText("Choose the two batters who start."),
  ).toBeVisible();
  await list("Bowler").selectOption({ label: "Finn" });
  await expect(key("1")).toBeDisabled();
  // Dev and Cole open, although Ari and Bex are first in the lineup.
  await list("On strike").selectOption({ label: "Dev" });
  await expect(
    list("Other batter").locator("option", { hasText: "Dev" }),
  ).toBeDisabled();
  await expect(key("1")).toBeDisabled();
  await list("Other batter").selectOption({ label: "Cole" });
  await expect(bats).toContainText("Dev *");
  await accessible(page);
  await noOverflow(page);
  await key("1").click();
  await expect(bats).toContainText("Cole *");
  await expect(list("On strike")).toHaveCount(0);

  await key("Wicket").click();
  await key("Record ball").click();
  await expect(page.getByText("Choose who comes in to bat.")).toBeVisible();
  await expect(list("New batter")).toBeFocused();
  await expect(bats).toHaveText(/^Dev/);
  await expect(list("New batter").locator("option")).toHaveText([
    "Choose the batter",
    "Ari",
    "Bex",
  ]);
  await expect(key("0")).toBeDisabled();
  await list("New batter").selectOption({ label: "Bex" });
  await expect(bats).toContainText("Bex *");
  await accessible(page);
  await key("4").click();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  expect(await saved()).toEqual([[3, 2], undefined, [1]]);
  // The batting table lists them as they came in, also for a spectator.
  const reader = await (await browser.newContext({ baseURL })).newPage();
  await reader.goto("/card/" + id);
  const rows = reader
    .getByRole("table", { name: "Comets batting" })
    .locator("tbody tr");
  await expect(rows).toHaveText([/^Dev/, /^Cole/, /^Bex/, /^Ari.*Did not bat/]);
  await reader.context().close();

  // It was Ari, so the delivery is corrected.
  await page.getByRole("button", { name: "Edit delivery 3" }).click();
  const dialog = page.getByRole("dialog");
  await expect(key("Save correction")).toBeDisabled();
  await dialog.getByLabel("New batter").selectOption({ label: "Ari" });
  await accessible(page);
  await key("Save correction").click();
  await expect(bats).toContainText("Ari *");
  await expect(page.getByText(/Ari in to bat/)).toBeVisible();

  // The wicket fell on the first ball. Now the second one needs a batter.
  await page.getByRole("button", { name: "Edit delivery 1" }).click();
  await dialog
    .getByRole("combobox", { name: "Runs", exact: true })
    .selectOption("0");
  await dialog.getByLabel("Dismissal").selectOption("bowled");
  await key("Save correction").click();
  await expect(dialog).toContainText("Check the new batter");
  await expect(dialog).toContainText("Delivery 2");
  await dialog.getByLabel("New batter").selectOption({ label: "Bex" });
  await key("Save correction").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  expect((await saved()).at(-1)).toEqual([1]);
});

test("a run-out keeps its runs, and the scorer says who is out and whether they crossed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(2));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await tap(page, "0");
  await tap(page, "Wicket");
  const dialog = page.getByRole("dialog");
  const pick = (name: string) => dialog.getByRole("combobox", { name });
  await expect(pick("Who was out")).toHaveCount(0);
  await pick("Dismissal").selectOption("runOut");
  await dialog.getByRole("combobox", { name: "Runs" }).selectOption("1");
  await pick("Who was out").selectOption("Bex (non-striker)");
  await expect(dialog.getByRole("status")).toHaveText(
    "The new batter is on strike next.",
  );
  await pick("Did they cross").selectOption("Yes, before the wicket fell");
  await expect(dialog.getByRole("status")).toHaveText("Ari is on strike next.");
  await accessible(page);
  await noOverflow(page);
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/web-runout.png" });
  await dialog.getByRole("button", { name: "Record ball" }).click();
  await expect(page.locator(".qc-score")).toContainText("1/1");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  const last = async () =>
    (await (await page.request.get("/v1/quick/" + id)).json()).changes.at(-1);
  expect((await last()).ball).toMatchObject({
    runs: 1,
    wicket: "runOut",
    out: "partner",
    crossed: true,
  });
  const batting = page.getByRole("table", { name: /Comets batting/ });
  await expect(batting.getByRole("row", { name: /Bex/ })).toContainText(
    "Run out",
  );
  // The striker was out after all. The score stays and the names follow.
  await button(page, "Edit delivery 2").click();
  await expect(pick("Who was out")).toHaveValue("partner");
  await expect(
    dialog.getByRole("button", { name: "Save correction" }),
  ).toBeDisabled();
  await pick("Who was out").selectOption("Ari (striker)");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(batting.getByRole("row", { name: /Ari/ })).toContainText(
    "Run out",
  );
  await expect(batting.getByRole("row", { name: /Bex/ })).not.toContainText(
    "Run out",
  );
  await expect(page.locator(".qc-score")).toContainText("1/1");
  // Another kind of wicket has no runs or crossing to record.
  await button(page, "Edit delivery 2").click();
  await pick("Dismissal").selectOption("bowled");
  await expect(pick("Did they cross")).toHaveCount(0);
  await dialog.getByRole("combobox", { name: "Runs" }).selectOption("0");
  await dialog.getByRole("button", { name: "Save correction" }).click();
  await expect(page.locator(".qc-score")).toContainText("0/1");
  await expect.poll(async () => (await last()).ball.crossed).toBeUndefined();
});

test("a match from a newer version says so and does not hide the others", async ({
  page,
}) => {
  await signIn(page, "Player");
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
  await page.getByText(/^My matches/).click();
  await expect(
    page.getByText(/scored with a newer version/).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create match" }),
  ).toBeVisible();
  await page.goto("/quick/" + id);
  await expect(
    page.getByText(/scored with a newer version/).first(),
  ).toBeVisible();
});

test("a mistaken ball is removed and put back, and a whole over gets its real bowler", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(3));
  await record(page, id, [
    ...[4, 1, 0, 0, 2, 0].map((runs) => ({ runs })),
    { runs: 6, bowler: 1 },
    { runs: 4, bowler: 1 },
  ]);
  await page.goto("/quick/" + id);
  const board = page.locator(".qc-board"),
    dialog = page.getByRole("dialog");
  await expect(board).toContainText("17/0");
  const edit = (n: number) =>
    page.getByRole("button", { name: "Edit delivery " + n, exact: true });
  // The last one was tapped twice.
  await page.getByRole("button", { name: /^Edit last/ }).click();
  await button(page, "Remove this delivery").click();
  await expect(dialog).toContainText("where you can put it back");
  await accessible(page);
  await noOverflow(page);
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/web-remove.png" });
  await button(page, "Keep it").click();
  await button(page, "Remove this delivery").click();
  await button(page, "Remove delivery").click();
  await expect(board).toContainText("13/0");
  await expect(edit(8)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit last/ })).toContainText(
    "6",
  );
  // The first over is closed, so it cannot lose a ball to the next one.
  await edit(3).click();
  await button(page, "Remove this delivery").click();
  await button(page, "Remove delivery").click();
  await expect(dialog).toContainText("cannot be removed");
  await button(page, "Keep it").click();
  await button(page, "Cancel").click();
  // Hal bowled the second over, not Gio. Finn bowled the one before.
  const bowler = dialog.getByRole("combobox", {
    name: "Bowler of the whole over",
  });
  await edit(7).click();
  await expect(button(page, "Save correction")).toBeDisabled();
  await bowler.selectOption("Finn");
  await button(page, "Save correction").click();
  await expect(dialog).toContainText("two overs in a row");
  await bowler.selectOption("Hal");
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/web-over.png" });
  await button(page, "Save correction").click();
  await expect(page.getByText("Over 2 · Hal")).toBeVisible();
  // Put back, the ball belongs to the bowler the over has now.
  await button(page, "Put back delivery 8").click();
  await button(page, "Put back").click();
  await expect(board).toContainText("17/0");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.goto("/card/" + id);
  await expect(board).toContainText("17/0");
  await expect(page.getByText("Over 2 · Hal")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Put back/ })).toHaveCount(0);
  await accessible(page);
  if (process.env.SHOTS)
    await page.screenshot({
      path: process.env.SHOTS + "/web-history.png",
      fullPage: true,
    });
});

test("rain ends a match without a result, and a ball scored offline waits for it to resume", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(2));
  await record(page, id, [{ runs: 4 }]);
  await page.goto("/quick/" + id);
  await button(page, "End without a result").click();
  await page.getByLabel("Reason (optional)").fill("Rain");
  await accessible(page);
  await noOverflow(page);
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/web-end.png" });
  await button(page, "End match").click();
  const board = page.locator(".qc-board");
  await expect(board).toContainText("No result · Rain");
  // The side that has not batted yet has no score, and nobody is there twice.
  await expect(board.getByText("4/0")).toHaveCount(1);
  await expect(page.locator(".qc-pad")).toHaveCount(0);
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + "/web-ended.png" });
  await button(page, "Resume match").click();
  await expect(page.locator(".qc-pad")).toBeVisible();
  await expect(board).not.toContainText("No result");

  // The organizer ends it again while this scorer has no connection.
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.route("**/v1/quick/**", (route) => route.abort());
  await tap(page, "6");
  await expect(page.getByText(/1 pending/).first()).toBeVisible();
  await send(page, "/quick/" + id + "/no-result", {
    changes: 1,
    reason: "Bad light",
  });
  await page.unroute("**/v1/quick/**");
  await expect(
    page.getByText(/ended this match without a result/).first(),
  ).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".quickConflict")).toContainText(
    "Delivery 2 · 6 runs",
  );
  // The organizer can resume here too, and nothing is lost.
  await button(page, "Resume match").click();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(board).toContainText("10/0");
  const saved = await (await page.request.get("/v1/quick/" + id)).json();
  expect(saved.changes).toHaveLength(2);
});
