import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { RequestHandler, Router } from 'express'
import { z } from 'zod'
import { readScore, score, type Setup, type Team } from '../../../packages/contracts/src/quick.ts'
import {
  formats,
  summarize,
  type Acquisition,
  type Entry,
  type Game,
  type Leaders,
  type Lineups,
  type Person,
  type Summary,
  type Tournament,
  plainName,
} from '../../../packages/contracts/src/tournament.ts'
import { entriesReviewed, entryReceived, fixtureMoved, fixtureRemoved, fixtureScheduled, matchMoved, playerAdded, tournamentRemoved } from './notify.js'
import { logoUrl } from './logos.js'
import type { Handler, PrivateHandler, audit, check } from './app.js'
import { auctionRunning, categoriesOf, playerPhoto } from './auctionState.js'
import { changed } from './changed.js'
import { freshness, unmoved, type Placed } from './fresh.js'
import { isOpen, openSet, playingRoles } from '../../../packages/contracts/src/sets.ts'
import { deletion, removeMatch, tossText, unchanged, versus } from './quick.js'
import { nameOf, removeAuction } from './auctions.js'

type Context = Parameters<Handler>[0]
type User = Parameters<PrivateHandler>[0]['user']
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
const renaming = z.strictObject({ name: label(50), seen: z.string().max(200).optional() })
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
  // Its winner is the champion. A final is always a knockout match.
  final: z.boolean().optional(),
  // Leave this out to use the tournament's own number.
  overs: length.optional(),
})
// Only what changes is sent, so two organizers do not undo each other. `seen`
// is what the sender had on the screen, to notice a change they do not know.
const match = fixture.omit({ reviewedNames: true, lineups: true }).extend({ lineups: fixture.shape.lineups.nullable() })
const edit = fixture.partial().extend({ seen: match.partial().optional() })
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

// Who can lead a team: the players it signed, or else the names on its list.
const squadKeys = (signed: { id: string; teamId: string | null }[], team: { id: string; players: string[] }) => {
  const ids = signed.filter((p) => p.teamId === team.id).map((p) => p.id)
  return new Set(ids.length ? ids : team.players)
}
const present = (l: Partial<Leaders>, squad: Set<string>): Leaders => {
  const kept = (key?: string | null) => (key && squad.has(key) ? key : null)
  return {
    captain: kept(l.captain),
    viceCaptain: kept(l.viceCaptain),
    keeper: kept(l.keeper),
  }
}

export function registerTournaments(api: Router, services: Services) {
  const { route, auth, audit } = services
  const check: Services['check'] = services.check
  const fresh = freshness(check)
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
  // Any format can end with a final.
  const suits = (format: string, knockout: boolean, final: boolean) =>
    check(
      final || ['groups', 'custom'].includes(format) || knockout === (format === 'knockout'),
      400,
      'Choose a stage that matches the tournament format.',
    )
  async function onlyFinal(db: Context['db'], event: string, except?: string) {
    const other = (
      await db.query<{ setup: Setup }>(
        `SELECT m.setup FROM tournament_fixtures f JOIN quick_matches m ON m.id=f.quick_id
         WHERE f.event_id=$1 AND f.final AND f.quick_id IS DISTINCT FROM $2`,
        [event, except ?? null],
      )
    ).rows[0]
    check(
      !other,
      409,
      `${other?.setup.teams.map((t) => t.name).join(' v ')} is marked as the final. Take the mark away there first.`,
    )
  }
  async function free(db: Context['db'], event: string, at: Date, home: string, away: string, except?: string) {
    const busy = await db.query(
      `SELECT 1 FROM tournament_fixtures WHERE event_id=$1 AND starts_at=$2
       AND (home IN ($3,$4) OR away IN ($3,$4)) AND quick_id IS DISTINCT FROM $5::uuid`,
      [event, at, home, away, except ?? null],
    )
    check(!busy.rowCount, 409, 'A team is already scheduled for this start time.')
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
              `SELECT e.id,e.kind,COALESCE(g.name,e.name) AS name,e.email,e.players,e.status,e.guest_id AS "guestId",e.category_id AS "categoryId",
         e.playing_role AS "playingRole",${playerPhoto}
       FROM tournament_entries e LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
       WHERE e.event_id=$1 ORDER BY e.status,3,e.id`,
              [id],
            )
          ).rows
        : []
      const canDelete =
        event.manager &&
        (!!user?.admin ||
          !!(await db.query('SELECT 1 FROM tournaments WHERE event_id=$1 AND creator_id=$2', [id, user?.id])).rowCount)
      const categories = event.manager
        ? (await categoriesOf(db, id)).map(({ id, name }) => ({ id, name }))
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
          `SELECT id,name,${logoUrl('event_id', 'tournament_entries.id')} AS "logoUrl",
         CASE WHEN $2 THEN '[]'::jsonb ELSE to_jsonb(players) END AS players,leaders
       FROM tournament_entries WHERE event_id=$1 AND kind='team' AND status='approved' ORDER BY name,id`,
          [id, event.auction],
        )
      ).rows
      const players = (
        await db.query<Tournament['players'][number]>(
          `SELECT e.id,g.name,${playerPhoto},s.team_id AS "teamId",
         CASE WHEN s.amount>0 THEN s.amount END AS price
       FROM tournament_entries e JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
       LEFT JOIN auction_sales s ON s.event_id=e.event_id AND s.player_id=e.id
       WHERE e.event_id=$1 AND e.kind='player' AND e.status='approved' ORDER BY g.name,g.id`,
          [id],
        )
      ).rows
      // Whoever left the team since then no longer leads it.
      for (const team of teams) team.leaders = present(team.leaders, squadKeys(players, team))
      const games = (
        await db.query<Game>(
          `SELECT f.quick_id AS "quickId",f.home,f.away,f.starts_at AS "startsAt",f.stage,f.knockout,f.final,CASE WHEN $2 THEN f.lineups END AS lineups,m.setup,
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
        canDelete,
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

  // Only what changes is sent. Matches already scheduled keep their overs.
  api.post(
    path,
    auth(async (ctx) => {
      const { db, user } = ctx
      const event = await lock(ctx, true)
      const input = creation.partial().parse(ctx.req.body)
      const { name: old } = (await db.query('SELECT name FROM events WHERE id=$1', [event.id])).rows[0]
      const { name = old, format = event.format, overs = event.overs } = input
      if (name === old && format === event.format && overs === event.overs) return { id: event.id }
      if (format !== event.format && !['groups', 'custom'].includes(format)) {
        const wrong = await db.query('SELECT 1 FROM tournament_fixtures WHERE event_id=$1 AND NOT final AND knockout<>$2 LIMIT 1', [
          event.id,
          format === 'knockout',
        ])
        check(
          !wrong.rowCount,
          409,
          format === 'knockout'
            ? 'A match here counts for standings, which a knockout tournament does not have. Change or delete it first, or choose Custom.'
            : 'A knockout match is scheduled, which this format does not have. Change or delete it first, or choose Custom.',
        )
      }
      await db.query('UPDATE events SET name=$1 WHERE id=$2', [name, event.id])
      await db.query('UPDATE tournaments SET format=$1,overs=$2 WHERE event_id=$3', [format, overs, event.id])
      await audit(db, user, 'Tournament edited', event.id, {
        ...changed({ name: old, format: event.format, overs: event.overs }, { name, format, overs }),
      })
      if (name !== old) ctx.announce(event.id)
      return { id: event.id }
    }),
  )
  // It takes every match and result along, so one organizer among several
  // cannot do it, and the request names what is deleted.
  api.delete(
    path,
    auth(async (ctx) => {
      const { db, user } = ctx
      const id = uuid.parse(ctx.req.params.id)
      const { name } = z.strictObject({ name: z.string().max(200) }).parse(ctx.req.body)
      // Already gone, perhaps while this waited, so there is nothing to add.
      if (!(await db.query('SELECT 1 FROM tournaments WHERE event_id=$1 FOR UPDATE', [id])).rowCount) return { id }
      const event = await lock(ctx, true)
      check(user.admin || event.creator_id === user.id, 403, 'Only the creator or an administrator can delete it.')
      const { name: current } = (await db.query('SELECT name FROM events WHERE id=$1', [id])).rows[0]
      check(plainName(name) === plainName(current), 409, 'Type the current name of the tournament to delete it.')
      // Scoring holds these one at a time, so taking them in order is
      // safe. It takes the match before the role, and so must this.
      const matches = (
        await db.query<{ id: string }>(
          `SELECT m.id FROM quick_matches m JOIN tournament_fixtures f ON f.quick_id=m.id
           WHERE f.event_id=$1 ORDER BY m.id FOR UPDATE OF m`,
          [id],
        )
      ).rows.map((m) => m.id)
      // An upload keeps its organizer's role for as long as it takes. Give up
      // soon instead of holding up every page of the tournament.
      await db.query("SET LOCAL lock_timeout='3s'")
      await db.query('SELECT 1 FROM roles WHERE event_id=$1 ORDER BY user_id,role FOR UPDATE', [id])
      // After the roles, as everything that adds to an event does.
      await db.query('SELECT 1 FROM events WHERE id=$1 FOR UPDATE', [id])
      await db.query('SET LOCAL lock_timeout TO DEFAULT')
      await tournamentRemoved(db, user.id, id, current, matches)
      await db.query('DELETE FROM tournament_fixtures WHERE event_id=$1', [id])
      for (const match of matches) await removeMatch(db, match)
      await removeAuction(db, id)
      await db.query(
        `DELETE FROM follows WHERE (kind='event' AND target_id=$1)
           OR (kind='team' AND target_id IN (SELECT id FROM tournament_entries WHERE event_id=$1))`,
        [id],
      )
      for (const table of [
        'logos',
        'tournament_awards',
        'tournament_entries',
        'tournament_categories',
        'guests',
        'roles',
        'tournaments',
      ])
        await db.query(`DELETE FROM ${table} WHERE event_id=$1`, [id])
      await db.query('DELETE FROM events WHERE id=$1', [id])
      ctx.announce(id)
      await audit(db, user, 'Tournament deleted', id, { name: current, matches: matches.length })
      return { id }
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
      await audit(db, user, 'Tournament entry ' + status, id, {
        eventId: event.id,
        about: entry.name,
        ...changed({ status: 'pending' }, { status }),
      })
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
      const { name, seen } = renaming.parse(req.body)
      await settled(db, event.id)
      const entry = (
        await db.query(
          `SELECT COALESCE(g.name,e.name) AS name,e.kind,e.guest_id FROM tournament_entries e
           LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
           WHERE e.id=$1 AND e.event_id=$2 AND e.status<>'rejected' FOR UPDATE OF e`,
          [id, event.id],
        )
      ).rows[0]
      check(entry, 404, 'Entry not found')
      fresh(seen, entry.name, name, `The name is now ${entry.name}.`)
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
      await audit(db, user, 'Tournament entry renamed', id, {
        eventId: event.id,
        ...changed({ name: entry.name }, { name }),
      })
      return { id }
    }),
  )

  // How a player plays, for the auction stage. Allowed at any time, because it
  // changes no name, set or price.
  api.post(
    path + '/entries/:entryId/role',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const known = z.enum(playingRoles).nullable()
      const { role, seen } = z.strictObject({ role: known, seen: known.optional() }).parse(req.body)
      const entry = (
        await db.query<{ role: (typeof playingRoles)[number] | null }>(
          `SELECT playing_role AS role FROM tournament_entries
           WHERE id=$1 AND event_id=$2 AND kind='player' AND status<>'rejected' FOR UPDATE`,
          [id, event.id],
        )
      ).rows[0]
      check(entry, 404, 'Entry not found')
      fresh(seen, entry.role, role, `The playing role is now ${entry.role ?? 'not set'}.`)
      await db.query('UPDATE tournament_entries SET playing_role=$1 WHERE id=$2', [role, id])
      ctx.announce(event.id)
      await audit(db, user, 'Playing role changed', id, {
        eventId: event.id,
        about: await nameOf(db, event.id, id),
        ...changed({ playingRole: entry.role }, { playingRole: role }),
      })
      return { id }
    }),
  )

  const category = path + '/categories/:categoryId'
  // The auction keeps its own sets, so a later change here would only look like
  // it worked.
  async function sorting(ctx: Context) {
    const event = await lock(ctx, true)
    const auction = await ctx.db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])
    check(!auction.rowCount, 409, 'The auction is already set up. Change its sets in the auction room.')
    return event
  }
  async function chosen(ctx: Context, event: string) {
    const id = uuid.parse(ctx.req.params.categoryId)
    const found = await ctx.db.query<{ name: string }>(
      'SELECT name FROM tournament_categories WHERE id=$1 AND event_id=$2',
      [id, event],
    )
    check(found.rowCount, 404, 'Set not found')
    return { id, name: found.rows[0].name }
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
      check(!isOpen(name), 409, `${openSet} is the list of players without a set. Choose another name.`)
      const { count } = (
        await db.query('SELECT count(*)::int AS count FROM tournament_categories WHERE event_id=$1', [event.id])
      ).rows[0]
      check(count < 30, 409, 'A tournament can have 30 sets.')
      const { id } = (
        await db.query<{ id: string }>(
          // Last, once somebody has put the sets in order.
          `INSERT INTO tournament_categories(event_id,name,position)
           SELECT $1,$2,max(position)+1 FROM tournament_categories WHERE event_id=$1 RETURNING id`,
          [event.id, name],
        )
      ).rows[0]
      await audit(db, user, 'Player category added', id, { eventId: event.id, about: name })
      return { id }
    }),
  )
  api.post(
    category + '/name',
    auth(async (ctx) => {
      const event = await sorting(ctx)
      const { name, seen } = renaming.parse(ctx.req.body)
      const { id, name: old } = await chosen(ctx, event.id)
      fresh(seen, old, name, `The name is now ${old}.`)
      check(old === name || !isOpen(name), 409, `${openSet} is the list of players without a set. Choose another name.`)
      const taken = await ctx.db.query(
        'SELECT 1 FROM tournament_categories WHERE event_id=$1 AND lower(name)=lower($2) AND id<>$3',
        [event.id, name, id],
      )
      check(!taken.rowCount, 409, 'A set with this name already exists.')
      await ctx.db.query('UPDATE tournament_categories SET name=$1 WHERE id=$2', [name, id])
      await audit(ctx.db, ctx.user, 'Player category renamed', id, {
        eventId: event.id,
        ...changed({ name: old }, { name }),
      })
      return { id }
    }),
  )
  api.post(
    path + '/categories/order',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await sorting(ctx)
      const ids = z.array(uuid).max(100)
      const { order, seen } = z.strictObject({ order: ids.min(1), seen: ids.optional() }).parse(req.body)
      const saved = await categoriesOf(db, event.id)
      const now = saved.map((c) => c.id)
      fresh(seen, now, order, `The order is now ${saved.map((c) => c.name).join(', ')}.`)
      // A screen that is out of date neither loses nor invents a set.
      const next = [...new Set([...order.filter((id) => now.includes(id)), ...now])]
      await db.query(
        `UPDATE tournament_categories c SET position=o.place
         FROM unnest($2::uuid[]) WITH ORDINALITY o(id,place) WHERE c.id=o.id AND c.event_id=$1`,
        [event.id, next],
      )
      const names = (order: string[]) => order.map((id) => saved.find((c) => c.id === id)!.name)
      await audit(db, user, 'Player categories ordered', event.id, changed({ order: names(now) }, { order: names(next) }))
      return { id: event.id }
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
      // `seen` is the category each added player had on the screen.
      const { add, remove, seen } = z
        .strictObject({ add: some, remove: some, seen: z.record(uuid, uuid.nullable()).optional() })
        .parse(ctx.req.body)
      const { id, name } = await chosen(ctx, event.id)
      const wanted = [...new Set(add)]
      const members = async () =>
        (
          await db.query<{ name: string }>(
            `SELECT COALESCE(g.name,e.name) AS name FROM tournament_entries e
             LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id WHERE e.category_id=$1 ORDER BY 1`,
            [id],
          )
        ).rows.map((p) => p.name)
      const before = await members()
      if (seen) {
        const now = (
          await db.query<Placed>(
            `SELECT e.id,COALESCE(g.name,e.name) AS name,e.category_id AS now,k.name AS set
             FROM tournament_entries e LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
             LEFT JOIN tournament_categories k ON k.id=e.category_id WHERE e.id=ANY($1::uuid[]) AND e.event_id=$2
             ORDER BY 2,e.id`,
            [wanted, event.id],
          )
        ).rows
        unmoved(check, seen, now, id)
      }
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
      await audit(db, user, 'Player category filled', id, {
        eventId: event.id,
        about: name,
        ...changed({ players: before }, { players: await members() }),
      })
      return { id }
    }),
  )
  // Its players stay, without a category.
  api.delete(
    category,
    auth(async (ctx) => {
      const event = await sorting(ctx)
      const id = uuid.parse(ctx.req.params.categoryId)
      const gone = (
        await ctx.db.query('DELETE FROM tournament_categories WHERE id=$1 AND event_id=$2 RETURNING name', [id, event.id])
      ).rows[0]
      if (gone) await audit(ctx.db, ctx.user, 'Player category deleted', id, { eventId: event.id, about: gone.name })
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
      const { players, seen } = z
        .strictObject({ players: roster, seen: z.array(z.string()).max(15).optional() })
        .parse(req.body)
      await settled(db, event.id)
      const old = (
        await db.query<{ name: string; players: string[]; leaders: Partial<Leaders> }>(
          `SELECT name,players,leaders FROM tournament_entries
         WHERE id=$1 AND event_id=$2 AND kind='team' AND status<>'rejected' FOR UPDATE`,
          [id, event.id],
        )
      ).rows[0]
      check(old, 404, 'Team not found')
      fresh(seen, old.players, players, `The list is now ${old.players.join(', ') || 'empty'}.`)
      // One corrected name is the same person, who stays captain.
      const gone = old.players.filter((name) => !players.includes(name))
      const added = players.filter((name) => !old.players.includes(name))
      const renamed = gone.length === 1 && added.length === 1 && players.length === old.players.length
      const leaders = Object.fromEntries(
        Object.entries(old.leaders).map(([role, key]) => [role, renamed && key === gone[0] ? added[0] : key]),
      )
      await db.query('UPDATE tournament_entries SET players=$1,leaders=$2 WHERE id=$3', [
        JSON.stringify(players),
        JSON.stringify(leaders),
        id,
      ])
      await audit(db, user, 'Team players changed', id, {
        eventId: event.id,
        about: old.name,
        ...changed({ players: old.players }, { players }),
      })
      return { id }
    }),
  )

  // Allowed during an auction too: a retained captain is already in the team.
  api.post(
    path + '/entries/:entryId/leaders',
    auth(async (ctx) => {
      const { db, req, user } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.entryId)
      const key = label(50).nullable()
      const all = z.strictObject({ captain: key, viceCaptain: key, keeper: key })
      const { seen, ...leaders } = all.extend({ seen: all.optional() }).parse(req.body)
      const team = (
        await db.query<{
          id: string
          name: string
          players: string[]
          leaders: Partial<Leaders>
        }>(
          `SELECT id,name,players,leaders FROM tournament_entries
         WHERE id=$1 AND event_id=$2 AND kind='team' AND status='approved' FOR UPDATE`,
          [id, event.id],
        )
      ).rows[0]
      check(team, 404, 'Team not found')
      const signed = (
        await db.query<{ id: string; teamId: string; name: string }>(
          `SELECT s.player_id AS id,s.team_id AS "teamId",g.name FROM auction_sales s
           JOIN tournament_entries e ON e.id=s.player_id JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
           WHERE s.event_id=$1 AND s.team_id=$2`,
          [event.id, id],
        )
      ).rows
      if ((await db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])).rowCount) team.players = []
      const squad = squadKeys(signed, team)
      check(
        Object.values(leaders).every((p) => p === null || squad.has(p)),
        409,
        'This player is not in the team any more. Close this and try again.',
      )
      check(
        !leaders.captain || leaders.captain !== leaders.viceCaptain,
        400,
        'The captain and the vice-captain must be different players.',
      )
      const now = present(team.leaders, squad)
      const known = (key: string | null) => signed.find((p) => p.id === key)?.name ?? key
      const called = (key: string | null) => known(key) ?? 'nobody'
      const named = (l: Leaders) => ({
        captain: known(l.captain),
        viceCaptain: known(l.viceCaptain),
        keeper: known(l.keeper),
      })
      fresh(
        seen,
        now,
        leaders,
        `Now captain is ${called(now.captain)}, vice-captain is ${called(now.viceCaptain)} and wicketkeeper is ${called(now.keeper)}.`,
      )
      await db.query('UPDATE tournament_entries SET leaders=$1 WHERE id=$2', [JSON.stringify(leaders), id])
      await audit(db, user, 'Team captain changed', id, {
        eventId: event.id,
        about: team.name,
        ...changed(named(now), named(leaders)),
      })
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
      const final = !!sent.final
      const input = { ...sent, final, knockout: final || sent.knockout, overs: sent.overs ?? (event.overs as number) }
      const { home, away, stage, knockout, startsAt } = input
      const previous = (
        await db.query(
          `SELECT quick_id AS id,home,away,starts_at AS "startsAt",stage,knockout,final,lineups,m.setup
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
      suits(event.format, knockout, final)
      if (final) await onlyFinal(db, event.id)
      await free(db, event.id, startsAt, home, away)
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
        'INSERT INTO tournament_fixtures(quick_id,event_id,request_key,home,away,starts_at,stage,knockout,lineups,final) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [id, event.id, key, home, away, startsAt, stage, knockout, lineups ?? null, final],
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
      if ((await db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])).rowCount) check(await canCreate(ctx))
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
      await audit(db, user, 'Match overs changed', id, {
        eventId: event.id,
        about: versus(match.setup),
        ...changed({ overs: match.setup.overs }, { overs }),
      })
      return { id }
    }),
  )

  // Everything an organizer can put right in a scheduled match. The time and
  // stage can always change. Every ball is stored by position in the lineups
  // and counts under the match rules, so the rest is fixed with the first one.
  async function change(ctx: Context & { user: User }, input: z.infer<typeof edit>, relist = false) {
    const { db, user, req } = ctx
    const event = await lock(ctx, true)
    const id = uuid.parse(req.params.matchId)
    if ((await db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])).rowCount) check(await canCreate(ctx))
    // Scoring takes this same lock, so a first ball cannot slip in between.
    const match = (
      await db.query<Planned & { setup: Setup; startsAt: Date; stage: string; knockout: boolean; final: boolean }>(
        `SELECT m.setup,f.home,f.away,f.lineups,f.starts_at AS "startsAt",f.stage,f.knockout,f.final
       FROM quick_matches m JOIN tournament_fixtures f ON f.quick_id=m.id
       WHERE m.id=$1 AND f.event_id=$2 FOR UPDATE OF m`,
        [id, event.id],
      )
    ).rows[0]
    check(match, 404, 'Match not found')
    const { lineups, reviewedNames, seen } = input
    if (seen) await noticed(ctx, event.id, match, input, seen)
    const {
      home = match.home,
      away = match.away,
      startsAt = match.startsAt,
      stage = match.stage,
      overs = match.setup.overs,
    } = input
    // Without the mark, a match counts again in a format of standings only.
    const plain = ['groups', 'custom'].includes(event.format) ? match.knockout : event.format === 'knockout'
    const started = !!(await db.query('SELECT 1 FROM quick_changes WHERE match_id=$1 LIMIT 1', [id])).rowCount
    // A final that has begun stays a knockout match, whatever the format.
    const unmarked = input.final === false && match.final
    const knockout = input.final || (input.knockout ?? (unmarked && !started ? plain : match.knockout))
    const final = knockout && (input.final ?? match.final)
    const teams = home !== match.home || away !== match.away
    // A repeat after a lost reply changes nothing, also once scoring has begun.
    const players = lineups
      ? teams ||
        !isDeepStrictEqual(lineups, match.lineups) ||
        !isDeepStrictEqual([reviewedNames?.home, reviewedNames?.away], match.setup.teams.map((t) => t.players))
      : teams || relist
    const moved = {
      ...(teams && { teams }),
      ...(players && { lineups: true }),
      ...(knockout !== match.knockout && { knockout }),
      ...(final !== match.final && { final }),
      ...(overs !== match.setup.overs && { overs }),
      ...(stage !== match.stage && { stage }),
      ...(startsAt.getTime() !== match.startsAt.getTime() && { startsAt }),
    }
    if (!Object.keys(moved).length) return { id }
    const fixed = teams
      ? 'teams'
      : players
        ? 'lineups'
        : 'knockout' in moved
          ? 'knockout setting'
          : 'overs' in moved
            ? 'overs'
            : ''
    check(
      !(started && final && 'knockout' in moved),
      409,
      'This match has started and counts for the standings, so it cannot become the final.',
    )
    check(!fixed || !started, 409, `This match has started, so its ${fixed} cannot change.`)
    check(home !== away, 400, 'Choose two different teams.')
    if ('knockout' in moved || ('final' in moved && !(unmarked && started))) suits(event.format, knockout, final)
    if (final && 'final' in moved) await onlyFinal(db, event.id, id)
    if (teams || 'startsAt' in moved) await free(db, event.id, startsAt, home, away, id)
    const setup: Setup = { ...match.setup, overs }
    if ('knockout' in moved) setup.superOver = knockout
    if (players) {
      const now = await squads(db, event.id, { home, away, lineups, reviewedNames })
      // Without a change of teams, their names stay as they were scheduled.
      setup.teams = teams
        ? now
        : [
            { name: match.setup.teams[0].name, players: now[0].players },
            { name: match.setup.teams[1].name, players: now[1].players },
          ]
    }
    // Sides are positions, so another pairing needs its own toss.
    if (teams) delete setup.toss
    // A match that rain stopped before it began is played after all.
    if (teams || (!started && 'startsAt' in moved)) delete setup.noResult
    if (fixed) playable(setup)
    // Nobody has to come at another time for a match that has begun.
    const tell = !started && (teams || 'startsAt' in moved)
    const names = (m: Setup) => m.teams.map((t) => t.name)
    // Followers no longer read that it ended.
    if (match.setup.noResult !== undefined && setup.noResult === undefined)
      await matchMoved(db, user.id, id, names(match.setup), readScore(match.setup, []), readScore(setup, []))
    const news = randomUUID()
    // Whoever follows only a team that is taken out hears about it as well.
    if (tell) await fixtureMoved(db, user.id, id, news, names(match.setup), names(setup), event.id)
    await db.query('UPDATE quick_matches SET setup=$1 WHERE id=$2', [setup, id])
    await db.query(
      'UPDATE tournament_fixtures SET home=$1,away=$2,starts_at=$3,stage=$4,knockout=$5,lineups=$6,final=$8 WHERE quick_id=$7',
      [home, away, startsAt, stage, knockout, players ? (lineups ?? null) : match.lineups, id, final],
    )
    if (players) await relink(db, event.id, id, match, { home, away, lineups: lineups ?? null, setup })
    if (tell) await fixtureMoved(db, user.id, id, news, names(match.setup), names(setup), event.id)
    await audit(db, user, fixed === 'lineups' ? 'Match lineups changed' : 'Match edited', id, {
      eventId: event.id,
      about: versus(match.setup),
      ...changed(facts(match.setup, match), facts(setup, { startsAt, stage, knockout, final })),
    })
    return { id }
  }
  const facts = (setup: Setup, times: { startsAt: Date; stage: string; knockout: boolean; final: boolean }) => ({
    teams: versus(setup),
    startsAt: times.startsAt,
    stage: times.stage,
    knockout: times.knockout,
    final: times.final,
    overs: setup.overs,
    toss: tossText(setup),
    noResult: setup.noResult ?? null,
    firstLineup: setup.teams[0].players,
    secondLineup: setup.teams[1].players,
  })
  // Which of the details being sent somebody else changed meanwhile.
  async function noticed(
    { db }: Context,
    event: string,
    match: Planned & { startsAt: Date; stage: string; knockout: boolean; final: boolean },
    input: z.infer<typeof edit>,
    seen: NonNullable<z.infer<typeof edit>['seen']>,
  ) {
    const { home, away, startsAt, stage, knockout, final, lineups } = match
    const now = { home, away, startsAt, stage, knockout, final, lineups, overs: match.setup.overs }
    const moved = (Object.keys(now) as (keyof typeof now)[]).filter(
      (key) =>
        input[key] !== undefined &&
        seen[key] !== undefined &&
        !isDeepStrictEqual(seen[key], now[key]) &&
        !isDeepStrictEqual(input[key], now[key]),
    )
    if (!moved.length) return
    const names = (
      await db.query<{ id: string; name: string }>('SELECT id,name FROM tournament_entries WHERE event_id=$1', [event])
    ).rows
    const name = (id: string) => names.find((e) => e.id === id)?.name ?? 'another team'
    const said: Record<keyof typeof now, string> = {
      home: `The first team is now ${name(home)}.`,
      away: `The second team is now ${name(away)}.`,
      // The reader's own clock is on the page behind this form.
      startsAt: 'It has a new start time.',
      stage: `The stage is now ${stage}.`,
      knockout: knockout ? 'It is now a knockout match.' : 'It is no longer a knockout match.',
      final: final ? 'It is now marked as the final.' : 'It is no longer marked as the final.',
      overs: `It now has ${now.overs} overs.`,
      lineups: `The lineups are now ${match.setup.teams.map((t) => t.name + ': ' + t.players.join(', ')).join('; ')}.`,
    }
    check(
      false,
      409,
      `Another organizer changed this match while it was open. ${moved.map((key) => said[key]).join(' ')} Replace it with yours, or close this to keep it.`,
      // Only what the text names, so the sender hears about the rest as well.
      Object.fromEntries(moved.map((key) => [key, now[key]])),
    )
  }

  type Planned = { home: string; away: string; lineups: Lineups | null; setup: Setup }
  // An account stays with its player, wherever that player now stands.
  async function relink(db: Context['db'], event: string, id: string, before: Planned, after: Planned) {
    const linked = (
      await db.query<{ side: 0 | 1; slot: number; user_id: string }>(
        'DELETE FROM match_players WHERE match_id=$1 RETURNING side,slot,user_id',
        [id],
      )
    ).rows
    const sides = ['home', 'away'] as const
    const places = ([0, 1] as const).flatMap((side) =>
      after.setup.teams[side].players.map((name, slot) => ({
        side,
        slot,
        name,
        team: after[sides[side]],
        entry: after.lineups?.[sides[side]][slot],
      })),
    )
    for (const { side, slot, user_id } of linked) {
      const entry = before.lineups?.[sides[side]][slot]
      const name = before.setup.teams[side].players[slot]
      const team = before[sides[side]]
      const place = places.find((p) =>
        entry && after.lineups ? p.entry === entry : p.team === team && p.name === name,
      )
      if (place)
        await db.query('INSERT INTO match_players(match_id,side,slot,user_id) VALUES($1,$2,$3,$4)', [
          id,
          place.side,
          place.slot,
          user_id,
        ])
    }
    // Someone who was here without a link was taken off, so that stays.
    if (after.lineups)
      await linkPlayers(
        db,
        event,
        id,
        after.lineups,
        before.lineups ? [...before.lineups.home, ...before.lineups.away] : [],
      )
  }
  const one = path + '/fixtures/:matchId'
  api.post(
    one,
    auth(async (ctx) => change(ctx, edit.parse(ctx.req.body))),
  )
  // An empty request takes over the current team lists.
  api.post(
    one + '/lineups',
    auth(async (ctx) => change(ctx, edit.pick({ lineups: true, reviewedNames: true, seen: true }).parse(ctx.req.body), true)),
  )
  api.delete(
    one,
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const event = await lock(ctx, true)
      const id = uuid.parse(req.params.matchId)
      if ((await db.query('SELECT 1 FROM auctions WHERE event_id=$1', [event.id])).rowCount) check(await canCreate(ctx))
      const seen = deletion.parse(req.body)
      const match = (
        await db.query<{ setup: Setup }>(
          `SELECT m.setup FROM quick_matches m JOIN tournament_fixtures f ON f.quick_id=m.id
       WHERE m.id=$1 AND f.event_id=$2 FOR UPDATE OF m`,
          [id, event.id],
        )
      ).rows[0]
      // Already gone, so a repeated request has nothing to add.
      if (!match) return { id }
      const changes = await unchanged(db, id, seen.changes, check)
      const teams = match.setup.teams.map((t) => t.name)
      await fixtureRemoved(db, user.id, id, teams, event.id, !changes)
      await db.query('DELETE FROM tournament_fixtures WHERE quick_id=$1', [id])
      await removeMatch(db, id)
      await audit(db, user, 'Match deleted', id, { eventId: event.id, teams, changes })
      return { id }
    }),
  )
}
