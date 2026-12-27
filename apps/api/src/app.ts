import express, { type Request, type Response, type ErrorRequestHandler, type RequestHandler } from 'express'
import cookieParser from 'cookie-parser'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { OAuth2Client } from 'google-auth-library'
import multer from 'multer'
import sharp from 'sharp'
import { z } from 'zod'
import { registerAuctions } from './auctions.js'
import { auctionRunning } from './auctionState.js'
import { registerStats } from './stats.js'
import { registerEngage } from './engage.js'
import { registerLogos } from './logos.js'
import type { Bus } from './live.js'
import { bucketStore, Picture, type Store } from './images.js'
import { accessRequested, organizerRemoved, requestReviewed, tellAccount } from './notify.js'
import { changed } from './changed.js'
import { watchHealth } from './health.js'
import { mailReady, sendAgain, stuckEmails } from './mail.js'
import { registerQuick } from './quick.js'
import { registerTournaments } from './tournaments.js'

class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
    // What is saved now, when it is not what the sender had on the screen.
    readonly changed?: unknown,
  ) {
    super(message)
  }
}
export function check(
  condition: unknown,
  status = 403,
  message = 'Access denied',
  changed?: unknown,
): asserts condition {
  if (!condition) throw new Problem(status, message, changed)
}
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const token = () => randomBytes(32).toString('hex')
const uuid = z.string().uuid()
const name = z.string().trim().min(1).max(100)
const optional = z.string().trim().max(100).default('')
const profileInput = z.object({
  name,
  nickname: optional,
  location: optional,
  batting: optional,
  bowling: optional,
  playingRole: optional,
  jersey: z.string().trim().max(10).default(''),
  dob: z
    .string()
    .refine((s) => {
      if (!s) return true
      const date = new Date(s)
      return !isNaN(+date) && date <= new Date() && date.toISOString().slice(0, 10) === s
    })
    .default(''),
  visible: z.boolean(),
  photoPublic: z.boolean(),
})
const role = z.enum(['organizer', 'owner', 'captain', 'auctioneer', 'scorer'])
const userFields = 'id,name,email,admin,NOT suspended AS active'
const applications = `SELECT a.id,a.user_id AS "userId",u.name,a.data->>'reason' AS reason,
 COALESCE(a.data->>'note','') AS note,a.status FROM applications a JOIN users u ON u.id=a.user_id`
const roleList = `SELECT event_id AS "eventId",role FROM roles WHERE user_id=$1 ORDER BY event_id,role`
const events = 'SELECT id,name FROM events ORDER BY name'
const guestFields = 'id,name,photo_id,photo_public'
type User = { id: string; name: string; email: string; admin: boolean; active: boolean }
type Row = Record<string, any>
const photoUrl = (row: Row) => (row.photo_id ? '/v1/photos/' + row.photo_id : null)
const guest = (row: Row) => ({
  id: row.id,
  name: row.name,
  photoUrl: photoUrl(row),
  photoPublic: row.photo_public,
})
function profile(row: Row, publicView = false) {
  const { name, nickname, location, batting, bowling, playingRole, jersey, dob } = row.data
  const fields = { name, nickname, location, batting, bowling, playingRole, jersey }
  return {
    ...fields,
    ...(publicView ? {} : { dob }),
    visible: row.visible,
    photoPublic: row.photo_public,
    photoUrl: publicView && !row.photo_public ? null : photoUrl(row),
  }
}
// save keeps an image under a new ID and returns what belongs in the database.
type Save = (bytes: Buffer) => Promise<Picture>
type Context = { db: PoolClient; req: Request; res: Response; user: User | null; save: Save; announce: (room: string) => void }
export type Handler = (ctx: Context) => Promise<unknown>
export type PrivateHandler = (ctx: Context & { user: User }) => Promise<unknown>
export async function audit(db: PoolClient, user: User, action: string, target: string, details: Row = {}) {
  await db.query('INSERT INTO audit(actor_id,action,target_id,details) VALUES ($1,$2,$3,$4)', [
    user.id,
    action,
    target,
    details,
  ])
}
async function manage(db: PoolClient, user: Pick<User, 'id' | 'admin'>, eventId: string) {
  check((await db.query('SELECT id FROM events WHERE id=$1', [eventId])).rowCount, 404, 'Event not found')
  if (!user.admin)
    check(
      (
        await db.query(
          "SELECT 1 FROM roles WHERE event_id=$1 AND user_id=$2 AND role='organizer' FOR SHARE",
          [eventId, user.id],
        )
      ).rowCount,
    )
}
const parsePhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1, parts: 3 },
}).single('photo')
async function readPhoto(req: Request, res: Response) {
  await new Promise<void>((resolve, reject) =>
    parsePhoto(req, res, (e) => (e ? reject(new Problem(400, 'Choose one photo under 4 MB')) : resolve())),
  )
  check(req.file, 400, 'Choose a photo')
  try {
    const input = sharp(req.file.buffer, { limitInputPixels: 24_000_000 })
    const { format } = await input.metadata()
    if (!['jpeg', 'png', 'webp'].includes(format || '')) throw new Error()
    return await input
      .rotate()
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer()
  } catch {
    throw new Problem(400, 'Choose a valid JPEG, PNG or WebP image up to 24 megapixels')
  }
}

// later keeps a hosted server awake for work that outlives the answer.
export function createApp(
  pool: Pool,
  store: Store | null = bucketStore(),
  later: (work: Promise<unknown>) => void = () => {},
  bus: Bus | null = null,
) {
  const app = express()
  const api = express.Router()
  const clientId = process.env.GOOGLE_CLIENT_ID || null
  const google = new OAuth2Client()
  const test = process.env.NODE_ENV === 'test'
  const demo = process.env.CRIC_DEMO === '1' && (test || process.env.NODE_ENV === 'development')
  const cookies = {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/v1',
    secure: process.env.NODE_ENV === 'production',
  }
  const csrfCookie = 'cric_csrf'
  const sessionCookie = 'cric_session'
  app.disable('x-powered-by')
  app.use('/v1', api)
  api.use(
    cookieParser(),
    (req, res, next) => {
      res.set({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      const host = req.get('host')
      if (demo && !test) check(host === 'localhost:5173' || host === '127.0.0.1:5173')
      if (!['GET', 'HEAD'].includes(req.method)) {
        if (!test && req.get('origin')) check(req.get('origin') === req.protocol + '://' + host)
        const sent = req.get('x-csrf-token')
        check(sent && sent === req.cookies[csrfCookie], 403, 'Session changed. Refresh and try again.')
      }
      next()
    },
    express.json({ limit: '32kb' }),
  )

  // Commit before responding, including state changes and their audit records.
  function route(fn: Handler): RequestHandler {
    return async (req, res) => {
      const db = await pool.connect()
      const written: string[] = []
      const moved = new Set<string>()
      const save: Save = async (bytes) => {
        const id = randomUUID()
        if (!store) return new Picture(id, bytes)
        written.push(id)
        await store.put(id, bytes).catch((e) => {
          console.error('The image bucket refused a file: ' + e?.name)
          check(false, 503, 'Images cannot be saved right now. Try again later.')
        })
        return new Picture(id, null)
      }
      let body: unknown
      try {
        await db.query('BEGIN')
        let user: User | null = null
        if (req.cookies[sessionCookie]) {
          const result = await db.query(
            `SELECT ${userFields} FROM users u JOIN sessions s ON s.user_id=u.id
            WHERE s.hash=$1 AND expires_at>now() AND NOT suspended AND ($2 OR subject NOT LIKE 'demo:%') FOR SHARE OF u,s`,
            [digest(req.cookies[sessionCookie]), demo],
          )
          user = result.rows[0] ?? null
        }
        body = await fn({ req, res, db, user, save, announce: (room) => moved.add(room) })
        await db.query('COMMIT')
      } catch (e) {
        await db.query('ROLLBACK')
        // Nothing refers to these now. Do not make the person wait for it.
        for (const id of written)
          later(store!.remove(id).catch(() => console.error('An unused image is still in the bucket: ' + id)))
        throw e
      } finally {
        db.release()
      }
      // Only a saved change is announced. Nobody waits for it, and a room that
      // misses it still asks for itself every few seconds.
      if (bus)
        for (const room of moved)
          later(bus.publish(room).catch(() => console.error('An auction change could not be announced.')))
      // A bucket can be slow, so the database connection is free by now.
      if (body instanceof Picture) {
        const { id, bytes } = body
        const image = bytes ?? (await store?.get(id).catch(() => null))
        check(image, 503, 'This image is not available right now.')
        res.type('image/webp').send(image)
      } else res.json(body ?? { ok: true })
    }
  }
  const auth = (fn: PrivateHandler, admin = false) =>
    route(async (ctx) => {
      const user = ctx.user
      check(user, 401, 'Sign in to continue')
      if (admin) check(user.admin)
      return fn({ ...ctx, user })
    })
  const health = watchHealth(pool, bus)
  // Public, so it says what works and never why something does not.
  api.get('/health', async (_req, res) => {
    const [database, live] = await Promise.all([health.database(), health.live()])
    res.status(database ? 200 : 503).json({ ok: database, database, live })
  })
  registerQuick(api, { route, auth, check, audit, digest })
  registerAuctions(api, { route, auth, audit, check })
  registerTournaments(api, { route, auth, audit, check })
  registerStats(api, { route, auth, audit, check })
  registerEngage(api, { route, auth, check })
  registerLogos(api, { route, auth, audit, check, manage, readPhoto })
  api.get(
    '/session',
    route(async ({ req, res, user }) => {
      const csrf = req.cookies[csrfCookie] || token()
      res.cookie(csrfCookie, csrf, cookies)
      return { user, googleClientId: clientId, demo, csrf }
    }),
  )
  async function login({ db, req, res }: Context, user: User | undefined) {
    check(user?.active, 403, 'Account unavailable')
    const sid = token()
    await db.query('DELETE FROM sessions WHERE hash=$1 OR expires_at<=now()', [
      digest(req.cookies[sessionCookie] || ''),
    ])
    await db.query("INSERT INTO sessions(hash,user_id,expires_at) VALUES ($1,$2,now()+interval '12 hours')", [
      digest(sid),
      user.id,
    ])
    res.cookie(csrfCookie, token(), cookies)
    res.cookie(sessionCookie, sid, { ...cookies, maxAge: 43_200_000 })
    return { user }
  }
  api.post(
    '/auth/demo',
    route(async (ctx) => {
      check(demo, 404, 'Unavailable')
      const identity = z.enum(['player', 'organizer', 'admin', 'other']).parse(ctx.req.body?.identity)
      const result = await ctx.db.query(`SELECT ${userFields} FROM users WHERE subject=$1 FOR SHARE`, [
        'demo:' + identity,
      ])
      return login(ctx, result.rows[0])
    }),
  )
  api.post(
    '/auth/google',
    route(async (ctx) => {
      check(clientId, 503, 'Google Sign-In is not configured')
      const idToken = z.string().min(1).max(8192).parse(ctx.req.body?.credential)
      const ticket = await google.verifyIdToken({ idToken, audience: clientId }).catch(() => null)
      const p = ticket?.getPayload()
      check(p?.sub && p.email && p.email_verified, 401, 'Google Sign-In failed')
      const result = await ctx.db.query(
        `INSERT INTO users(subject,email,name,admin) VALUES ($1,$2,$3,$4)
      ON CONFLICT(subject) DO UPDATE SET email=excluded.email,name=excluded.name,admin=users.admin OR excluded.admin
      RETURNING ${userFields}`,
        ['google:' + p.sub, p.email, p.name || 'Player', p.sub === process.env.CRIC_ADMIN_SUB],
      )
      return login(ctx, result.rows[0])
    }),
  )
  api.post(
    '/logout',
    route(async ({ db, req, res }) => {
      await db.query('DELETE FROM sessions WHERE hash=$1', [digest(req.cookies[sessionCookie] || '')])
      res.clearCookie(sessionCookie, cookies)
      res.clearCookie(csrfCookie, cookies)
    }),
  )
  api.get(
    '/me',
    auth(async ({ db, user }) => {
      const row = (
        await db.query('SELECT data,visible,photo_id,photo_public FROM profiles WHERE user_id=$1', [user.id])
      ).rows[0]
      const application =
        (await db.query(applications + ' WHERE a.user_id=$1 ORDER BY a.created_at DESC LIMIT 1', [user.id]))
          .rows[0] ?? null
      const roles = (await db.query(roleList, [user.id])).rows
      const accessible = user.admin
        ? (await db.query(events)).rows
        : (
            await db.query(
              'SELECT DISTINCT id,name FROM events JOIN roles ON id=event_id WHERE user_id=$1 ORDER BY name',
              [user.id],
            )
          ).rows
      return { profile: row ? profile(row) : null, application, roles, events: accessible }
    }),
  )
  // Consent must refer to the exact image the user reviewed, even across concurrent replacements.
  // Players choose for themselves, so their own choice carries over instead.
  async function confirmPhoto(db: PoolClient, guestId: string, id: string, expected: unknown) {
    const current = await db.query('SELECT photo_id FROM guests WHERE id=$1 AND event_id=$2 FOR UPDATE', [guestId, id])
    check(current.rowCount, 404, 'Record not found')
    check(
      current.rows[0].photo_id && photoUrl(current.rows[0]) === expected,
      409,
      'Photo changed. Review the current image before sharing.',
    )
  }
  api.put(
    '/profile',
    auth(async ({ db, user, req }) => {
      const { visible, photoPublic, ...data } = profileInput.parse(req.body)
      await db.query(
        `INSERT INTO profiles(user_id,data,visible,photo_public) VALUES ($1,$2,$3,$4)
      ON CONFLICT(user_id) DO UPDATE SET data=$2,visible=$3,photo_public=$4`,
        [user.id, data, visible, photoPublic],
      )
    }),
  )
  api.get(
    '/players/:id',
    route(async ({ db, req }) => {
      const row = (
        await db.query(
          'SELECT data,visible,photo_id,photo_public FROM profiles JOIN users ON id=user_id WHERE user_id=$1 AND visible AND NOT suspended',
          [uuid.parse(req.params.id)],
        )
      ).rows[0]
      check(row, 404, 'Player not found')
      return profile(row, true)
    }),
  )
  api.post(
    '/applications',
    auth(async ({ db, user, req }) => {
      const data = z.object({ reason: z.string().trim().min(1).max(1000) }).parse(req.body)
      check(
        !(await db.query("SELECT 1 FROM roles WHERE user_id=$1 AND role='organizer'", [user.id])).rowCount,
        409,
        'Already an organizer',
      )
      const result = await db.query('INSERT INTO applications(user_id,data) VALUES ($1,$2) RETURNING id', [
        user.id,
        data,
      ])
      await accessRequested(db, user, result.rows[0].id)
      return result.rows[0]
    }),
  )
  api.get(
    '/admin',
    auth(async ({ db }) => {
      const users = (
        await db.query(`SELECT ${userFields},
      COALESCE((SELECT json_agg(json_build_object('eventId',event_id,'role',role) ORDER BY event_id,role)
      FROM roles WHERE user_id=users.id),'[]') AS roles FROM users ORDER BY name`)
      ).rows
      return {
        users,
        events: (await db.query(events)).rows,
        applications: (await db.query(applications + ' ORDER BY a.created_at DESC')).rows,
        audit: (
          await db.query(`SELECT action,created_at AS "createdAt",actor_id AS actor,target_id AS target,details
        FROM audit ORDER BY created_at DESC LIMIT 100`)
        ).rows,
        live: await health.live(),
        emails: await stuckEmails(db),
      }
    }, true),
  )
  api.post(
    '/admin/emails/:id',
    auth(async ({ db, user, req }) => {
      const id = uuid.parse(req.params.id)
      check(mailReady(), 409, 'Email is not set up on this server.')
      const outcome = await sendAgain(db, id)
      check(outcome !== 'missing', 404, 'Email not found')
      check(outcome !== 'unwanted', 409, 'This email is not needed any more.')
      if (outcome === 'queued') await audit(db, user, 'Email sent again', id)
    }, true),
  )
  api.post(
    '/admin/applications/:id',
    auth(async ({ db, user, req }) => {
      const id = uuid.parse(req.params.id)
      const { status, note, eventId } = z
        .object({
          status: z.enum(['approved', 'rejected']),
          note: z.string().trim().max(1000).default(''),
          eventId: z.string().default(''),
        })
        .parse(req.body)
      const row = (await db.query('SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id])).rows[0]
      check(row, 404, 'Request not found')
      check(row.user_id !== user.id)
      if (row.status !== 'pending') {
        check(
          row.status === status && row.data.eventId === eventId && row.data.note === note,
          409,
          'Request already reviewed',
        )
        return
      }
      if (status === 'approved') {
        await manage(db, user, uuid.parse(eventId))
        check(
          (
            await db.query('UPDATE users SET organizer=true WHERE id=$1 AND NOT suspended RETURNING id', [
              row.user_id,
            ])
          ).rowCount,
          409,
          'Account unavailable',
        )
        await db.query(
          "INSERT INTO roles(user_id,event_id,role) VALUES ($1,$2,'organizer') ON CONFLICT DO NOTHING",
          [row.user_id, eventId],
        )
      }
      await db.query('UPDATE applications SET status=$1,data=$2 WHERE id=$3', [
        status,
        { ...row.data, note, eventId },
        id,
      ])
      await audit(db, user, 'Organizer ' + status, id, {
        eventId,
        note,
        userId: row.user_id,
        ...changed({ status: 'pending' }, { status }),
      })
      await requestReviewed(db, id)
      // The review note stays inside the account page, never in an email.
      await tellAccount(db, user.id, row.user_id, {
        key: 'organizer:' + id,
        title: status === 'approved' ? 'You are now an organizer' : 'Organizer request not approved',
        body: status === 'approved' ? 'You can create and run tournaments.' : 'Open your account to read the reason.',
        path: 'organizer',
      })
    }, true),
  )
  api.put(
    '/admin/users/:id',
    auth(async ({ db, user, req }) => {
      const id = uuid.parse(req.params.id)
      check(id !== user.id)
      const input = z
        .union([
          z.strictObject({ active: z.boolean() }),
          z.strictObject({ eventId: uuid, role, grant: z.boolean() }),
        ])
        .parse(req.body)
      const target = (await db.query('SELECT suspended,admin FROM users WHERE id=$1 FOR UPDATE', [id]))
        .rows[0]
      check(target, 404, 'Account not found')
      check(!target.admin)
      if ('active' in input) {
        if (target.suspended === !input.active) return
        await db.query('UPDATE users SET suspended=$1 WHERE id=$2', [!input.active, id])
        if (!input.active) await db.query('DELETE FROM sessions WHERE user_id=$1', [id])
        await audit(db, user, input.active ? 'Account restored' : 'Account suspended', id, changed({ active: !input.active }, input))
      } else {
        // Registrations hold this lock while they alert the current organizers.
        if (input.role === 'organizer')
          await db.query('SELECT 1 FROM tournaments WHERE event_id=$1 FOR UPDATE', [input.eventId])
        await manage(db, user, input.eventId)
        check(!input.grant || !target.suspended, 409, 'Account unavailable')
        const result = await db.query(
          input.grant
            ? 'INSERT INTO roles(user_id,event_id,role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING'
            : 'DELETE FROM roles WHERE user_id=$1 AND event_id=$2 AND role=$3',
          [id, input.eventId, input.role],
        )
        // Deleting a tournament takes its roles, so someone can be an organizer
        // without one. Revoking still ends that.
        if (!result.rowCount && (input.grant || input.role !== 'organizer')) return
        if (input.role === 'organizer')
          await db.query(
            "UPDATE users SET organizer=EXISTS(SELECT 1 FROM roles WHERE user_id=$1 AND role='organizer') WHERE id=$1",
            [id],
          )
        if (result.rowCount && !input.grant && input.role === 'organizer') await organizerRemoved(db, input.eventId, id)
        await audit(db, user, input.grant ? 'Role granted' : 'Role revoked', id, {
          ...input,
          ...changed(
            { role: !input.grant && result.rowCount ? input.role : null },
            { role: input.grant ? input.role : null },
          ),
        })
      }
    }, true),
  )

  const guests = '/events/:eventId/guests'
  api.get(
    guests,
    auth(async ({ db, user, req }) => {
      const eventId = uuid.parse(req.params.eventId)
      await manage(db, user, eventId)
      return (
        await db.query(`SELECT ${guestFields} FROM guests WHERE event_id=$1 ORDER BY name,id`, [eventId])
      ).rows.map(guest)
    }),
  )
  api.post(
    guests,
    auth(async ({ db, user, req }) => {
      const eventId = uuid.parse(req.params.eventId)
      await manage(db, user, eventId)
      const input = name.parse(req.body?.name)
      const key = req.get('Idempotency-Key')
      const fingerprint = digest(JSON.stringify([eventId, input]))
      if (key) {
        check(key.length <= 128, 400, 'Invalid request key')
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id + key])
        const prior = (
          await db.query('SELECT digest,result FROM requests WHERE user_id=$1 AND key=$2', [user.id, key])
        ).rows[0]
        if (prior) {
          check(prior.digest === fingerprint, 409, 'Request key already used')
          return prior.result
        }
      }
      const result = guest(
        (
          await db.query(`INSERT INTO guests(event_id,name) VALUES ($1,$2) RETURNING ${guestFields}`, [
            eventId,
            input,
          ])
        ).rows[0],
      )
      if (key)
        await db.query('INSERT INTO requests(user_id,key,digest,result) VALUES ($1,$2,$3,$4)', [
          user.id,
          key,
          fingerprint,
          result,
        ])
      await audit(db, user, 'Guest added', result.id, { eventId })
      return result
    }),
  )
  api.patch(
    guests + '/:id',
    auth(async ({ db, user, req }) => {
      const { eventId, id } = z.object({ eventId: uuid, id: uuid }).parse(req.params)
      // Presenting a player updates this row, so an auction cannot start in between.
      await db.query('SELECT 1 FROM auctions WHERE event_id=$1 FOR SHARE', [eventId])
      await manage(db, user, eventId)
      const data = z.object({ name, photoPublic: z.boolean().optional() }).parse(req.body)
      if (await auctionRunning(db, eventId)) {
        const { rowCount } = await db.query('SELECT 1 FROM guests WHERE id=$1 AND event_id=$2 AND name<>$3', [id, eventId, data.name])
        check(!rowCount, 409, 'The auction is running. Names can change when it has ended.')
      }
      // Without it only the name changes.
      if (data.photoPublic) await confirmPhoto(db, id, eventId, req.body.photoUrl)
      const old = (
        await db.query('SELECT name,photo_public FROM guests WHERE id=$1 AND event_id=$2 FOR UPDATE', [id, eventId])
      ).rows[0]
      const row = (
        await db.query(
          `UPDATE guests SET name=$1,photo_public=COALESCE($2,photo_public) AND photo_id IS NOT NULL
      WHERE id=$3 AND event_id=$4 RETURNING ${guestFields}`,
          [data.name, data.photoPublic ?? null, id, eventId],
        )
      ).rows[0]
      check(row, 404, 'Guest not found')
      await audit(db, user, 'Guest updated', id, {
        eventId,
        about: row.name,
        ...changed(
          { name: old.name, photoPublic: old.photo_public },
          { name: row.name, photoPublic: row.photo_public },
        ),
      })
      return guest(row)
    }),
  )
  const changePhoto = auth(async ({ db, user, req, res, save }) => {
    const eventId = req.params.eventId ? uuid.parse(req.params.eventId) : null
    const id = eventId ? uuid.parse(req.params.id) : user.id
    if (eventId) await manage(db, user, eventId)
    const file = req.method === 'POST' ? await save(await readPhoto(req, res)) : null
    const image = [file?.id ?? null, file?.bytes ?? null]
    const result = eventId
      ? await db.query(
          'UPDATE guests SET photo_id=$1,photo=$2,photo_public=false WHERE id=$3 AND event_id=$4 RETURNING photo_id',
          [...image, id, eventId],
        )
      : await db.query('UPDATE profiles SET photo_id=$1,photo=$2 WHERE user_id=$3 RETURNING photo_id', [...image, id])
    check(result.rowCount, 404, eventId ? 'Guest not found' : 'Save your profile first')
    if (eventId) await audit(db, user, file ? 'Guest photo saved' : 'Guest photo removed', id, { eventId })
    return { photoUrl: photoUrl(result.rows[0]) }
  })
  for (const path of ['/profile/photo', guests + '/:id/photo']) {
    api.post(path, changePhoto)
    api.delete(path, changePhoto)
  }
  api.get(
    '/photos/:id',
    route(async ({ db, user, req }) => {
      const result = await db.query(
        `SELECT photo_id,photo FROM profiles JOIN users ON id=user_id
      WHERE photo_id=$1 AND NOT suspended AND (user_id=$2 OR (visible AND photo_public))
      UNION ALL SELECT photo_id,photo FROM guests g WHERE photo_id=$1 AND
      (photo_public OR $3 OR EXISTS(SELECT 1 FROM roles r WHERE r.user_id=$2 AND r.event_id=g.event_id AND r.role='organizer'))`,
        [uuid.parse(req.params.id), user?.id ?? null, user?.admin ?? false],
      )
      check(result.rowCount, 404, 'Photo not found')
      return new Picture(result.rows[0].photo_id, result.rows[0].photo)
    }),
  )
  api.use((_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })
  const errors: ErrorRequestHandler = (err, req, res, _next) => {
    // A handler may have allowed caching before it failed.
    res.set('Cache-Control', 'private, no-store')
    if (err instanceof Problem) res.status(err.status).json({ error: err.message, changed: err.changed })
    else if (err instanceof z.ZodError || err.status === 400 || err.status === 413)
      res.status(400).json({ error: 'Check the submitted fields' })
    else if (['23503', '23505', '40001', '40P01', '55P03'].includes(err.code))
      res.status(409).json({ error: 'Conflicting update. Refresh and try again.' })
    else {
      // Say where it failed, never the message, which can repeat personal data.
      const place = String(err?.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 4)
      console.error(`Failed: ${req.method} ${req.route?.path ?? ''} ${err?.code ?? err?.name}`, ...place)
      res.status(500).json({ error: 'Unable to process this request' })
    }
  }
  api.use(errors)
  return app
}
