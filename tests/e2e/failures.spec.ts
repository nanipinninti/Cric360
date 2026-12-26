import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  button,
  noOverflow,
  send,
  setup,
  signIn,
  skipToss,
  tap,
} from "./helpers";

// Pictures for a person to look at, at both sizes and in both themes.
async function shots(page: Page, name: string) {
  for (const width of [360, 1280])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: width === 360 ? 780 : 800 });
      await page.evaluate(
        (t) => (document.documentElement.dataset.theme = t),
        theme,
      );
      await noOverflow(page);
      await accessible(page);
      if (process.env.SHOTS)
        await page.screenshot({
          path: `${process.env.SHOTS}/web-${name}-${width}-${theme}.png`,
          fullPage: name !== "crash",
        });
    }
}
const wrong = (page: Page) =>
  page.getByRole("heading", { name: "Something went wrong on this page" });

test("a page that crashes says so and leaves the way open", async ({
  page,
}) => {
  await signIn(page, "Super Admin");
  const { id } = await send(page, "/tournaments", {
    name: "Crash Cup",
    format: "league",
    overs: 5,
  });
  const path = "**/v1/tournaments/" + id;
  await page.route(path, (r) => r.fulfill({ json: { id } }));
  await page.goto("/tournaments/" + id);
  await expect(wrong(page)).toBeVisible();
  // The navigation is still there and works.
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await shots(page, "crash");
  await button(page, "Try again").click();
  await expect(wrong(page)).toBeVisible();
  await button(page, "Home").click();
  await expect(page).toHaveURL("/");
  await expect(wrong(page)).toHaveCount(0);
  await expect(page.locator("main h1, main h2").first()).toBeVisible();
  await page.goBack();
  await expect(wrong(page)).toBeVisible();
  await page.unroute(path);
  await button(page, "Try again").click();
  await expect(page.getByRole("heading", { name: "Crash Cup" })).toBeVisible();
});

test("a page file that is gone after an update offers to reload", async ({
  page,
}) => {
  const file = /\/assets\/Auctions-[\w-]+\.js$/;
  // What a server answers for a file of an earlier version.
  await page.route(file, (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("/auction");
  await expect(
    page.getByRole("heading", { name: "This page could not be loaded" }),
  ).toBeVisible();
  await expect(button(page, "Try again")).toHaveCount(0);
  await accessible(page);
  // Other pages have what they need.
  await button(page, "Home").click();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await page.unroute(file);
  await button(page, "Reload").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/auction/i);
});

test("even a failure around every page is not a blank page", async ({
  page,
}) => {
  await page.route("**/v1/session", (r) =>
    r.fulfill({
      json: { user: { id: randomUUID() }, csrf: "x", demo: true },
    }),
  );
  await page.route("**/v1/me", (r) => r.fulfill({ json: {} }));
  await page.goto("/");
  await expect(wrong(page)).toBeVisible();
  // The first screen does not stay in front of it.
  await expect(page.locator("#first")).toHaveCount(0);
  await page.unrouteAll();
  await button(page, "Try again").click();
  await expect(page.locator("main")).toBeVisible();
  await expect(wrong(page)).toHaveCount(0);
});

test("a crash loses no ball that was scored without a connection", async ({
  page,
}) => {
  await signIn(page, "Super Admin");
  const { id } = await send(page, "/quick", setup(2));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await tap(page, "4");
  await expect(page.getByText(/Synced/i).first()).toBeVisible();
  await page.context().setOffline(true);
  await tap(page, "2");
  await expect(page.getByText(/1 pending/i).first()).toBeVisible();
  // Leave inside the website, because a new visit would undo what comes next.
  await page.evaluate(() => {
    const link = document.createElement("a");
    link.href = "/";
    document.body.append(link);
    link.click();
    link.remove();
  });
  await expect(page).toHaveURL("/");
  // Something the scoring page needs while it draws stops working.
  await page.evaluate(() => {
    const list = Array.prototype as unknown as Record<string, unknown>;
    const real = list.flatMap;
    list.flatMap = () => {
      throw new Error("broken on purpose");
    };
    Object.assign(window, { repair: () => (list.flatMap = real) });
  });
  await page.goBack();
  await expect(wrong(page)).toBeVisible();
  await expect(
    page.getByText("Balls you scored are kept on this device."),
  ).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { repair: () => void }).repair(),
  );
  await button(page, "Try again").click();
  await expect(page.getByText(/1 pending/i).first()).toBeVisible();
  await expect(page.locator(".qc-score b")).toHaveText("6/0");
  await page.context().setOffline(false);
  await expect(page.getByText(/Synced/i).first()).toBeVisible();
  const saved = await (await page.request.get("/v1/quick/" + id)).json();
  expect(
    saved.changes.map((c: { ball: { runs: number } }) => c.ball.runs),
  ).toEqual([4, 2]);
});

test("an administrator sees stuck emails, the live state and what changed", async ({
  page,
}) => {
  await signIn(page, "Super Admin");
  const { id } = await send(page, "/tournaments", {
    name: "Seen Cup",
    format: "league",
    overs: 5,
  });
  const { id: team } = await send(page, `/tournaments/${id}/entries`, {
    kind: "team",
    name: "Reds",
    players: ["Ari", "Bex"],
  });
  await send(page, `/tournaments/${id}/entries/${team}/players`, {
    players: ["Ari", "Cole"],
  });
  await send(page, `/tournaments/${id}/entries/${team}/name`, {
    name: "Royals",
  });
  await page.goto("/admin");
  const health = page.locator("section.panel", { hasText: "Live auctions" });
  await expect(health).toContainText("New bids appear at once.");
  await expect(health).toContainText("No email is stuck.");
  // The test server has no mail settings, so its answer is completed here.
  const item = (n: number, fields: object = {}) => ({
    id: randomUUID(),
    kind: "match",
    address: "a•••@example.com",
    failed: true,
    attempts: 5,
    reason: "EENVELOPE",
    createdAt: new Date(Date.now() - n * 3600e3).toISOString(),
    again: true,
    ...fields,
  });
  let items = [
    item(1),
    item(2, {
      kind: "account",
      address: "b•••@example.com",
      failed: false,
      attempts: 2,
      reason: "ETIMEDOUT",
      again: false,
    }),
    item(3, { address: "c•••@example.com", again: false }),
    item(4, { address: "d•••@a-rather-long-domain-name.example.com" }),
  ];
  await page.route("**/v1/admin", async (r) => {
    const json = await (await r.fetch()).json();
    await r.fulfill({
      json: { ...json, live: "down", emails: { ready: true, items } },
    });
  });
  const asked: string[] = [];
  await page.route("**/v1/admin/emails/*", async (r) => {
    asked.push(r.request().url().split("/").at(-1)!);
    items = items.slice(1);
    await r.fulfill({ json: { ok: true } });
  });
  await page.reload();
  await expect(health).toContainText("Not connected");
  await expect(health).toContainText("4 emails did not leave.");
  await expect(health).toContainText("The mail server refused this address.");
  await expect(health).toContainText("Tried 2 times · Still waiting");
  await expect(health).toContainText("Not needed any more");
  await button(page, "Show all · 4").click();
  await shots(page, "admin");
  const first = items[0].id;
  await button(page, "Send again to a•••@example.com").click();
  await expect(page.getByText("The email will be sent again.")).toBeVisible();
  await expect(health).toContainText("3 emails did not leave.");
  expect(asked).toEqual([first]);

  await button(page, "Audit").click();
  const table = page.getByRole("table");
  await expect(table).toContainText("Name: from Reds to Royals");
  await expect(table).toContainText("Players: added Cole; removed Bex");
  await expect(table).toContainText("Reds · Seen Cup");
  await shots(page, "audit");
});
