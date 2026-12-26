import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { Room } from "../../packages/contracts/src/auction";
import { accessible, button, send, setup, signIn, skipToss } from "./helpers";
import { roster } from "./roster";

// One tournament from public registration to a shared champion image. Each
// person acts in a separate browser session, through the page where they can.
test("a tournament runs from registration to champions with every figure agreeing", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(150000);
  page.context().setDefaultTimeout(10000);
  const person = async (role?: string, width = 390) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height: 844 },
    });
    context.setDefaultTimeout(10000);
    const p = await context.newPage();
    if (role) await signIn(p, role);
    return p;
  };
  const visitor = await person(),
    player = await person("Player"),
    owner = await person("Organizer");
  const read = async (path: string, p = visitor) =>
    (await p.request.get("/v1" + path)).json();
  const pages = [visitor, player, owner];
  try {
    // A verified organizer opens a tournament.
    await signIn(page, "Other");
    await page.goto("/tournaments");
    await page.getByText("New tournament", { exact: true }).click();
    const title = "Journey Cup " + randomUUID().slice(0, 6);
    await page.getByLabel("Tournament name", { exact: true }).fill(title);
    await page.getByLabel("Format").selectOption("groups");
    await page.getByLabel("Overs", { exact: true }).fill("1");
    await button(page, "Create tournament").click();
    await expect(
      page.getByRole("heading", { name: "Organizer desk" }),
    ).toBeVisible();
    const id = page.url().split("/").pop()!;
    const event = "/tournaments/" + id;

    // Guests register without an account. One player links an account.
    const enter = async (p: Page, name: string, players?: string[]) => {
      await p.goto("/register/" + id);
      if (players) await button(p, "Team entry").click();
      await p
        .getByLabel(players ? "Team name" : "Display name", { exact: true })
        .fill(name);
      if (players) await roster(p).enter(players);
      // An account already has an email.
      const email = p.getByLabel("Email", { exact: true });
      if (p === player) await expect(email).toHaveCount(0);
      else await email.fill(randomUUID() + "@example.invalid");
      const link = p.getByRole("checkbox", { name: /Count these matches/ });
      if (p === player) await link.check();
      else await expect(link).toHaveCount(0);
      await button(p, players ? "Register team" : "Register player").click();
      await expect(
        p.getByRole("heading", { name: "Entry submitted" }),
      ).toBeVisible();
    };
    await send(
      player,
      "/profile",
      {
        name: "Arun Rao",
        nickname: "",
        location: "",
        batting: "",
        bowling: "",
        playingRole: "",
        jersey: "",
        dob: "",
        visible: true,
        photoPublic: false,
      },
      "put",
    );
    for (const name of ["Falcons", "Herons"])
      await enter(visitor, name, [name + " One", name + " Two"]);
    for (const name of ["Bala", "Chand", "Dev"]) await enter(visitor, name);
    await enter(player, "Arun");
    await player.goto(event);
    await player.getByRole("button", { name: "Follow " + title }).click();
    await expect(
      player.getByRole("button", { name: "Following " + title }),
    ).toBeVisible();
    await page.reload();
    for (const name of ["Falcons", "Herons", "Bala", "Chand", "Dev", "Arun"]) {
      const entry = page
        .getByRole("article")
        .filter({ has: page.getByText(name, { exact: true }) });
      await entry.getByRole("button", { name: "Approve" }).click();
      await expect(entry).toContainText("Approved");
    }

    // Hybrid auction. Falcons bid on the floor and Herons bid from a phone.
    await page.getByRole("link", { name: "Set up auction" }).click();
    await page
      .getByRole("combobox", { name: "Bidding mode" })
      .selectOption("hybrid");
    await button(page, "Create auction").click();
    await page.getByText("Manage access", { exact: true }).click();
    for (const [p, label] of [
      [owner, "Herons"],
      [page, "Auctioneer"],
    ] as const) {
      await button(page, "Invite " + label).click();
      const code = await page
        .getByRole("dialog")
        .getByLabel("Invitation code", { exact: true })
        .inputValue();
      await page.keyboard.press("Escape");
      if (p === owner) await p.goto("/auction/" + id);
      await p.getByText("Enter invitation code").click();
      await p.getByLabel("Invitation code", { exact: true }).fill(code);
      await button(p, "Claim role").click();
      await expect(button(p, "Claim role")).toHaveCount(0);
      // The desk must see the claim before it changes access again.
      await expect(page.getByText(/^Expires /)).toHaveCount(0);
    }
    const floor = page
      .getByRole("group", { name: "Floor bids" })
      .getByRole("button", { name: /^Falcons/ });
    // The room ignores a fast second tap on one spot, so the desk uses keys.
    const desk = async (name: string) => {
      await expect(button(page, name)).toBeEnabled();
      await button(page, name).press("Enter");
    };
    for (let lot = 0; lot < 4; lot++) {
      await desk("Present player");
      if (lot % 2) {
        // A bid from an earlier lot is refused, so wait for this one.
        await expect(owner.getByText("Lot " + (lot + 1) + " ·")).toBeVisible();
        await owner.getByRole("button", { name: /^Bid / }).click();
        await button(owner, "Confirm bid").click();
        await expect(owner.getByText(/Your team is leading/)).toBeVisible();
        await expect(page.locator(".castLeader")).toContainText("Herons");
      } else {
        await floor.press("Enter");
        await expect(floor).toContainText("Leading");
      }
      await desk("Close lot");
      await desk("Confirm sale");
    }
    await desk("End auction");
    await desk("Confirm finish");
    await expect(
      page.getByText("Auction complete", { exact: true }),
    ).toBeVisible();
    const room: Room = await read("/auctions/" + id);
    const squad = (name: string) => {
      const team = room.teams.find((t) => t.name === name)!;
      const members = room.players.filter((p) => p.teamId === team.id);
      const spent = members.reduce((n, p) => n + p.price!, 0);
      expect(members).toHaveLength(2);
      expect(team.remaining + spent).toBe(room.settings!.budget);
      return { id: team.id, names: members.map((p) => p.name) };
    };
    const falcons = squad("Falcons"),
      herons = squad("Herons");

    // The auction squads, not the registered names, become the lineups.
    const schedule = async (stage: string, time: string, knockout: boolean) => {
      await page.goto(event);
      await page.getByText("Schedule fixture", { exact: true }).click();
      await page
        .getByRole("combobox", { name: "First team" })
        .selectOption(falcons.id);
      await page
        .getByRole("combobox", { name: "Second team" })
        .selectOption(herons.id);
      await page.getByLabel("Start time").fill(time);
      await page.getByLabel("Stage", { exact: true }).fill(stage);
      if (knockout) await page.getByLabel(/^Knockout/).check();
      await button(page, "Review lineups").click();
      await button(page, "Confirm fixture").click();
      await expect(
        page.getByText("Fixture scheduled", { exact: true }),
      ).toBeVisible();
    };
    await schedule("Group A", "2035-03-01T09:00", false);
    await page.getByRole("link", { name: "Score match" }).click();
    await expect(page.locator(".qc-board")).toBeVisible();
    const group = page.url().split("/").pop()!;

    // The scorer loses the network for the whole match, then reconnects.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.context().setOffline(true);
    await skipToss(page);
    for (const runs of ["4", "0", "0", "0", "0", "0", "6"])
      await button(page, runs).click();
    await expect(page.getByText(/7 pending/)).toBeVisible();
    expect((await read("/quick/" + group)).changes).toEqual([]);
    await page.context().setOffline(false);
    await expect(page.getByText("Synced", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    const table = visitor.getByRole("table", { name: "Group A standings" });
    const points = async (team: string) =>
      table
        .getByRole("row")
        .filter({ hasText: team })
        .getByRole("cell")
        .last()
        .innerText();
    await visitor.goto(event);
    expect([await points("Falcons"), await points("Herons")]).toEqual([
      "0",
      "2",
    ]);

    // The first ball was a six. Herons then fall short, so the table turns.
    await button(page, "Edit delivery 1").click();
    await page
      .getByRole("combobox", { name: "Runs", exact: true })
      .selectOption("6");
    await button(page, "Save correction").click();
    for (let ball = 0; ball < 5; ball++) {
      if (ball === 4) {
        await button(page, "Wicket").click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /Save|Record/ })
          .click();
      } else await button(page, "0").click();
    }
    await expect(page.locator(".qc-board")).toContainText("Match tied");
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();
    await visitor.reload();
    expect([await points("Falcons"), await points("Herons")]).toEqual([
      "1",
      "1",
    ]);

    // Falcons win the final.
    await schedule("Final", "2035-03-02T09:00", true);
    const final = (await read(event)).fixtures.find(
      (f: { stage: string }) => f.stage === "Final",
    ).quickId;
    await page.goto("/quick/" + final);
    await skipToss(page);
    for (const runs of ["6", ...Array(11).fill("0")])
      await button(page, runs).click();
    await expect(page.locator(".qc-board")).toContainText("Falcons won");
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();

    // Scorecards, leaders, awards and the player's career all agree.
    const stats = await read(event + "/stats");
    const cards = await Promise.all(
      [group, final].map((m) => read("/quick/" + m)),
    );
    expect(cards.map((c) => c.setup.teams[0].players)).toEqual([
      falcons.names,
      falcons.names,
    ]);
    const total = (key: "runs" | "wickets") =>
      stats.players.reduce(
        (n: number, p: { line: Record<string, number> }) => n + p.line[key],
        0,
      );
    expect([total("runs"), total("wickets")]).toEqual([18, 1]);
    const { user } = await read("/session", player);
    const career = await read("/players/" + user.id + "/career");
    const mine = stats.players.find((p: { name: string }) => p.name === "Arun");
    expect(career.line).toEqual(mine.line);
    expect(career.matches).toHaveLength(2);
    await visitor.goto("/stats/" + id);
    await expect(visitor.locator(".aw-lead")).toBeVisible();
    await visitor.goto("/player/" + user.id);
    await expect(
      visitor.getByRole("heading", { name: "Arun Rao" }),
    ).toBeVisible();

    // The follower hears each subject once. Corrections did not add more.
    await player.goto("/updates");
    const updates = player.locator("main .en-updates li");
    await expect(
      updates.filter({ hasText: "auction has finished" }),
    ).toHaveCount(1);
    await expect(updates.filter({ hasText: "signed Arun" })).toHaveCount(1);
    await expect(updates.filter({ hasText: "is scheduled" })).toHaveCount(2);
    await expect(updates.filter({ hasText: "Match tied" })).toHaveCount(1);
    await expect(updates.filter({ hasText: "Falcons won" })).toHaveCount(1);
    await expect(updates).toHaveCount(8);

    // Anyone can open the event from Home and share the champions.
    await visitor.goto("/");
    await button(visitor, "Results").click();
    await expect(visitor.locator(`a[href="/card/${final}"]`)).toContainText(
      "Falcons won",
    );
    await visitor.goto(event);
    await expect(visitor.locator(".en-champion")).toContainText("Falcons");
    await visitor.getByRole("button", { name: /champions$/ }).click();
    await expect(visitor.getByRole("dialog").getByRole("img")).toHaveAttribute(
      "alt",
      /Champions: Falcons/,
    );
    const [file] = await Promise.all([
      visitor.waitForEvent("download"),
      visitor.getByRole("link", { name: "Download image" }).click(),
    ]);
    expect(file.suggestedFilename()).toContain("champions");
    await accessible(visitor);

    // Public answers never carry what people registered with.
    for (const path of [
      event,
      event + "/stats",
      "/quick/" + final,
      "/quick/" + final + "/players",
      "/quick/" + final + "/award",
      "/auctions/" + id,
      "/players/" + user.id,
      "/players/" + user.id + "/career",
      "/feed",
      "/search?q=Arun",
    ])
      expect(JSON.stringify(await read(path)), path).not.toMatch(
        /example\.invalid|player_?code|request_?key|creator/i,
      );
  } finally {
    await Promise.all(pages.map((p) => p.context().close()));
  }
});

test("screens offer nothing that is outside the first version", async ({
  page,
}) => {
  await signIn(page, "Player");
  for (const path of [
    "/",
    "/matches",
    "/tournaments",
    "/teams",
    "/auction",
    "/quick",
    "/settings",
    "/updates",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(
      /right to match|commentary|claim (this|your) profile|subscri(be|ption)|pay(ment| now)|leather/i,
    );
  }
  for (const path of ["/commentary", "/payments", "/subscriptions", "/claims"])
    expect((await page.request.get("/v1" + path)).status()).toBe(404);
});

test("saved deliveries sync after a silent network recovery", async ({
  page,
}) => {
  await signIn(page, "Player");
  const { id } = await send(page, "/quick", setup(1));
  await page.goto("/quick/" + id);
  await skipToss(page);
  await expect(button(page, "4")).toBeVisible();
  // Connected to Wi-Fi, but nothing answers. The browser reports no change.
  await page.route("**/v1/**", (route) => route.abort());
  await button(page, "4").click();
  await expect(page.getByText(/1 pending/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Could not load your session/)).toBeVisible();
  await page.unroute("**/v1/**");
  await expect(page.getByText("Synced", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  const { changes } = await (await page.request.get("/v1/quick/" + id)).json();
  expect(changes).toHaveLength(1);
});
