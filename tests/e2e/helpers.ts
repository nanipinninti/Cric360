import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });

export async function signIn(page: Page, role: string) {
  await page.goto("/signin");
  await button(page, role).click();
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
}
export const skipToss = (page: Page) =>
  page.getByRole("button", { name: /^Skip toss/ }).click();
// A page and a test that both ask before there is a cookie get different ones, and
// the later answer makes the other useless. So a page that just opened goes first.
// After signing out a page does not ask by itself, so this does not wait for long.
export async function csrfFor(page: Page): Promise<string> {
  const known = async () =>
    (await page.context().cookies()).some((c) => c.name === "cric_csrf");
  if (page.url() !== "about:blank")
    for (let i = 0; i < 30 && !(await known()); i++)
      await page.waitForTimeout(100);
  return (await (await page.request.get("/v1/session")).json()).csrf;
}
// Set up long matches through the API. The tests below act through the page.
export async function send(
  page: Page,
  path: string,
  data: object,
  method: "post" | "put" = "post",
) {
  const csrf = await csrfFor(page);
  const response = await page.request[method]("/v1" + path, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    data,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
export const setup = (overs: number) => ({
  teams: [
    { name: "Comets", players: ["Ari", "Bex", "Cole", "Dev"] },
    { name: "Ravens", players: ["Finn", "Gio", "Hal", "Ivy"] },
  ],
  overs,
  wide: 1,
  noBall: 1,
  lastMan: false,
  freeHit: true,
  maxOvers: 0,
});
export const ball = (fields: object) => ({
  runs: 0,
  extra: "none",
  wicket: "none",
  bowler: 0,
  ...fields,
});
export async function record(
  page: Page,
  id: string,
  balls: object[],
  from = 0,
) {
  for (const [i, fields] of balls.entries())
    await send(page, "/quick/" + id + "/changes", {
      revision: from + i,
      change: { id: randomUUID(), index: from + i, ball: ball(fields) },
    });
}
export const first = [
  { runs: 4, shot: "cover" },
  { runs: 1, shot: "midwicket" },
  { runs: 6, shot: "longOn" },
  { wicket: "caught", fielder: 2 },
  { runs: 2, extra: "wide" },
  { runs: 0 },
  { runs: 2 },
  { runs: 4, bowler: 1 },
  { runs: 1, bowler: 1 },
  { runs: 0, bowler: 1 },
  { runs: 0, bowler: 1 },
  { runs: 6, bowler: 1 },
  { runs: 1, bowler: 1 },
];
export const second = [
  { runs: 6, shot: "third" },
  { wicket: "bowled" },
  { runs: 1 },
  { runs: 0 },
  { runs: 4 },
  { runs: 0 },
];
export async function noOverflow(page: Page) {
  // Charts redraw a moment after the window changes size.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);
}
export async function accessible(page: Page) {
  // Colours fade between themes. Measure them once they have settled.
  await page.waitForFunction(() =>
    document.getAnimations().every(
      (a) =>
        a.playState !== "running" ||
        // Scroll-linked motion follows the page and never finishes by itself.
        a.timeline !== document.timeline ||
        a.effect?.getComputedTiming().iterations === Infinity,
    ),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => [v.id, v.nodes[0].html])).toEqual([]);
}

// Names whoever is still missing: the first batters and bowler in the lists.
export async function nameAll(page: Page) {
  const empty = page.locator(".qc-pad select.qc-unnamed");
  for (let left = await empty.count(); left > 0; left--)
    await empty
      .first()
      .selectOption(
        (await empty
          .first()
          .locator('option:enabled:not([value=""])')
          .first()
          .getAttribute("value"))!,
        { timeout: 1000 },
      );
}
// Records a delivery with one of the scoring buttons. The scorer names every
// batter and bowler, so the first possible ones are chosen before it.
export async function tap(page: Page, name: string) {
  const key = page.getByRole("button", { name, exact: true });
  await expect(async () => {
    await expect(page.locator(".qc-pad")).toBeVisible({ timeout: 1000 });
    await nameAll(page);
    // A tab in the background draws slowly, so give it time.
    await key.click({ timeout: 5000 });
  }).toPass();
}
