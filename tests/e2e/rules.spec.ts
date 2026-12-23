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
  await field("Players A").fill("River, Ash, Willow, Reserve");
  await button("Save squad A").click();
  await expect(page.getByText("Full squad saved privately")).toBeVisible();
  await page.reload();
  await page
    .getByRole("combobox", { name: "Reuse squad A" })
    .selectOption(team);
  await page.locator(".qc-lineup summary").first().click();
  await field("Reserve").uncheck();
  await page.getByRole("combobox", { name: "Captain A" }).selectOption("Ash");
  await field("Team B").fill("North");
  await field("Players B").fill("Birch, Oak, Elm");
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
