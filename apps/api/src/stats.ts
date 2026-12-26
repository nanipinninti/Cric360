import { randomInt } from 'node:crypto'
import type { RequestHandler, Router } from 'express'
import { z } from 'zod'
import { readScore, type Setup, type Change } from '../../../packages/contracts/src/quick.ts'
import {
  addLines,
  awardKinds,
  awardRules,
  matchLines,
  performances,
  rank,
  totals,
  winningSide,
  type AwardKind,
  type AwardVersion,
  type Career,
  type MatchAward,
  type MatchPlayer,
  type TournamentStats,
} from '../../../packages/contracts/src/stats.ts'
import { tellAccount } from './notify.js'
import type { Handler, PrivateHandler, audit, check } from './app.js'
import { lockMatch } from './quick.js'

type Context = Parameters<Handler>[0]
type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  audit: typeof audit
  check: typeof check
}
const uuid = z.string().uuid().toLowerCase()
const place = { side: z.union([z.literal(0), z.literal(1)]), slot: z.number().int().min(0).max(14) }
const count = z.number().int().nonnegative()
const history = `COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'id',c.change_id,'index',c.ball_index,'ball',c.ball) ORDER BY c.revision)
  FROM quick_changes c WHERE c.match_id=m.id),'[]') AS changes`
// Leave out characters that are easy to confuse when read aloud.
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const newCode = () => Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('')

export function registerStats(api: Router, services: Services) {
  const { route, auth, audit } = services
  const check: Services['check'] = services.check

  // Reading an unknown version would silently change old results.
  function rules(version: number): AwardVersion {
    check(version in awardRules, 500, 'Unknown award rules')
    return version as AwardVersion
  }

  async function matchAward({ db, user }: Context, id: string): Promise<MatchAward> {
    const row = (
      await db.query(
        `SELECT m.setup,${history},COALESCE(t.award_rules,m.award_rules) AS rules,
          ($2::boolean OR CASE WHEN f.quick_id IS NULL THEN COALESCE(m.creator_id=$1,false)
            ELSE EXISTS(SELECT 1 FROM roles WHERE event_id=f.event_id AND user_id=$1 AND role='organizer') END) AS manager,
          COALESCE(a.version,0) AS version,a.side,a.slot
         FROM quick_matches m
         LEFT JOIN tournament_fixtures f ON f.quick_id=m.id
         LEFT JOIN tournaments t ON t.event_id=f.event_id
         LEFT JOIN LATERAL (SELECT version,side,slot FROM match_awards
           WHERE match_id=m.id ORDER BY version DESC LIMIT 1) a ON true
         WHERE m.id=$3`,
        [user?.id ?? null, !!user?.admin, id],
      )
    ).rows[0]
    check(row, 404, 'Match not found')
    return { ...award(row, rules(row.rules)), manager: row.manager }
  }
  // Recommendations follow corrections. An override stays until it is changed.
  function award(
    row: { setup: Setup; changes: Change[]; version: number; side: 0 | 1 | null; slot: number | null },
    version: AwardVersion,
  ): Omit<MatchAward, 'manager'> {
    const { lines, decided } = matchLines(row.setup, row.changes)
    const winner = winningSide(row.setup, row.changes)
    const best = decided
      ? rank(
          lines.flatMap((side, n) =>
            side.map((line, slot) => ({
              line,
              slot,
              side: n as 0 | 1,
              key: n + ':' + String(slot).padStart(2, '0'),
              name: row.setup.teams[n].players[slot],
            })),
          ),
          'player',
          version,
          (p) => p.side === winner,
        )[0]
      : undefined
    return {
      rules: version,
      version: row.version,
      finished: decided,
      recommended: best ? { side: best.side, slot: best.slot, points: best.score } : null,
      chosen: row.side === null || row.slot === null ? null : { side: row.side, slot: row.slot },
    }
  }

  api.get(
    '/quick/:id/award',
    route((ctx) => matchAward(ctx, uuid.parse(ctx.req.params.id))),
  )
  api.post(
    '/quick/:id/award',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const id = await lockMatch(ctx, check, true)
      const input = z.strictObject({ version: count, player: z.strictObject(place).nullable() }).parse(req.body)
      const { player } = input
      const setup = (await db.query<{ setup: Setup }>('SELECT setup FROM quick_matches WHERE id=$1', [id]))
        .rows[0].setup
      const current = await matchAward(ctx, id)
      check(!player || player.slot < setup.teams[player.side].players.length, 400, 'Choose a player from this match.')
      if (current.version === input.version + 1) {
        // The same decision again after a lost response.
        const last = (
          await db.query('SELECT actor_id,side,slot FROM match_awards WHERE match_id=$1 AND version=$2', [
            id,
            current.version,
          ])
        ).rows[0]
        if (last.actor_id === user.id && last.side === (player?.side ?? null) && last.slot === (player?.slot ?? null))
          return current
      }
      check(current.version === input.version, 409, 'Award changed. Review the latest choice.')
      check(current.finished, 409, 'Finish the match before choosing an award.')
      await db.query('INSERT INTO match_awards(match_id,version,side,slot,actor_id) VALUES($1,$2,$3,$4,$5)', [
        id,
        input.version + 1,
        player?.side ?? null,
        player?.slot ?? null,
        user.id,
      ])
      await audit(db, user, player ? 'Match award chosen' : 'Match award reset', id, { player })
      return matchAward(ctx, id)
    }),
  )

  async function linked({ db, user }: Context, id: string): Promise<MatchPlayer[]> {
    check((await db.query('SELECT 1 FROM quick_matches WHERE id=$1', [id])).rowCount, 404, 'Match not found')
    return (
      await db.query<MatchPlayer>(
        `SELECT l.side,l.slot,CASE WHEN p.visible AND NOT u.suspended THEN l.user_id END AS "playerId",
          COALESCE(l.user_id=$2,false) AS me
         FROM match_players l JOIN users u ON u.id=l.user_id LEFT JOIN profiles p ON p.user_id=l.user_id
         WHERE l.match_id=$1 ORDER BY l.side,l.slot`,
        [id, user?.id ?? null],
      )
    ).rows
  }
  async function manages(ctx: Context, id: string) {
    return !!ctx.user && (await matchAward(ctx, id)).manager
  }
  // Spectators see links to public profiles only. A private link is visible to
  // the player and the match manager, never with an account identity.
  api.get(
    '/quick/:id/players',
    route(async (ctx) => {
      const id = uuid.parse(ctx.req.params.id)
      const list = await linked(ctx, id)
      const manager = await manages(ctx, id)
      return list.filter((p) => manager || p.me || p.playerId)
    }),
  )
  api.post(
    '/quick/:id/players',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const id = await lockMatch(ctx, check, true)
      const { side, slot, code, name } = z
        .strictObject({
          ...place,
          code: z.string().trim().toUpperCase().max(20).nullable(),
          // Who the sender saw in this place.
          name: z.string().optional(),
        })
        .parse(req.body)
      const { setup, started } = (
        await db.query<{ setup: Setup; started: boolean }>(
          `SELECT setup,EXISTS(SELECT 1 FROM quick_changes WHERE match_id=$1) AS started
           FROM quick_matches WHERE id=$1`,
          [id],
        )
      ).rows[0]
      check(slot < setup.teams[side].players.length, 400, 'Choose a player from this match.')
      check(
        name === undefined || name === setup.teams[side].players[slot],
        409,
        'The lineups changed. Reload the match and choose the player again.',
      )
      if (code === null) {
        const gone = await db.query('DELETE FROM match_players WHERE match_id=$1 AND side=$2 AND slot=$3', [
          id,
          side,
          slot,
        ])
        if (gone.rowCount) await audit(db, user, 'Match player unlinked', id, { side, slot })
        return linked(ctx, id)
      }
      const player = (
        await db.query(
          'SELECT user_id FROM profiles JOIN users ON id=user_id WHERE player_code=$1 AND NOT suspended FOR SHARE',
          [code],
        )
      ).rows[0]
      check(player, 404, 'No player has this code. Ask the player for the current one.')
      const existing = (
        await db.query('SELECT side,slot,user_id FROM match_players WHERE match_id=$1 AND (user_id=$2 OR (side=$3 AND slot=$4))', [
          id,
          player.user_id,
          side,
          slot,
        ])
      ).rows
      if (existing.length === 1 && existing[0].user_id === player.user_id && existing[0].side === side && existing[0].slot === slot)
        return linked(ctx, id)
      check(!existing.length, 409, 'This player or lineup place is already linked.')
      // Linking recorded history to an account is a separate, unapproved feature.
      check(!started, 409, 'Link players before the first ball.')
      await db.query('INSERT INTO match_players(match_id,side,slot,user_id) VALUES($1,$2,$3,$4)', [
        id,
        side,
        slot,
        player.user_id,
      ])
      await audit(db, user, 'Match player linked', id, { side, slot })
      await tellAccount(db, user.id, player.user_id, {
        key: 'linked:' + id,
        title: 'You were added to ' + setup.teams.map((t) => t.name).join(' v '),
        body: 'This match will count in your statistics. You can remove it there.',
        path: 'card/' + id,
      })
      return linked(ctx, id)
    }),
  )
  // Players can always take their own account off a match.
  api.delete(
    '/me/matches/:id',
    auth(async ({ db, user, req }) => {
      const id = uuid.parse(req.params.id)
      const gone = await db.query('DELETE FROM match_players WHERE match_id=$1 AND user_id=$2', [id, user.id])
      if (gone.rowCount) await audit(db, user, 'Player left match statistics', id)
    }),
  )
  api.post(
    '/me/code',
    auth(async ({ db, user, req }) => {
      const { replace } = z.strictObject({ replace: z.boolean() }).parse(req.body)
      const row = (await db.query('SELECT player_code FROM profiles WHERE user_id=$1 FOR UPDATE', [user.id])).rows[0]
      check(row, 409, 'Save your profile first.')
      if (row.player_code && !replace) return { code: row.player_code }
      const code = newCode()
      await db.query('UPDATE profiles SET player_code=$2 WHERE user_id=$1', [user.id, code])
      return { code }
    }),
  )

  api.get(
    '/players/:id/career',
    route(async ({ db, user, req }): Promise<Career> => {
      const id = uuid.parse(req.params.id)
      const filter = z
        .object({
          event: z.union([uuid, z.literal('quick')]).optional(),
          season: z.coerce.number().int().min(2000).max(2100).optional(),
          overs: z.coerce.number().int().min(1).max(50).optional(),
        })
        .parse(req.query)
      const own = user?.id === id
      check(
        (
          await db.query(
            'SELECT 1 FROM profiles JOIN users ON id=user_id WHERE user_id=$1 AND NOT suspended AND (visible OR $2)',
            [id, own],
          )
        ).rowCount,
        404,
        'Player not found',
      )
      const rows = (
        await db.query(
          `SELECT m.id,m.setup,${history},l.side,l.slot,f.event_id AS event,e.name AS tournament,
            COALESCE(f.starts_at,m.created_at) AS played
           FROM match_players l JOIN quick_matches m ON m.id=l.match_id
           LEFT JOIN tournament_fixtures f ON f.quick_id=m.id LEFT JOIN events e ON e.id=f.event_id
           WHERE l.user_id=$1 ORDER BY played DESC,m.id`,
          [id],
        )
      ).rows
      const matches = rows.flatMap((row) => {
        const { lines, result, started } = matchLines(row.setup, row.changes)
        if (!started) return []
        const { setup, side, slot } = row as { setup: Setup; side: 0 | 1; slot: number }
        return {
          id: row.id as string,
          event: row.event as string | null,
          tournament: row.tournament as string | null,
          season: (row.played as Date).getUTCFullYear(),
          overs: setup.overs,
          played: (row.played as Date).toISOString(),
          team: setup.teams[side].name,
          opponent: setup.teams[1 - side].name,
          result,
          line: lines[side][slot],
        }
      })
      const shown = matches.filter(
        (m) =>
          (!filter.event || (filter.event === 'quick' ? !m.event : m.event === filter.event)) &&
          (!filter.season || m.season === filter.season) &&
          (!filter.overs || m.overs === filter.overs),
      )
      const numbers = (list: number[]) => [...new Set(list)].sort((a, b) => b - a)
      const events = new Map(matches.flatMap((m) => (m.event ? [[m.event, m.tournament!] as const] : [])))
      return {
        own,
        line: addLines(shown.map((m) => m.line)),
        matches: shown,
        events: [...events].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
        quick: matches.some((m) => !m.event),
        seasons: numbers(matches.map((m) => m.season)),
        overs: numbers(matches.map((m) => m.overs)),
      }
    }),
  )

  async function tournamentStats({ db, user }: Context, id: string): Promise<TournamentStats> {
    const event = (
      await db.query(
        `SELECT e.name,t.award_rules AS rules,($2::boolean OR EXISTS(SELECT 1 FROM roles
          WHERE user_id=$1 AND event_id=t.event_id AND role='organizer')) AS manager
         FROM tournaments t JOIN events e ON e.id=t.event_id WHERE t.event_id=$3 FOR SHARE OF t`,
        [user?.id ?? null, !!user?.admin, id],
      )
    ).rows[0]
    check(event, 404, 'Tournament not found')
    const version = rules(event.rules)
    const games = (
      await db.query(
        `SELECT f.quick_id AS "quickId",f.home,f.away,f.lineups,f.stage,f.starts_at,m.setup,${history},
          COALESCE(a.version,0) AS version,a.side,a.slot
         FROM tournament_fixtures f JOIN quick_matches m ON m.id=f.quick_id
         LEFT JOIN LATERAL (SELECT version,side,slot FROM match_awards
           WHERE match_id=m.id ORDER BY version DESC LIMIT 1) a ON true
         WHERE f.event_id=$1 ORDER BY f.starts_at,f.quick_id`,
        [id],
      )
    ).rows
    let uncredited = 0
    const lines = games.flatMap((game) => {
      const match = performances(game)
      uncredited += match.uncredited
      return match.started ? match.players : []
    })
    const players = totals(lines)
    const chosen = (
      await db.query<{ kind: AwardKind; version: number; player: string | null }>(
        `SELECT DISTINCT ON (kind) kind,version,player_key AS player FROM tournament_awards
         WHERE event_id=$1 ORDER BY kind,version DESC`,
        [id],
      )
    ).rows
    return {
      id,
      name: event.name,
      manager: event.manager,
      rules: version,
      uncredited,
      players,
      // A match without a result is over as well.
      finished:
        games.length > 0 &&
        games.every((g) => award(g, version).finished || !!readScore(g.setup, g.changes).result),
      awards: awardKinds.map((kind) => {
        const pick = chosen.find((c) => c.kind === kind)
        const best = rank(players, kind, version)[0]
        return {
          kind,
          version: pick?.version ?? 0,
          // A deleted match can take the chosen player's figures with it.
          chosen: players.some((p) => p.key === pick?.player) ? pick!.player : null,
          recommended: best ? { key: best.key, points: best.score } : null,
        }
      }),
      matches: games.flatMap((g) => {
        const current = award(g, version)
        const player = current.chosen ?? current.recommended
        if (!current.finished) return []
        return {
          quickId: g.quickId as string,
          stage: g.stage as string,
          startsAt: (g.starts_at as Date).toISOString(),
          teams: (g.setup as Setup).teams.map((t) => t.name) as [string, string],
          player: player ? (g.setup as Setup).teams[player.side].players[player.slot] : null,
          chosen: !!current.chosen,
        }
      }),
    }
  }
  api.get(
    '/tournaments/:id/stats',
    route((ctx) => tournamentStats(ctx, uuid.parse(ctx.req.params.id))),
  )
  api.post(
    '/tournaments/:id/awards',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const id = uuid.parse(req.params.id)
      check(
        (await db.query('SELECT 1 FROM tournaments WHERE event_id=$1 FOR UPDATE', [id])).rowCount,
        404,
        'Tournament not found',
      )
      if (!user.admin)
        check(
          (
            await db.query(
              "SELECT 1 FROM roles WHERE event_id=$1 AND user_id=$2 AND role='organizer' FOR SHARE",
              [id, user.id],
            )
          ).rowCount,
        )
      const input = z
        .strictObject({ kind: z.enum(awardKinds), version: count, player: z.string().min(1).max(200).nullable() })
        .parse(req.body)
      const stats = await tournamentStats(ctx, id)
      const current = stats.awards.find((a) => a.kind === input.kind)!
      if (current.version === input.version + 1) {
        const last = (
          await db.query(
            'SELECT actor_id,player_key FROM tournament_awards WHERE event_id=$1 AND kind=$2 AND version=$3',
            [id, input.kind, current.version],
          )
        ).rows[0]
        if (last.actor_id === user.id && last.player_key === input.player) return stats
      }
      check(current.version === input.version, 409, 'Award changed. Review the latest choice.')
      check(
        input.player === null || stats.players.some((p) => p.key === input.player),
        400,
        'Choose a player who has appeared in this tournament.',
      )
      await db.query(
        'INSERT INTO tournament_awards(event_id,kind,version,player_key,actor_id) VALUES($1,$2,$3,$4,$5)',
        [id, input.kind, input.version + 1, input.player, user.id],
      )
      await audit(db, user, input.player ? 'Tournament award chosen' : 'Tournament award reset', id, {
        kind: input.kind,
        player: input.player,
      })
      return tournamentStats(ctx, id)
    }),
  )
}
