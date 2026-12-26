import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  accessible,
  button,
  first,
  noOverflow,
  record,
  send,
  setup,
  signIn,
} from "./helpers";

const session = async (page: Page) =>
  (await page.request.get("/v1/session")).json();
const profile = (name: string, visible = false) => ({
  name,
  nickname: "",
  location: "",
  batting: "",
  bowling: "",
  playingRole: "",
  jersey: "",
  dob: "",
  visible,
  photoPublic: false,
});
async function other(browser: Browser, baseURL?: string, role = "Other") {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, role);
  return page;
}
// Copying needs a permission that some browsers never grant to a test.
const clipboard = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    }),
  );
async function auction(
  owner: Page,
  players: string[],
  rules?: object,
  teams = ["Sky", "Hill"],
  format = "league",
) {
  const name = "Room " + randomUUID().slice(0, 6);
  const { id } = await send(owner, "/tournaments", {
    name,
    format,
    overs: 1,
  });
  const ids: Record<string, string> = {};
  for (const entry of [...teams, ...players]) {
    const team = teams.includes(entry);
    ids[entry] = (
      await send(owner, `/tournaments/${id}/entries`, {
        kind: team ? "team" : "player",
        name: entry,
        players: team ? ["Sam", "Jay"] : [],
        email: randomUUID() + "@example.invalid",
      })
    ).id;
    await send(owner, `/tournaments/${id}/entries/${ids[entry]}/review`, {
      status: "approved",
    });
  }
  const act = (data: object) => send(owner, "/auctions/" + id, data);
  if (rules)
    await act({
      action: "setup",
      mode: "hybrid",
      budget: 10000,
      base: 500,
      bands: [{ from: 0, step: 100 }],
      categories: [],
      retention: false,
      ...rules,
    });
  return { id, name, ids, act };
}

// Stands in for Google's script and records what the page asks of it.
async function google(page: Page, ready = () => true) {
  const now = await session(page);
  const state = { loads: 0 };
  await page.route("**/v1/session", async (route) => {
    try {
      const live = await (await route.fetch()).json();
      await route.fulfill({
        json: { ...live, demo: false, googleClientId: "test-client" },
      });
    } catch {
      // The page moved on while this request was still open.
      await route.abort().catch(() => {});
    }
  });
  await page.route("https://accounts.google.com/**", (route) => {
    state.loads++;
    return ready()
      ? route.fulfill({
          contentType: "text/javascript",
          body: `window.asked = { setups: 0, prompts: 0, cancels: 0 };
          window.google = { accounts: { id: {
            initialize: (o) => { window.pick = o; window.asked.setups++; },
            prompt: () => window.asked.prompts++,
            cancel: () => window.asked.cancels++,
            renderButton: (node, options) => {
              const f = document.createElement("iframe");
              f.srcdoc = "<style>:root{color-scheme:light}</style>";
              f.title = "Sign in with Google";
              f.style.cssText = "border:0;height:44px;width:" + options.width + "px";
              const b = document.createElement("button");
              b.textContent = "Continue with Google";
              b.onclick = () => window.pick.callback({ credential: "signed-token" });
              node.append(b, f);
            } } } }`,
        })
      : route.abort();
  });
  return { now, state };
}
const asked = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { asked?: Record<string, number> }).asked ?? null,
  );

test("Google sign-in sends its answer once and explains a failure", async ({
  page,
}) => {
  let ready = false;
  await google(page, () => ready);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/signin");
  await expect(page.getByText("Google could not load.")).toBeVisible();
  await expect(page.getByText("Local demo accounts")).toHaveCount(0);
  ready = true;
  await button(page, "Retry").click();
  const sent: unknown[] = [];
  await page.route("**/v1/auth/google", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 401,
      json: { error: "Google Sign-In failed" },
    });
  });
  const entry = page.locator(".googleButton");
  await expect(entry.locator("iframe")).toBeVisible();
  // A dark frame around Google's light one would paint a white box.
  await expect(entry).toHaveCSS("color-scheme", "light");
  await accessible(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await expect(entry.locator("iframe")).toBeVisible();
  await noOverflow(page);
  await button(page, "Continue with Google").click();
  await expect(page.getByText("Google Sign-In failed").first()).toBeVisible();
  expect(sent).toEqual([{ credential: "signed-token" }]);
  expect(await asked(page)).toMatchObject({ prompts: 0 });
});

test("a Google script that hangs or breaks still ends with a way to retry", async ({
  page,
}) => {
  await google(page);
  let answer: "hang" | "break" | "work" = "hang";
  await page.route("https://accounts.google.com/**", (route) => {
    if (answer === "hang") return;
    if (answer === "break")
      return route.fulfill({
        contentType: "text/javascript",
        body: "window.google = {}",
      });
    return route.fallback();
  });
  await page.clock.install();
  // The hanging script also holds back the load event in some browsers.
  await page.goto("/signin", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "Sign in to Cric360" }),
  ).toBeVisible();
  const failed = page.getByText("Google could not load.");
  await expect(failed).toHaveCount(0);
  await page.clock.runFor(13000);
  await expect(failed).toBeVisible();
  answer = "break";
  await button(page, "Retry").click();
  await expect(failed).toBeVisible();
  answer = "work";
  await button(page, "Retry").click();
  await expect(button(page, "Continue with Google")).toBeVisible();
});

test("the Google prompt appears while browsing, keeps the page and respects sign-out", async ({
  page,
}) => {
  const { now, state } = await google(page);
  await page.goto("/tournaments");
  await expect.poll(async () => (await asked(page))?.prompts).toBe(1);
  // Moving between public pages does not set Google up again.
  await page.getByRole("link", { name: "Teams", exact: true }).first().click();
  await expect(page).toHaveURL("/teams");
  expect(await asked(page)).toMatchObject({ setups: 1, prompts: 1 });
  expect(
    await page.evaluate(() => (window as unknown as { pick: object }).pick),
  ).toMatchObject({ auto_select: false });
  await page.route("**/v1/auth/google", async (route) => {
    const headers = {
      "X-CSRF-Token": route.request().headers()["x-csrf-token"],
    };
    expect(route.request().postDataJSON()).toEqual({
      credential: "signed-token",
    });
    const reply = await page.request.post("/v1/auth/demo", {
      headers,
      data: { identity: "player" },
    });
    await route.fulfill({ status: reply.status(), json: await reply.json() });
  });
  await page.evaluate(() =>
    (
      window as unknown as {
        pick: { callback: (r: { credential: string }) => void };
      }
    ).pick.callback({ credential: "signed-token" }),
  );
  await expect(
    page.getByRole("button", { name: /Open account for/ }),
  ).toBeVisible();
  await expect(page).toHaveURL("/teams");
  await expect.poll(async () => (await asked(page))?.cancels).toBe(1);
  // Signing out means it, also after a reload in this tab.
  await button(page, "Sign out").click();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }).first(),
  ).toBeVisible();
  const loads = state.loads;
  await page.reload();
  await page.waitForTimeout(2500);
  expect(state.loads).toBe(loads);
  expect(now.user).toBeNull();
});

test("the Google prompt never interrupts scoring, forms or a projector", async ({
  page,
  browser,
  baseURL,
}) => {
  const owner = await other(browser, baseURL);
  const { id } = await auction(owner, ["Ravi"], {});
  const match = (await send(owner, "/quick", setup(1))).id;
  await owner.context().close();
  await google(page);
  for (const path of [
    "/register/" + id,
    "/projector/" + id,
    "/auction/" + id,
    "/quick/" + match,
    "/card/" + match,
  ]) {
    await page.goto(path);
    await expect(page.locator("#first")).toHaveCount(0);
    await page.waitForTimeout(2200);
    // A page that needs an account may load Google for its own button.
    expect((await asked(page))?.prompts ?? 0, path).toBe(0);
  }
});

test("unknown pages, old links, refused events and the skip link lead somewhere useful", async ({
  page,
}) => {
  await page.goto("/home?from=old");
  await expect(page).toHaveURL(/\/\?from=old$/);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  const missing = page.getByRole("heading", {
    name: "This page does not exist",
  });
  // A guest is told the same as a member, and is not asked to sign in for it.
  for (const path of ["/no-such-page", "/quick/typo", "/profile/typo"]) {
    await page.goto(path);
    await expect(missing, path).toBeVisible();
  }
  await accessible(page);
  await page.locator("main").getByRole("link", { name: "Back home" }).click();
  await expect(page).toHaveURL(/\/$/);
  // Pages that do exist still ask a guest to sign in.
  for (const path of [
    ...["account", "settings", "signin", "updates", "admin", "organizer"],
    ...["guests", "photo", "profile", "privacy", "quick"],
    "guests/" + randomUUID(),
    "quick/" + randomUUID(),
    "auction/" + randomUUID() + "/join",
  ]) {
    await page.goto("/" + path);
    await expect(
      page.getByRole("heading", { name: "Sign in to Cric360" }),
      path,
    ).toBeVisible();
  }
  await signIn(page, "Player");
  await page.goto("/no-such-page");
  await expect(missing).toBeVisible();
  await page.goto("/guests/" + randomUUID());
  await expect(
    page.getByText("Event unavailable or access denied."),
  ).toBeVisible();
  await page.goto("/tournaments/" + randomUUID());
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("Opening tournament…")).toHaveCount(0);
});

test("a server that never answers does not trap a visitor behind the opening screen", async ({
  page,
}) => {
  let stuck = true;
  await page.route("**/v1/session", (route) => {
    if (!stuck) return route.continue();
  });
  await page.goto("/");
  await expect(page.locator("#first")).toHaveRole("status");
  await expect(page.locator("#first")).toContainText("Loading");
  await expect(page.locator("#first")).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByText(/Could not load your session/)).toBeVisible();
  stuck = false;
  // The page keeps asking by itself.
  await expect(page.locator(".hm-total")).toContainText("84/3", {
    timeout: 20000,
  });
});

test("an answer cut off halfway is a lost connection, never a blank page", async ({
  page,
}) => {
  await signIn(page, "Other");
  await send(page, "/profile", profile("Cut Off"), "put");
  const { user } = await session(page);
  const { id } = await auction(page, ["Ravi"], {});
  const match = (await send(page, "/quick", setup(1))).id;
  const crashes: string[] = [];
  let at = "";
  page.on("pageerror", (e) => crashes.push(at + ": " + e.message));
  await page.route(
    (url) => url.pathname.startsWith("/v1/") && url.pathname !== "/v1/session",
    async (route) => {
      if (route.request().url().endsWith("/v1/me")) return route.continue();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"items":[{"id":"',
      });
    },
  );
  for (at of [
    "/",
    "/matches",
    "/search",
    "/tournaments",
    "/tournaments/" + id,
    "/stats/" + id,
    "/auction",
    "/auction/" + id,
    "/projector/" + id,
    "/quick",
    "/quick/" + match,
    "/card/" + match,
    "/updates",
    "/guests",
    "/player/" + user.id,
  ]) {
    await page.goto(at);
    await expect(page.locator("#first"), at).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    // The page itself survives, so there is always something to read or press.
    await expect(page.locator("main"), at).toHaveText(/\S/);
  }
  expect(crashes).toEqual([]);
});

test("an administrator is alerted to an organizer request and can open it", async ({
  page,
  browser,
  baseURL,
}) => {
  const admin = await other(browser, baseURL, "Super Admin");
  await signIn(page, "Player");
  await page.goto("/organizer");
  await page.locator("textarea").fill("Weekend league in our town");
  await button(page, "Request verification").click();
  await expect(page.getByText(/Your request .*pending/)).toBeVisible();
  // An open page picks it up by itself within half a minute.
  await admin.bringToFront();
  await expect(admin.locator(".en-count").first()).toBeVisible({
    timeout: 35000,
  });
  await admin.goto("/updates");
  await admin
    .getByRole("link", { name: /asked for organizer access/ })
    .first()
    .click();
  await expect(admin).toHaveURL("/admin");
  await expect(admin.getByText("Weekend league in our town")).toBeVisible();
  await admin.context().close();
});

test("an organizer is alerted to a registration and can approve it", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const { id, name } = await auction(page, []);
  const visitor = await browser.newPage({ baseURL });
  await visitor.goto("/register/" + id);
  await send(visitor, `/tournaments/${id}/entries`, {
    kind: "team",
    name: "Lions",
    players: ["Asha", "Ravi"],
    email: randomUUID() + "@example.invalid",
  });
  await visitor.close();
  await page.goto("/updates");
  await page
    .getByRole("link", { name: "1 entry is waiting in " + name })
    .click();
  await expect(page).toHaveURL("/tournaments/" + id);
  await expect(page.getByText("Lions").first()).toBeVisible();
  await button(page, "Approve").click();
  await expect(button(page, "Approve")).toHaveCount(0);
  await page.goto("/updates");
  await expect(
    page.locator("main").getByText("Every entry is reviewed in " + name),
  ).toBeVisible();
});

test("a player controls who sees their page and photo", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Player");
  await send(page, "/profile", profile("Privacy Test"), "put");
  const { user } = await session(page);
  const context = await browser.newContext({ baseURL });
  const guest = await context.newPage();
  await guest.goto("/player/" + user.id);
  await expect(guest.getByText(/private or unavailable/)).toBeVisible();
  await expect(
    guest.getByRole("heading", { name: "Player profile" }),
  ).toBeVisible();
  await accessible(guest);
  await guest.locator("main").getByRole("link", { name: "Search" }).click();
  await expect(guest).toHaveURL(/\/search$/);
  await guest.goto("/player/" + user.id);
  await page.goto("/privacy");
  await expect(
    page.getByText("Your player page is currently private."),
  ).toBeVisible();
  await page.getByLabel("Show my public player profile").check();
  await button(page, "Save visibility").click();
  await expect(page.getByText("Privacy settings saved.")).toBeVisible();
  await accessible(page);
  await guest.reload();
  await expect(guest.locator("h1")).toContainText("Privacy Test");
  await expect(guest.getByText(user.email)).toHaveCount(0);
  await page.reload();
  await page.getByLabel("Show my public player profile").uncheck();
  await button(page, "Save visibility").click();
  await expect(
    page.getByText("Your player page is currently private."),
  ).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(/private or unavailable/)).toBeVisible();
  await context.close();
});

test("unusable photos are refused before upload and Escape clears a choice", async ({
  page,
}) => {
  await signIn(page, "Player");
  await send(page, "/profile", profile("Photo Test"), "put");
  await page.goto("/photo");
  const input = page.locator("input[type=file]");
  const upload = button(page, "Upload photo");
  const choose = (name: string, mimeType: string, buffer: Buffer) =>
    input.setInputFiles({ name, mimeType, buffer });
  const wrong = page.getByText("Choose a JPEG, PNG or WebP image up to 20 MB.");
  await choose("notes.txt", "text/plain", Buffer.from("hello"));
  await expect(wrong).toBeVisible();
  await expect(upload).toHaveCount(0);
  await choose("huge.png", "image/png", Buffer.alloc(20 * 1024 * 1024 + 1));
  await expect(wrong).toBeVisible();
  await choose("broken.png", "image/png", Buffer.from("not an image"));
  await expect(page.getByText(/Unable to read this image/)).toBeVisible();
  const picture = (side: number) =>
    page
      .evaluate(async (side) => {
        const canvas = Object.assign(document.createElement("canvas"), {
          width: side,
          height: side,
        });
        canvas.getContext("2d")!.fillRect(0, 0, side, side);
        return canvas.toDataURL("image/png").split(",")[1];
      }, side)
      .then((data) => Buffer.from(data, "base64"));
  await choose("wall.png", "image/png", await picture(7100));
  await expect(page.getByText(/up to 50 megapixels/)).toBeVisible();
  await expect(upload).toHaveCount(0);
  await choose("fine.png", "image/png", await picture(200));
  await expect(upload).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await upload.press("Escape");
  await expect(upload).toHaveCount(0);
  // The server checks the file again and does not trust the name.
  const { csrf } = await session(page);
  const reply = await page.request.post("/v1/profile/photo", {
    headers: { "X-CSRF-Token": csrf },
    multipart: {
      photo: {
        name: "fake.png",
        mimeType: "image/png",
        buffer: Buffer.from("<script>alert(1)</script>"),
      },
    },
  });
  expect(reply.status()).toBe(400);
});

test("a new player starts public with their photo allowed, and can turn both off", async ({
  page,
  browser,
  baseURL,
}) => {
  // This account has no profile in a fresh database.
  await signIn(page, "Super Admin");
  await page.goto("/profile");
  const visible = page.getByLabel("Show my public player profile");
  const photo = page.getByLabel(
    "Show my photo on my profile, and in tournaments I join",
  );
  await expect(visible).toBeChecked();
  await expect(photo).toBeChecked();
  await page.getByLabel("Full name").fill("New Player");
  await button(page, "Create profile").click();
  await expect(page.getByText("Player profile saved.")).toBeVisible();
  await page.goto("/photo");
  await page.locator("input[type=file]").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  await expect(page.getByText(/Shown on your public profile/)).toBeVisible();
  await button(page, "Upload photo").click();
  await expect(page.getByText("Public photo")).toBeVisible();
  const { user } = await session(page);
  const guest = await browser.newPage({ baseURL });
  await guest.goto("/player/" + user!.id);
  await expect(guest.locator('img[src^="/v1/photos/"]')).toHaveJSProperty(
    "complete",
    true,
  );
  expect(
    await guest
      .locator('img[src^="/v1/photos/"]')
      .evaluate((image: HTMLImageElement) => image.naturalWidth),
  ).toBeGreaterThan(0);

  await page.goto("/privacy");
  await photo.uncheck();
  await button(page, "Save visibility").click();
  await expect(page.getByText("Privacy settings saved.")).toBeVisible();
  await guest.reload();
  await expect(guest.locator("h1")).toContainText("New Player");
  await expect(guest.locator('img[src^="/v1/photos/"]')).toHaveCount(0);
  // Hiding the page keeps the photo choice for later.
  await visible.uncheck();
  await expect(photo).toBeDisabled();
  await button(page, "Save visibility").click();
  await expect(
    page.getByText("Your player page is currently private."),
  ).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(/private or unavailable/)).toBeVisible();
  await page.reload();
  await visible.check();
  await expect(photo).not.toBeChecked();
  await guest.close();
});

test("a photo is moved, zoomed, turned and flipped, and saved exactly as shown", async ({
  page,
}) => {
  await signIn(page, "Player");
  await send(page, "/profile", profile("Crop Test"), "put");
  await page.goto("/photo");
  // Four upright stripes, twice as wide as the square: red, green, blue, white.
  const stripes = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), {
      width: 1600,
      height: 800,
    });
    const draw = canvas.getContext("2d")!;
    ["#f00", "#0f0", "#00f", "#fff"].forEach((colour, i) => {
      draw.fillStyle = colour;
      draw.fillRect(i * 400, 0, 400, 800);
    });
    // One dark corner, at the top left of the centred square.
    draw.fillStyle = "#000";
    draw.fillRect(400, 0, 160, 160);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const choose = () =>
    page.locator("input[type=file]").setInputFiles({
      name: "stripes.png",
      mimeType: "image/png",
      buffer: Buffer.from(stripes, "base64"),
    });
  const frame = page.getByRole("application", { name: /Photo position/ });
  const zoom = page.getByRole("slider", { name: "Zoom" });
  const kept = async (): Promise<string> =>
    (await (await page.request.get("/v1/me")).json()).profile.photoUrl;
  // Colours at the left, right, top and bottom of what the server kept.
  const saved = async () => {
    const before = await kept();
    await button(page, "Upload photo").click();
    await expect(button(page, "Remove")).toBeVisible();
    const url = await kept();
    expect(url).not.toBe(before);
    return page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const { naturalWidth: w, naturalHeight: h } = image;
      const canvas = Object.assign(document.createElement("canvas"), {
        width: w,
        height: h,
      });
      const draw = canvas.getContext("2d")!;
      draw.drawImage(image, 0, 0);
      const at = (x: number, y: number) => {
        const [r, g, b] = draw.getImageData(x * w, y * h, 1, 1).data;
        if (Math.min(r, g, b) > 180) return "white";
        return r > 180 ? "red" : g > 180 ? "green" : b > 180 ? "blue" : "none";
      };
      const corner = (["left", "right"] as const).find(
        (side) => at(side === "left" ? 0.08 : 0.92, 0.08) === "none",
      );
      return [
        w,
        h,
        at(0.1, 0.5),
        at(0.9, 0.5),
        at(0.5, 0.1),
        at(0.5, 0.9),
        corner,
      ];
    }, url);
  };

  await choose();
  await accessible(page);
  expect((await saved()).slice(0, 4)).toEqual([768, 768, "green", "blue"]);

  // Dragging far past the edge stops at the edge.
  await choose();
  // Choosing a photo brings it into view, even from further down the page.
  await expect(frame).toBeInViewport({ ratio: 1 });
  const box = (await frame.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.95, y, { steps: 5 });
  await page.mouse.up();
  expect((await saved()).slice(2, 4)).toEqual(["red", "green"]);

  await choose();
  await button(page, "Flip").click();
  expect((await saved()).slice(2, 4)).toEqual(["blue", "green"]);

  await choose();
  await button(page, "Rotate").click();
  expect((await saved()).slice(4)).toEqual(["green", "blue", "right"]);

  // Flipping a turned photo still mirrors left and right, not up and down.
  await choose();
  await button(page, "Rotate").click();
  await button(page, "Flip").click();
  expect((await saved()).slice(4)).toEqual(["green", "blue", "left"]);

  // Keyboard only: zoom in fully, then walk to the far right of the photo.
  await choose();
  await zoom.press("End");
  await expect(zoom).toHaveValue("4");
  await frame.focus();
  for (let i = 0; i < 180; i++) await page.keyboard.press("ArrowLeft");
  expect((await saved()).slice(0, 4)).toEqual([200, 200, "white", "white"]);

  await choose();
  await zoom.press("End");
  await button(page, "Rotate").click();
  await button(page, "Reset").click();
  await expect(zoom).toHaveValue("1");
  expect((await saved()).slice(2, 4)).toEqual(["green", "blue"]);
});

test("an organizer adds logos that appear on the tournament, lists and auction", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Super Admin");
  const { id, name } = await auction(page, ["Asha"], {});
  await page.goto("/tournaments/" + id);
  await page.getByText("Logos", { exact: true }).click();
  // Three times as wide as it is tall, with nothing behind it.
  const wide = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), {
      width: 900,
      height: 300,
    });
    const draw = canvas.getContext("2d")!;
    draw.fillStyle = "#c00";
    draw.fillRect(0, 0, 900, 300);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const add = async (owner: RegExp) => {
    await page.getByRole("button", { name: owner }).click();
    await page.locator("input[type=file]").setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: Buffer.from(wide, "base64"),
    });
    // The whole logo fits first. Zooming in is a choice.
    await expect(page.getByAltText("Preview of selected logo")).toHaveAttribute(
      "style",
      /width: 100%; height: 33\.3/,
    );
    await accessible(page);
    await button(page, "Upload logo").click();
    await expect(button(page, "Remove")).toBeVisible();
    await page.getByRole("button", { name: owner }).click();
  };
  await add(new RegExp(name + ".*Tournament"));
  await add(/Sky.*Team/);
  await expect(page.locator(".cup-identity img")).toBeVisible();

  const visitor = await browser.newPage({ baseURL });
  await visitor.setViewportSize({ width: 390, height: 844 });
  await visitor.goto("/tournaments");
  await visitor.getByRole("searchbox").fill(name);
  const card = visitor.locator(`[data-event="${id}"] .castMark img`);
  await expect(card).toHaveJSProperty("naturalWidth", 768);
  await visitor.goto("/auction/" + id);
  await expect(visitor.locator(".castMark img").first()).toBeVisible();
  // A team without a logo, or with one that cannot load, keeps its initials.
  await expect(
    visitor.locator(".castMark", { hasText: /^H$/ }).first(),
  ).toBeVisible();
  await visitor.route("**/v1/logos/**", (route) => route.abort());
  await visitor.reload();
  await expect(
    visitor.locator(".castMark", { hasText: /^S$/ }).first(),
  ).toBeVisible();
  await visitor.close();

  await page.getByRole("button", { name: /Sky.*Team/ }).click();
  await button(page, "Remove").click();
  await button(page, "Remove logo").click();
  await expect(page.getByText("Choose logo")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await noOverflow(page);
});

test("two fingers zoom a photo without moving the page", async ({
  browser,
  browserName,
  baseURL,
}) => {
  test.skip(browserName !== "chromium", "Real touch input needs Chrome");
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await signIn(page, "Player");
  await send(page, "/profile", profile("Touch Test"), "put");
  await page.goto("/photo");
  await page.locator("input[type=file]").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  const frame = page.getByRole("application", { name: /Photo position/ });
  await expect(frame).toBeInViewport({ ratio: 1 });
  const box = (await frame.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const scrolled = await page.evaluate(() => scrollY);
  const touch = await context.newCDPSession(page);
  const fingers = (type: "touchStart" | "touchMove" | "touchEnd", gap = 0) =>
    touch.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: gap
        ? [
            { x: x - gap, y, id: 1 },
            { x: x + gap, y, id: 2 },
          ]
        : [],
    });
  await fingers("touchStart", 30);
  for (const gap of [40, 50, 60]) await fingers("touchMove", gap);
  await fingers("touchEnd");
  const zoom = page.getByRole("slider", { name: "Zoom" });
  expect(Number(await zoom.inputValue())).toBeCloseTo(2, 1);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  await context.close();
});

test("a chosen photo is guarded when leaving, and locked while it saves", async ({
  page,
}) => {
  await signIn(page, "Player");
  await send(page, "/profile", profile("Leave Test"), "put");
  await page.goto("/photo");
  await page.locator("input[type=file]").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: await page.locator("h1").screenshot(),
  });
  const frame = page.getByRole("application", { name: /Photo position/ });
  await expect(frame).toBeVisible();
  await page.getByRole("link", { name: "Profile privacy" }).click();
  await expect(
    page.getByRole("dialog", { name: "Discard profile changes?" }),
  ).toBeVisible();
  await button(page, "Keep editing").click();
  await expect(frame).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/profile/photo", async (route) => {
    await held;
    await route.continue();
  });
  const zoom = page.getByRole("slider", { name: "Zoom" });
  await button(page, "Upload photo").click();
  await expect(button(page, "Saving photo…")).toBeVisible();
  await expect(page.locator("input[type=file]")).toBeDisabled();
  await expect(button(page, "Cancel")).toBeDisabled();
  await expect(zoom).toBeDisabled();
  const picture = page.getByAltText("Preview of selected photograph");
  const before = await picture.getAttribute("style");
  await frame.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  expect(await picture.getAttribute("style")).toBe(before);
  release();
  await expect(button(page, "Remove")).toBeVisible();
  await expect(frame).toHaveCount(0);
});

test("closing the tab warns about unsaved work, and an ended session returns to sign in", async ({
  page,
}) => {
  await signIn(page, "Player");
  await send(page, "/profile", profile("Draft Test"), "put");
  await page.goto("/profile");
  const nickname = page.getByLabel("Nickname");
  await nickname.fill("Unsaved");
  const [warning] = await Promise.all([
    page.waitForEvent("dialog"),
    page.close({ runBeforeUnload: true }),
  ]);
  expect(warning.type()).toBe("beforeunload");
  await warning.dismiss();
  await expect(nickname).toHaveValue("Unsaved");
  // The session ends elsewhere while this page still shows the form.
  const cookies = await page.context().cookies();
  await send(page, "/logout", {});
  await page.context().addCookies(cookies);
  await button(page, "Save changes").click();
  await expect(page.locator("h1")).toContainText("Sign in");
  await expect(button(page, "Player")).toBeVisible();
});

test("organizers get clear fixture and link messages", async ({ page }) => {
  await clipboard(page);
  await signIn(page, "Other");
  const { id } = await auction(page, []);
  await page.goto("/tournaments/" + id);
  await button(page, "Copy registration link").click();
  await expect(button(page, "Link copied")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-copied",
    new RegExp("/register/" + id + "$"),
  );
  await expect(button(page, "Copy registration link")).toBeVisible();
  await page.getByText("Schedule fixture", { exact: true }).click();
  await page.getByLabel("First team").selectOption({ label: "Sky" });
  await page.getByLabel("Second team").selectOption({ label: "Sky" });
  await page.getByLabel("Start time").fill("2035-01-02T09:00");
  await button(page, "Add fixture").click();
  await expect(page.getByText("Choose two different teams.")).toBeVisible();
  await page.getByLabel("Second team").selectOption({ label: "Hill" });
  await expect(page.getByText("Choose two different teams.")).toHaveCount(0);
  // Two quick presses schedule one match.
  await button(page, "Add fixture").dblclick();
  await expect(page.getByText("Fixture scheduled")).toBeVisible();
  const { fixtures } = await (
    await page.request.get("/v1/tournaments/" + id)
  ).json();
  expect(fixtures).toHaveLength(1);
  // A failed refresh keeps the details. A removed event does not.
  await page.route("**/v1/tournaments/" + id, (r) => r.abort());
  await button(page, "Refresh").click();
  await expect(page.getByText(/Showing last known details/)).toBeVisible();
  await expect(page.getByText("Organizer desk")).toBeVisible();
  await page.unroute("**/v1/tournaments/" + id);
  await page.route("**/v1/tournaments/" + id, (r) =>
    r.fulfill({ status: 404, json: { error: "Tournament not found" } }),
  );
  await button(page, "Refresh").click();
  await expect(page.getByText("Tournament not found")).toBeVisible();
  await expect(page.getByText("Organizer desk")).toHaveCount(0);
});

test("an organizer gives one match its own overs until it starts", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const { id } = await auction(page, [], undefined, undefined, "custom");
  await page.goto("/tournaments/" + id);
  const usual = (await (await page.request.get("/v1/tournaments/" + id)).json())
    .overs as number;
  await page.getByText("Schedule fixture", { exact: true }).click();
  const overs = page.getByLabel("Overs per side");
  const warning = page.getByText(/make net run rate less fair/);
  await expect(overs).toHaveValue(String(usual));
  await page.getByLabel("First team").selectOption({ label: "Sky" });
  await page.getByLabel("Second team").selectOption({ label: "Hill" });
  await page.getByLabel("Start time").fill("2035-01-02T09:00");
  await page.getByLabel("Stage").fill("Final");
  await overs.fill(String(usual + 5));
  await expect(warning).toBeVisible();
  await page.getByRole("checkbox", { name: /Knockout/ }).check();
  await expect(warning).toHaveCount(0);
  await button(page, "Add fixture").click();
  await expect(page.getByText("Fixture scheduled")).toBeVisible();
  await expect(overs).toHaveValue(String(usual));

  // Visitors see the different length, but cannot change it.
  const card = page.locator(".cup-fixture");
  await expect(card).toContainText(usual + 5 + " overs");
  const context = await browser.newContext({ baseURL });
  const guest = await context.newPage();
  await guest.goto("/tournaments/" + id);
  const seen = guest.locator(".cup-fixture");
  await expect(seen).toContainText(usual + 5 + " overs");
  await expect(button(guest, "Edit match")).toHaveCount(0);

  await button(card, "Edit match").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Overs per side").fill(String(usual + 7));
  await button(dialog, "Save match").click();
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText(usual + 7 + " overs");
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await button(card, "Edit match").click();
    await noOverflow(page);
    await accessible(page);
    await button(dialog, "Cancel").click();
  }

  // Somebody scores the first ball while the box is open.
  await button(card, "Edit match").click();
  const { fixtures } = await (
    await page.request.get("/v1/tournaments/" + id)
  ).json();
  await send(page, `/quick/${fixtures[0].quickId}/changes`, {
    revision: 0,
    change: {
      id: crypto.randomUUID(),
      index: 0,
      ball: { bowler: 0, runs: 1, wicket: "none", extra: "none" },
    },
  });
  await dialog.getByLabel("Overs per side").fill(String(usual));
  await button(dialog, "Save match").click();
  await expect(dialog.getByText(/its overs cannot change/)).toBeVisible();
  await expect(button(dialog, "Save match")).toBeDisabled();
  await button(dialog, "Cancel").click();
  // The time and stage can still be put right.
  await button(card, "Edit match").click();
  await expect(dialog.getByLabel("Overs per side")).toHaveCount(0);
  await expect(dialog.getByLabel("First team")).toHaveCount(0);
  await dialog.getByLabel("Stage").fill("Grand final");
  await button(dialog, "Save match").click();
  await expect(card).toContainText("Grand final");
  await guest.goto("/card/" + fixtures[0].quickId);
  await expect(guest.getByText(usual + 7 + " overs").first()).toBeVisible();
  await context.close();
});

test("auction setup explains bad prices, then a retained player gets a share image", async ({
  page,
}) => {
  await clipboard(page);
  await signIn(page, "Other");
  const long = "Venkatanarasimharajuvaripeta Raghunathan";
  const { id } = await auction(page, [long, "Ravi"]);
  await page.goto("/auction/" + id);
  await page.getByLabel("Opening price · pts").fill("20000");
  await button(page, "Create auction").click();
  await expect(
    page.getByText("Opening price must fit within the team purse."),
  ).toBeVisible();
  await page.getByLabel("Opening price · pts").fill("500");
  await button(page, "Add threshold").click();
  await button(page, "Add threshold").click();
  await page.locator("[name=from1]").fill("2000");
  await page.locator("[name=step1]").fill("200");
  await page.locator("[name=from2]").fill("1500");
  await page.locator("[name=step2]").fill("300");
  await button(page, "Create auction").click();
  await expect(
    page.getByText("Increase each threshold above the previous one."),
  ).toBeVisible();
  await expect(page.locator("[name=from2]")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.locator("[name=from2]").fill("4000");
  await page.locator("input[name=retain]").check();
  await button(page, "Create auction").click();
  await page.getByText("Retain player", { exact: true }).click();
  await page.getByLabel("Retaining team").selectOption({ label: "Sky" });
  await page.getByLabel("Retained player").selectOption({ label: long });
  await page.getByLabel("Retention cost · pts").fill("1200");
  await expect(page.getByText(/8,800 pts after retention/)).toBeVisible();
  await button(page, "Review retention").click();
  await page.getByRole("dialog").getByText("Cancel").click();
  // The room ignores a second tap at the same spot. The keyboard is exempt.
  await button(page, "Review retention").press("Enter");
  await button(page, "Confirm retention").dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".lotLedger summary", { hasText: "Sky" }).click();
  await page.locator(".lotLine").getByRole("button").click();
  const dialog = page.getByRole("dialog", { name: "Share image" });
  await expect(dialog.getByRole("img")).toHaveAttribute(
    "alt",
    new RegExp(`${long} to Sky for 1,200 points`),
  );
  await accessible(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("link", { name: "Download image" }).click(),
  ]);
  const path = "test-results/share-sale.png";
  await download.saveAs(path);
  expect((await readFile(path)).readUInt32BE(16)).toBe(1080);
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByText("Manage access", { exact: true }).click();
  await button(page, "Invite Sky").click();
  const code = await page
    .getByRole("dialog")
    .getByLabel("Invitation code")
    .inputValue();
  await button(page, "Copy code").click();
  await expect(button(page, "Copied")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-copied", code);
});

test("a floor-only room tells owners who bids, and a lost room hides old prices", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const room = await auction(page, ["Ravi", "Kiran"], {
    mode: "physical",
    bands: [
      { from: 0, step: 100 },
      { from: 2000, step: 200 },
    ],
  });
  const owner = await other(browser, baseURL, "Player");
  for (const [who, teamId] of [
    [page, null],
    [owner, room.ids.Sky],
  ] as const) {
    const { version } = await (
      await page.request.get("/v1/auctions/" + room.id)
    ).json();
    const { code } = await room.act({
      action: "invite",
      teamId,
      expectedVersion: version,
    });
    await send(who, "/auctions/" + room.id, { action: "claim", code });
  }
  await owner.goto("/auction/" + room.id);
  await page.goto("/auction/" + room.id);
  await page
    .getByRole("combobox", { name: "Set", exact: true })
    .selectOption({ index: 1 });
  await button(page, "Present player").click();
  await expect(
    owner.getByText("Only the auctioneer can enter floor bids in this room."),
  ).toBeVisible();
  await expect(owner.getByLabel("Bid amount")).toHaveCount(0);
  const bands = page.locator(".lotBands");
  await bands.locator("summary").click();
  await expect(bands).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(bands).not.toHaveAttribute("open", "");
  await expect(bands.locator("summary")).toBeFocused();
  // A tablet shows the floor view full screen and can leave it again.
  const screen = await browser.newPage({ baseURL });
  await screen.goto("/projector/" + room.id);
  const full = screen.getByRole("button", { name: /full/i });
  await full.click();
  await expect
    .poll(() => screen.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await full.click();
  await expect
    .poll(() => screen.evaluate(() => !!document.fullscreenElement))
    .toBe(false);
  await screen.close();
  // When the room is gone, stale money must not stay on screen.
  await owner.route("**/v1/auctions/*", (r) =>
    r.fulfill({ status: 404, json: { error: "Auction unavailable" } }),
  );
  await expect(owner.getByText("Auction unavailable")).toBeVisible({
    timeout: 15000,
  });
  await expect(owner.locator(".lotLedger")).toHaveCount(0);
  await owner.unroute("**/v1/auctions/*");
  await button(owner, "Refresh room").click();
  await expect(owner.locator(".lotLedger")).toBeVisible();
  await owner.context().close();
});

test("match setup keeps every entry through missing names, bad rules and lost connections", async ({
  page,
}) => {
  await signIn(page, "Other");
  await page.route("**/v1/quick-squads", (r) => r.abort());
  await page.goto("/quick");
  await expect(page.getByText(/Saved squads unavailable/)).toBeVisible();
  // Saving is off here, because it could replace a squad nobody can see.
  await expect(button(page, "Save squad A")).toBeDisabled();
  await page.unroute("**/v1/quick-squads");
  await page.route("**/v1/quick-squads", (r) =>
    r.request().method() === "PUT" ? r.abort() : r.continue(),
  );
  await page.reload();
  const fill = async (side: "A" | "B", names: string[]) => {
    for (const [i, name] of names.entries()) {
      const box = page.getByRole("textbox", {
        name: `Team ${side} player ${i + 1}`,
        exact: true,
      });
      if (!(await box.count()))
        await page
          .getByRole("group", { name: `Team ${side} players` })
          .getByRole("button", { name: "Add player" })
          .click();
      await box.fill(name);
    }
  };
  await fill("A", ["Ari", "Bex", "Cole"]);
  await fill("B", ["Finn", "Gio", "Hal"]);
  const start = button(page, "Create match");
  const teamA = page.getByLabel("Team A", { exact: true });
  await teamA.fill("   ");
  await page.getByLabel("Team B", { exact: true }).fill("Ravens");
  await button(page, "Save squad A").click();
  await expect(page.getByText("Enter a team name.").first()).toBeVisible();
  await expect(teamA).toBeFocused();
  await start.click();
  await expect(page.getByText("Enter a team name.").first()).toBeVisible();
  await teamA.fill("Comets");
  await button(page, "Save squad A").click();
  await expect(
    page.getByText("Connection interrupted. Retry saving your squad."),
  ).toBeVisible();
  let lost = true;
  const keys: (string | undefined)[] = [];
  await page.route("**/v1/quick", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (!lost) return route.continue();
    lost = false;
    // The match is saved, but the answer never arrives.
    await route.fetch();
    await route.abort();
  });
  await start.click();
  await expect(
    page.getByText("Connection interrupted. Check your connection and retry."),
  ).toBeVisible();
  await expect(teamA).toHaveValue("Comets");
  await start.click();
  await expect(page).toHaveURL(/\/quick\/[a-f0-9-]{36}$/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test("a wrong scorer code is explained and a correction can change the run type", async ({
  page,
  browser,
  baseURL,
}) => {
  await signIn(page, "Other");
  const { id } = await send(page, "/quick", setup(1));
  const helper = await other(browser, baseURL, "Player");
  await helper.goto("/quick/" + id);
  await button(helper, "Join as scorer").click();
  await helper.getByLabel("Scoring code").fill("WRONGCODE1");
  await button(helper, "Join match").click();
  await expect(helper.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(helper.getByLabel("Scoring code")).toHaveValue("WRONGCODE1");
  await helper.context().close();
  await record(page, id, [{ runs: 4 }]);
  await page.goto("/quick/" + id);
  await page
    .getByRole("button", { name: /Correct|Edit/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  const kind = dialog.getByLabel("Run type");
  await kind.selectOption("completed");
  await kind.selectOption("");
  await kind.selectOption("overthrow");
  await dialog
    .getByRole("combobox", { name: "Runs", exact: true })
    .selectOption("1");
  await dialog.locator(".btn.primary").click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/v1/quick/" + id)).json()).changes
          .length,
    )
    .toBe(2);
  // One completed run and four overthrows.
  await expect(page.locator("main")).toContainText("5/0");
  // The batters were not touched, so the correction says nothing about them.
  await expect(page.locator("main")).not.toContainText("in to bat");
});

test("administration recovers from a failed load and long lists keep keyboard focus", async ({
  page,
}) => {
  await signIn(page, "Super Admin");
  await page.route("**/v1/admin", (r) => r.abort());
  await page.goto("/admin");
  await expect(page.getByText("Cannot load administration.")).toBeVisible();
  await page.unroute("**/v1/admin");
  await button(page, "Retry").click();
  await expect(page.locator(".ops h1")).toBeVisible();
  await button(page, "Accounts").click();
  await expect(page.getByText("Accounts & roles")).toBeVisible();
  const audit = page.getByRole("button", { name: /Audit|Activity/ }).first();
  await audit.click();
  await expect(
    page.getByRole("heading", { name: "Activity log" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  const list = await (await page.request.get("/v1/tournaments")).json();
  await page.route("**/v1/tournaments", (r) =>
    r.fulfill({
      json: {
        ...list,
        items: Array.from({ length: 30 }, (_, i) => ({
          ...list.items[0],
          id: randomUUID(),
          name: "Festival " + String(i + 1).padStart(2, "0"),
        })),
      },
    }),
  );
  await page.goto("/tournaments");
  const cards = page.locator(".eventCard");
  await expect(cards).toHaveCount(12);
  await page.getByRole("button", { name: /Show more · 18/ }).click();
  await expect(cards).toHaveCount(30);
  await expect(cards.nth(12)).toBeFocused();
  await page
    .getByLabel(/^Search/)
    .last()
    .fill("festival 07");
  await expect(cards).toHaveCount(1);
  await page
    .getByLabel(/^Search/)
    .last()
    .fill("nothing like this");
  await expect(page.getByText(/No matching/)).toBeVisible();
});

test("updates show their age and matches stay until removal is confirmed", async ({
  page,
}) => {
  await signIn(page, "Player");
  const ago = (minutes: number, title: string) => ({
    id: randomUUID(),
    kind: "match",
    title,
    body: "Body",
    path: "matches",
    createdAt: new Date(Date.now() - minutes * 60000).toISOString(),
    read: true,
  });
  await page.route("**/v1/me/notifications", (r) =>
    r.fulfill({
      json: {
        unread: 0,
        items: [
          ago(5, "Minutes"),
          ago(180, "Hours"),
          ago(2880, "Days"),
          ago(43200, "Weeks"),
        ],
      },
    }),
  );
  await page.goto("/updates");
  const main = page.locator("main");
  await expect(main).toContainText("5 minutes ago");
  await expect(main).toContainText("3 hours ago");
  await expect(main).toContainText("2 days ago");
  await expect(main).toContainText(
    String(new Date(Date.now() - 2592e6).getFullYear()),
  );
  await send(page, "/profile", profile("Career Test"), "put");
  const { code } = await send(page, "/me/code", { replace: false });
  const { id } = await send(page, "/quick", setup(1));
  await send(page, "/quick/" + id + "/players", { side: 0, slot: 0, code });
  await record(page, id, first);
  const { user } = await session(page);
  await page.goto("/stats/" + user.id);
  if (!(await page.getByRole("button", { name: /^Remove/ }).count())) {
    await page.goto("/settings");
    await page.getByRole("link", { name: /My statistics/ }).click();
  }
  await page
    .getByRole("button", { name: /^Remove/ })
    .first()
    .click();
  await button(page, "Keep match").click();
  await page
    .getByRole("button", { name: /^Remove/ })
    .first()
    .click();
  await page.route("**/v1/me/matches/*", (r) => r.abort());
  await button(page, "Remove match").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Remove/ })).not.toHaveCount(
    0,
  );
  // An award that cannot load says so instead of showing an old winner.
  await page.route("**/quick/*/award", (r) => r.abort());
  await page.goto("/card/" + id);
  await expect(page.locator("main")).toContainText("Comets");
  await expect(
    page.getByRole("button", { name: /^Retry/ }).first(),
  ).toBeVisible();
});

test("blocked storage does not stop a visitor, and a scorer is told why scoring is off", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page, "Other");
  const { id } = await send(page, "/quick", setup(1));
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      });
  });
  await page.goto("/");
  await expect(page.locator(".hm-total")).toContainText("84/3");
  await button(page, "Appearance").click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/quick/" + id);
  await expect(page.locator("main")).toContainText("Comets");
  // A ball that this device cannot keep safe is never accepted.
  await expect(page.getByText(/Device storage unavailable/)).toBeVisible();
  expect(errors).toEqual([]);
});

// A visitor who opens everything. Any page that crashes, overflows, loses its
// heading, logs an error or links to nowhere fails here.
for (const role of ["guest", "Player", "Other", "Super Admin"])
  test(`every page opens cleanly for ${role}`, async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(150000);
    const owner = await other(browser, baseURL);
    const room = await auction(owner, ["Ravi"], {});
    const match = (await send(owner, "/quick", setup(1))).id;
    await record(owner, match, first);
    await owner.context().close();
    const problems: string[] = [];
    let at = "";
    page.on("pageerror", (e) => problems.push(at + " crashed: " + e.message));
    // Browsers log the refusal of a private or missing profile, which is right.
    page.on("console", (m) => {
      if (
        m.type() === "error" &&
        !/favicon|\/v1\/players\//.test(m.location().url)
      )
        problems.push(`${at} logged: ${m.text()} ${m.location().url}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 500) problems.push(at + " server error: " + r.url());
    });
    if (role !== "guest") await signIn(page, role);
    const queue = [
      ..."/ /matches /teams /tournaments /search /auction /quick /updates /signin /settings /account /profile /photo /privacy /organizer /guests /admin /showroom".split(
        " ",
      ),
      "/tournaments/" + room.id,
      "/register/" + room.id,
      "/auction/" + room.id,
      "/projector/" + room.id,
      "/quick/" + match,
      "/card/" + match,
    ];
    // Records differ by id only, so visit a few of each kind.
    const kinds = new Map<string, number>();
    const seen = new Set<string>();
    while (queue.length) {
      at = queue.shift()!;
      if (seen.has(at)) continue;
      seen.add(at);
      await page.setViewportSize(
        seen.size % 2
          ? { width: 1366, height: 768 }
          : { width: 360, height: 740 },
      );
      await page.goto(at);
      await expect(page.locator("#first"), at).toHaveCount(0);
      await expect(
        page.locator("main").locator("h1, h2, p, [role=alert]").first(),
        at,
      ).toBeVisible();
      await expect(page.locator(".skeleton, .loading"), at).toHaveCount(0);
      // The component samples include a loading button.
      if (at !== "/showroom")
        await expect(page.locator("main"), at).not.toContainText("Loading");
      if (await page.getByText("This page does not exist").count())
        problems.push(at + " is a dead link");
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (wide > 0) problems.push(at + " is too wide by " + wide);
      for (const href of await page.evaluate(() =>
        [...document.querySelectorAll<HTMLAnchorElement>("a[href]")]
          .filter((a) => a.origin === location.origin && !a.download)
          .map((a) => a.pathname),
      )) {
        const kind = href.replace(/[a-f0-9-]{36}/, ":id");
        if (kind.includes(":id") && !seen.has(href)) {
          if ((kinds.get(kind) ?? 0) >= 2) continue;
          kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        }
        queue.push(href);
      }
    }
    expect(problems).toEqual([]);
    expect(seen.size).toBeGreaterThan(20);
  });
