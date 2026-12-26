import { isDeepStrictEqual } from 'node:util'
import type { RequestHandler, Router } from 'express'
import { z } from 'zod'
import { score, type Setup, type Team } from '../../../packages/contracts/src/quick.ts'
import {
  formats,
  summarize,
  type Acquisition,
  type Entry,
  type Game,
  type Lineups,
  type Person,
  type Summary,
  type Tournament,
} from '../../../packages/contracts/src/tournament.ts'
import { entriesReviewed, entryReceived, fixtureScheduled, playerAdded } from './notify.js'
import { logoUrl } from './logos.js'
import type { Handler, PrivateHandler, audit, check } from './app.js'
import { auctionRunning, playerPhoto } from './auctionState.js'

type Context = Parameters<Handler>[0]
type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  audit: typeof audit
  check: typeof check
}
const uuid = z.string().uuid().toLowerCase()
const label = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^\p{Cc}]+$/u)
    .normalize()
const length = z.number().int().min(1).max(50)
const creation = z.strictObject({
  name: label(80),
  format: z.enum(formats),
  overs: length,
})
const roster = z
  .array(label(50))
  .max(15)
  .refine((names) => new Set(names.map((n) => n.toLowerCase())).size === names.length)
const submission = z.strictObject({
  kind: z.enum(['player', 'team']),
  name: label(50),
  // Only someone without an account has to give one.
  email: z.string().trim().max(254).email().toLowerCase().optional(),
  players: roster,
  // Asks to count this entry's matches in the signed-in player's statistics.
  link: z.boolean().optional(),
  // An organizer picks someone's public profile. Its own name is used.
  person: uuid.optional(),
})
const side = z.array(uuid).min(2).max(15)
const names = z.array(z.string().min(1).max(50)).min(2).max(15)
const fixture = z.strictObject({
  reviewedNames: z.strictObject({ home: names, away: names }).optional(),
  lineups: z.strictObject({ home: side, away: side }).optional(),
  home: uuid,
  away: uuid,
  startsAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .pipe(z.date()),
  stage: label(50),
  knockout: z.boolean(),
  // Leave this out to use the tournament's own number.
  overs: length.optional(),
})
const summary = `
  SELECT t.event_id AS id,e.name,t.format,t.overs,t.open,${logoUrl('t.event_id')} AS "logoUrl",
    EXISTS(SELECT 1 FROM auctions a WHERE a.event_id=t.event_id) AS auction,
    ($2::boolean OR EXISTS(SELECT 1 FROM roles WHERE user_id=$1 AND event_id=t.event_id AND role='organizer')) AS manager
  FROM tournaments t JOIN events e ON t.event_id=e.id`

// Both reads and writes hold the tournament lock shared with auction commands.
async function acquisitions(db: Context['db'], event: string, freeze = false) {
  return (
    await db.query<Acquisition>(
      `SELECT s.player_id AS id,s.team_id AS "teamId",g.name,(s.lot_id IS NULL AND NOT s.assigned) AS retained
     FROM auction_sales s JOIN tournament_entries e ON e.event_id=s.event_id AND e.id=s.player_id
     JOIN guests g ON g.event_id=e.event_id AND g.id=e.guest_id
     WHERE s.event_id=$1 ORDER BY s.version ${freeze ? 'FOR SHARE OF g' : ''}`,
      [event],
    )
  ).rows
}

async function canCreate({ db, user }: Context) {
  return (
    !!user &&
    (user.admin || !!(await db.query('SELECT 1 FROM users WHERE id=$1 AND organizer', [user.id])).rowCount)
  )
}

export function registerTournaments(api: Router, services: Services) {
  const { route, auth, audit } = services
  const check: Services['check'] = services.check
  const root = '/tournaments'
  const path = root + '/:id'

  // A single event lock orders registration against closure, and serializes
  // competing reviewers and kickoff collisions without locking other events.
  async function lock(ctx: Context, manager: boolean) {
    const { db, req, user } = ctx
    const id = uuid.parse(req.params.id)
    const row = (
      await db.query(
        'SELECT event_id AS id,open,creator_id,overs,format FROM tournaments WHERE event_id=$1 FOR UPDATE',
        [id],
      )
    ).rows[0]
    check(row, 404, 'Tournament not found')
    row.manager =
      !!user &&
      (user.admin ||
        !!(
          await db.query(
            "SELECT 1 FROM roles WHERE event_id=$1 AND user_id=$2 AND role='organizer' FOR SHARE",
            [id, user.id],
          )
        ).rowCount)
    if (manager) check(row.manager)
    return row
  }

  const settled = async (db: Context['db'], id: string) =>
    check(
      !(await auctionRunning(db, id)),
      409,
      'The auction is running. Make changes in the auction room, or here when it has ended.',
    )

  // The two sides of a match as they stand now, checked for scoring.
  async function squads(
    db: Context['db'],
    event: string,
    { home, away, lineups, reviewedNames }: { home: string; away: string; lineups?: Lineups; reviewedNames?: Lineups },
  ): Promise<[Team, Team]> {
    const auction = (await db.query('SELECT finished FROM auctions WHERE event_id=$1', [event])).rows[0]
    const teams = (
      await db.query<Team & { id: string }>(
        `SELECT id,name,players FROM tournament_entries
       WHERE event_id=$1 AND kind='team' AND status='approved' AND id IN ($2,$3)`,
        [event, home, away],
      )
    ).rows
    check(teams.length === 2, 400, 'Choose approved teams from this tournament.')
    if (auction) {
      check(auction.finished, 409, 'Finish the auction before scheduling a new fixture.')
      check(lineups && reviewedNames, 400, 'Select and confirm both auction lineups.')
    } else check(!lineups && !reviewedNames, 400, 'This tournament has no auction.')
    const pool = lineups ? await acquisitions(db, event, true) : []
    const lineup = (id: string, selected?: string[]): Team => {
      const { name, players } = teams.find((t) => t.id === id)!
      if (!selected) {
        check(players.length >= 2, 400, name + ' needs at least two players. Add them in the organizer desk.')
        return { name, players }
      }
      const squad = new Map(pool.filter((p) => p.teamId === id).map((p) => [p.id, p.name]))
      check(squad.size >= 2, 400, name + ' needs at least two sold or retained players.')
      check(
        new Set(selected).size === selected.length && selected.every((pid) => squad.has(pid)),
        400,
        'Choose different players from the auction squad for ' + name + '.',
      )
      return { name, players: selected.map((pid) => squad.get(pid)!) }
    }
    const sides: [Team, Team] = [lineup(home, lineups?.home), lineup(away, lineups?.away)]
    // Compare only after membership validation. A renamed guest must be
    // reviewed again. A repeated request compares the frozen match instead.
    if (reviewedNames)
      check(
        isDeepStrictEqual(reviewedNames.home, sides[0].players) &&
          isDeepStrictEqual(reviewedNames.away, sides[1].players),
        409,
        'Player names changed. Review the updated lineups before confirming.',
      )
    return sides
  }
  function playable(setup: Setup) {
    try {
      score(setup, [])
    } catch (error) {
      check(false, 400, error instanceof Error ? error.message : 'Invalid match lineup')
    }
  }
  // Counts the match for everyone in it who asked for that.
  const linkPlayers = (db: Context['db'], event: string, match: string, lineups: Lineups, except: string[] = []) =>
    db.query(
      `INSERT INTO match_players(match_id,side,slot,user_id)
         SELECT $1,p.side,p.slot-1,e.user_id
         FROM (SELECT 0 AS side,h.id,h.slot FROM unnest($3::uuid[]) WITH ORDINALITY h(id,slot)
           UNION ALL SELECT 1,a.id,a.slot FROM unnest($4::uuid[]) WITH ORDINALITY a(id,slot)) p
         JOIN tournament_entries e ON e.id=p.id AND e.event_id=$2 AND e.user_id IS NOT NULL
           AND NOT e.id=ANY($5::uuid[]) ON CONFLICT DO NOTHING`,
      [match, event, lineups.home, lineups.away, except],
    )

  // Returns the guest record that an accepted player gets.
  async function accept(db: Context['db'], event: string, entry: { kind: string; name: string }) {
    if (entry.kind === 'team') {
      const taken = await db.query(
        `SELECT 1 FROM tournament_entries WHERE event_id=$1 AND kind='team' AND status='approved' AND lower(name)=lower($2)`,
        [event, entry.name],
      )
      check(!taken.rowCount, 409, 'A team with this name is already in the tournament.')
      return null
    }
    return (
      await db.query('INSERT INTO guests(event_id,name) VALUES($1,$2) RETURNING id', [event, entry.name])
    ).rows[0].id as string
  }

  api.get(
    root,
    route(async (ctx) => {
      const { db, user } = ctx
      return {
        canCreate: await canCreate(ctx),
        items: (
          await db.query<Summary>(summary + ' ORDER BY e.name,t.event_id', [user?.id ?? null, !!user?.admin])
        ).rows,
      }
    }),
  )

  api.post(
    root,
    auth(async (ctx) => {
      const { db, user, req } = ctx
      check(await canCreate(ctx), 403, 'Only verified organizers and administrators can create tournaments.')
      const key = uuid.parse(req.get('Idempotency-Key'))
      const data = creation.parse(req.body)
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['tournament:' + user.id + key])
      const previous = (
        await db.query(
          'SELECT e.id,e.name,t.format,t.overs FROM tournaments t JOIN events e ON e.id=t.event_id WHERE creator_id=$1 AND request_key=$2',
          [user.id, key],
        )
      ).rows[0]
      if (previous) {
        const { id, ...original } = previous
        check(isDeepStrictEqual(data, original), 409, 'Request key already used')
        return { id }
      }
      const { id } = (
        await db.query('INSERT INTO events(name,owner_id) VALUES($1,$2) RETURNING id', [data.name, user.id])
      ).rows[0]
      await db.query(
        'INSERT INTO tournaments(event_id,creator_id,request_key,format,overs) VALUES($1,$2,$3,$4,$5)',
        [id, user.id, key, data.format, data.overs],
      )
      if (!user.admin)
        await db.query("INSERT INTO roles(event_id,user_id,role) VALUES($1,$2,'organizer')", [id, user.id])
      await audit(db, user, 'Tournament created', id)
      return { id }
    }),
  )

  api.get(
    path,
    route(async ({ db, req, user }): Promise<Tournament> => {
      const id = uuid.parse(req.params.id)
      const event = (
        await db.query<Summary>(summary + ' WHERE t.event_id=$3 FOR SHARE OF t', [
          user?.id ?? null,
          !!user?.admin,
          id,
        ])
      ).rows[0]
      check(event, 404, 'Tournament not found')
      if (event.auction && event.manager && !user?.admin)
        event.manager = !!(await db.query('SELECT 1 FROM users WHERE id=$1 AND organizer', [user?.id]))
          .rowCount
      const auctionFinished =
        event.auction &&
        !!(await db.query('SELECT 1 FROM auctions WHERE event_id=$1 AND finished', [id])).rowCount
      const auctionRuns = event.auction && (await auctionRunning(db, id))
      const entries = event.manager
        ? (
            await db.query<Entry>(
              `SELECT e.id,e.kind,COALESCE(g.name,e.name) AS name,e.email,e.players,e.status,e.guest_id AS "guestId",e.category_id AS "categoryId",${playerPhoto}
       FROM tournament_entries e LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
       WHERE e.event_id=$1 ORDER BY e.status,3,e.id`,
              [id],
            )
          ).rows
        : []
      const categories = event.manager
        ? (
            await db.query<Tournament['categories'][number]>(
              'SELECT id,name FROM tournament_categories WHERE event_id=$1 ORDER BY lower(name)',
              [id],
            )
          ).rows
        : []
      const mine = user
        ? (
            await db.query<Tournament['mine'][number]>(
              `SELECT e.id,e.kind,COALESCE(g.name,e.name) AS name,e.status,(e.email IS NULL AND e.kind='player') AS added
       FROM tournament_entries e LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
       WHERE e.event_id=$1 AND e.status<>'rejected' AND (e.account_id=$2 OR e.email=lower(trim($3))) ORDER BY e.kind,3`,
              [id, user.id, user.email],
            )
          ).rows
        : []
      const teams = (
        await db.query<Tournament['teams'][number]>(
          `SELECT id,name,${logoUrl('event_id', 'tournament_entries.id')} AS "logoUrl"
       FROM tournament_entries WHERE event_id=$1 AND kind='team' AND status='approved' ORDER BY name,id`,
          [id],
        )
      ).rows
      const players = (
        await db.query<Tournament['players'][number]>(
          `SELECT g.name,${playerPhoto}
       FROM tournament_entries e JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
       WHERE e.event_id=$1 AND e.kind='player' AND e.status='approved' ORDER BY g.name,g.id`,
          [id],
        )
      ).rows
      const games = (
        await db.query<Game>(
          `SELECT f.quick_id AS "quickId",f.home,f.away,f.starts_at AS "startsAt",f.stage,f.knockout,CASE WHEN $2 THEN f.lineups END AS lineups,m.setup,
         COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id',c.change_id,'index',c.ball_index,'ball',c.ball) ORDER BY c.revision)
          FROM quick_changes c WHERE c.match_id=m.id),'[]') AS changes
       FROM tournament_fixtures f JOIN quick_matches m ON m.id=f.quick_id
       WHERE f.event_id=$1 ORDER BY f.starts_at,f.quick_id`,
          [id, event.manager],
        )
      ).rows
      return {
        ...event,
        auctionFinished,
        auctionRuns,
        auctionSquads: auctionFinished && event.manager ? await acquisitions(db, id) : [],
        entries,
        categories,
        mine,
        teams,
        players,
        ...summarize(games.map((g) => ({ ...g, startsAt: new Date(g.startsAt).toISOString() }))),
      }
    }),
  )

  api.post(
    path + '/open',
    auth(async (ctx) => {
      const { id, open } = await lock(ctx, true)
      const input = z.strictObject({ open: z.boolean() }).parse(ctx.req.body)
      if (input.open !== open) {
        await ctx.db.query('UPDATE tournaments SET open=$1 WHERE event_id=$2', [input.open, id])
        await audit(ctx.db, ctx.user, input.open ? 'Registration opened' : 'Registration closed', id)
      }
      return { id }
    }),
  )

  api.post(
    path + '/entries',
    route(async (ctx) => {
      const { db, req } = ctx
      const key = uuid.parse(req.get('Idempotency-Key'))
      const { link, email: typed, person, ...sent } = submission.parse(req.body)
      const { players, kind } = sent
      check(kind === 'team' || !players.length, 400, 'Individuals do not need a roster.')
      if (link) {
        check(ctx.user, 401, 'Sign in to add this tournament to your statistics.')
        check(kind === 'player', 400, 'Only a player entry can use your account.')
        check(
          (await db.query('SELECT 1 FROM profiles WHERE user_id=$1', [ctx.user.id])).rowCount,
          409,
          'Save your profile first.',
        )
      }
      const account = link ? ctx.user!.id : null
      const event = await lock(ctx, !!person)
      if (person) check(kind === 'player' && !link, 400, 'Only a player can be picked.')
      // An account already has an email. An organizer adds other people, whose
      // email is not known, unless the entry is for the organizer's own account.
      const email =
        event.manager && !link ? null : (ctx.user?.email.trim().toLowerCase() ?? typed)
      check(email !== undefined, 400, 'Enter an email, or sign in first.')
      const previous = (
        await db.query(
          'SELECT id,kind,name,email,players,user_id,account_id FROM tournament_entries WHERE event_id=$1 AND request_key=$2',
          [event.id, key],
        )
      ).rows[0]
      if (previous) {
        const { id, user_id, account_id, email: stored, ...original } = previous
        if (person) {
          check(account_id === person && !stored, 409, 'Request key already used')
          return { id }
        }
        // The account's email or role may have changed since the first try.
        check(
          user_id === account && isDeepStrictEqual(sent, original) && (ctx.user || stored === email),
          409,
          'Request key already used',
        )
        return { id }
      }
      // Closing registration stops the public, not the organizer. What an
      // organizer adds needs no second approval.
      check(event.open || event.manager, 409, 'Registration is closed.')
      const owner = person ?? (email && ctx.user?.id)
      if (person) {
        const profile = (
          await db.query(
            `SELECT p.data->>'name' AS name FROM profiles p JOIN users u ON u.id=p.user_id
             WHERE p.user_id=$1 AND p.visible AND NOT u.suspended FOR SHARE OF p`,
            [person],
          )
        ).rows[0]
        check(profile?.name, 404, 'This player no longer has a public profile.')
        sent.name = profile.name.trim().slice(0, 50).trim()
      }
      if (owner && kind === 'player') {
        const known = await db.query(
          "SELECT 1 FROM tournament_entries WHERE event_id=$1 AND kind='player' AND status<>'rejected' AND $2 IN (account_id,user_id)",
          [event.id, owner],
        )
        check(
          !known.rowCount,
          409,
          person
            ? sent.name + ' is already in this tournament or waiting for approval.'
            : 'An entry already exists. Contact the organizer for changes.',
        )
      }
      if (person) {
        // Leaving keeps the entry as rejected, so nobody is pulled back in.
        const left = await db.query(
          "SELECT 1 FROM tournament_entries WHERE event_id=$1 AND account_id=$2 AND email IS NULL AND status='rejected'",
          [event.id, person],
        )
        check(!left.rowCount, 409, sent.name + ' left this tournament. Ask them to register.')
      }
      const status = event.manager ? 'approved' : 'pending'
      const guest = event.manager ? await accept(db, event.id, sent) : null
      const result = await db.query(
        `INSERT INTO tournament_entries(event_id,request_key,kind,name,email,players,user_id,status,guest_id,account_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
        [event.id, key, kind, sent.name, email, JSON.stringify(players), account, status, guest, owner],
      )
      check(result.rowCount, 409, 'An entry already exists. Contact the organizer for changes.')
      if (event.manager)
        await audit(db, ctx.user!, 'Tournament entry added', result.rows[0].id, { eventId: event.id })
      else await entryReceived(db, ctx.user?.id, event.id)
      if (person) await playerAdded(db, ctx.user!.id, person, event.id, result.rows[0].id)
      return result.rows[0]
    }),
  )

  api.post(
    path + '/entries/:entryId/review',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const { status } = z.strictObject({ status: z.enum(['approved', 'rejected']) }).parse(req.body)
      const entry = (
        await db.query(
          'SELECT status,name,kind FROM tournament_entries WHERE id=$1 AND event_id=$2 FOR UPDATE',
          [id, event.id],
        )
      ).rows[0]
      check(entry, 404, 'Entry not found')
      if (entry.status === status) return { id }
      check(entry.status === 'pending', 409, 'Entry already reviewed')
      const guest = status === 'approved' ? await accept(db, event.id, entry) : null
      await db.query('UPDATE tournament_entries SET status=$1,guest_id=$2 WHERE id=$3 AND event_id=$4', [
        status,
        guest,
        id,
        event.id,
      ])
      await audit(db, user, 'Tournament entry ' + status, id, { eventId: event.id })
      await entriesReviewed(db, event.id)
      return { id }
    }),
  )

  // For a mistake. Whoever is in a match or an auction is part of its record.
  api.delete(
    path + '/entries/:entryId',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const entry = (
        await db.query(
          'SELECT name,kind,status,guest_id,account_id,email FROM tournament_entries WHERE id=$1 AND event_id=$2 FOR UPDATE',
          [id, event.id],
        )
      ).rows[0]
      // Already gone, so a repeated request has nothing to add.
      if (!entry) return { id }
      await settled(db, event.id)
      // This record is what stops them from being added again.
      check(
        !(entry.kind === 'player' && entry.status === 'rejected' && !entry.email && entry.account_id),
        409,
        entry.name + ' left this tournament. The record stays, so they are not added again.',
      )
      const used = (
        await db.query(
          `SELECT EXISTS(SELECT 1 FROM tournament_fixtures WHERE event_id=$1 AND $2 IN (home,away)) AS match,
           EXISTS(SELECT 1 FROM auction_teams WHERE event_id=$1 AND team_id=$2)
             OR EXISTS(SELECT 1 FROM auction_players WHERE event_id=$1 AND player_id=$2) AS auction`,
          [event.id, id],
        )
      ).rows[0]
      check(!used.match, 409, entry.name + ' is in a scheduled match and cannot be removed.')
      check(!used.auction, 409, entry.name + ' is in the auction and cannot be removed.')
      await db.query('DELETE FROM logos WHERE event_id=$1 AND team_id=$2', [event.id, id])
      await db.query("DELETE FROM follows WHERE kind='team' AND target_id=$1", [id])
      await db.query('DELETE FROM tournament_entries WHERE id=$1', [id])
      if (entry.guest_id) await db.query('DELETE FROM guests WHERE id=$1 AND event_id=$2', [entry.guest_id, event.id])
      await audit(db, user, 'Tournament entry removed', id, { eventId: event.id })
      if (entry.status === 'pending') await entriesReviewed(db, event.id)
      return { id }
    }),
  )

  // People the organizer already knows, and public profiles once a name is
  // typed. It takes no tournament lock, because it runs while someone types.
  api.get(
    path + '/people',
    auth(async ({ db, req, user }): Promise<Person[]> => {
      const id = uuid.parse(req.params.id)
      const q = z.string().trim().max(80).parse(req.query.q ?? '')
      check((await db.query('SELECT 1 FROM tournaments WHERE event_id=$1', [id])).rowCount, 404, 'Tournament not found')
      if (!user.admin)
        check(
          (await db.query("SELECT 1 FROM roles WHERE event_id=$1 AND user_id=$2 AND role='organizer'", [id, user.id]))
            .rowCount,
        )
      const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
      return (
        await db.query<Person>(
          `WITH own AS (
             SELECT $1::uuid AS id UNION SELECT event_id FROM roles WHERE user_id=$2 AND role='organizer'
             UNION SELECT event_id FROM tournaments WHERE creator_id=$2 AND $3),
           known AS (
             SELECT e.event_id,e.kind,e.players,trim(left(trim(COALESCE(g.name,e.name)),50)) AS name,COALESCE(e.account_id,e.user_id) AS account
             FROM tournament_entries e JOIN own ON own.id=e.event_id
             LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id WHERE e.status='approved'),
           accounts AS (
             SELECT p.user_id,trim(left(trim(p.data->>'name'),50)) AS name,
               concat_ws(', ',NULLIF(p.data->>'playingRole',''),NULLIF(p.data->>'location','')) AS detail,
               CASE WHEN p.photo_public THEN '/v1/photos/'||p.photo_id END AS photo
             FROM profiles p JOIN users u ON u.id=p.user_id
             WHERE p.visible AND NOT u.suspended AND trim(p.data->>'name')<>''
               AND (p.data->>'name' ILIKE $4 OR p.data->>'nickname' ILIKE $4)
               AND (length($5)>=2 OR EXISTS(SELECT 1 FROM known k WHERE k.account=p.user_id))),
           names AS (
             SELECT DISTINCT ON (lower(n.name)) n.name FROM (
               SELECT name FROM known k WHERE kind='player'
                 AND NOT EXISTS(SELECT 1 FROM accounts a WHERE a.user_id=k.account)
               UNION ALL SELECT jsonb_array_elements_text(players) FROM known WHERE kind='team') n
             WHERE n.name ILIKE $4 ORDER BY lower(n.name),n.name LIMIT 30)
           SELECT user_id AS id,name,detail,photo AS "photoUrl",EXISTS(
             SELECT 1 FROM tournament_entries e WHERE e.event_id=$1 AND e.kind='player' AND e.status<>'rejected'
               AND a.user_id IN (e.account_id,e.user_id)) AS added FROM (SELECT * FROM accounts ORDER BY 2,1 LIMIT 30) a
           UNION ALL SELECT NULL,name,'',NULL,EXISTS(
             SELECT 1 FROM known k WHERE k.event_id=$1 AND k.kind='player' AND lower(k.name)=lower(n.name)) FROM names n
           ORDER BY 2,1`,
          [id, user.id, user.admin, like, q],
        )
      ).rows
    }),
  )

  // Only for someone an organizer added. The entry stays as rejected.
  api.post(
    path + '/entries/:entryId/leave',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, false)
      const id = uuid.parse(req.params.entryId)
      const entry = (
        await db.query(
          `SELECT status,guest_id FROM tournament_entries
           WHERE id=$1 AND event_id=$2 AND kind='player' AND account_id=$3 AND email IS NULL FOR UPDATE`,
          [id, event.id, user.id],
        )
      ).rows[0]
      check(entry, 404, 'Entry not found')
      if (entry.status === 'rejected') return { id }
      const auction = await db.query('SELECT 1 FROM auction_players WHERE event_id=$1 AND player_id=$2', [event.id, id])
      check(!auction.rowCount, 409, 'You are in the auction. Contact the organizer to leave.')
      await db.query("UPDATE tournament_entries SET status='rejected',guest_id=NULL,category_id=NULL WHERE id=$1", [id])
      await db.query('DELETE FROM guests WHERE id=$1 AND event_id=$2', [entry.guest_id, event.id])
      await audit(db, user, 'Player left tournament', id, { eventId: event.id })
      return { id }
    }),
  )

  api.post(
    path + '/entries/:entryId/name',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const { name } = z.strictObject({ name: label(50) }).parse(req.body)
      await settled(db, event.id)
      const entry = (
        await db.query(
          "SELECT kind,guest_id FROM tournament_entries WHERE id=$1 AND event_id=$2 AND status<>'rejected' FOR UPDATE",
          [id, event.id],
        )
      ).rows[0]
      check(entry, 404, 'Entry not found')
      if (entry.kind === 'team') {
        const taken = await db.query(
          `SELECT 1 FROM tournament_entries WHERE event_id=$1 AND kind='team' AND status='approved'
           AND lower(name)=lower($2) AND id<>$3`,
          [event.id, name, id],
        )
        check(!taken.rowCount, 409, 'A team with this name is already in the tournament.')
      }
      await db.query('UPDATE tournament_entries SET name=$1 WHERE id=$2', [name, id])
      if (entry.guest_id) await db.query('UPDATE guests SET name=$1 WHERE id=$2 AND event_id=$3', [name, entry.guest_id, event.id])
      await audit(db, user, 'Tournament entry renamed', id, { eventId: event.id })
      return { id }
    }),
  )

  const category = path + '/categories/:categoryId'
  // The auction keeps the names it was set up with, so a later change here
  // would only look like it worked.
  async function sorting(ctx: Context) {
    const event = await lock(ctx, true)
    const auction = await ctx.db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])
    check(!auction.rowCount, 409, 'The auction is already set up, so its categories are fixed.')
    return event
  }
  async function chosen(ctx: Context, event: string) {
    const id = uuid.parse(ctx.req.params.categoryId)
    const found = await ctx.db.query('SELECT 1 FROM tournament_categories WHERE id=$1 AND event_id=$2', [id, event])
    check(found.rowCount, 404, 'Category not found')
    return id
  }
  api.post(
    path + '/categories',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await sorting(ctx)
      const { name } = z.strictObject({ name: label(50) }).parse(req.body)
      // Creating it again returns the same one, so a retry is harmless.
      const same = (
        await db.query<{ id: string }>(
          'SELECT id FROM tournament_categories WHERE event_id=$1 AND lower(name)=lower($2)',
          [event.id, name],
        )
      ).rows[0]
      if (same) return same
      const { count } = (
        await db.query('SELECT count(*)::int AS count FROM tournament_categories WHERE event_id=$1', [event.id])
      ).rows[0]
      check(count < 30, 409, 'A tournament can have 30 categories.')
      const { id } = (
        await db.query<{ id: string }>(
          'INSERT INTO tournament_categories(event_id,name) VALUES($1,$2) RETURNING id',
          [event.id, name],
        )
      ).rows[0]
      await audit(db, user, 'Player category added', id, { eventId: event.id })
      return { id }
    }),
  )
  api.post(
    category + '/name',
    auth(async (ctx) => {
      const event = await sorting(ctx)
      const { name } = z.strictObject({ name: label(50) }).parse(ctx.req.body)
      const id = await chosen(ctx, event.id)
      const taken = await ctx.db.query(
        'SELECT 1 FROM tournament_categories WHERE event_id=$1 AND lower(name)=lower($2) AND id<>$3',
        [event.id, name, id],
      )
      check(!taken.rowCount, 409, 'A category with this name already exists.')
      await ctx.db.query('UPDATE tournament_categories SET name=$1 WHERE id=$2', [name, id])
      await audit(ctx.db, ctx.user, 'Player category renamed', id, { eventId: event.id })
      return { id }
    }),
  )
  // Only the changes are sent, so a list that was out of date undoes nothing.
  // One player has one category.
  api.post(
    category + '/players',
    auth(async (ctx) => {
      const { db, user } = ctx
      const event = await sorting(ctx)
      const some = z.array(uuid).max(400)
      const { add, remove } = z.strictObject({ add: some, remove: some }).parse(ctx.req.body)
      const id = await chosen(ctx, event.id)
      const wanted = [...new Set(add)]
      await db.query('UPDATE tournament_entries SET category_id=NULL WHERE category_id=$1 AND id=ANY($2::uuid[])', [
        id,
        remove,
      ])
      const saved = await db.query(
        `UPDATE tournament_entries SET category_id=$1
         WHERE id=ANY($2::uuid[]) AND event_id=$3 AND kind='player' AND status='approved'`,
        [id, wanted, event.id],
      )
      check(saved.rowCount === wanted.length, 409, 'A player is no longer in this tournament. Check the list and save again.')
      await audit(db, user, 'Player category filled', id, { eventId: event.id })
      return { id }
    }),
  )
  // Its players stay, without a category.
  api.delete(
    category,
    auth(async (ctx) => {
      const event = await sorting(ctx)
      const id = uuid.parse(ctx.req.params.categoryId)
      const gone = await ctx.db.query('DELETE FROM tournament_categories WHERE id=$1 AND event_id=$2', [id, event.id])
      if (gone.rowCount) await audit(ctx.db, ctx.user, 'Player category deleted', id, { eventId: event.id })
      return { id }
    }),
  )

  // Matches already scheduled keep the names they were created with.
  api.post(
    path + '/entries/:entryId/players',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const { players } = z.strictObject({ players: roster }).parse(req.body)
      await settled(db, event.id)
      const saved = await db.query(
        `UPDATE tournament_entries SET players=$1 WHERE id=$2 AND event_id=$3 AND kind='team' AND status<>'rejected'`,
        [JSON.stringify(players), id, event.id],
      )
      check(saved.rowCount, 404, 'Team not found')
      await audit(db, user, 'Team players changed', id, { eventId: event.id })
      return { id }
    }),
  )

  api.post(
    path + '/fixtures',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const event = await lock(ctx, true)
      const key = uuid.parse(req.get('Idempotency-Key'))
      const auction = (await db.query('SELECT finished FROM auctions WHERE event_id=$1', [event.id])).rows[0]
      if (auction) check(await canCreate(ctx))
      const sent = fixture.parse(req.body)
      const input = { ...sent, overs: sent.overs ?? (event.overs as number) }
      const { home, away, stage, knockout, startsAt } = input
      const previous = (
        await db.query(
          `SELECT quick_id AS id,home,away,starts_at AS "startsAt",stage,knockout,lineups,m.setup
       FROM tournament_fixtures f JOIN quick_matches m ON m.id=f.quick_id
       WHERE f.event_id=$1 AND f.request_key=$2`,
          [event.id, key],
        )
      ).rows[0]
      if (previous) {
        const { id, lineups, setup, ...original } = previous
        original.overs = setup.overs
        if (lineups) {
          original.lineups = lineups
          original.reviewedNames = { home: setup.teams[0].players, away: setup.teams[1].players }
        }
        check(isDeepStrictEqual(input, original), 409, 'Request key already used')
        return { id }
      }
      check(home !== away, 400, 'Choose two different teams.')
      check(
        ['groups', 'custom'].includes(event.format) || knockout === (event.format === 'knockout'),
        400,
        'Choose a stage that matches the tournament format.',
      )
      const busy = await db.query(
        `SELECT 1 FROM tournament_fixtures WHERE event_id=$1 AND starts_at=$2
       AND (home IN ($3,$4) OR away IN ($3,$4))`,
        [event.id, startsAt, home, away],
      )
      check(!busy.rowCount, 409, 'A team is already scheduled for this start time.')
      const { lineups } = input
      const setup: Setup = {
        teams: await squads(db, event.id, input),
        overs: input.overs,
        wide: 1,
        noBall: 1,
        freeHit: true,
        lastMan: false,
        maxOvers: 0,
        superOver: knockout,
      }
      playable(setup)
      const { id } = (
        await db.query(
          'INSERT INTO quick_matches(creator_id,request_key,setup) VALUES($1,gen_random_uuid(),$2) RETURNING id',
          [event.creator_id, setup],
        )
      ).rows[0]
      await db.query(
        'INSERT INTO tournament_fixtures(quick_id,event_id,request_key,home,away,starts_at,stage,knockout,lineups) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [id, event.id, key, home, away, startsAt, stage, knockout, lineups ?? null],
      )
      if (lineups) await linkPlayers(db, event.id, id, lineups)
      await audit(db, user, 'Tournament fixture scheduled', id, { eventId: event.id })
      await fixtureScheduled(db, user.id, id, setup.teams.map((t) => t.name), event.id, stage)
      return { id }
    }),
  )

  // Once a ball is recorded the length decides targets and results, so it stays.
  api.post(
    path + '/fixtures/:matchId/overs',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.matchId)
      const { overs } = z.strictObject({ overs: length }).parse(req.body)
      // Scoring takes this same lock, so a first ball cannot slip in between.
      const match = (
        await db.query<{ setup: Setup }>(
          `SELECT m.setup FROM quick_matches m JOIN tournament_fixtures f ON f.quick_id=m.id
       WHERE m.id=$1 AND f.event_id=$2 FOR UPDATE OF m`,
          [id, event.id],
        )
      ).rows[0]
      check(match, 404, 'Match not found')
      if (match.setup.overs === overs) return { id }
      const started = await db.query('SELECT 1 FROM quick_changes WHERE match_id=$1 LIMIT 1', [id])
      check(!started.rowCount, 409, 'This match has started, so its overs cannot change.')
      await db.query('UPDATE quick_matches SET setup=$1 WHERE id=$2', [{ ...match.setup, overs }, id])
      await audit(db, user, `Match overs changed from ${match.setup.overs} to ${overs}`, id, { eventId: event.id })
      return { id }
    }),
  )

  // A squad can change after a match is scheduled. Every ball is stored by
  // position in these lists, so they are fixed with the first one.
  api.post(
    path + '/fixtures/:matchId/lineups',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.matchId)
      if ((await db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])).rowCount) check(await canCreate(ctx))
      const input = fixture.pick({ lineups: true, reviewedNames: true }).parse(req.body)
      const match = (
        await db.query<{ setup: Setup; home: string; away: string; lineups: Lineups | null }>(
          `SELECT m.setup,f.home,f.away,f.lineups FROM quick_matches m JOIN tournament_fixtures f ON f.quick_id=m.id
       WHERE m.id=$1 AND f.event_id=$2 FOR UPDATE OF m`,
          [id, event.id],
        )
      ).rows[0]
      check(match, 404, 'Match not found')
      const { lineups, reviewedNames } = input
      // A repeat after a lost reply, also when scoring has begun meanwhile.
      if (
        lineups &&
        isDeepStrictEqual(lineups, match.lineups) &&
        isDeepStrictEqual([reviewedNames?.home, reviewedNames?.away], match.setup.teams.map((t) => t.players))
      )
        return { id }
      const started = await db.query('SELECT 1 FROM quick_changes WHERE match_id=$1 LIMIT 1', [id])
      check(!started.rowCount, 409, 'This match has started, so its lineups cannot change.')
      const teams = await squads(db, event.id, { ...input, home: match.home, away: match.away })
      // Team names stay as they were scheduled.
      const setup: Setup = {
        ...match.setup,
        teams: [
          { name: match.setup.teams[0].name, players: teams[0].players },
          { name: match.setup.teams[1].name, players: teams[1].players },
        ],
      }
      playable(setup)
      await db.query('UPDATE quick_matches SET setup=$1 WHERE id=$2', [setup, id])
      await db.query('UPDATE tournament_fixtures SET lineups=$1 WHERE quick_id=$2', [lineups ?? null, id])
      const linked = (
        await db.query<{ side: 0 | 1; slot: number; user_id: string }>(
          'DELETE FROM match_players WHERE match_id=$1 RETURNING side,slot,user_id',
          [id],
        )
      ).rows
      // An account stays with its player, wherever that player now stands.
      const before = match.lineups
      const places = ([0, 1] as const).flatMap((side) =>
        setup.teams[side].players.map((name, slot) => ({
          side,
          slot,
          name,
          entry: lineups?.[side ? 'away' : 'home'][slot],
        })),
      )
      for (const { side, slot, user_id } of linked) {
        const entry = before?.[side ? 'away' : 'home'][slot]
        const name = match.setup.teams[side].players[slot]
        const place = places.find((p) =>
          entry && lineups ? p.entry === entry : p.side === side && p.name === name,
        )
        if (place)
          await db.query(
            'INSERT INTO match_players(match_id,side,slot,user_id) VALUES($1,$2,$3,$4)',
            [id, place.side, place.slot, user_id],
          )
      }
      // Someone who was here without a link was taken off, so that stays.
      if (lineups) await linkPlayers(db, event.id, id, lineups, before ? [...before.home, ...before.away] : [])
      await audit(db, user, 'Match lineups changed', id, { eventId: event.id })
      return { id }
    }),
  )
}
