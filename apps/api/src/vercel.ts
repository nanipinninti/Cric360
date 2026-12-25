import { attachDatabasePool, waitUntil } from "@vercel/functions";
import { Pool } from "pg";
import { createApp } from "./app.js";
import { bucketStore, sweep } from "./images.js";
import { deliver, mailReady, smtp } from "./mail.js";

// Never fall back to development rules, which would allow demo identities and
// cookies over plain HTTP.
if (process.env.NODE_ENV !== "production")
  throw new Error("The hosted server runs only with NODE_ENV=production");
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10_000,
  max: 5,
});
pool.on("error", () => console.error("An idle database connection closed."));
// Closes idle connections before the server is paused.
attachDatabasePool(pool);
const store = bucketStore();
const send = mailReady() ? smtp() : null;

// A paused server runs no timers. Emails and deleted images are handled after
// a request has been answered instead: at once after a change, and otherwise at
// most once a minute, which also picks up anything that has to be retried.
let last = 0;
async function chores() {
  last = Date.now();
  if (send)
    await deliver(pool, send).catch(() =>
      console.error("Email delivery stopped early. The next run retries it."),
    );
  if (store)
    await sweep(pool, store).catch(() =>
      console.error("Old images are still waiting to be deleted."),
    );
}
const api = createApp(pool, store, waitUntil);
// Vercel sets these headers itself and ends HTTPS before this server.
api.set("trust proxy", true);

const handler: typeof api = ((req, res, next) => {
  if (send || store)
    waitUntil(
      new Promise<void>((done) => res.once("close", done)).then(() => {
        const changed = !["GET", "HEAD"].includes(req.method!);
        if (changed || Date.now() - last > 60_000) return chores();
      }),
    );
  return api(req, res, next);
}) as typeof api;
export default handler;
