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
  await button("4").click();
  await expect(page.getByText("Retired", { exact: true })).toBeVisible();
  await button("Wicket").click();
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
  const cardURL = page.url().replace("/quick/", "/card/");
  await button("1").click();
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
