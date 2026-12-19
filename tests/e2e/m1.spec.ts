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
  await page.getByRole("button", { name: /Robin Test/ }).click();
  await expect(page.getByLabel("Guest name")).toHaveValue("Robin Test");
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

test("mobile preview navigation, keyboard return, scroll clearance and private settings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.getByText("Demo", { exact: true })).toBeVisible();
  for (const label of ["More", "Scorecard"]) {
    const trigger = button(page, label);
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  }
  await button(page, "Live").click();
  await expect(page.getByText("Live now")).toBeVisible();
  await button(page, "Results").click();
  await expect(page.getByText("Recent matches")).toBeVisible();
  await button(page, "Upcoming").click();
  await expect(page.getByText("Today · IST")).toBeVisible();
  await login(page, "Other");
  await page.goto("/#settings");
  await expect(page.getByLabel("Appearance", { exact: true })).toHaveCount(1);
  await check(page, "settings");
  await page.goto("/#organizer");
  await page.getByRole("link", { name: "Manage guests" }).click();
  await expect(
    page.getByRole("heading", { name: "Guest participants" }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bar = await page
    .getByRole("navigation", { name: "Mobile navigation" })
    .boundingBox();
  const action = await button(page, "Add guest").boundingBox();
  expect(action!.y + action!.height).toBeLessThanOrEqual(bar!.y);
});

test("guest photo consent resets after replacement, and removal requires confirmation", async ({
  page,
}) => {
  await login(page, "Other");
  await page.goto("/#guests");
  await page.getByRole("button", { name: /Dev Kumar/ }).click();
  const upload = async () => {
    await page.locator("input[type=file]").setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: await page.locator("h1").screenshot(),
    });
    await button(page, "Upload photo").click();
  };
  await upload();
  const consent = page.getByLabel(
    "I have permission to show this photo publicly",
  );
  await expect(consent).toBeVisible();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await button(page, "Save guest").click();
  await expect(page.getByText("Photo shared", { exact: true })).toBeVisible();
  await upload();
  await expect(consent).not.toBeChecked();
  await button(page, "Remove").click();
  await button(page, "Cancel").click();
  await button(page, "Remove").click();
  await button(page, "Remove photo").click();
  await expect(consent).toHaveCount(0);
  await expect(
    page.getByText("Initials only", { exact: true }).first(),
  ).toBeVisible();
});
test("production empty state cannot render local match previews", async ({
  page,
}) => {
  const response = await page.request.get("/v1/session");
  const session = await response.json();
  await page.route("**/v1/session", (route) =>
    route.fulfill({ json: { ...session, demo: false } }),
  );
  await page.goto("/");
  await expect(page.getByText("No matches yet")).toBeVisible();
  await expect(page.getByText("Harbor XI")).toHaveCount(0);
  await page.goto("/#tournaments");
  await expect(page.getByText("No tournaments yet")).toBeVisible();
  await page.goto("/#signin");
  await expect(
    page.getByText("Google Sign-In unavailable"),
  ).toBeVisible();
  await expect(page.getByText("Local demo accounts")).toHaveCount(0);
});
