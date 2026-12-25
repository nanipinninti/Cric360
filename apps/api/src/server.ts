import express from "express";
import sharp from "sharp";
import { Pool } from "pg";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { createApp } from "./app.js";
import { bucketStore, startImages } from "./images.js";
import { attachLive, memoryBus, redisBus } from "./live.js";
import { startMail } from "./mail.js";
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
pool.on("error", () =>
  console.error("Database connection lost. Verify the local Postgres service."),
);
await pool.query("SELECT 1 FROM schema_migrations WHERE version=1");
const port = process.env.NODE_ENV === "test" ? 5174 : 5173;
const hosts = ["localhost:" + port, "127.0.0.1:" + port];
const site = express();
site.disable("x-powered-by");
site.use((req, res, next) => {
  if (!hosts.includes(req.headers.host ?? "")) return res.sendStatus(403);
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "DENY");
  res.set("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});
const root = resolve("apps/web/dist");
// Send the compressed copy made at build time when the browser accepts it.
site.get(/^\/assets\/[\w.-]+\.(js|css)$/, (req, res, next) => {
  res.vary("Accept-Encoding");
  const encoding = req.acceptsEncodings("br", "gzip");
  const copy =
    req.path + (encoding === "br" ? ".br" : encoding === "gzip" ? ".gz" : "");
  if (copy === req.path || !existsSync(root + copy)) return next();
  res.type(req.path.endsWith(".js") ? "js" : "css");
  res.set("Content-Encoding", encoding as string);
  req.url = copy;
  next();
});
site.use(
  express.static(root, {
    // Names under assets change with their content.
    setHeaders: (res, path) => {
      if (path.startsWith(resolve(root, "assets")))
        res.set("Cache-Control", "public, max-age=31536000, immutable");
    },
  }),
);
const art = resolve(".local/hero.png");
let small: Promise<Buffer> | undefined;
site.get("/local-art/hero.png", async (req, res) => {
  if (!existsSync(art)) return res.sendStatus(404);
  res.vary("Accept");
  res.set("Cache-Control", "public, max-age=86400");
  // Browsers that name WebP get a copy about a tenth of the size.
  if (/image\/webp/.test(req.headers.accept ?? "")) {
    small ??= sharp(art).webp({ quality: 78 }).toBuffer();
    const image = await small.catch(() => (small = undefined));
    if (image) return res.type("webp").send(image);
  }
  res.sendFile("hero.png", { root: resolve(".local") });
});
const store = bucketStore();
const bus = process.env.REDIS_URL
  ? redisBus(process.env.REDIS_URL)
  : memoryBus();
const api = createApp(pool, store, undefined, bus);
site.use((req, res, next) =>
  req.path.startsWith("/v1/") ? api(req, res, next) : next(),
);
site.get("/{*path}", (_, res) => res.sendFile(resolve(root, "index.html")));
const server = site.listen(port, "127.0.0.1", () =>
  console.log("Cric360 • http://localhost:" + port),
);
const stopLive = attachLive(server, bus, { hosts });
const stopMail = startMail(pool);
const stopImages = startImages(pool, store);
for (const event of ["SIGTERM", "SIGINT"])
  process.once(event, () => {
    stopMail();
    stopImages();
    stopLive();
    server.close(() => void pool.end());
  });
