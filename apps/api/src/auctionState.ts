import type { PoolClient } from 'pg'
import type { AuctionSet, Room, Settings } from '../../../packages/contracts/src/auction.ts'
import { arrange, isOpen, natural, openSet } from '../../../packages/contracts/src/sets.ts'
import { logoUrl } from './logos.js'
import type { Handler, check } from './app.js'

type Context = Parameters<Handler>[0]
type Auction = Settings & { version: number; finished: boolean; sets: AuctionSet[] }
export type Session = Pick<Room, 'id' | 'name' | 'manager' | 'conductor' | 'ownerTeamId'> & {
  auction: Auction | null
}

// The tournament row exists even before setup. Lock it first, then read the
// latest state in separate statements so a waiting command sees its predecessor.
export async function lockAuction(
  { db, user }: Context,
  id: string,
  write: boolean,
  ensure: typeof check,
): Promise<Session> {
  const event = (
    await db.query(
      `SELECT e.name FROM tournaments t JOIN events e ON e.id=t.event_id
 WHERE t.event_id=$1 FOR ${write ? 'UPDATE' : 'SHARE'} OF t`,
      [id],
    )
  ).rows[0]
  ensure(event, 404, 'Tournament not found.')
  const manager =
    !!user &&
    (user.admin ||
      !!(
        await db.query(
          `SELECT 1 FROM roles r JOIN users u ON u.id=r.user_id
 WHERE r.event_id=$1 AND r.user_id=$2 AND r.role='organizer' AND u.organizer FOR SHARE OF r`,
          [id, user.id],
        )
      ).rowCount)
  const auction =
    (
      await db.query<Auction>(
        `SELECT mode,budget,base,bands,retention,version,finished,sets
 FROM auctions WHERE event_id=$1`,
        [id],
      )
    ).rows[0] ?? null
  const grant =
    user &&
    auction &&
    (
      await db.query(
        'SELECT role,team_id FROM auction_grants WHERE event_id=$1 AND user_id=$2 AND NOT revoked',
        [id, user.id],
      )
    ).rows[0]
  return {
    id,
    name: event.name,
    manager,
    auction,
    conductor: !!user?.admin || grant?.role === 'auctioneer',
    ownerTeamId: grant?.team_id ?? null,
  }
}

// Names one invitation or assignment. Claiming a code makes it another one.
export const grantStamp = `md5(g.id::text||COALESCE(g.user_id::text,''))::uuid`

type Lot = { id: string; playerId: string; category: string; amount: number | null; teamId: string | null }
export async function openLot(db: PoolClient, id: string): Promise<Lot | null> {
  return (
    (
      await db.query<Lot>(
        `SELECT l.id,l.player_id AS "playerId",l.team_id AS "teamId",l.amount,p.category FROM auction_lots l
 JOIN auction_players p ON p.event_id=l.event_id AND p.player_id=l.player_id
 WHERE l.event_id=$1 AND l.status='open'`,
        [id],
      )
    ).rows[0] ?? null
  )
}

// The rules for one player. Only the opening price can be the set's own. It is
// fixed once a player of the set was presented, so no bid sees it change.
export const rulesFor = (auction: Auction, category: string): Settings => ({
  ...auction,
  base: auction.sets.find((s) => s.name === category)?.base ?? auction.base,
})
// Every set, in order. An auction from before sets had an order lists only the
// names of its players, and so may an older version of this server.
export async function setsOf(db: PoolClient, id: string, sets: AuctionSet[]): Promise<AuctionSet[]> {
  const used = await db.query<{ category: string }>('SELECT DISTINCT category FROM auction_players WHERE event_id=$1', [id])
  return arrange(
    sets.map((s) => s.name),
    used.rows.map((p) => p.category),
  ).map((name) => sets.find((s) => s.name === name) ?? { name, base: null })
}
// The tournament's sets: those with a place first, then the others by name.
export const categoriesOf = async (db: PoolClient, id: string) =>
  (
    await db.query<{ id: string; name: string; position: number | null }>(
      'SELECT id,name,position FROM tournament_categories WHERE event_id=$1',
      [id],
    )
  ).rows.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || natural(a.name, b.name))

export function nextPrice(settings: Settings, current: number | null) {
  if (current === null) return settings.base
  const band = settings.bands.filter((b) => b.from <= current).at(-1)!
  return current + band.step
}

// The organizer's photo if it may be shown, or else the one the player made
// public on their own profile. Every read asks again, so hiding it works at once.
export const playerPhoto = `'/v1/photos/'||COALESCE(CASE WHEN g.photo_public THEN g.photo_id END,
  (SELECT p.photo_id FROM profiles p JOIN users u ON u.id=p.user_id
   WHERE p.user_id=COALESCE(e.account_id,e.user_id) AND p.visible AND p.photo_public AND NOT u.suspended)) AS "photoUrl"`
const playerFields = `e.id,g.name,e.playing_role AS "playingRole",${playerPhoto}`
const playerJoin = `JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id`

// Project only public fields. Eligibility freezes at setup, but consent and
// display names are always read from the current guest record.
export async function snapshot(db: PoolClient, { auction, ...access }: Session): Promise<Room> {
  const { id, manager } = access
  const room: Room = {
    ...access,
    version: 0,
    settings: null,
    finished: false,
    teams: [],
    players: [],
    sets: [],
    history: [],
    waiting: [],
    access: [],
    live: null,
  }
  if (!auction) {
    if (manager) {
      room.teams = (
        await db.query(
          `SELECT id,name,0 AS remaining,${logoUrl('event_id', 'tournament_entries.id')} AS "logoUrl" FROM tournament_entries
    WHERE event_id=$1 AND kind='team' AND status='approved' ORDER BY name,id`,
          [id],
        )
      ).rows
      room.players = (
        await db.query(
          `SELECT ${playerFields},COALESCE(k.name,'Open') AS category,'available' AS status,
    NULL AS "teamId",NULL AS price FROM tournament_entries e ${playerJoin}
    LEFT JOIN tournament_categories k ON k.id=e.category_id
    WHERE e.event_id=$1 AND e.kind='player' AND e.status='approved' ORDER BY g.name,e.id`,
          [id],
        )
      ).rows
      const saved = await categoriesOf(db, id)
      const names = arrange(
        saved.filter((c) => c.position !== null).map((c) => c.name),
        [...saved.map((c) => c.name), ...room.players.map((p) => p.category)],
      )
      room.sets = names.map((name) => ({ name, base: null }))
    }
    return room
  }
  const { version, finished, sets, ...settings } = auction
  room.version = version
  room.finished = finished
  room.settings = settings
  const lot = await openLot(db, id)
  if (lot)
    room.live = {
      playerId: lot.playerId,
      amount: lot.amount ?? 0,
      teamId: lot.teamId,
      next: nextPrice(rulesFor(auction, lot.category), lot.amount),
    }
  room.teams = (
    await db.query(
      `SELECT e.id,e.name,t.balance AS remaining,${logoUrl('e.event_id', 'e.id')} AS "logoUrl" FROM auction_teams t
 JOIN tournament_entries e ON e.event_id=t.event_id AND e.id=t.team_id
 WHERE t.event_id=$1 ORDER BY e.name,e.id`,
      [id],
    )
  ).rows
  room.players = (
    await db.query(
      `SELECT ${playerFields},p.category,s.team_id AS "teamId",s.amount AS price,
 CASE WHEN s.lot_id IS NOT NULL OR s.assigned THEN 'sold' WHEN s.team_id IS NOT NULL THEN 'retained'
 WHEN p.player_id=$2 THEN 'live' WHEN l.player_id IS NOT NULL THEN 'unsold' ELSE 'available' END AS status
 FROM auction_players p JOIN tournament_entries e ON e.event_id=p.event_id AND e.id=p.player_id
 ${playerJoin}
 LEFT JOIN auction_sales s ON s.event_id=p.event_id AND s.player_id=p.player_id
 LEFT JOIN (SELECT DISTINCT player_id FROM auction_lots WHERE event_id=$1) l ON l.player_id=p.player_id
 WHERE p.event_id=$1 ORDER BY g.name,e.id`,
      [id, lot?.playerId ?? null],
    )
  ).rows
  // Nobody needs to see that there is no player without a set.
  room.sets = (await setsOf(db, id, sets)).filter(
    (s) => !isOpen(s.name) || room.players.some((p) => p.category === s.name),
  )
  room.history = (
    await db.query(
      `
 SELECT opened AS version,'present' AS action,player_id AS "playerId",NULL::uuid AS "teamId",NULL::int AS amount
 FROM auction_lots WHERE event_id=$1
 UNION ALL SELECT closed,status,player_id,team_id,amount FROM auction_lots WHERE event_id=$1 AND closed IS NOT NULL
 UNION ALL SELECT b.version,'bid',l.player_id,b.team_id,b.amount FROM auction_bids b
 JOIN auction_lots l ON l.event_id=b.event_id AND l.id=b.lot_id WHERE b.event_id=$1 AND b.voided IS NULL
 UNION ALL SELECT version,'retain',player_id,team_id,amount FROM auction_sales WHERE event_id=$1 AND lot_id IS NULL AND NOT assigned
 UNION ALL SELECT version,action,player_id,team_id,amount FROM auction_changes WHERE event_id=$1
 UNION ALL SELECT version,'finish',NULL,NULL,NULL FROM auctions WHERE event_id=$1 AND finished
 ORDER BY version DESC,action DESC`,
      [id],
    )
  ).rows
  if (manager)
    room.waiting = (
      await db.query(
        `SELECT ${playerFields} FROM tournament_entries e ${playerJoin}
 WHERE e.event_id=$1 AND e.kind='player' AND e.status='approved'
 AND NOT EXISTS(SELECT 1 FROM auction_players p WHERE p.event_id=$1 AND p.player_id=e.id) ORDER BY g.name,e.id`,
        [id],
      )
    ).rows
  if (manager)
    room.access = (
      await db.query(
        `SELECT ${grantStamp} AS id,g.team_id AS "teamId",u.name,
 CASE WHEN g.user_id IS NULL THEN g.expires_at END AS "expiresAt"
 FROM auction_grants g LEFT JOIN users u ON u.id=g.user_id
 WHERE g.event_id=$1 AND NOT g.revoked ORDER BY g.team_id NULLS FIRST`,
        [id],
      )
    ).rows
  return room
}

// From the first player presented until the end. Names and squads are on
// screens then, so they change only through the auction room.
export async function auctionRunning(db: PoolClient, id: string) {
  return !!(
    await db.query(
      `SELECT 1 FROM auctions a WHERE a.event_id=$1 AND NOT a.finished
 AND EXISTS(SELECT 1 FROM auction_lots l WHERE l.event_id=a.event_id)`,
      [id],
    )
  ).rowCount
}
