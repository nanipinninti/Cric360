import { skipToss } from "./helpers";
import { roster } from "./roster";
import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function openMatch(page: Page) {
  const team = "Falcons " + randomUUID().slice(0, 8);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/signin");
  await button(page, "Other").click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await page.goto("/quick");
  for (const [name, value] of Object.entries({
    "Team A": team,
    "Team B": "Lynx",
    Overs: "1",
  }))
    await page.getByLabel(name, { exact: true }).fill(value);
  await roster(page, "A").enter(["Ari", "Bea", "Cole"]);
  await roster(page, "B").enter(["Dee", "Fern", "Glen"]);
  await button(page, "Create match").click();
  await expect(page).toHaveURL(/\/quick\/[a-f0-9-]+$/);
  await skipToss(page);
  return team;
}

async function verifyReloads(
  page: Page,
  browser: Browser,
  verify: (reader: Page) => Promise<void>,
) {
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await verify(page);
  const spectator = await browser.newPage({
    viewport: { width: 360, height: 740 },
  });
  try {
    await spectator.goto(page.url().replace("/quick/", "/card/"));
    await expect(spectator.locator(".qc-board")).toBeVisible();
    await spectator.reload();
    await verify(spectator);
    await expect(
      spectator.getByRole("button", { name: /Edit delivery/ }),
    ).toHaveCount(0);
  } finally {
    await spectator.close();
  }
}

test("winning penalty rejects further runs in the editor and the recovered score persists", async ({
  page,
  browser,
}) => {
  await openMatch(page);
  for (let i = 0; i < 11; i++) await button(page, "0").click();
  await expect(page.locator(".qc-board")).toContainText("Need 1 from 1");
  await button(page, "More extras").click();
  const dialog = page.getByRole("dialog");
  const choose = (name: string, value: string) =>
    dialog.getByRole("combobox", { name, exact: true }).selectOption(value);
  for (const [extra, runs] of [
    ["wide", "3"],
    ["noBall", "6"],
  ]) {
    await choose("Extra", extra);
    await choose("Runs", runs);
    await button(page, "Record ball").click();
    await expect(dialog).toContainText(/penalty wins/i);
    await expect(page.locator(".qc-score b")).toHaveText("0/0");
  }
  await choose("Runs", "0");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await button(page, "Record ball").click();
  await expect(dialog).toBeHidden();
  await button(page, "Edit delivery 12").click();
  await choose("Runs", "6");
  await button(page, "Save correction").click();
  await expect(dialog).toContainText(/penalty wins/i);
  await button(page, "Cancel").click();
  await verifyReloads(page, browser, async (reader) => {
    await expect(reader.locator(".qc-board")).toContainText(
      "Lynx won by 2 wickets",
    );
    await expect(reader.locator(".qc-score b")).toHaveText("1/0");
    const batter = reader
      .getByRole("table", { name: "Lynx batting" })
      .getByRole("row")
      .filter({ hasText: "Dee" });
    await expect(batter.locator("td").first()).toHaveText("0");
  });
});

for (const [ball, status] of [
  [5, "Not out"],
  [6, "Did not bat"],
] as const)
  test(
    "catch on ball " +
      ball +
      " shows the next batter as " +
      status +
      " even with zero balls faced",
    async ({ page, browser }) => {
      const team = await openMatch(page);
      for (let i = 1; i < ball; i++) await button(page, "0").click();
      await button(page, "Wicket").click();
      await page
        .getByRole("combobox", { name: "Dismissal" })
        .selectOption("caught");
      await button(page, "Record ball").click();
      await verifyReloads(page, browser, async (reader) => {
        const table = reader.getByRole("table", { name: team + " batting" });
        const row = (name: string) =>
          table.getByRole("row").filter({ hasText: name });
        await expect(row("Ari")).toContainText("Caught");
        await expect(row("Bea")).toContainText("Not out");
        await expect(row("Cole")).toContainText(status);
        await expect(row("Cole").locator("td").nth(1)).toHaveText("0");
      });
    },
  );

test("an older offline winning extra can be reviewed and re-entered without sending invalid changes", async ({
  page,
}) => {
  await openMatch(page);
  for (let i = 0; i < 11; i++) await button(page, "0").click();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const key =
      "cric-quick:v1:" +
      localStorage.getItem("cric-quick-active") +
      ":" +
      location.pathname.split("/").pop();
    const journal = JSON.parse(localStorage.getItem(key)!);
    journal.match.changes.push({
      id: crypto.randomUUID(),
      index: 11,
      ball: { bowler: 0, runs: 3, extra: "wide", wicket: "none" },
    });
    localStorage.setItem(key, JSON.stringify(journal));
  });
  const posts: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/changes")) posts.push(req.method());
  });
  await page.reload();
  await expect(page.locator(".quickConflict")).toContainText("3 runs wide");
  await button(page, "Use server score").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".quickConflict")).toBeVisible();
  await button(page, "Use server score").click();
  await button(page, "Discard draft").click();
  expect(posts).toHaveLength(0);
  await button(page, "Wide").click();
  await expect(page.getByText("Synced", { exact: true })).toBeVisible();
  await expect(page.locator(".qc-score b")).toHaveText("1/0");
  expect(posts).toEqual(["POST"]);
});
