import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import type { Match } from "../../packages/contracts/src/quick";

async function createQuick(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/signin");
  await page.getByRole("button", { name: "Player", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await page.goto("/quick");
  const fields = {
    "Team A": "Comets",
    "Team B": "Ravens",
    "Players A": "Ari\nBex\nCole",
    "Players B": "Finn\nGio\nHal",
    Overs: "1",
  };
  for (const [label, text] of Object.entries(fields))
    await page.getByLabel(label, { exact: true }).fill(text);
  await page.getByRole("button", { name: "Create match", exact: true }).click();
  await expect(page).toHaveURL(/\/quick\/[a-f0-9-]+$/);
  const url = page.url(),
    id = url.split("/").at(-1)!;
  return { url, id };
}

test("guest match survives offline restart and publishes one corrected score to an anonymous reader", async ({
  page,
  browser,
  baseURL,
}) => {
  const { url, id } = await createQuick(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (url: string) => sessionStorage.setItem("copied", url),
      },
    });
  });
  await page.getByRole("button", { name: "Copy link" }).click();
  expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(
    new URL("/card/" + id, url).href,
  );
  const context = page.context();
  const spectator = await browser.newContext({ baseURL });
  try {
    const card = await spectator.newPage();
    const read = async (): Promise<Match> => {
      const response = await spectator.request.get("/v1/quick/" + id);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    await card.goto("/#card/" + id);
    await expect(card).toHaveURL("/card/" + id);
    await card.reload();
    await expect(card.getByText(/Comets/).first()).toBeVisible();
    await expect(
      card.getByRole("button", { name: "4", exact: true }),
    ).toHaveCount(0);
    expect(await read()).toMatchObject({
      canScore: false,
      owner: false,
      changes: [],
    });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await expect(page.getByText(/Offline/i).first()).toBeVisible();
    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByText(/1 pending/i).first()).toBeVisible();
    await page.close();
    const resumed = await context.newPage();
    await resumed.setViewportSize({ width: 390, height: 844 });
    await resumed.goto(url);
    await expect(resumed.getByText(/1 pending/i).first()).toBeVisible();
    await resumed.getByRole("button", { name: "2", exact: true }).click();
    await expect(resumed.getByText(/2 pending/i).first()).toBeVisible();
    expect((await read()).changes).toHaveLength(0);
    await context.setOffline(false);
    const history = async () =>
      (await read()).changes.map((c) => [c.index, c.ball.runs]);
    await expect.poll(history, { timeout: 10000 }).toEqual([
      [0, 4],
      [1, 2],
    ]);
    await expect(resumed.getByText(/Synced/i).first()).toBeVisible();
    await resumed
      .getByRole("button", { name: "Edit delivery 1", exact: true })
      .click();
    const dialog = resumed.getByRole("dialog");
    await dialog
      .getByRole("combobox", { name: "Runs", exact: true })
      .selectOption("6");
    await dialog.getByRole("button", { name: "Save correction" }).click();
    await expect.poll(history).toEqual([
      [0, 4],
      [1, 2],
      [0, 6],
    ]);
    await expect(card.getByText(/8\s*\/\s*0/).first()).toBeVisible({
      timeout: 15000,
    });
    // Finish the over, chase the corrected target, and verify the persisted outcome.
    for (const name of ["0", "0", "0", "0", "6", "4"]) {
      await resumed.getByRole("button", { name, exact: true }).click();
    }
    await expect(resumed.locator(".qc-board")).toContainText("Ravens won");
    await expect.poll(async () => (await read()).changes.length).toBe(9);
    await card.reload();
    await expect(card.locator(".qc-board")).toContainText("Ravens won");
    await expect(card.locator(".qc-score b")).toHaveText("10/0");
    await expect(
      card.getByRole("button", { name: /Edit delivery/ }),
    ).toHaveCount(0);
    expect(
      await resumed.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(390);
  } finally {
    await context.setOffline(false);
    await spectator.close();
  }
});

test("two tabs converge without a request loop and a conflicting offline ball remains pending", async ({
  page,
  browser,
  baseURL,
}) => {
  const { url, id } = await createQuick(page);
  const context = page.context();
  const path = "/v1/quick/" + id;
  const board = (tab: Page) => tab.locator(".qc-score b");
  await expect(board(page)).toHaveText("0/0");
  const duplicate = await context.newPage();
  await duplicate.goto(url);
  await expect(board(duplicate)).toHaveText("0/0");
  let reads = 0;
  context.on("request", (req) => {
    if (req.method() === "GET" && new URL(req.url()).pathname === path) reads++;
  });
  await page.getByRole("button", { name: "4", exact: true }).click();
  await expect(board(duplicate)).toHaveText("4/0");
  await expect(page.getByText(/Synced/i).first()).toBeVisible();
  // Sample an idle window shorter than the refresh interval to catch storage-event feedback loops.
  const baseline = reads;
  await page.waitForTimeout(1000);
  expect(reads - baseline).toBeLessThanOrEqual(4);
  await duplicate.close();
  const competing = await browser.newContext({
    baseURL,
    storageState: await context.storageState(),
  });
  try {
    await context.setOffline(true);
    await page.getByRole("button", { name: "2", exact: true }).click();
    await expect(page.getByText(/1 pending/i).first()).toBeVisible();
    const remote = competing.request;
    const csrf = (await (await remote.get("/v1/session")).json()).csrf;
    const change = {
      id: randomUUID(),
      index: 1,
      ball: { runs: 6, bowler: 0, extra: "none", wicket: "none" },
    };
    const response = await remote.post(path + "/changes", {
      headers: { "X-CSRF-Token": csrf },
      data: { revision: 1, change },
    });
    expect(response.status()).toBe(200);
    await context.setOffline(false);
    await expect(
      page.getByText(/Score changed elsewhere/i).first(),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/1 pending/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Use server score" }).click();
    await page.getByRole("button", { name: "Keep draft" }).click();
    await expect(page.getByText(/1 pending/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Use server score" }).click();
    await page.getByRole("button", { name: "Discard draft" }).click();
    await expect(board(page)).toHaveText("10/0");
    await expect(page.getByText(/1 pending/i)).toHaveCount(0);
    const actual: Match = await (await remote.get(path)).json();
    expect(actual.changes.map((c) => c.ball.runs)).toEqual([4, 6]);
  } finally {
    await context.setOffline(false);
    await competing.close();
  }
});

test("creator invites a scorer through the public card and revokes write access", async ({
  page,
  browser,
  baseURL,
}) => {
  const { id, url } = await createQuick(page);
  const button = (tab: Page, name: string) =>
    tab.getByRole("button", { name, exact: true });
  await button(page, "Scorer access").click();
  await button(page, "Generate code").click();
  const output = page.locator("dialog output");
  await expect(output).toHaveText(/\S+/);
  const code = await output.innerText();
  await page.keyboard.press("Escape");
  const context = await browser.newContext({ baseURL });
  try {
    const other = await context.newPage();
    await other.goto("/signin");
    await button(other, "Other").click();
    await expect(
      other.getByRole("button", { name: /Open account for/ }),
    ).toBeVisible();
    const card = "/card/" + id;
    await other.goto(card);
    await button(other, "Join as scorer").click();
    await other.getByLabel("Scoring code").fill(code);
    await button(other, "Join match").click();
    await expect(other).toHaveURL(url);
    await button(other, "4").click();
    await expect(other.locator(".qc-score b")).toHaveText("4/0");
    await expect(other.getByText(/Synced/i).first()).toBeVisible();
    await page.bringToFront();
    await expect(page.locator(".qc-score b")).toHaveText("4/0", {
      timeout: 12000,
    });
    await button(page, "Scorer access").click();
    await button(page, "Revoke access").click();
    await button(page, "Remove access").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await other.bringToFront();
    await expect(button(other, "Join as scorer")).toBeVisible({
      timeout: 12000,
    });
    await expect(button(other, "4")).toHaveCount(0);
    await other.goto(card);
    await expect(other.locator(".qc-score b")).toHaveText("4/0");
    await expect(button(other, "Join as scorer")).toBeVisible();
    await expect(other.getByRole("link", { name: "Score match" })).toHaveCount(
      0,
    );
    await expect(
      other.getByRole("button", { name: /Edit delivery/ }),
    ).toHaveCount(0);
  } finally {
    await context.close();
  }
});
