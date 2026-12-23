import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
async function signIn(page: Page, role: string) {
  await page.goto("/signin");
  await button(page, role).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await page.goto("/tournaments");
}
async function create(page: Page) {
  await signIn(page, "Other");
  await page.getByText("New tournament", { exact: true }).click();
  await field(page, "Tournament name").fill(
    "Hill Cup " + randomUUID().slice(0, 7),
  );
  await field(page, "Overs").fill("1");
  await button(page, "Create tournament").click();
  await expect(page).toHaveURL(/\/tournaments\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: "Organizer desk" }),
  ).toBeVisible();
  const url = page.url();
  return { url, registration: url.replace("/tournaments/", "/register/") };
}

test("an unverified player cannot create tournaments through the UI or API", async ({
  page,
}) => {
  await signIn(page, "Player");
  await expect(
    page.getByRole("heading", { name: "Tournaments", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("New tournament", { exact: true })).toHaveCount(
    0,
  );
  const session = await (await page.request.get("/v1/session")).json();
  const denied = await page.request.post("/v1/tournaments", {
    headers: { "X-CSRF-Token": session.csrf, "Idempotency-Key": randomUUID() },
    data: { name: "Unverified Cup", format: "league", overs: 1 },
  });
  expect(denied.status()).toBe(403);
});

async function submitWithLostResponse(player: Page, registration: string) {
  await player.goto(registration);
  const email = randomUUID() + "@example.invalid";
  await field(player, "Display name").fill("Rowan");
  await field(player, "Email").fill(email);
  await player.route(
    "**/v1/tournaments/*/entries",
    async (route) => {
      const committed = await route.fetch();
      expect(committed.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  await button(player, "Register player").tap();
  await expect(player.getByRole("alert")).toBeVisible();
  await expect(field(player, "Email")).toHaveValue(email);
  return email;
}

test("a mobile player retries a lost response without login, the organizer closes registration and manages the guest photo", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  // Force clipboard denial and use the accessible manual sharing path.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await button(page, "Copy registration link").click();
  await expect(field(page, "Registration link")).toHaveValue(registration);
  await page.keyboard.press("Escape");
  await expect(button(page, "Copy registration link")).toBeFocused();
  const player = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  try {
    const email = await submitWithLostResponse(player, registration);
    await button(page, "Close registration").click();
    await expect(button(page, "Reopen registration")).toBeVisible();
    await button(player, "Register player").tap();
    await expect(
      player.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    await player.reload();
    await expect(
      player.getByText("Registration closed", { exact: true }),
    ).toBeVisible();
    await expect(button(player, "Register player")).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toHaveCount(1);
    await button(page, "Approve").click();
    await expect(page.getByText("Approved", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Manage guest photos" }).click();
    await page.getByRole("button", { name: /Rowan/ }).click();
    await page.locator("input[type=file]").setInputFiles({
      name: "player.png",
      mimeType: "image/png",
      buffer: await page.locator("h1").screenshot(),
    });
    await button(page, "Upload photo").click();
    const consent = page.getByLabel(
      "I have permission to show this photo publicly",
    );
    await expect(consent).toBeVisible();
    await expect(consent).not.toBeChecked();
    await player.goto(url);
    await expect(player.getByText(/Rowan/)).toBeVisible();
    await expect(player.locator('img[src^="/v1/photos/"]')).toHaveCount(0);
    await expect(player.locator("body")).not.toContainText(email);
    await consent.check();
    await button(page, "Save guest").click();
    await expect(page.getByText("Photo shared", { exact: true })).toBeVisible();
    await player.reload();
    await expect(player.locator('img[src^="/v1/photos/"]')).toBeVisible();
  } finally {
    await player.close();
  }
});

test("team applications become an M2 fixture and the public table follows a scorer correction", async ({
  page,
  browser,
}) => {
  const { url, registration } = await create(page);
  const visitor = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  try {
    for (const team of ["Dunes", "Waves"]) {
      await visitor.goto(registration);
      await button(visitor, "Team entry").click();
      await field(visitor, "Team name").fill(team);
      await field(visitor, "Players").fill(team + " One, " + team + " Two");
      await field(visitor, "Email").fill(randomUUID() + "@example.invalid");
      await button(visitor, "Register team").click();
      await expect(
        visitor.getByRole("heading", { name: "Entry submitted" }),
      ).toBeVisible();
    }
    await page.reload();
    for (const name of ["Dunes", "Waves"]) {
      const review = page.getByRole("article").filter({ hasText: name });
      await review.getByRole("button", { name: "Approve" }).click();
      await expect(review).toContainText("Approved");
    }
    await page.getByText("Schedule fixture", { exact: true }).click();
    for (const [name, label] of [
      ["First team", "Dunes"],
      ["Second team", "Waves"],
    ]) {
      await page.getByRole("combobox", { name }).selectOption({ label });
    }
    await field(page, "Start time").fill("2035-05-11T08:00");
    await field(page, "Stage").fill("North");
    await button(page, "Add fixture").click();
    await page.getByRole("link", { name: "Score match" }).click();
    for (const runs of ["4", "0", "0", "0", "0", "0", "6"])
      await button(page, runs).click();
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    await visitor.goto(url);
    const table = visitor.getByRole("table", { name: "North standings" });
    const waves = table.getByRole("row").filter({ hasText: "Waves" });
    await expect(waves).toContainText("32.000");
    await expect(
      visitor.getByRole("link", { name: "Correct score" }),
    ).toHaveCount(0);
    await button(page, "Edit delivery 7").click();
    await page
      .getByRole("combobox", { name: "Runs", exact: true })
      .selectOption("4");
    await button(page, "Save correction").click();
    for (let i = 0; i < 5; i++) await button(page, "0").click();
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    await visitor.reload();
    await expect(
      visitor.getByText("Match tied", { exact: true }),
    ).toBeVisible();
    await expect(waves).toContainText("0.000");
    await expect(waves.getByRole("cell").last()).toHaveText("1");
    await visitor.getByRole("link", { name: "Scorecard" }).click();
    await expect(visitor.locator(".qc-board")).toContainText("Match tied");
    await expect(button(visitor, "Edit delivery 7")).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});

test("a reconnect and in-page refresh after closure preserve the unconfirmed entry for a single idempotent check", async ({
  page,
  browser,
}) => {
  const { registration } = await create(page);
  const player = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  try {
    const keys: string[] = [];
    player.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/entries"))
        keys.push(request.headers()["idempotency-key"]);
    });
    const email = await submitWithLostResponse(player, registration);
    await player.context().setOffline(true);
    await button(page, "Close registration").click();
    await expect(button(page, "Reopen registration")).toBeVisible();
    await player.context().setOffline(false);
    await player.bringToFront();
    await button(player, "Refresh").tap();
    await expect(
      player.getByText("Registration closed", { exact: true }),
    ).toBeVisible();
    await expect(button(player, "Register player")).toHaveCount(0);
    await button(player, "Check submission").tap();
    await expect(
      player.getByRole("heading", { name: "Entry submitted" }),
    ).toBeVisible();
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toHaveCount(1);
    await expect(button(page, "Approve")).toHaveCount(1);
  } finally {
    await player.close();
  }
});
