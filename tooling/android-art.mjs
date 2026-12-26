// Copies the website's drawings into the app as pictures, which cost a slow
// phone far less than drawing them. Run it again when the website's change:
//   node tooling/android-art.mjs http://localhost:5173
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const site = process.argv[2] ?? "http://localhost:5173";
const out = "apps/android/assets/art/";
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const context = await browser.newContext({ deviceScaleFactor: 2 });
const page = await context.newPage();

async function save(name, png) {
  const webp = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.86).split(",")[1];
  }, png.toString("base64"));
  writeFileSync(out + name + ".webp", Buffer.from(webp, "base64"));
}
const see = "html, body { background: none !important; margin: 0 }";

// The ground, standing still, 800 by 648 as it is at phone size.
await page.setViewportSize({ width: 800, height: 648 });
await page.emulateMedia({ reducedMotion: "reduce" });
for (const theme of ["light", "dark"]) {
  await page.emulateMedia({ colorScheme: theme });
  await page.goto(site);
  await page.locator(".ground").waitFor();
  await page.addStyleTag({
    content:
      see +
      ` .copied { position: fixed; inset: 0; display: block; min-height: 0; margin: 0 !important; padding: 0 }
        .copied .ground { width: 800px; height: 648px }`,
  });
  await page.evaluate(() => {
    const ground = document.querySelector(".ground");
    ground.querySelector(".gr-shot")?.remove();
    const frame = document.createElement("div");
    frame.className = "hm-hero copied";
    frame.append(ground);
    document.body.replaceChildren(frame);
  });
  await save(
    "ground-" + theme,
    await page.screenshot({ omitBackground: true }),
  );
}
await page.setViewportSize({ width: 540, height: 500 });
for (const name of ["batter", "bowler", "keeper"]) {
  const svg = readFileSync(`apps/web/src/${name}.svg`, "utf8");
  await page.setContent(`<style>${see} svg { display: block }</style>${svg}`);
  await save(name, await page.screenshot({ omitBackground: true }));
}
await browser.close();
