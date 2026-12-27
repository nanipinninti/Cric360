# Cric360

Local cricket community website and API. The React client and Express API run together at http://localhost:5173. PostgreSQL persists data on your computer.

## Getting started

Use Node 22.24.0, pnpm 9.12.0, Bash, and a running Docker engine with Compose v2 or later. Reserve ports 5173 and 55436 on loopback. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm demo
```

Open http://localhost:5173 and choose **Sign in**. Use fictional data only. Anyone with access to this demo can choose any fixture identity, including the administrator. Never expose the service or forward its port. Optional local photography stays outside the tracked application. The launcher reads only .local/hero.png for custom artwork.

1. **Player** creates a profile. Upload a JPEG, PNG or WebP after saving. Profile visibility and permission to display a photo are separate. Both start on for a new player, and a replacement photo follows the choice already made. Guest photos start private and need the organizer to confirm permission each time.
2. **Organizer** requests verification. Use **Super Admin** in a different browser profile or private window to review the request. Select an event, enter a decision note and approve or reject. Return to Organizer and refresh. The admin can also grant or revoke roles and suspend non-admin accounts.
3. **Other** already manages the City League fixture. Add a guest without an account, attach an optional photo and confirm that public display starts disabled.

Use Ctrl+C to stop the site. Repeating the start command rebuilds the browser bundle and preserves local edits. The Compose project is cric360_m1. To stop only its database, use the command below. Keep the ignored password file with its volume.

```sh
CRIC_DB_PASSWORD="$(cat .local/db-password)" docker compose stop db
```

## Google sign-in

Stop the demo first. Use a Google OAuth Web client authorized for the exact JavaScript origin http://localhost:5173. Set GOOGLE_CLIENT_ID in the ignored .env.local file. Never include a client secret or ID token. Start with `pnpm dev`. This mode uses a separate database and disables fixture login. A first successful sign-in creates the account. The server verifies the ID token against the configured audience. The session expires after 12 hours.

For local administrator bootstrap only, set CRIC_ADMIN_SUB to the trusted Google account's subject identifier, restart, then sign in again. Never use an email as the subject. This grants a persistent database role. Removing the variable prevents further bootstrap grants and leaves existing grants intact. No automatic first-user administrator exists.

## Image storage

Photos and logos are kept in PostgreSQL until a bucket is configured. The database always holds the owner, the permission and the image ID, and the server checks permission on every view. It never stores or shows a bucket address, so keep the bucket private with all public access blocked.

1. Create a private bucket in Amazon S3, or in a service with the same interface such as Cloudflare R2.
2. Create a key that can only read, write and delete in that bucket. For S3 allow `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on `arn:aws:s3:::YOUR-BUCKET/images/*`. On AWS servers prefer a role over a key.
3. Add these to the ignored .env.local file. Never commit them.

```sh
CRIC_S3_BUCKET=your-bucket
CRIC_S3_REGION=ap-south-1
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
# Only for services other than Amazon S3
# CRIC_S3_ENDPOINT=https://...
```

4. Start with `pnpm dev`. The terminal says whether the bucket works. New images go there from now on.
5. Run `pnpm images:move` once to move images saved earlier. It can be stopped and repeated.

Use a separate bucket for each environment. Once images have moved, the server needs these settings to show them. The demo and the tests never use the bucket. A database backup no longer contains images that are in the bucket, so turn on versioning or backup for it.

## Hosting on Vercel and Neon

Vercel serves the site and runs the API. Neon keeps the database. Images stay in the bucket. vercel.json holds the settings, and only the main branch is deployed.

1. Create a Neon project in Singapore, `aws-ap-southeast-1`. Neon cannot move a project later. Copy the pooled connection string.
2. Create a second private bucket for the live site, with its own key. See Image storage above.
3. In Vercel, import this repository. Keep the detected settings and add these variables for **Production** only, marked sensitive.

| Variable | Value |
| --- | --- |
| DATABASE_URL | The pooled Neon connection string |
| GOOGLE_CLIENT_ID | The Google web client ID |
| CRIC_ADMIN_SUB | The administrator's Google subject identifier |
| CRIC_S3_BUCKET, CRIC_S3_REGION | The live bucket and its region |
| AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY | The key for that bucket |
| REDIS_URL | Optional. Turns on instant auction updates. See Live auction updates below |

4. Deploy. The build creates or updates the tables first and stops if that fails, which leaves the previous version running.
5. In Google Cloud, add the site's exact address, such as https://example.vercel.app, to the authorized JavaScript origins. Repeat this for your own domain.
6. Sign in with the administrator account, upload a photo and check the bucket.

A hosted database starts empty, apart from one event named Practice that is used when approving organizers. Demo accounts never work there. Emails and deleted images are handled after a request is answered, because a hosted server runs no timers. Errors appear in the Vercel logs without personal data. Neon keeps a short restore history that depends on the plan, so take your own backup before a tournament.

`pnpm build:vercel` makes the same files locally.

## Backup, restore and moving the database

These need Docker, and ask for the database link without showing it. Do not put a link in chat, a commit or a command.

| Command | What it does |
| --- | --- |
| `pnpm db:backup` | Saves the database to a new file in `backups` |
| `pnpm db:restore` | Loads the newest file. Add a path to choose another |
| `pnpm db:copy` | Copies an existing database into a new one |

- Neon's ordinary link works. The scripts switch to its direct address themselves.
- A database that already has data is replaced only after you type its name, and is saved to `backups` first. Loading happens in one step: every row arrives, or nothing changes.
- The new Postgres must be the same version or newer.
- Backups hold names, emails and sign-in sessions. Git ignores them. Keep a second copy somewhere private.
- Images in the bucket are not part of a backup.
- When moving, stop the old site first, or anything saved after the copy is lost. Then set the new `DATABASE_URL` and deploy, which updates the tables.
- Never run two sites on copies of one database with the same bucket and email settings. One can delete images the other still shows, and both can send the same emails.

## Live auction updates

An open auction room keeps a WebSocket to the server. After a bid is saved, the server says only that the room changed. Each browser then reads the room through the normal request, which checks what that person may see. Bids are still ordinary requests. While the connection is down the room asks every 1.5 seconds, and every 10 seconds otherwise in case an update was lost. Scores, matches and alerts do not use sockets and ask at a set interval.

One server needs nothing more. When several run at once, as on Vercel, Redis carries the news between them. Create a Redis database near Singapore, for example Upstash from the Vercel Marketplace, and set `REDIS_URL` to its `rediss://` address. `KV_URL`, which the Marketplace may set for you, also works. Redis stores nothing. Without it the hosted site keeps asking every 1.5 seconds.

Vercel ends each connection after at most five minutes. Browsers reconnect by themselves and read the room again.

## Android app

The app lives in `apps/android` and is built with Expo and React Native. It uses the website's scoring rules and types from `packages/contracts`. It installs its own packages, so the website never downloads the mobile tools.

People can follow live scores, scorecards, fixtures, tables, teams and auctions, sign in with Google, edit their player profile and photo, follow tournaments, teams and players, register a player or a team, score a match, and run or bid in an auction. Statistics, match analysis and pictures to share are in the app too. Organizers and administrators have their pages in the app as well. Only the projector page opens the website.

Balls scored without a connection are saved on the phone first and sent in order later. The rules for that are in `packages/contracts/src/journal.ts`, used by the website too.

- `cd apps/android && pnpm install`, then `pnpm start` runs it for development on a phone or an emulator.
- It reads the live site. Set `EXPO_PUBLIC_API_URL` when building to use another server.
- The app looks like the website at phone size, and the two are kept the same. A change to a page of the website belongs in the app too. Colours and text sizes are in `src/theme.tsx` and `src/ui.tsx`. Wording that both show comes from `packages/contracts`.
- `node tooling/android-art.mjs <website address>` copies the website's drawings into the app again after they change.
- `pnpm android` checks types, builds the Android bundle, and opens every screen in a phone-sized browser against a throwaway database. It does not replace a test on a phone.
- `pnpm apk` builds the signed file to share, `apps/android/dist/cric360-<version>.apk`. It needs JDK 17 and the Android SDK. Raise `version` and `versionCode` in `app.json` before every new file, or phones refuse the update.
- The signing key and its password are in `private/android-signing`, outside Git. Keep a backup. Without this key nobody can update an installed app, they must remove it first.
- Google sign-in in the app needs two OAuth clients in the same Google Cloud project: the website's own, which the app reads from the server, and one of type Android with the package name `app.cric360.mobile` and the SHA-1 that `pnpm apk` prints. The Android one is never written into the code.

## Verification

- `pnpm lint` checks contract drift, TypeScript and unstaged whitespace. `pnpm build` typechecks and builds the browser client.
- `pnpm test` exercises schema constraints, query plans, rollback, reapplication and API integration on a disposable database.
- `pnpm exec playwright install chromium` prepares a browser when needed. Run `pnpm browser` or `PW_CHANNEL=chrome pnpm browser` for installed Chrome. Tests use port 5174 and a separate throwaway database. Screenshots go to .local/evidence.
- `bash scripts/test.sh` checks repository controls in a temporary repository.
- Google verifier simulation covers application behavior only. Verify a live Google login separately with authorized credentials.
- To update client types, edit packages/contracts/generate.mjs and run `pnpm contracts`. See [API notes](packages/contracts/http.md).

### Checks on GitHub

Every pull request, and every merge to main, runs `.github/workflows/checks.yml` on GitHub's computers. It uses no secrets.

| Job | What it checks |
| --- | --- |
| static | Types, generated contracts, the production build and known security problems in the website's packages |
| server | `pnpm test` on PostgreSQL 16 and 17, with Redis. No test may be skipped |
| browser | Every website journey, in four parts |
| android | Types, both app bundles and every app journey, in two parts |
| all-checks | Passes only when every job above passed |

- Nothing is retried. A journey that fails now and then shows as a failure. Its pictures and trace are under Artifacts on the run's page for five days. Open a trace with `pnpm exec playwright show-trace <file>`.
- A new journey file must be added to a part in `checks.yml`. The static job fails until it is.
- "The package registry did not answer" means the lookup failed, not that a package is unsafe. Run the job again.
- `nightly.yml` runs the same checks every night and lists known problems in the app's packages for information.

Part of the journeys run with `pnpm browser home rules` or `pnpm android scoring`. `CRIC_DB_VERSION=17` chooses another PostgreSQL and needs its own `COMPOSE_PROJECT_NAME` and `CRIC_DB_PORT`, because one version cannot open the data of another.

The test scripts create unique databases, then discard only those databases. Never point down.sql at retained data. The baseline SQL migration is repeatable. Add new versioned migrations for later schema changes.
