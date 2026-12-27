import { expect, test } from "@playwright/test";
import {
  accessible,
  button,
  first,
  noOverflow,
  record,
  send,
  setup,
} from "./helpers";

test("every page names itself and keeps words whole at twice the text size", async ({
  page,
}) => {
  test.slow();
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const cup = async (name: string, players: string[] = []) => {
    const { id } = await send(page, "/tournaments", {
      name,
      format: "groups",
      overs: 1,
    });
    const teams: string[] = [];
    for (const t of setup(1).teams)
      teams.push(
        (
          await send(page, `/tournaments/${id}/entries`, {
            kind: "team",
            name: t.name,
            players: players.length ? [] : t.players,
          })
        ).id,
      );
    for (const player of players)
      await send(page, `/tournaments/${id}/entries`, {
        kind: "player",
        name: player,
        players: [],
      });
    return { id, teams };
  };
  const event = await cup("Riverside Championship");
  const sale = await cup("Auction Championship", ["Christopher Wellington"]);
  const match = (
    await send(page, `/tournaments/${event.id}/fixtures`, {
      home: event.teams[0],
      away: event.teams[1],
      startsAt: new Date(Date.now() + 36e5).toISOString(),
      stage: "Group A",
      knockout: false,
    })
  ).id;
  await record(page, match, first.slice(0, 7));
  await page.goto("/auction/" + sale.id);
  await button(page, "Create auction").click();
  await expect(button(page, "Present player")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, title] of [
    ["/", ""],
    ["/matches", "Matches"],
    ["/teams", "Teams"],
    ["/tournaments", "Tournaments"],
    ["/tournaments/" + event.id, "Riverside Championship"],
    ["/people/" + event.id, "Players and teams"],
    ["/stats/" + event.id, "Riverside Championship"],
    ["/card/" + match, "Comets v Ravens"],
    ["/quick/" + match, "Comets v Ravens"],
    ["/quick", "Quick match"],
    ["/auction/" + sale.id, "Auction Championship"],
    ["/updates", "Updates"],
    ["/account", "Account"],
    ["/admin", "Operations"],
    ["/nowhere", "This page does not exist"],
  ]) {
    await page.goto(path);
    await expect(page).toHaveTitle(title ? title + " · Cric360" : "Cric360");
    await expect(page.locator("main h1")).toBeVisible();
    // Nothing is loading any more.
    await expect(page.locator("main .skeleton")).toHaveCount(0);
    await page.addStyleTag({ content: "html{font-size:200%!important}" });
    const split = () =>
      page.evaluate(() => {
        const found: string[] = [];
        const range = document.createRange();
        const texts = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        for (let n = texts.nextNode(); n; n = texts.nextNode()) {
          const at = n.parentElement!;
          if (!at.checkVisibility() || at.closest("script,style,.sr,svg"))
            continue;
          for (const word of n.textContent!.matchAll(/[^\s\-–/@.]+/g)) {
            range.setStart(n, word.index);
            range.setEnd(n, word.index + word[0].length);
            const lines = new Set(
              [...range.getClientRects()]
                .filter((r) => r.width)
                .map((r) => Math.round(r.top)),
            );
            if (lines.size > 1) found.push(word[0]);
          }
        }
        return found;
      });
    await expect.poll(split, { message: path }).toEqual([]);
    await noOverflow(page);
  }
  // One heading says what the page is about, not two.
  await page.goto("/matches");
  await expect(page.getByRole("heading", { name: "Matches" })).toHaveCount(1);
  await accessible(page);
});

test("a title follows a new name, and a refused change keeps the keyboard in place", async ({
  page,
}) => {
  await page.goto("/");
  await send(page, "/auth/demo", { identity: "admin" });
  const { id } = await send(page, "/tournaments", {
    name: "Old Cup",
    format: "league",
    overs: 1,
  });
  const entry = await send(page, `/tournaments/${id}/entries`, {
    kind: "team",
    name: "Comets",
    players: ["Ari", "Bex"],
  });
  await page.goto("/tournaments/" + id);
  await expect(page).toHaveTitle("Old Cup · Cric360");
  await page
    .getByRole("button", { name: /^Rename team/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Meteors");
  // Somebody else renames it meanwhile.
  await send(page, `/tournaments/${id}/entries/${entry.id}/name`, {
    name: "Falcons",
  });
  await dialog.getByRole("button", { name: /^Save/ }).press("Enter");
  await expect(dialog).toContainText("Falcons");
  await expect(button(page, "Replace with mine")).toBeFocused();
  await send(page, "/tournaments/" + id, { name: "New Cup" });
  await page.keyboard.press("Enter");
  await expect(page).toHaveTitle("New Cup · Cric360");
  // Another page does not keep the old title.
  await page.getByRole("link", { name: "Matches" }).first().click();
  await expect(page).toHaveTitle("Matches · Cric360");
});
