import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { ball, noOverflow, send, setup } from "../e2e/helpers";

// The browser build keeps earlier pages behind the open one, switched off.
const here = (p: Page) => p.locator(":not([inert] *)");
const key = (p: Page, name: string | RegExp) =>
  p
    .getByRole("button", { name, exact: true })
    .and(here(p))
    .filter({ visible: true })
    .last();
const text = (p: Page, what: string | RegExp) =>
  p.getByText(what).and(here(p)).filter({ visible: true }).last();
const wrong = (p: Page) => text(p, "Something went wrong on this page");
async function shots(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await noOverflow(page);
    const { violations } = await new AxeBuilder({ page })
      .disableRules([
        "region",
        "scrollable-region-focusable",
        "landmark-one-main",
        "page-has-heading-one",
        "label-content-name-mismatch",
      ])
      .analyze();
    expect(violations.map((v) => [v.id, v.nodes[0].html])).toEqual([]);
    if (process.env.SHOTS)
      await page.screenshot({
        path: `${process.env.SHOTS}/app-${name}-360-${scheme}.png`,
      });
  }
}

test("a page that crashes keeps the menu, and can be tried again", async ({
  page,
}) => {
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Crash Cup",
    format: "league",
    overs: 5,
  });
  const path = "**/v1/tournaments/" + id;
  await page.route(path, (r) => r.fulfill({ json: { id } }));
  await page.goto("/tournaments/" + id);
  await expect(wrong(page)).toBeVisible();
  await shots(page, "crash");
  await key(page, "Try again").click();
  await expect(wrong(page)).toBeVisible();
  // The menu below still leads to the other pages.
  await page.getByRole("tab", { name: "Matches" }).and(here(page)).click();
  await expect(page).toHaveURL(/\/matches$/);
  await expect(wrong(page)).toHaveCount(0);
  await page.goto("/tournaments/" + id);
  await key(page, "Home").click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await expect(wrong(page)).toHaveCount(0);
  await page.goto("/tournaments/" + id);
  await expect(wrong(page)).toBeVisible();
  // The phone kept the broken answer. Trying again asks for a new one.
  await page.unroute(path);
  await key(page, "Try again").click();
  await expect(text(page, "Crash Cup")).toBeVisible();
});

test("a crash in the app loses no ball that is waiting on the phone", async ({
  page,
}) => {
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/quick", setup(2));
  await send(page, `/quick/${id}/changes`, {
    revision: 0,
    change: {
      id: randomUUID(),
      index: 0,
      ball: ball({ runs: 4, batters: [0, 1] }),
    },
  });
  await page.goto("/quick/" + id);
  await expect(key(page, "2")).toBeVisible();
  await page.route("**/v1/quick/*/changes", (r) => r.abort());
  await key(page, "2").click();
  const kept = () =>
    page.evaluate(
      (match) =>
        Object.entries(localStorage).filter(
          ([k, v]) => k.includes(match) && v.includes('"runs":2'),
        ).length,
      id,
    );
  await expect.poll(kept).toBeGreaterThan(0);
  // Something the page needs while it draws stops working, and the next ball
  // makes it draw. In one step, because it can draw by itself at any time.
  await key(page, "1").evaluate((button: HTMLElement) => {
    const list = Array.prototype as unknown as Record<string, unknown>;
    const real = list.flatMap;
    list.flatMap = () => {
      throw new Error("broken on purpose");
    };
    Object.assign(window, { repair: () => (list.flatMap = real) });
    button.click();
  });
  await expect(wrong(page)).toBeVisible();
  await expect(
    text(page, "Balls you scored are kept on this phone."),
  ).toBeVisible();
  expect(await kept()).toBeGreaterThan(0);
  await page.evaluate(() =>
    (window as unknown as { repair: () => void }).repair(),
  );
  await page.unroute("**/v1/quick/*/changes");
  await key(page, "Try again").click();
  await expect(key(page, "2")).toBeVisible();
  await expect
    .poll(async () =>
      (await (await page.request.get("/v1/quick/" + id)).json()).changes.map(
        (c: { ball: { runs: number } }) => c.ball.runs,
      ),
    )
    .toEqual([4, 2, 1]);
});

test("an administrator sees stuck emails and what changed in the app", async ({
  page,
}) => {
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Seen Cup",
    format: "league",
    overs: 5,
  });
  await send(page, "/tournaments/" + id, { name: "Known Cup" });
  // The test server has no mail settings, so its answer is completed here.
  const item = (address: string, again: boolean) => ({
    id: randomUUID(),
    kind: "match",
    address,
    failed: true,
    attempts: 5,
    reason: "EENVELOPE",
    createdAt: new Date().toISOString(),
    again,
  });
  let items = [
    item("a•••@example.com", true),
    item("b•••@a-rather-long-domain-name.example.com", false),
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
  await page.goto("/admin");
  await expect(text(page, "Not connected")).toBeVisible();
  await expect(text(page, "2 emails did not leave.")).toBeVisible();
  await expect(text(page, /Not needed any more/)).toBeVisible();
  await text(page, "2 emails did not leave.").scrollIntoViewIfNeeded();
  await shots(page, "admin");
  const first = items[0].id;
  await key(page, "Send again to a•••@example.com").click();
  await expect(text(page, "The email will be sent again.")).toBeVisible();
  await expect(text(page, "1 email did not leave.")).toBeVisible();
  expect(asked).toEqual([first]);
  await page.getByRole("tab", { name: "Audit" }).and(here(page)).click();
  await expect(text(page, "Name: from Seen Cup to Known Cup")).toBeVisible();
  await shots(page, "audit");
  // Nothing of this stays on the phone.
  expect(
    await page.evaluate(() => JSON.stringify(Object.entries(localStorage))),
  ).not.toContain("example.com");
});
