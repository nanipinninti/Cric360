import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function client(page: Page, identity?: string) {
  const session = async () =>
    (await (await page.request.get("/v1/session")).json()).csrf;
  let csrf = await session();
  async function post(path: string, data: object) {
    const res = await page.request.post("/v1" + path, {
      data,
      headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    });
    expect(res.ok()).toBeTruthy();
    return res.json();
  }
  if (identity) {
    await post("/auth/demo", { identity });
    csrf = await session();
  }
  return post;
}
test("auction invitation, two owners, lost reply, one sale and revoked offline access", async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await browser.newPage({ baseURL }),
    first = await browser.newPage({
      baseURL,
      viewport: { width: 360, height: 780 },
      hasTouch: true,
    }),
    screen = await browser.newPage({ baseURL });
  try {
    const manage = await client(page, "other"),
      enter = await client(screen);
    await client(first, "player");
    await client(second, "organizer");
    const { id } = await manage("/tournaments", {
      name: "Auction " + randomUUID().slice(0, 8),
      format: "league",
      overs: 5,
    });
    const path = "/tournaments/" + id,
      room = "/auction/" + id;
    for (const name of ["Sky", "Hill", "Ravi"]) {
      const team = name !== "Ravi";
      const entry = await enter(path + "/entries", {
        name,
        email: randomUUID() + "@example.invalid",
        kind: team ? "team" : "player",
        players: team ? ["Sam", "Jay"] : [],
      });
      await manage(path + "/entries/" + entry.id + "/review", {
        status: "approved",
      });
    }
    await page.goto(path);
    await page.getByRole("link", { name: "Set up auction" }).click();
    await button(page, "Create auction").click();
    await page.getByText("Manage access").click();
    for (const [p, label] of [
      [first, "Sky"],
      [second, "Hill"],
      [page, "Auctioneer"],
    ] as const) {
      await button(page, "Invite " + label).click();
      const code = await page
        .getByRole("dialog")
        .getByLabel("Invitation code", { exact: true })
        .inputValue();
      await page.keyboard.press("Escape");
      if (p !== page) await p.goto(room);
      await p.getByText("Enter invitation code").click();
      await p.getByLabel("Invitation code", { exact: true }).fill(code);
      await button(p, "Claim role").click();
      await expect(button(p, "Claim role")).toHaveCount(0);
      if (p !== page) await expect(page.getByText(/^Expires /)).toHaveCount(0);
    }
    await button(page, "Present player").click();
    await screen.goto("/projector/" + id);
    await expect(
      screen.getByText("Ravi", { exact: true }).first(),
    ).toBeVisible();
    await expect(button(screen, "Close lot")).toHaveCount(0);
    await button(first, "Bid 500 pts").tap();
    await button(second, "Bid 500 pts").click();
    let lost = false;
    await first.route("**/v1/auctions/*", async (route) => {
      if (route.request().method() === "POST" && !lost) {
        lost = true;
        await route.fetch();
        await route.abort();
      } else await route.continue();
    });
    await button(first, "Confirm bid").tap();
    await button(first, "Retry same request").tap();
    await expect(first.getByText(/Your team is leading/)).toBeVisible();
    await expect(second.getByRole("dialog")).toHaveCount(0);
    await button(second, "Bid 600 pts").click();
    await button(second, "Confirm bid").click();
    await expect(screen.locator(".lotValue")).toContainText("600");
    await first.context().setOffline(true);
    await expect(first.getByText(/Offline/).first()).toBeVisible();
    await page.getByText("Manage access").click();
    await button(page, "Revoke Sky").click();
    await button(page, "Revoke access").click();
    await expect(button(page, "Invite Sky")).toBeVisible();
    await first.context().setOffline(false);
    await expect(first.getByText(/Watch only/)).toBeVisible();
    await expect(first.getByLabel("Bid amount")).toHaveCount(0);
    await button(page, "Close lot").click();
    await button(page, "Confirm sale").click();
    await expect(button(page, "End auction")).toBeVisible();
    await screen.reload();
    const state = await (await screen.request.get("/v1/auctions/" + id)).json();
    expect(state.history.map((h: { action: string }) => h.action)).toEqual([
      "sold",
      "bid",
      "bid",
      "present",
    ]);
    expect(
      state.teams.find((t: { name: string }) => t.name === "Hill").remaining,
    ).toBe(9400);
    expect(state.access).toEqual([]);
  } finally {
    await Promise.all([first, second, screen].map((p) => p.close()));
  }
});
