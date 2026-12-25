import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { roster } from "./roster";

async function exercise(page: Page, side?: "A") {
  const order = roster(page, side);
  const actions = order.actions(2);
  const move = page.getByRole("button", { name: "Move up", exact: true });
  await order.enter(["Maya", "Ravi, Jr."]);
  await page.keyboard.press("Tab");
  await expect(actions).toBeFocused();
  await page.keyboard.press("Space");
  await expect(actions).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(move).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(actions).toBeFocused();
  await expect(actions).toHaveAttribute("aria-expanded", "false");
  await actions.tap();

  const form = page.locator(side ? ".qc-setup form" : ".cup-signup form");
  for (const width of [320, 360, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await expect(order.actions(1)).toHaveText(side ? "Actions" : "", {
      useInnerText: true,
    });
    await expect(order.actions(1).locator("svg")).toBeVisible();
    if (!side) {
      await expect(order.actions(1).locator("svg circle")).toHaveCount(3);
    }
    const undersized = () =>
      form
        .locator("button:visible, input:visible, select:visible")
        .evaluateAll((controls) =>
          controls
            .filter((el) => {
              const { width, height } = el.getBoundingClientRect();
              return width < 44 || height < 44;
            })
            .map(
              (el) =>
                el.getAttribute("aria-label") || el.textContent || el.outerHTML,
            ),
        );
    await expect.poll(undersized, "Touch targets at " + width).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await move.tap();
  await expect(order.player(1)).toHaveValue("Ravi, Jr.");
  await expect(order.actions(1)).toBeFocused();
}

test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });
test("both roster forms keep labelled actions reachable by keyboard and touch", async ({
  page,
  browser,
}) => {
  await page.goto("/quick");
  await page.getByRole("button", { name: "Other", exact: true }).tap();
  await exercise(page, "A");

  const session = await (await page.request.get("/v1/session")).json();
  const created = await page.request.post("/v1/tournaments", {
    headers: { "X-CSRF-Token": session.csrf, "Idempotency-Key": randomUUID() },
    data: { name: "Order " + randomUUID(), format: "league", overs: 1 },
  });
  expect(created.ok()).toBeTruthy();
  const visitor = await browser.newPage({
    colorScheme: "dark",
    hasTouch: true,
    viewport: { width: 320, height: 568 },
  });
  try {
    await visitor.goto("/register/" + (await created.json()).id);
    await visitor.getByRole("button", { name: "Team entry" }).tap();
    await exercise(visitor);
  } finally {
    await visitor.close();
  }
});

test("late saved squads leave the active player in place at 125% text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/v1/quick-squads", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await gate;
    await route.fulfill({
      json: [{ name: "Falcons", players: ["Ash", "Sky"] }],
    });
  });
  await page.goto("/quick");
  await page.getByRole("button", { name: "Other", exact: true }).tap();
  const team = page.getByLabel("Team A", { exact: true });
  const player = roster(page, "A").player(1);
  const picker = page.getByRole("combobox", { name: "Reuse squad A" });
  await team.waitFor();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  await team.fill("Kites");
  await player.fill("Ravi");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await expect(picker).toHaveCount(0);
  await expect(player).toBeFocused();
  const before = await player.boundingBox();
  release();
  await expect(picker).toBeVisible();
  await expect(team).toHaveValue("Kites");
  await expect(player).toHaveValue("Ravi");
  await expect(player).toBeFocused();
  await expect(player).toBeInViewport({ ratio: 1 });
  expect(await player.boundingBox()).toEqual(before);
  await player.tap({ trial: true });
});

test("pointer feedback keeps hover, open and destructive press distinct", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 960 },
    hasTouch: false,
  });
  try {
    await page.goto("/quick");
    await page.getByRole("button", { name: "Other", exact: true }).click();
    const order = roster(page, "A");
    await order.enter(["Ravi", "Maya", "Sky"]);
    const trigger = order.actions(2);
    const remove = page.getByRole("button", { name: "Remove", exact: true });
    const fill = (el: typeof trigger) =>
      el.evaluate(async (node) => {
        const style = getComputedStyle(node);
        void style.backgroundColor;
        await Promise.allSettled(node.getAnimations().map((a) => a.finished));
        return getComputedStyle(node).backgroundColor;
      });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.mouse.move(1, 1);
      const initial = await fill(trigger);
      const bounds = await trigger.boundingBox();
      await trigger.hover();
      const hovered = await fill(trigger);
      expect(hovered).not.toBe(initial);
      await trigger.click();
      const opened = await fill(trigger);
      expect(opened).not.toBe(hovered);
      await remove.hover();
      expect(await fill(trigger)).toBe(opened);
      const danger = await fill(remove);
      await page.mouse.down();
      expect(await fill(remove)).not.toBe(danger);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(await fill(trigger)).toBe(initial);
      expect(await trigger.boundingBox()).toEqual(bounds);
      await expect(order.player(2)).toHaveValue("Maya");
    }
  } finally {
    await page.close();
  }
});
