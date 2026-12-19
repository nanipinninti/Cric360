import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function login(page: Page, who: string) {
  await page.goto("/#signin");
  await button(page, who).click();
  await expect(button(page, "Sign out")).toBeVisible();
}
async function check(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(0);
  await page.screenshot({
    path: ".local/evidence/" + name + ".png",
    fullPage: true,
  });
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect
    .soft(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]))
    .toEqual([]);
}
test("home, themes, responsive profile creation, private photo, session recovery and logout", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("h1")).toBeVisible();
  if (existsSync(".local/hero.png")) {
    const hero = await page.request.get("/local-art/hero.png");
    expect(hero.status()).toBe(200);
    expect(hero.headers()["content-type"]).toBe("image/png");
  }
  await check(page, "home");
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByLabel("Appearance").selectOption("dark");
  await check(page, "mobile-dark");
  await login(page, "Player");
  await page.goto("/#profile");
  await page.getByLabel("Full name").fill("Ari Test");
  await button(page, "Create profile").click();
  await expect(button(page, "Save changes")).toBeVisible();
  await page.getByLabel("Nickname").fill("Ace");
  await page.getByLabel("Show my public player profile").check();
  await button(page, "Save changes").click();
  await expect(page.getByText("Player profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Nickname")).toHaveValue("Ace");
  await page.locator("input[type=file]").setInputFiles({
    name: "portrait.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  await button(page, "Upload photo").click();
  await expect(button(page, "Remove")).toBeVisible();
  await check(page, "profile-dark");
  await page.getByText("View public profile", { exact: false }).click();
  await expect(page.locator("h1")).toContainText("Ari Test");
  await button(page, "Sign out").click();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.goto("/#admin");
  await expect(page.locator("h1")).toContainText("Sign in");
});
test("organizer review updates access and saves guests", async ({
  page,
  browser,
}) => {
  await login(page, "Organizer");
  await page.goto("/#admin");
  await expect(page.getByText("Super Admin access required.")).toBeVisible();
  await page.goto("/#organizer");
  await page.locator("textarea").fill("Local community league organizer");
  await button(page, "Request verification").click();
  await expect(page.getByText(/Your request .*pending/)).toBeVisible();
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:5174",
  });
  const admin = await context.newPage();
  await login(admin, "Super Admin");
  await admin.goto("/#admin");
  await expect(button(admin, "Approve")).toBeVisible();
  await check(admin, "admin");
  await admin.getByLabel("Decision note").fill("Verified in person");
  await button(admin, "Approve").click();
  await expect(button(admin, "Approve")).toHaveCount(0);
  await button(admin, "Accounts").click();
  await expect(admin.getByText("Accounts & roles")).toBeVisible();
  await admin.setViewportSize({ width: 375, height: 812 });
  await check(admin, "accounts");
  await page.reload();
  await expect(page.getByText(/Your request .*approved/)).toBeVisible();
  await page.goto("/#guests");
  await page.getByLabel("Player name").fill("Robin Test");
  await button(page, "Add guest").click();
  await expect(page.locator('input[value="Robin Test"]')).toBeVisible();
  await check(page, "guests");
  await context.close();
});

test("logout clears an open admin tab, including offline and account switch", async ({
  page,
  context,
}) => {
  await login(page, "Super Admin");
  await page.goto("/#admin");
  await button(page, "Accounts").click();
  await expect(page.getByText("Accounts & roles")).toBeVisible();
  const second = await context.newPage();
  await second.goto("/");
  await page.route("**/v1/session", (route) => route.abort());
  await button(second, "Sign out").click();
  await expect(
    second.getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Accounts & roles")).toHaveCount(0);
  await expect(page.getByText(/Could not load your session/)).toBeVisible();
  await page.unroute("**/v1/session");
  await login(second, "Player");
  await expect(page.getByText("Super Admin access required.")).toBeVisible();
  await page.goBack();
  await page.goForward();
  await expect(
    page.locator("h1", { hasText: "Super Admin dashboard" }),
  ).toHaveCount(0);
});
