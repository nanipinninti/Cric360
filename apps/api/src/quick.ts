import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { RequestHandler, Router } from 'express'
import { z } from 'zod'
import { battingFirst, lineupsOf, entered, validateTeam, readScore, score, type Change, type Match, type Setup } from '../../../packages/contracts/src/quick.ts'
import type { Handler, PrivateHandler, audit, check } from './app.js'
import { changed } from './changed.js'
import { logoUrl } from './logos.js'
import { matchMoved } from './notify.js'

type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  audit: typeof audit
  check: typeof check
  digest: (s: string) => string
}
type Context = Parameters<Handler>[0]
const uuid = z.string().uuid()
// How much of the score the person had seen when they chose to delete it.
export const deletion = z.strictObject({ changes: z.number().int().nonnegative() })
export async function unchanged(db: Context['db'], id: string, seen: number, ensure: typeof check) {
  const { count } = (await db.query('SELECT count(*)::int AS count FROM quick_changes WHERE match_id=$1', [id])).rows[0]
  ensure(count === seen, 409, 'The score changed. Check the match again before deleting it.')
  return count as number
}
// For the activity record.
export const versus = (setup: Setup) => setup.teams.map((t) => t.name).join(' v ')
export const tossText = ({ teams, toss }: Setup) =>
  toss ? `${teams[toss.winner].name} chose to ${toss.chose}` : null
// The caller holds the match lock and has taken it out of its tournament.
export async function removeMatch(db: Context['db'], id: string) {
  for (const table of ['match_awards', 'match_players', 'quick_codes', 'quick_scorers', 'quick_changes'])
    await db.query(`DELETE FROM ${table} WHERE match_id=$1`, [id])
  await db.query('DELETE FROM quick_matches WHERE id=$1', [id])
}

// This projection also serves anonymous spectators. Never select creator or scorer
// identities, invitation fields, or the idempotency key into the public response.
// Fixture authority follows the event role even when the original creator changes.
const manages = `CASE WHEN f.quick_id IS NULL THEN COALESCE(m.creator_id=$1,false)
  ELSE r.user_id IS NOT NULL END`
const projection = `
  SELECT m.id, m.setup,
    ${manages} AS owner,
    CASE WHEN f.quick_id IS NOT NULL THEN
      jsonb_build_array(${logoUrl('f.event_id', 'f.home')},${logoUrl('f.event_id', 'f.away')}) END AS logos,
    ($2::boolean OR ${manages} OR s.user_id IS NOT NULL) AS "canScore",
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', c.change_id, 'index', c.ball_index, 'ball', c.ball
      ) ORDER BY c.revision) FROM quick_changes c WHERE c.match_id=m.id), '[]') AS changes
  FROM quick_matches m
  LEFT JOIN tournament_fixtures f ON f.quick_id=m.id
  LEFT JOIN roles r ON r.event_id=f.event_id AND r.user_id=$1 AND r.role='organizer'
  LEFT JOIN quick_scorers s ON s.match_id=m.id AND s.user_id=$1`

// Every mutation takes the same lock. Read after the lock in a separate
// statement so even a waiting transaction sees the preceding commit.
export async function lockMatch(ctx: Parameters<PrivateHandler>[0], check: Services['check'], manager = false) {
  const id = uuid.parse(ctx.req.params.id)
  const result = await ctx.db.query('SELECT creator_id FROM quick_matches WHERE id=$1 FOR UPDATE', [id])
  check(result.rowCount, 404, 'Match not found')
  if (!ctx.user.admin) {
    const fixture = await ctx.db.query('SELECT event_id FROM tournament_fixtures WHERE quick_id=$1', [id])
    if (fixture.rowCount) {
      const grant = await ctx.db.query(
        "SELECT 1 FROM roles WHERE event_id=$1 AND user_id=$2 AND role='organizer' FOR SHARE",
        [fixture.rows[0].event_id, ctx.user.id],
      )
      if (manager) check(grant.rowCount)
    } else if (manager) check(result.rows[0].creator_id === ctx.user.id)
  }
  return id
}

export function registerQuick(api: Router, services: Services) {
  const { route, auth, audit, digest } = services
  const check: Services['check'] = services.check
  const matchPath = '/quick/:id'

  function validate(setup: Setup, changes: Change[]) {
    try {
      score(setup, changes)
    } catch (error) {
      check(false, 400, error instanceof Error ? error.message : 'Invalid match data')
    }
  }

  async function read({ db, user }: Context, id: string) {
    const result = await db.query<Match>(projection + ' WHERE m.id=$3', [
      user?.id ?? null,
      user?.admin ?? false,
      id,
    ])
    check(result.rowCount, 404, 'Match not found')
    return result.rows[0]
  }

  const locked = (ctx: Parameters<PrivateHandler>[0], manager = false) => lockMatch(ctx, check, manager)

  api.get(
    '/quick-squads',
    auth(async ({ db, user }) => {
      const saved = await db.query('SELECT team FROM quick_squads WHERE owner_id=$1 ORDER BY name', [user.id])
      return saved.rows.map(row => row.team)
    }),
  )
  api.put(
    '/quick-squads',
    auth(async ({ db, user, req }) => {
      try {
        validateTeam(req.body)
      } catch (error) {
        check(false, 400, error instanceof Error ? error.message : 'Invalid squad')
      }
      await db.query(
        'INSERT INTO quick_squads(owner_id,name,team) VALUES($1,$2,$3) ON CONFLICT(owner_id,name) DO UPDATE SET team=excluded.team',
        [user.id,req.body.name,req.body],
      )
      return req.body
    }),
  )
  api.get(
    '/quick',
    auth(async ({ db, user }) => {
      const result = await db.query<Match>(
        projection + ` WHERE ${manages} OR s.user_id IS NOT NULL ORDER BY m.created_at DESC,m.id`,
        [user.id, user.admin],
      )
      return result.rows
    }),
  )
  api.get(
    matchPath,
    route((ctx) => read(ctx, uuid.parse(ctx.req.params.id))),
  )
  api.post(
    '/quick',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const key = uuid.parse(req.get('Idempotency-Key'))
      const setup: Setup = req.body
      validate(setup, [])
      check(setup.noResult === undefined, 400, 'A new match cannot have ended already.')
      const created = await db.query(
        'INSERT INTO quick_matches(creator_id,request_key,setup) VALUES($1,$2,$3) ON CONFLICT (creator_id,request_key) DO NOTHING RETURNING id',
        [user.id, key, setup],
      )
      if (created.rowCount) {
        const id = created.rows[0].id
        await audit(db, user, 'Quick match created', id)
        return read(ctx, id)
      }
      const prior = await db.query(
        'SELECT id,setup FROM quick_matches WHERE creator_id=$1 AND request_key=$2',
        [user.id, key],
      )
      // The toss or the end of the match may have followed since the first attempt.
      const { toss: _, noResult: ___, ...original } = prior.rows[0].setup as Setup
      const { toss: __, ...repeated } = setup
      check(isDeepStrictEqual(original, repeated), 409, 'Request key already used')
      return read(ctx, prior.rows[0].id)
    }),
  )

  api.post(
    matchPath + '/changes',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const id = await locked(ctx)
      const match = await read(ctx, id)
      check(match.canScore)
      const { revision, first, players, change } = z
        .strictObject({
          revision: z.number().int().nonnegative(),
          first: z.number().int().min(0).max(1).default(0),
          players: z.array(z.array(z.string())).length(2).optional(),
          change: z.strictObject({
            id: uuid,
            index: z.number().int().nonnegative(),
            ball: z.record(z.string(), z.unknown()),
          }),
        })
        .parse(req.body) as { revision: number; first: number; players?: string[][]; change: Change }
      change.id = change.id.toLowerCase()
      const old = match.changes.find((c) => c.id === change.id)
      if (old) {
        check(isDeepStrictEqual(old, change), 409, 'Delivery key already used')
        return match
      }
      check(
        revision === match.changes.length,
        409,
        'Score changed. Review the latest scorecard before retrying.',
      )
      // Bowlers and batters are positions, so a delivery recorded before the
      // toss was known would be credited to the wrong team.
      check(
        revision > 0 || first === battingFirst(match.setup),
        409,
        'The toss changed who bats first. Review the match before scoring.',
      )
      check(
        revision > 0 || !players || isDeepStrictEqual(players, lineupsOf(match.setup)),
        409,
        'The lineups changed. Review the match before scoring.',
      )
      const before = readScore(match.setup, match.changes)
      check(
        match.setup.noResult === undefined || change.index < entered(match.setup, match.changes).length,
        409,
        'This match ended without a result. The organizer can resume it.',
      )
      match.changes.push(change)
      validate(match.setup, match.changes)
      await db.query(
        'INSERT INTO quick_changes(match_id,revision,actor_id,change_id,ball_index,ball) VALUES($1,$2,$3,$4,$5,$6)',
        [id, revision + 1, user.id, change.id, change.index, change.ball],
      )
      await matchMoved(
        db,
        user.id,
        id,
        match.setup.teams.map((t) => t.name),
        before,
        readScore(match.setup, match.changes),
      )
      return match
    }),
  )

  api.delete(
    matchPath,
    auth(async (ctx) => {
      const { db, user } = ctx
      const { changes } = deletion.parse(ctx.req.body)
      const wanted = uuid.parse(ctx.req.params.id)
      // Already gone, so a repeated request has nothing to add.
      if (!(await db.query('SELECT 1 FROM quick_matches WHERE id=$1', [wanted])).rowCount) return { id: wanted }
      const id = await locked(ctx, true)
      const fixture = await db.query('SELECT 1 FROM tournament_fixtures WHERE quick_id=$1', [id])
      check(!fixture.rowCount, 409, 'Delete this match on its tournament page.')
      await unchanged(db, id, changes, check)
      // Their link would open nothing.
      await db.query(
        'DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE path=$1)',
        ['card/' + id],
      )
      await db.query('DELETE FROM notifications WHERE path=$1', ['card/' + id])
      await removeMatch(db, id)
      await audit(db, user, 'Quick match deleted', id, { changes })
      return { id }
    }),
  )

  // It decides whose innings every delivery belongs to, so the first one fixes it.
  api.post(
    matchPath + '/toss',
    auth(async (ctx) => {
      const id = await locked(ctx)
      const match = await read(ctx, id)
      check(match.canScore)
      const toss = z
        .strictObject({ winner: z.union([z.literal(0), z.literal(1)]), chose: z.enum(['bat', 'bowl']) })
        .parse(ctx.req.body)
      if (isDeepStrictEqual(match.setup.toss, toss)) return match
      check(!match.changes.length, 409, 'This match has started, so the toss cannot change.')
      const before = match.setup
      match.setup = { ...before, toss }
      validate(match.setup, [])
      await ctx.db.query('UPDATE quick_matches SET setup=$1 WHERE id=$2', [match.setup, id])
      await audit(ctx.db, ctx.user, before.toss ? 'Toss changed' : 'Toss recorded', id, {
        about: versus(before),
        ...changed({ toss: tossText(before) }, { toss: tossText(match.setup) }),
      })
      return match
    }),
  )

  // Bad light or rain. The score so far stays, and it can go on later.
  api.post(
    matchPath + '/no-result',
    auth(async (ctx) => {
      const id = await locked(ctx, true)
      const match = await read(ctx, id)
      const { changes, reason } = z
        .strictObject({ changes: z.number().int().nonnegative(), reason: z.string().trim().max(80).nullable() })
        .parse(ctx.req.body)
      const { noResult, ...setup } = match.setup
      if (reason === (noResult ?? null)) return match
      const before = readScore(match.setup, match.changes)
      check(changes === match.changes.length, 409, 'The score changed. Check the match again before ending it.')
      check(
        reason === null || !before.result || before.abandoned,
        409,
        'This match already has a result. Correct the score instead.',
      )
      match.setup = reason === null ? setup : { ...setup, noResult: reason }
      // No delivery is new, so older matches keep their overs here too.
      const after = readScore(match.setup, match.changes)
      await ctx.db.query('UPDATE quick_matches SET setup=$1 WHERE id=$2', [match.setup, id])
      await matchMoved(
        ctx.db,
        ctx.user.id,
        id,
        match.setup.teams.map((t) => t.name),
        before,
        after,
      )
      await audit(ctx.db, ctx.user, reason === null ? 'Match resumed' : 'Match ended without a result', id, {
        about: versus(match.setup),
        ...changed({ noResult: noResult ?? null }, { noResult: reason }),
      })
      return match
    }),
  )

  api.post(
    matchPath + '/code',
    auth(async (ctx) => {
      const id = await locked(ctx, true)
      const code = randomBytes(5).toString('hex').toUpperCase()
      await ctx.db.query(
        `INSERT INTO quick_codes(match_id,digest,expires_at)
      VALUES($1,$2,clock_timestamp()+interval '15 minutes')
      ON CONFLICT(match_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,attempts_left=5`,
        [id, digest(code)],
      )
      await audit(ctx.db, ctx.user, 'Scoring code issued', id)
      return { code }
    }),
  )
  api.delete(
    matchPath + '/code',
    auth(async (ctx) => {
      const id = await locked(ctx, true)
      await ctx.db.query('DELETE FROM quick_codes WHERE match_id=$1', [id])
      const scorers = (
        await ctx.db.query<{ name: string }>(
          `WITH gone AS (DELETE FROM quick_scorers WHERE match_id=$1 RETURNING user_id)
           SELECT name FROM gone JOIN users ON id=user_id ORDER BY name`,
          [id],
        )
      ).rows.map((u) => u.name)
      const match = await read(ctx, id)
      await audit(ctx.db, ctx.user, 'Scorer access revoked', id, {
        about: versus(match.setup),
        ...changed({ scorers }, { scorers: [] }),
      })
      return match
    }),
  )
  api.post(
    matchPath + '/join',
    auth(async (ctx) => {
      const { db, user, req, res } = ctx
      const code = z.string().trim().min(1).max(64).parse(req.body?.code).toUpperCase()
      const id = await locked(ctx)
      check(!(await read(ctx, id)).canScore, 403, 'You already have scoring access')
      const accepted = await db.query(
        `DELETE FROM quick_codes WHERE match_id=$1 AND digest=$2
      AND attempts_left>0 AND expires_at>clock_timestamp()`,
        [id, digest(code)],
      )
      if (!accepted.rowCount) {
        // Returning a denial instead of throwing commits the attempt counter.
        await db.query(
          'UPDATE quick_codes SET attempts_left=attempts_left-1 WHERE match_id=$1 AND attempts_left>0',
          [id],
        )
        res.status(403)
        return { error: 'Invalid or expired code. Ask the creator for a new code.' }
      }
      await db.query('INSERT INTO quick_scorers(match_id,user_id) VALUES($1,$2)', [id, user.id])
      const match = await read(ctx, id)
      await audit(db, user, 'Scorer joined', id, {
        about: versus(match.setup),
        ...changed({ access: null }, { access: 'scorer' }),
      })
      return match
    }),
  )
}
