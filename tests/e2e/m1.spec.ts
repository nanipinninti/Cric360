import { existsSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function login(page: Page, who: string) {
  await page.goto("/signin");
  await button(page, who).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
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
    const small = await page.request.get("/local-art/hero.png", {
      headers: { Accept: "image/webp,*/*" },
    });
    expect(small.headers()["content-type"]).toBe("image/webp");
    expect((await small.body()).length).toBeLessThan(
      (await hero.body()).length / 4,
    );
  }
  await check(page, "home");
  await page.setViewportSize({ width: 320, height: 720 });
  await button(page, "Appearance").click();
  // Avoid mid-transition contrast loss when the palette changes.
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  expect(
    await page
      .locator("body")
      .evaluate(
        (body) =>
          body.getAnimations().filter((a) => a instanceof CSSTransition).length,
      ),
  ).toBe(0);
  await check(page, "mobile-dark");
  await login(page, "Player");
  await page.goto("/profile");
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
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toBeVisible();
  await page.goto("/admin");
  await expect(page.locator("h1")).toContainText("Sign in");
});
test("organizer review updates access and saves guests", async ({
  page,
  browser,
}) => {
  await login(page, "Organizer");
  await page.goto("/admin");
  await expect(page.getByText("Super Admin access required.")).toBeVisible();
  await page.goto("/organizer");
  await page.locator("textarea").fill("Local community league organizer");
  await button(page, "Request verification").click();
  await expect(page.getByText(/Your request .*pending/)).toBeVisible();
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:5174",
  });
  const admin = await context.newPage();
  await login(admin, "Super Admin");
  await admin.goto("/admin");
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
  await page.goto("/guests");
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
  await page.goto("/admin");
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
  await page.keyboard.press("ArrowRight");
  await expect(button(page, "Upcoming")).toBeFocused();
  await expect(page.getByText("Live now")).toBeVisible();
  await button(page, "Results").click();
  await expect(page.getByText("Recent matches")).toBeVisible();
  await button(page, "Upcoming").click();
  await expect(page.getByText("Today · IST")).toBeVisible();
  await login(page, "Other");
  await page.goto("/settings");
  await expect(page.getByLabel("Appearance", { exact: true })).toHaveCount(1);
  await check(page, "settings");
  await page.goto("/organizer");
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
  await page.goto("/guests");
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
  await page.goto("/tournaments");
  await expect(page.getByText("No tournaments yet")).toBeVisible();
  await page.goto("/signin");
  await expect(page.getByText("Google Sign-In unavailable")).toBeVisible();
  await expect(page.getByText("Local demo accounts")).toHaveCount(0);
});

test("appearance keyboard, system updates, dismissal, persistence and cross-tab sync", async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/");
  const trigger = button(page, "Appearance");
  const item = (name: string) =>
    page.getByRole("menuitemradio", { name, exact: true });
  await trigger.press("Enter");
  await expect(item("System")).toBeFocused();
  await expect(item("System")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowDown");
  await expect(item("Light")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await trigger.press("Space");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await trigger.click();
  await page.mouse.click(12, 128);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  const other = await context.newPage();
  await other.goto("/");
  await button(other, "Appearance").click();
  await other.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await other.close();
});

test("slow save keeps focus and position, network recovery preserves draft and photo retry", async ({
  page,
}) => {
  await login(page, "Player");
  await page.goto("/settings");
  await expect(page.locator("h1")).toHaveText("Settings");
  await page.getByRole("link", { name: "Edit profile", exact: true }).click();
  await page.getByLabel("Full name").waitFor();
  if (await button(page, "Create profile").count())
    await button(page, "Create profile").click();
  const nickname = page.getByLabel("Nickname");
  const jersey = page.getByLabel("Jersey number", { exact: true });
  await jersey.fill("998");
  await jersey.press("ArrowUp");
  await expect(button(page, "Increase jersey number")).toBeDisabled();
  await jersey.press("ArrowDown");
  await expect(jersey).toHaveValue("998");
  await page.getByLabel("Date of birth (private)").fill("2001-02-03");
  await page.getByLabel("Playing role").selectOption("Batter");
  await nickname.fill("Draft");
  const submit = button(page, "Save changes");
  await submit.scrollIntoViewIfNeeded();
  const before = await submit.boundingBox();
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  let count = 0;
  await page.route("**/v1/profile", async (route) => {
    count++;
    await hold;
    await route.continue();
  });
  await submit.click();
  await expect(submit).toBeFocused();
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await expect(submit).toHaveCSS("cursor", "progress");
  await expect.poll(() => submit.boundingBox()).toEqual(before);
  await submit.press("Enter");
  release();
  await expect(page.getByText("Player profile saved.")).toBeVisible();
  expect(count).toBe(1);
  await nickname.fill("Unsaved");
  await page.route("**/v1/session", (r) => r.abort(), { times: 1 });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(button(page, "Refresh")).toBeVisible();
  await submit.click();
  await expect(page.getByText(/Changes not saved/)).toBeVisible();
  expect(count).toBe(1);
  await button(page, "Refresh").click();
  await expect(button(page, "Refresh")).toHaveCount(0);
  await expect(nickname).toHaveValue("Unsaved");
  await page.getByRole("button", { name: /Open account for/ }).click();
  await page.getByRole("link", { name: "Account settings" }).click();
  await expect(
    page.getByRole("dialog", { name: "Discard profile changes?" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nickname).toHaveValue("Unsaved");
  await page.evaluate(() => history.back());
  await button(page, "Keep editing").click();
  await expect(nickname).toHaveValue("Unsaved");
  await page.evaluate(() => history.back());
  await button(page, "Discard changes").click();
  await expect(page.locator("h1")).toHaveText("Settings");
  await page.goto("/photo");
  await page.locator("input[type=file]").waitFor({ state: "attached" });
  if (!(await button(page, "Remove").count())) {
    await page.locator("input[type=file]").setInputFiles({
      name: "start.png",
      mimeType: "image/png",
      buffer: await page.locator("h1").screenshot(),
    });
    await button(page, "Upload photo").click();
  }
  const remove = button(page, "Remove");
  await remove.click();
  await page.route("**/v1/profile/photo", (r) => r.abort(), { times: 1 });
  await button(page, "Remove photo").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Connection lost");
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await remove.click();
  await button(page, "Remove photo").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Photograph removed.")).toBeVisible();
  const file = {
    name: "retry.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  };
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles(file);
  await button(page, "Cancel").click();
  await expect(picker).toBeFocused();
  await picker.setInputFiles(file);
  await page.route("**/v1/profile/photo", (r) => r.abort(), { times: 1 });
  await button(page, "Upload photo").click();
  await expect(page.getByRole("alert")).toContainText("Connection lost");
  await expect(
    page.getByAltText("Preview of selected photograph"),
  ).toBeVisible();
  await button(page, "Upload photo").click();
  await expect(remove).toBeVisible();
});
test("touch menu opens and closes without clipping at mobile widths", async ({
  browser,
}) => {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    baseURL: "http://127.0.0.1:5174",
  });
  const page = await context.newPage();
  await page.goto("/");
  for (const width of [320, 360, 390, 412, 430, 768]) {
    await page.setViewportSize({ width, height: 780 });
    const appearance = button(page, "Appearance");
    await expect(appearance).toHaveCSS("width", "44px");
    await expect(appearance).toHaveCSS("height", "44px");
    await expect(
      page.getByRole("link", { name: "Search", exact: true }),
    ).toBeVisible();
    await appearance.tap();
    await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
    const choices = page.getByRole("menuitemradio");
    await expect(choices).toHaveCount(3);
    for (const option of await choices.all())
      await expect
        .poll(async () => (await option.boundingBox())!.height)
        .toBeGreaterThanOrEqual(44);
    await page.getByRole("menuitemradio", { name: "Dark" }).tap();
    await button(page, "More").tap();
    await button(page, "Close").tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.setViewportSize({ width: 320, height: 355 });
  const trigger = button(page, "Scorecard");
  await trigger.tap();
  const sheet = page.getByRole("dialog");
  await sheet.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(button(page, "Close")).toBeInViewport({ ratio: 1 });
  await page.touchscreen.tap(10, 8);
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await context.close();
});

test("admin role selection, cancellation and failed confirmation recovery", async ({
  page,
}) => {
  await login(page, "Super Admin");
  await page.goto("/admin");
  await button(page, "Dashboard").press("ArrowDown");
  await expect(button(page, "Requests")).toBeFocused();
  await button(page, "Accounts").click();
  await page.getByLabel("Name or email").fill("player@");
  await page
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Active");
  await page.getByRole("button", { name: /player@example/i }).click();
  await page
    .getByRole("combobox", { name: "Role", exact: true })
    .selectOption("scorer");
  await button(page, "Grant role").click();
  await expect(button(page, "Remove role")).toBeVisible();
  await button(page, "Remove role").click();
  await expect(button(page, "Grant role")).toBeVisible();
  const suspend = button(page, "Suspend account");
  await suspend.click();
  await button(page, "Cancel").click();
  await expect(suspend).toBeFocused();
  await suspend.click();
  await page.route("**/v1/admin/users/*", (r) => r.abort(), { times: 1 });
  await button(page, "Confirm suspension").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Connection lost",
  );
  await page.keyboard.press("Escape");
  await expect(suspend).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("compact sign-in keeps role guidance, keyboard focus and appearance controls usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const signIn = page.getByRole("link", { name: "Sign in", exact: true });
  await expect(signIn).toBeInViewport({ ratio: 1 });
  expect((await signIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await button(page, "Appearance").press("Tab");
  await expect(signIn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/signin$/);
  await expect(button(page, "Other")).toHaveAccessibleDescription(
    "Manage guest players",
  );
  const theme = button(page, "Appearance");
  await theme.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu).toHaveCSS("animation-name", "none");
  await page.keyboard.press("Escape");
  await expect(theme).toBeFocused();
  await button(page, "Player").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Organizer")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("failed sign-out from a dirty profile keeps the draft and exposes retry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await login(page, "Player");
  await page.goto("/profile");
  const nick = page.getByLabel("Nickname");
  await nick.fill("Local draft");
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await page.route("**/v1/logout", (r) => r.abort(), { times: 1 });
  await button(page, "Discard changes").click();
  const dialog = page.getByRole("dialog", { name: "Discard profile changes?" });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await button(page, "Keep editing").click();
  await page.keyboard.press("Escape");
  await expect(nick).toHaveValue("Local draft");
  await button(page, "More").click();
  await button(page, "Sign out").click();
  await button(page, "Discard changes").click();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }).first(),
  ).toBeVisible();
});

test("route focus skips the page outline and keeps keyboard focus on controls", async ({
  page,
}) => {
  await page.goto("/");
  // Tab can only reach the page's controls once the page has loaded.
  await expect(page.locator(".hm-total")).toBeVisible();
  await page.getByRole("link", { name: "Teams", exact: true }).press("Enter");
  const main = page.getByRole("main");
  await expect(main).toBeFocused();
  await expect(main).toHaveCSS("outline-style", "none");
  await expect(main).toHaveCSS("box-shadow", "none");
  await expect(page.getByPlaceholder("Search teams")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByPlaceholder("Search teams")).toBeFocused();
  await expect(page.getByPlaceholder("Search teams")).not.toHaveCSS(
    "outline-style",
    "none",
  );
});

test("legacy bookmarks become clean paths and support refresh and traversal", async ({
  page,
}) => {
  await page.goto("/#home");
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "Teams", exact: true }).click();
  await expect(page).toHaveURL("/teams");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await page.goForward();
  await expect(page.getByPlaceholder("Search teams")).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder("Search teams")).toBeVisible();
  await page.goto("/#signin");
  await expect(page).toHaveURL("/signin");
});
