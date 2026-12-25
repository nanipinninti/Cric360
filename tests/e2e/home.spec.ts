import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

// A busy test machine must not be mistaken for a slow device.
const fastDevice = (page: Page) =>
  page.addInitScript(() => sessionStorage.setItem("cric-pace", "full"));
const key = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("a visitor can finish, undo and replay the home page chase", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await page.goto("/");
  const chase = page.getByRole("group", { name: "Play the chase" });
  const status = chase.getByRole("status");
  const total = chase.locator(".hm-total");
  await expect(status).toHaveText("21 runs needed from 12 balls");
  await key(page, "1 run").click();
  await expect(chase.locator('[data-facing="true"]')).toContainText("S. Khan");
  await key(page, "Wicket").click();
  await expect(total).toContainText("85/4");
  await expect(status).toContainText("Wicket. 85 for 4.");
  await expect(chase.locator('[data-facing="true"]')).toContainText(
    "New batter",
  );
  await key(page, "Undo last ball").click();
  await expect(total).toContainText("85/3");
  await expect(status).toHaveText("20 runs needed from 11 balls");
  for (let i = 0; i < 3; i++) await key(page, "6 runs").press("Enter");
  await key(page, "2 runs").press("Enter");
  await expect(status).toHaveText(
    "Harbor XI win by 7 wickets with 7 balls left",
  );
  // A finished match ignores further keys.
  await key(page, "6 runs").press("Enter");
  await expect(total).toContainText("105/3");
  await key(page, "Undo last ball").click();
  await expect(status).toHaveText("2 runs needed from 8 balls");
  await key(page, "2 runs").click();
  await key(page, "Play again").click();
  await expect(key(page, "0 runs")).toBeFocused();
  await expect(total).toContainText("84/3");

  // Strike changes for the new over, and a scoreless finish loses the match.
  for (let i = 0; i < 6; i++) await key(page, "0 runs").click();
  await expect(total).toContainText("9.0 ov");
  await expect(chase.locator('[data-facing="true"]')).toContainText("S. Khan");
  for (let i = 0; i < 6; i++) await key(page, "0 runs").click();
  await expect(status).toHaveText("Ridge CC win by 20 runs");
  await key(page, "Play again").click();
  for (let i = 0; i < 5; i++) await key(page, "4 runs").click();
  for (let i = 0; i < 7; i++) await key(page, "0 runs").click();
  await expect(status).toHaveText("Scores level. It’s a tie");
  await key(page, "Play again").click();
  for (let i = 0; i < 7; i++) await key(page, "Wicket").click();
  await expect(status).toContainText("Ridge CC win by 20 runs");
  await expect(chase.locator('[data-facing="true"]')).toHaveCount(0);
  await key(page, "Play again").click();
  for (let i = 0; i < 5; i++) await key(page, "4 runs").click();
  for (let i = 0; i < 6; i++) await key(page, "0 runs").click();
  await key(page, "1 run").click();
  await expect(status).toHaveText("Harbor XI win by 7 wickets");
  expect(writes).toEqual([]);
});

test("home fits small and wide screens in both themes without motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, colorScheme] of [
    [320, "light"],
    [390, "dark"],
    [768, "light"],
    [1280, "dark"],
    [1920, "light"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await key(page, "4 runs").click();
    await expect(page.locator(".gr-shot")).toBeHidden();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    const issues = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(issues.violations.map((v) => v.id)).toEqual([]);
  }
});

test("the introduction stays above the skyline hedge at any size", async ({
  page,
}) => {
  for (const [width, size, title] of [
    [1280, 16, ""],
    [1280, 16, "Welcome back, Venkatanarasimharajuvaripeta"],
    [1920, 24, ""],
    [2560, 16, ""],
    [768, 20, ""],
    [390, 20, ""],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator(".hm-copy p")).toBeVisible();
    const gap = await page.evaluate(
      ([size, title]) => {
        document.documentElement.style.fontSize = size + "px";
        if (title)
          document.querySelector(".hm-copy h1")!.textContent = String(title);
        const text = document.querySelector(".hm-copy p")!;
        const hedge = document.querySelector(".gr-hedge")!;
        return (
          hedge.getBoundingClientRect().top -
          text.getBoundingClientRect().bottom
        );
      },
      [size, title] as const,
    );
    expect(gap, `${width}px at ${size}px text`).toBeGreaterThanOrEqual(0);
  }
});

test("the ground fills the first screen and the headline stays modest", async ({
  page,
}) => {
  for (const [width, height] of [
    [1366, 640],
    [1440, 790],
    [1920, 950],
    [2560, 1300],
    [820, 1100],
    [390, 780],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator(".hm-scene")).toBeVisible();
    const seen = await page.evaluate(() => {
      const box = (s: string) =>
        document.querySelector(s)!.getBoundingClientRect();
      return {
        top: box(".hm-hero").top,
        hero: box(".hm-hero").bottom,
        ground: box(".hm-scene .ground").bottom,
        panel: box(".hm-chase").bottom,
        title: parseFloat(
          getComputedStyle(document.querySelector(".hm-copy h1")!).fontSize,
        ),
      };
    });
    const size = width + " by " + height;
    expect(seen.top, size).toBe(0);
    expect(seen.hero, size).toBeGreaterThanOrEqual(height);
    expect(seen.ground, size).toBeGreaterThanOrEqual(seen.hero);
    expect(seen.hero, size).toBeGreaterThan(seen.panel);
    expect(seen.title, size).toBeLessThanOrEqual(68);
  }
});

test("the ground moves gently, rests out of view and respects reduced motion", async ({
  page,
}) => {
  await fastDevice(page);
  const running = () =>
    page.evaluate(
      () =>
        document
          .querySelector(".hm-hero")!
          .getAnimations({ subtree: true })
          .filter((a) => a.playState === "running").length,
    );
  await page.goto("/");
  await expect(page.locator(".hm-total")).toContainText("84/3");
  const cloud = page.locator(".sky svg").nth(2);
  const x = () => cloud.evaluate((el) => el.getBoundingClientRect().left);
  const start = await x();
  await expect.poll(x).toBeGreaterThan(start + 3);
  expect(await running()).toBeGreaterThan(5);
  // One shared beat keeps the cost low: eight steps a second, whole-second delays.
  const beats = await page.evaluate(() =>
    document
      .querySelector(".hm-scene")!
      .getAnimations({ subtree: true })
      .filter((a) => a.effect!.getTiming().iterations === Infinity)
      .map((a) => {
        const { duration, delay } = a.effect!.getTiming();
        const easing = getComputedStyle(
          (a.effect as KeyframeEffect).target!,
        ).animationTimingFunction;
        const steps = Number(easing.match(/steps\((\d+)/)?.[1]);
        return [steps / (Number(duration) / 1000), Number(delay) % 1000];
      }),
  );
  expect(beats.length).toBeGreaterThan(5);
  for (const [rate, offset] of beats) {
    expect(rate).toBe(8);
    expect(Math.abs(offset)).toBe(0);
  }
  // The opening shot is only decoration.
  await expect(page.locator(".gr-shot")).toHaveCount(1);
  await expect(page.locator(".hm-total")).toContainText("84/3");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect.poll(running).toBe(0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(running).toBeGreaterThan(5);
  // Anyone can stop it, and the choice is remembered.
  await key(page, "Pause background motion").click();
  await expect.poll(running).toBe(0);
  await page.reload();
  await expect(key(page, "Play background motion")).toBeVisible();
  await expect(page.locator(".gr-shot")).toHaveCount(0);
  // The score itself settles for a moment after loading.
  await expect.poll(running).toBe(0);
  await key(page, "Play background motion").click();
  await expect.poll(running).toBeGreaterThan(5);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(running).toBe(0);
  await expect(key(page, "Pause background motion")).toBeHidden();
});

test("slower devices keep the scene without motion or blur", async ({
  browser,
  baseURL,
}) => {
  for (const reason of ["few cores", "slow frames"]) {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 360, height: 720 },
    });
    await context.addInitScript((reason) => {
      Object.defineProperty(navigator, "hardwareConcurrency", {
        get: () => (reason === "few cores" ? 2 : 8),
      });
      if (reason === "slow frames")
        window.requestAnimationFrame = (run) =>
          window.setTimeout(() => run(performance.now()), 45);
    }, reason);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("html"), reason).toHaveAttribute(
      "data-lite",
      "",
      { timeout: 15000 },
    );
    await expect(page.locator(".hm-total")).toContainText("84/3");
    const seen = await page.evaluate(() => ({
      moving: document
        .querySelector(".hm-scene")!
        .getAnimations({ subtree: true })
        .filter((a) => a.effect!.getTiming().iterations === Infinity).length,
      clouds: [...document.querySelectorAll(".sky svg")].filter((c) => {
        const box = c.getBoundingClientRect();
        return box.right > 0 && box.left < innerWidth;
      }).length,
      blur: getComputedStyle(document.querySelector(".bottom")!, "::before")
        .backdropFilter,
    }));
    expect(seen).toMatchObject({ moving: 0, blur: "none" });
    // The opening shot is skipped. Slow frames are only known after it.
    if (reason === "few cores")
      await expect(page.locator(".gr-shot")).toHaveCount(0);
    expect(seen.clouds).toBeGreaterThanOrEqual(3);
    // The choice holds on the next page of the same visit.
    await page.goto("/matches");
    await expect(page.locator("html")).toHaveAttribute("data-lite", "");
    await context.close();
  }
});

test("a first screen shows before the app loads and files arrive compressed", async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/assets/index-*.js", async (route) => {
    await held;
    await route.continue();
  });
  const script = page.waitForResponse("**/assets/index-*.js");
  await page.goto("/", { waitUntil: "commit" });
  const first = page.locator("#first");
  await expect(first).toBeVisible();
  await expect(first).toContainText("Cric360");
  release();
  await expect(page.locator(".hm-total")).toContainText("84/3");
  await expect(first).toHaveCount(0);
  const response = await script;
  const path = new URL(response.url()).pathname;
  for (const [accept, encoding] of [
    ["br, gzip", "br"],
    ["gzip", "gzip"],
    ["identity", undefined],
  ] as const) {
    const reply = await page.request.get(path, {
      headers: { "Accept-Encoding": accept },
    });
    expect(reply.headers()["content-encoding"]).toBe(encoding);
    expect(reply.headers()["content-type"]).toContain("javascript");
    expect(reply.headers()["cache-control"]).toContain("immutable");
    expect(await reply.text()).toContain("Cric360");
  }
  // A missing file must never be remembered as if it were one.
  const missing = await page.request.get("/assets/index-missing.js");
  expect(missing.headers()["cache-control"]).not.toContain("immutable");
});

test("open tournaments show loading, failure, retry and empty states", async ({
  page,
}) => {
  let mode = "fail";
  await page.route("**/v1/tournaments", (route) =>
    mode === "fail"
      ? route.fulfill({ status: 500, json: { error: "down" } })
      : route.fulfill({ json: { items: [], canCreate: false } }),
  );
  await page.goto("/");
  await expect(page.getByText(/Tournaments could not load/)).toBeVisible();
  mode = "empty";
  await key(page, "Try again").click();
  await expect(
    page.getByRole("link", { name: "Request organizer access" }),
  ).toBeVisible();
});

test("the bar turns to glass on scroll and stays readable", async ({
  page,
}) => {
  await fastDevice(page);
  const glass = (bar: string) =>
    page.locator(bar).evaluate((el) => {
      const style = getComputedStyle(el, "::before");
      return [
        style.opacity,
        style.backdropFilter.includes("blur"),
        parseFloat(style.backgroundColor.split(",")[3]) < 0.8,
      ];
    });
  const top = () => glass("header.mast");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 500 });
      for (const path of ["/", "/matches"]) {
        await page.goto(path);
        await expect(page.locator("main h1").first()).toBeVisible();
        await expect.poll(top).toEqual(["0", true, true]);
        await page.evaluate(() => scrollTo(0, 60));
        await expect.poll(top).toEqual(["1", true, true]);
        await page.evaluate(() => scrollTo(0, 0));
        await expect.poll(top).toEqual(["0", true, true]);
      }
      // The phone menu always has content under it, so it is always glass.
      if (width === 390)
        expect(await glass(".bottom")).toEqual(["1", true, true]);
    }
  }
  // Even over pure black or white, the tint keeps labels at 4.5:1 or better.
  const light = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/matches");
    const read = await page.evaluate(() => {
      const nums = (c: string) => c.match(/[\d.]+/g)!.map(Number);
      return {
        tint: nums(
          getComputedStyle(document.querySelector(".bottom")!, "::before")
            .backgroundColor,
        ),
        inks: [...document.querySelectorAll(".bottom :is(a, button)")].map(
          (el) => nums(getComputedStyle(el).color),
        ),
      };
    });
    const [r, g, b, a] = read.tint;
    for (const page of [0, 255])
      for (const ink of read.inks) {
        const pane = light([r, g, b].map((v) => v * a + page * (1 - a)));
        const text = light(ink);
        const ratio =
          (Math.max(pane, text) + 0.05) / (Math.min(pane, text) + 0.05);
        expect(ratio, scheme + " over " + page).toBeGreaterThanOrEqual(4.5);
      }
  }
});

test("home keeps connection notices and failed actions in view", async ({
  page,
  context,
}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/");
    await expect(page.locator(".hm-scene")).toBeVisible();
    await context.setOffline(true);
    const notice = page.locator("main > .notice").first();
    await expect(notice).toBeVisible();
    expect(
      await notice.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(
          r.left + r.width / 2,
          r.bottom - 6,
        );
        return el.contains(at);
      }),
    ).toBe(true);
    await context.setOffline(false);
  }
});

test("signed-in navigation stays on one line and sign-out errors are visible", async ({
  page,
}) => {
  await page.goto("/signin");
  await key(page, "Player").click();
  const account = page.getByRole("button", { name: /Open account for/ });
  await expect(account).toBeVisible();
  for (const width of [951, 1024, 1140, 1160, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "20px";
    });
    const nav = page.getByRole("navigation", { name: "Primary" });
    expect(
      await nav.evaluate((el) => {
        const box = (e: Element) => e.getBoundingClientRect();
        const wraps = [...el.children].some((a) => {
          const range = document.createRange();
          range.selectNodeContents(a);
          return range.getClientRects().length > 1;
        });
        return {
          wraps,
          over: document.documentElement.scrollWidth > innerWidth,
          clash:
            box(el).right > box(el.nextElementSibling!).left ||
            box(el.previousElementSibling!).right > box(el).left,
        };
      }),
      `${width}px`,
    ).toEqual({ wraps: false, over: false, clash: false });
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/v1/logout", (route) =>
    route.fulfill({ status: 500, json: { error: "Try again shortly." } }),
  );
  await account.click();
  await page.getByRole("dialog").getByText("Sign out").click();
  await expect(page.getByRole("dialog").locator(".notice")).toBeInViewport({
    ratio: 0.95,
  });
});

test("the sign-in page draws its own ground and never asks for a private photo", async ({
  page,
}) => {
  const photos: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/local-art/")) photos.push(r.url());
  });
  await page.goto("/signin");
  await expect(page.locator(".welcome .gr-stump").first()).toBeVisible();
  await expect(page.locator("h1")).toContainText("Welcome");
  expect(photos).toEqual([]);
});
