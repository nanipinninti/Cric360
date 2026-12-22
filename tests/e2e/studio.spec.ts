import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

test("studio exercises real controls without account writes", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/#showroom");
  await expect(
    page.getByRole("heading", { name: "Component studio" }),
  ).toBeVisible();
  await button("Four").hover();
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator(".scoreLine")).toContainText("88/3");
  await button("Live").press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(button("Reset score")).toBeDisabled();
  await button("Results").click();
  await button("Live").click();
  const jersey = page.getByLabel("Jersey number", { exact: true });
  await jersey.fill("abc");
  await button("Save preview").click();
  await expect(jersey).toBeFocused();
  await expect(page.getByText(/Saved locally/)).toHaveCount(0);
  await jersey.fill("18");
  await page.getByRole("combobox").selectOption("Bowler");
  await button("Save preview").click();
  await expect(page.getByText(/Saved locally/)).toBeVisible();
  await button("Clear name").click();
  await page.keyboard.press("Escape");
  await expect(button("Clear name")).toBeFocused();
  await page.getByLabel("Find a team").fill("xyz");
  await expect(page.getByText("No teams found")).toBeVisible();
  await page.getByLabel("Include results").uncheck();
  await page.getByLabel("Notify me during play").uncheck();
  await expect(button("Send test alert")).toBeDisabled();
  await page.getByLabel("Notify me during play").check();
  await button("Send test alert").click();
  await button("Dismiss").click();
  await button("Loading").click();
  await expect(page.locator(".placeholder")).toBeVisible();
  await button("Error").click();
  await button("Retry").click();
  await expect(page.getByText("Players are up to date.")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({
    name: "preview.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  await button("Upload photo").click();
  await button("Remove").click();
  await button("Remove photo").click();
  await expect(page.getByText("Choose photo")).toBeVisible();
  await page.getByRole("link", { name: "Matchday" }).click();
  await page.goBack();
  await expect(button("Four")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/#home$/);
  expect(writes).toEqual([]);
});
test("studio mobile sheet, rapid preferences and reduced motion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 790 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#showroom");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Explore").click();
  expect((await page.getByRole("dialog").boundingBox())!.height).toBeLessThan(
    420,
  );
  await page.keyboard.press("Escape");
  await expect(button("Explore")).toBeFocused();
  expect(
    Math.abs(
      (await button("Four").boundingBox())!.y -
        (await button("Reset score").boundingBox())!.y,
    ),
  ).toBeLessThan(4);
  for (const name of ["Dark", "Light", "System", "Light", "Dark"]) {
    await button("Appearance").click();
    await page.getByRole("menuitemradio", { name, exact: true }).click();
    await expect(button("Appearance")).toHaveAttribute(
      "data-choice",
      name.toLowerCase(),
    );
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  }
  const issues = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(issues.violations.map((v) => v.id)).toEqual([]);
});

test("desktop tournament hover keeps titles legible and fixture presses keep rows stable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  for (const mode of ["Light", "Dark"]) {
    await page.getByRole("button", { name: "Appearance" }).click();
    await page.getByRole("menuitemradio", { name: mode, exact: true }).click();
    const card = page.locator(".cr-tournament").first();
    const title = card.locator("strong");
    await card.hover();
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    await expect(title).toHaveCSS("color", "rgb(255, 255, 255)");
    const row = page.locator(".cr-matches .cr-line").first();
    const status = row.locator(".cr-status");
    const color = await status.evaluate((el) => getComputedStyle(el).color);
    await row.hover();
    await expect(status).toHaveCSS("color", color);
    const before = await row.boundingBox();
    await page.mouse.down();
    await expect(row).toHaveCSS("transform", "none");
    expect(await row.boundingBox()).toEqual(before);
    await page.mouse.move(2, 2);
    await page.mouse.up();
  }
});

test("primary actions settle on press and recover without motion when requested", async ({
  page,
}) => {
  await page.goto("/#showroom");
  const button = page.getByRole("button", { name: "Save preview" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const shadow = () => button.evaluate((el) => getComputedStyle(el).boxShadow);
  const settle = () =>
    button.evaluate((el) =>
      Promise.all(
        el.getAnimations().map((a) => a.finished.catch(() => {})),
      ).then(() => {}),
    );
  await button.scrollIntoViewIfNeeded();
  const before = await button.boundingBox();
  const rest = await shadow();
  await button.hover();
  await settle();
  const hover = await shadow();
  expect(hover).not.toBe(rest);
  expect(await button.boundingBox()).toEqual(before);
  await page.mouse.down();
  await settle();
  expect(await shadow()).not.toBe(hover);
  expect(await button.boundingBox()).toEqual(before);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await settle();
  expect(await shadow()).toBe(rest);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button.hover();
  await page.mouse.down();
  await expect(button).toHaveCSS("transform", "none");
  await page.mouse.up();
});

test("notification popover stays anchored and restores keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 355 });
  await page.goto("/");
  const bell = page.getByRole("button", { name: "Notifications" });
  const panel = page.getByRole("region", { name: "Notifications" });
  await bell.press("Enter");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
  await bell.click();
  await expect(panel).toBeVisible();
  await page.mouse.click(2, 280);
  await expect(panel).toBeHidden();
});
