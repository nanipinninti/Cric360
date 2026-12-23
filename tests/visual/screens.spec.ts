import { test, expect, type BrowserContext } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const phase = process.env.CAPTURE;
if (
  !phase ||
  !["before", "after", "repeat"].includes(phase) ||
  !process.env.DATABASE_URL?.match(/\/cric_test_\d+_\d+$/)
)
  throw Error("Run via tooling/visual.sh against a fresh fixture database");
const root = process.env.VISUAL_OUTPUT || "private/m11";
const folder = root + "/" + phase;
const widths = [320, 360, 390, 412, 430, 768, 1280, 1440];
const screens = [
  ["showroom", "showroom", ""],
  ["matches", "matches", ""],
  ["tournaments", "tournaments", ""],
  ["teams", "teams", ""],
  ["search", "search", ""],
  ["auction", "auction", ""],
  ["account", "account", "player"],
  ["requests", "admin", "admin"],
  ["audit", "admin", "admin"],
  ["public", "player/00000000-0000-4000-8000-000000000002", ""],
  ["unavailable", "missing", "player"],
  ["event", "guests/00000000-0000-4000-8000-000000000006", "other"],
  ["home", "home", ""],
  ["signin", "signin", ""],
  ["signed", "home", "player"],
  ["profile", "profile", "player"],
  ["photo", "photo", "player"],
  ["settings", "settings", "player"],
  ["privacy", "privacy", "player"],
  ["guests", "guests", "other"],
  ["organizer", "organizer", "organizer"],
  ["admin", "admin", "admin"],
  ["roles", "admin", "admin"],
];
async function seed(context: BrowserContext, identity: string) {
  if (!identity) return;
  const api = context.request;
  const session = async () => ({
    "X-CSRF-Token": (await (await api.get("/v1/session")).json()).csrf,
  });
  expect(
    (
      await api.post("/v1/auth/demo", {
        data: { identity },
        headers: await session(),
      })
    ).status(),
  ).toBe(200);
  const headers = await session();
  if (identity === "player") {
    expect(
      (
        await api.put("/v1/profile", {
          headers,
          data: {
            name: "Arun Rao",
            nickname: "Arun",
            location: "Chennai",
            jersey: "17",
            batting: "Right-hand bat",
            bowling: "Right-arm medium",
            playingRole: "All-rounder",
            visible: true,
            photoPublic: false,
          },
        })
      ).status(),
    ).toBe(200);
    const file = process.env.VISUAL_PORTRAIT;
    if (file)
      expect(
        (
          await api.post("/v1/profile/photo", {
            headers,
            multipart: {
              photo: {
                name: "avatar.png",
                mimeType: "image/png",
                buffer: readFileSync(file),
              },
            },
          })
        ).status(),
      ).toBe(200);
  }
}
test("responsive visual inventory", async ({ browser, baseURL }) => {
  mkdirSync(folder, { recursive: true });
  const errors: string[] = [];
  const records: object[] = [];
  const contexts = new Map<string, BrowserContext>();
  for (const identity of ["", "player", "other", "organizer", "admin"]) {
    const context = await browser.newContext({
      baseURL,
      reducedMotion: "reduce",
      locale: "en-US",
      timezoneId: "Asia/Kolkata",
    });
    await seed(context, identity);
    contexts.set("light" + identity, context);
    contexts.set(
      "dark" + identity,
      await browser.newContext({
        baseURL,
        reducedMotion: "reduce",
        locale: "en-US",
        timezoneId: "Asia/Kolkata",
        storageState: await context.storageState(),
      }),
    );
  }
  await Promise.all(
    ["light", "dark"].map(async (theme) => {
      for (const [screen, screenRoute, identity] of screens) {
        const route =
          phase === "before" &&
          ["settings", "privacy", "photo"].includes(screen)
            ? "profile"
            : screenRoute;
        const page = await contexts.get(theme + identity)!.newPage();
        await page.addInitScript(
          (t) => localStorage.setItem("theme", t),
          theme,
        );
        await page.emulateMedia({
          colorScheme: theme === "light" ? "light" : "dark",
        });
        page.on("pageerror", (e) => errors.push(screen + ": " + e.message));
        page.on("response", (r) => {
          if (r.status() >= 400 && r.url().startsWith(baseURL!))
            errors.push(screen + ": " + r.status() + " " + r.url());
        });
        await page.goto(
          phase === "before"
            ? "/#" + route
            : route === "home"
              ? "/"
              : "/" + route,
        );
        await page.locator("h1:visible").first().waitFor({ timeout: 8000 });
        if (screen === "requests" || screen === "audit")
          await page
            .getByRole("button", {
              name: screen === "requests" ? "Requests" : "Audit",
              exact: true,
            })
            .click();
        if (screen === "roles")
          await page
            .getByRole("button", { name: /^Accounts(?: & roles)?$/i })
            .first()
            .click({ timeout: 5000 });
        await page.waitForLoadState("networkidle");
        for (const width of widths) {
          const id = screen + "-" + width + "-" + theme;
          await page.setViewportSize({
            width,
            height: width < 768 ? 844 : 900,
          });
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
              [...document.images].map((i) => i.decode().catch(() => {})),
            );
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
          });
          const metrics = await page.evaluate(() => ({
            heading: document.querySelector("h1")?.textContent,
            height: document.documentElement.scrollHeight,
            overflow: document.documentElement.scrollWidth - innerWidth,
            theme: document.documentElement.dataset.theme,
            broken: [...document.images].filter((i) => !i.naturalWidth).length,
          }));
          if (metrics.theme !== theme || metrics.overflow > 0 || metrics.broken)
            errors.push(id + ": " + JSON.stringify(metrics));
          const file = id + ".png";
          // First record the real phone viewport. Extend height only for the
          // scroll-length view so fixed controls cannot obscure the middle.
          if (width <= 768) {
            await page.screenshot({
              path: folder + "/viewport/" + file,
              animations: "disabled",
            });
            if (metrics.height > page.viewportSize()!.height) {
              await page.setViewportSize({ width, height: metrics.height });
              await page.evaluate(() => window.scrollTo(0, 0));
            }
          }
          const buffer = await page.screenshot({
            path: folder + "/" + file,
            animations: "disabled",
            fullPage: true,
          });
          const sha256 = createHash("sha256").update(buffer).digest("hex");
          if (
            phase === "repeat" &&
            !buffer.equals(readFileSync(root + "/after/" + file))
          )
            errors.push("Changed pixels: " + id);
          records.push({ id, route, ...metrics, sha256 });
        }
        await page.close();
      }
    }),
  );
  await Promise.all([...contexts.values()].map((c) => c.close()));
  writeFileSync(
    folder + "/report.json",
    JSON.stringify({ browser: browser.version(), errors, records }, null, 2),
  );
  expect(records.length).toBe(2 * widths.length * screens.length);
  expect(errors).toEqual([]);
});
