import type { RequestHandler, Router } from 'express'
import { z } from 'zod'
import { readScore, type Change, type Setup } from '../../../packages/contracts/src/quick.ts'
import {
  followKinds,
  type Feed,
  type FeedMatch,
  type Followed,
  type Inbox,
  type NoticeSettings,
  type SearchResult,
} from '../../../packages/contracts/src/engage.ts'
import type { Handler, PrivateHandler, check } from './app.js'
import { mailReady } from './mail.js'

type Context = Parameters<Handler>[0]
type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  check: typeof check
}
const uuid = z.string().uuid().toLowerCase()
const overs = (balls: number) => Math.floor(balls / 6) + '.' + (balls % 6)

type Row = {
  id: string
  eventId: string
  event: string
  stage: string
  startsAt: Date
  home: string
  away: string
  setup: Setup
  changes: Change[]
}
function feedMatch(row: Row): FeedMatch {
  const { setup } = row
  const { innings, result } = readScore(setup, row.changes)
  const side = (n: 0 | 1) => {
    const own = innings.slice(0, 2).find((i) => i.side === n)
    const batted = own && (row.changes.length > 0 && (n === 0 || innings.length > 1))
    return {
      id: n ? row.away : row.home,
      name: setup.teams[n].name,
      runs: batted ? own.runs : null,
      wickets: batted ? own.wickets : 0,
      overs: batted ? overs(own.legal) : '',
    }
  }
  return {
    id: row.id,
    eventId: row.eventId,
    event: row.event,
    stage: row.stage,
    startsAt: row.startsAt.toISOString(),
    status: result ? 'finished' : row.changes.length ? 'live' : 'upcoming',
    result,
    sides: [side(0), side(1)],
  }
}

export function registerEngage(api: Router, services: Services) {
  const { route, auth } = services
  const check: Services['check'] = services.check

  // Tournament fixtures only. A quick match stays reachable by its link and is
  // never listed for other people.
  async function matches({ db }: Context, where: string, order: string, limit: number, values: unknown[] = []) {
    return (
      await db.query<Row>(
        `SELECT m.id,f.event_id AS "eventId",e.name AS event,f.stage,f.starts_at AS "startsAt",f.home,f.away,m.setup,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.change_id,'index',c.ball_index,'ball',c.ball)
            ORDER BY c.revision) FROM quick_changes c WHERE c.match_id=m.id),'[]') AS changes
         FROM tournament_fixtures f JOIN quick_matches m ON m.id=f.quick_id JOIN events e ON e.id=f.event_id
         LEFT JOIN LATERAL (SELECT max(created_at) AS at FROM quick_changes WHERE match_id=m.id) last ON true
         WHERE ${where} ORDER BY ${order},m.id LIMIT ${limit}`,
        values,
      )
    ).rows.map(feedMatch)
  }
  api.get(
    '/feed',
    route(async (ctx): Promise<Feed> => {
      const played = await matches(ctx, 'last.at IS NOT NULL', 'last.at DESC', 60)
      const upcoming = await matches(
        ctx,
        "last.at IS NULL AND f.starts_at>now()-interval '6 hours'",
        'f.starts_at',
        12,
      )
      const following = ctx.user
        ? await matches(
            ctx,
            `(last.at IS NOT NULL OR f.starts_at>now()-interval '6 hours') AND EXISTS(SELECT 1 FROM follows w WHERE w.user_id=$1 AND
              ((w.kind='event' AND w.target_id=f.event_id) OR (w.kind='team' AND w.target_id IN (f.home,f.away))
              OR (w.kind='player' AND EXISTS(SELECT 1 FROM match_players l JOIN profiles p ON p.user_id=l.user_id AND p.visible
                JOIN users u ON u.id=l.user_id AND NOT u.suspended WHERE l.match_id=m.id AND l.user_id=w.target_id))))`,
            'last.at DESC NULLS LAST,f.starts_at',
            20,
            [ctx.user.id],
          )
        : []
      return {
        live: played.filter((m) => m.status === 'live').slice(0, 12),
        recent: played.filter((m) => m.status === 'finished').slice(0, 12),
        upcoming,
        following,
      }
    }),
  )

  api.get(
    '/search',
    route(async ({ db, req }): Promise<SearchResult> => {
      const q = z.string().trim().max(80).parse(req.query.q ?? '')
      const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
      const tournaments = (
        await db.query(
          'SELECT e.id,e.name,t.open FROM tournaments t JOIN events e ON e.id=t.event_id WHERE e.name ILIKE $1 ORDER BY e.name,e.id LIMIT 20',
          [like],
        )
      ).rows
      const teams = (
        await db.query(
          `SELECT t.id,t.name,e.id AS "eventId",e.name AS event FROM tournament_entries t JOIN events e ON e.id=t.event_id
           WHERE t.kind='team' AND t.status='approved' AND t.name ILIKE $1 ORDER BY t.name,e.name,t.id LIMIT 60`,
          [like],
        )
      ).rows
      // Public profiles only, and only for a name someone already has in mind.
      const players =
        q.length < 2
          ? []
          : (
              await db.query(
                `SELECT p.user_id AS id,p.data->>'name' AS name,
                  concat_ws(', ',NULLIF(p.data->>'playingRole',''),NULLIF(p.data->>'location','')) AS detail
                 FROM profiles p JOIN users u ON u.id=p.user_id
                 WHERE p.visible AND NOT u.suspended AND (p.data->>'name' ILIKE $1 OR p.data->>'nickname' ILIKE $1)
                 ORDER BY 2,1 LIMIT 20`,
                [like],
              )
            ).rows
      return { tournaments, teams, players }
    }),
  )

  async function follows({ db }: Context, user: string) {
    return (
      await db.query<Followed>(
        `SELECT * FROM (
          SELECT 'event' AS kind,e.id,e.name,NULL AS detail,'tournaments/'||e.id AS path,w.created_at
            FROM follows w JOIN events e ON e.id=w.target_id WHERE w.user_id=$1 AND w.kind='event'
          UNION ALL SELECT 'team',t.id,t.name,e.name,'tournaments/'||e.id,w.created_at
            FROM follows w JOIN tournament_entries t ON t.id=w.target_id JOIN events e ON e.id=t.event_id
            WHERE w.user_id=$1 AND w.kind='team'
          UNION ALL SELECT 'player',p.user_id,p.data->>'name',NULL,'player/'||p.user_id,w.created_at
            FROM follows w JOIN profiles p ON p.user_id=w.target_id AND p.visible
            JOIN users u ON u.id=p.user_id AND NOT u.suspended WHERE w.user_id=$1 AND w.kind='player'
        ) list ORDER BY name,id`,
        [user],
      )
    ).rows.map(({ kind, id, name, detail, path }) => ({ kind, id, name, detail, path }))
  }
  api.get(
    '/me/follows',
    auth((ctx) => follows(ctx, ctx.user.id)),
  )
  // The request states the wanted outcome, so a repeat changes nothing.
  api.put(
    '/me/follows',
    auth(async (ctx) => {
      const { db, user, req } = ctx
      const { kind, id, follow } = z
        .strictObject({ kind: z.enum(followKinds), id: uuid, follow: z.boolean() })
        .parse(req.body)
      if (!follow) {
        await db.query('DELETE FROM follows WHERE user_id=$1 AND kind=$2 AND target_id=$3', [user.id, kind, id])
        return follows(ctx, user.id)
      }
      check(kind !== 'player' || id !== user.id, 400, 'You already receive updates about your own matches.')
      const target = await db.query(
        {
          event: 'SELECT 1 FROM tournaments WHERE event_id=$1',
          team: "SELECT 1 FROM tournament_entries WHERE id=$1 AND kind='team' AND status='approved'",
          player:
            'SELECT 1 FROM profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=$1 AND p.visible AND NOT u.suspended',
        }[kind],
        [id],
      )
      check(target.rowCount, 404, 'This is no longer available to follow.')
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['follow:' + user.id])
      const { n } = (await db.query('SELECT count(*)::int AS n FROM follows WHERE user_id=$1', [user.id])).rows[0]
      check(n < 500, 409, 'You follow 500 items. Unfollow one first.')
      await db.query('INSERT INTO follows(user_id,kind,target_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [
        user.id,
        kind,
        id,
      ])
      return follows(ctx, user.id)
    }),
  )

  async function inbox({ db }: Context, user: string): Promise<Inbox> {
    const items = (
      await db.query(
        `SELECT id,kind,title,body,path,created_at AS "createdAt",read_at IS NOT NULL AS read
         FROM notifications WHERE user_id=$1 ORDER BY created_at DESC,id LIMIT 50`,
        [user],
      )
    ).rows
    const { unread } = (
      await db.query('SELECT count(*)::int AS unread FROM notifications WHERE user_id=$1 AND read_at IS NULL', [user])
    ).rows[0]
    return { unread, items }
  }
  api.get(
    '/me/notifications',
    auth((ctx) => inbox(ctx, ctx.user.id)),
  )
  // Mark only what the person has seen. Anything newer stays unread.
  api.post(
    '/me/notifications/read',
    auth(async (ctx) => {
      const { ids } = z.strictObject({ ids: z.array(uuid).max(50) }).parse(ctx.req.body)
      await ctx.db.query(
        'UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id=ANY($2::uuid[]) AND read_at IS NULL',
        [ctx.user.id, ids],
      )
      return inbox(ctx, ctx.user.id)
    }),
  )

  async function settings({ db }: Context, user: string): Promise<NoticeSettings> {
    const row = (
      await db.query('SELECT matches,auctions,email FROM notification_settings WHERE user_id=$1', [user])
    ).rows[0]
    return { ...(row ?? { matches: true, auctions: true, email: false }), emailAvailable: mailReady() }
  }
  api.get(
    '/me/updates',
    auth((ctx) => settings(ctx, ctx.user.id)),
  )
  api.put(
    '/me/updates',
    auth(async (ctx) => {
      const { matches, auctions, email } = z
        .strictObject({ matches: z.boolean(), auctions: z.boolean(), email: z.boolean() })
        .parse(ctx.req.body)
      check(!email || mailReady(), 409, 'Email updates are not available yet.')
      await ctx.db.query(
        `INSERT INTO notification_settings(user_id,matches,auctions,email) VALUES($1,$2,$3,$4)
         ON CONFLICT(user_id) DO UPDATE SET matches=$2,auctions=$3,email=$4`,
        [ctx.user.id, matches, auctions, email],
      )
      return settings(ctx, ctx.user.id)
    }),
  )
}
