import { isValidBid } from '../../../packages/contracts/src/auction.ts'
import { createHash, randomUUID } from 'node:crypto'
import type { RequestHandler, Router } from 'express'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import type { AuctionCommand, AuctionReceipt, AuctionSet } from '../../../packages/contracts/src/auction.ts'
import { arrange, isOpen, openSet } from '../../../packages/contracts/src/sets.ts'
import { freshness, unmoved, type Placed } from './fresh.js'
import { auctionFinished, playerSold, signingsUndone } from './notify.js'
import type { Handler, PrivateHandler, audit, check } from './app.js'
import { changed } from './changed.js'
import {
  categoriesOf,
  grantStamp,
  lockAuction,
  nextPrice,
  openLot,
  rulesFor,
  setsOf,
  snapshot,
  type Session,
} from './auctionState.js'

type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  audit: typeof audit
  check: typeof check
}
const uuid = z.string().uuid().toLowerCase()
const points = z.number().int().min(1).max(100_000_000)
const version = z.number().int().positive()
const category = z
  .string()
  .trim()
  .normalize()
  .min(1)
  .max(50)
  .regex(/^[^\p{Cc}]+$/u)
const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('setup'),
    mode: z.enum(['physical', 'online', 'hybrid']),
    budget: points,
    base: points,
    retention: z.boolean(),
    bands: z
      .array(z.strictObject({ from: z.number().int().min(0).max(100_000_000), step: points }))
      .min(1)
      .max(20),
    categories: z.array(z.strictObject({ playerId: uuid, category })).default([]),
  }),
  z.strictObject({
    action: z.enum(['invite', 'revoke']),
    expectedVersion: version,
    teamId: uuid.nullable(),
    // The assignment on the sender's screen. An older app leaves it out.
    seen: z.guid().nullable().optional(),
  }),
  z.strictObject({
    action: z.literal('claim'),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-F0-9]{24}$/),
  }),
  z.strictObject({ action: z.enum(['present', 'close']), version, playerId: uuid }),
  z.strictObject({
    action: z.literal('bid'),
    version,
    playerId: uuid,
    teamId: uuid,
    amount: points,
    floor: z.boolean(),
  }),
  z.strictObject({ action: z.literal('retain'), version, playerId: uuid, teamId: uuid, amount: points }),
  z.strictObject({ action: z.literal('finish'), version }),
  z.strictObject({ action: z.literal('undo'), version, playerId: uuid }),
  z.strictObject({ action: z.literal('correct'), version, playerId: uuid, teamId: uuid, amount: points }),
  z.strictObject({ action: z.literal('add'), players: z.array(uuid).min(1).max(400), category: category.optional() }),
  z.strictObject({ action: z.literal('add_set'), name: category }),
  z.strictObject({
    action: z.literal('edit_set'),
    set: category,
    name: category.optional(),
    base: points.nullable().optional(),
    seen: z.strictObject({ base: points.nullable() }).optional(),
  }),
  z.strictObject({ action: z.literal('delete_set'), set: category, seen: z.number().int().min(0).optional() }),
  z.strictObject({
    action: z.literal('order_sets'),
    order: z.array(category).min(1).max(500),
    seen: z.array(category).max(500).optional(),
  }),
  z.strictObject({
    action: z.literal('fill_set'),
    set: category,
    add: z.array(uuid).max(400),
    remove: z.array(uuid).max(400),
    seen: z.record(uuid, category.nullable()).optional(),
  }),
  z.strictObject({
    action: z.literal('assign'),
    version,
    playerId: uuid,
    teamId: uuid.nullable(),
    amount: z.number().int().min(0).max(100_000_000),
  }),
])
type Action = z.infer<typeof command>
type SetAction = Extract<Action, { action: `${string}_set` | 'order_sets' }>
const aboutSets = (c: Action): c is SetAction => /_sets?$/.test(c.action)
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
// Recover a lost invitation response with the original high-entropy request
// key. Neither the raw key nor the bearer code is stored in the database.
const codeFor = (grantId: string, key: string) =>
  hash('invite:' + grantId + ':' + key)
    .slice(0, 24)
    .toUpperCase()

function authorize(s: Session, c: AuctionCommand, ensure: typeof check) {
  switch (c.action) {
    case 'setup':
    case 'invite':
    case 'revoke':
    case 'retain':
    case 'add':
    case 'add_set':
    case 'edit_set':
    case 'delete_set':
    case 'order_sets':
    case 'fill_set':
    case 'assign':
      return ensure(s.manager)
    // Where owners bid for themselves, nobody else may touch a bid.
    case 'undo':
    case 'correct':
      return ensure(
        s.conductor && s.auction?.mode !== 'online',
        403,
        'Only the auctioneer of a physical or hybrid auction can correct a bid.',
      )
    case 'claim':
      return // Verified against a single active grant at redemption or replay.
    case 'bid':
      if (c.floor)
        ensure(
          s.conductor && s.auction?.mode !== 'online',
          403,
          'Floor bids require a physical or hybrid auctioneer.',
        )
      else
        ensure(
          s.ownerTeamId === c.teamId && s.auction?.mode !== 'physical',
          403,
          'You cannot bid for this team in this auction.',
        )
      return
    default:
      ensure(s.conductor, 403, 'Auctioneer access required.')
  }
}

async function setup(
  db: PoolClient,
  id: string,
  c: Extract<Action, { action: 'setup' }>,
  ensure: typeof check,
) {
  ensure(c.base <= c.budget, 400, 'Opening price exceeds the budget.')
  ensure(
    c.bands.every((b, i) => (i === 0 ? b.from === 0 : b.from > c.bands[i - 1].from)),
    400,
    'Start increments at zero and increase each threshold.',
  )
  ensure(
    new Set(c.categories.map((x) => x.playerId)).size === c.categories.length,
    400,
    'Choose only one category per player.',
  )
  await db.query(
    `INSERT INTO auctions(event_id,mode,budget,base,bands,retention,version)
 SELECT event_id,$2,$3,$4,$5,$6,auction_version+1 FROM tournaments WHERE event_id=$1`,
    [id, c.mode, c.budget, c.base, JSON.stringify(c.bands), c.retention],
  )
  const teams = await db.query(
    `INSERT INTO auction_teams(event_id,team_id,balance)
 SELECT event_id,id,$2 FROM tournament_entries WHERE event_id=$1 AND status='approved' AND kind='team'`,
    [id, c.budget],
  )
  ensure((teams.rowCount ?? 0) >= 2, 409, 'Approve at least two teams first.')
  const players = await db.query(
    `INSERT INTO auction_players(event_id,player_id,category)
 SELECT e.event_id,e.id,COALESCE(c.category,k.name,'Open') FROM tournament_entries e
 LEFT JOIN tournament_categories k ON k.id=e.category_id
 LEFT JOIN jsonb_to_recordset($2::jsonb) c("playerId" uuid,category text) ON c."playerId"=e.id
 WHERE e.event_id=$1 AND e.status='approved' AND e.kind='player' RETURNING player_id`,
    [id, JSON.stringify(c.categories)],
  )
  ensure(players.rowCount, 409, 'Approve at least one individual player first.')
  const ids = new Set(players.rows.map((p) => p.player_id))
  ensure(
    c.categories.every((x) => ids.has(x.playerId)),
    400,
    'Choose eligible players from this tournament.',
  )
  // The tournament's sets come along in their order, also the empty ones.
  const saved = await categoriesOf(db, id)
  const used = await setsOf(db, id, [])
  const sets = arrange(
    saved.filter((k) => k.position !== null).map((k) => k.name),
    [...saved, ...used].map((k) => k.name),
  )
  await db.query('UPDATE auctions SET sets=$2 WHERE event_id=$1', [
    id,
    JSON.stringify(sets.map((name) => ({ name, base: null }))),
  ])
}

// Approved players join the pool, with their saved category unless one is given.
async function add(db: PoolClient, id: string, players: string[], category?: string) {
  return (
    (
      await db.query(
        `INSERT INTO auction_players(event_id,player_id,category)
 SELECT e.event_id,e.id,COALESCE($3,k.name,'Open') FROM tournament_entries e
 LEFT JOIN tournament_categories k ON k.id=e.category_id
 WHERE e.event_id=$1 AND e.id=ANY($2::uuid[]) AND e.status='approved' AND e.kind='player'
 ON CONFLICT DO NOTHING`,
        [id, players, category ?? null],
      )
    ).rowCount ?? 0
  )
}

// The organizer arranges sets until their players come up. Nothing here changes
// a price, a bid or a sale. Returns what the activity record says.
async function arrangeSets(
  db: PoolClient,
  id: string,
  auction: NonNullable<Session['auction']>,
  c: SetAction,
  ensure: typeof check,
) {
  const fresh = freshness(ensure)
  const sets = await setsOf(db, id, auction.sets)
  const save = (next: AuctionSet[]) =>
    db.query('UPDATE auctions SET sets=$2 WHERE event_id=$1', [id, JSON.stringify(next)])
  const names = sets.map((s) => s.name)
  if (c.action === 'order_sets') {
    // A screen that is out of date neither loses nor invents a set. Players
    // without a set are only listed while there are some.
    const loose = await db.query('SELECT 1 FROM auction_players WHERE event_id=$1 AND category=$2 LIMIT 1', [id, openSet])
    const shown = names.filter((n) => n !== openSet || loose.rowCount)
    fresh(c.seen, shown, c.order, `The order is now ${shown.join(', ')}.`)
    const order = [...new Set([...c.order.filter((n) => names.includes(n)), ...names])]
    await save(order.map((n) => sets.find((s) => s.name === n)!))
    return changed({ order: names }, { order })
  }
  if (c.action === 'add_set') {
    ensure(!isOpen(c.name), 409, `${openSet} is the list of players without a set. Choose another name.`)
    // Adding it again changes nothing, so a retry is harmless.
    if (names.some((n) => n.toLowerCase() === c.name.toLowerCase())) return {}
    ensure(names.length < 30, 409, 'An auction can have 30 sets.')
    await save([...sets, { name: c.name, base: null }])
    return { about: c.name }
  }
  const set = sets.find((s) => s.name === c.set)
  // Already deleted, so a repeated request has nothing to add.
  if (!set && c.action === 'delete_set') return {}
  ensure(set && set.name !== openSet, 409, 'This set was renamed or deleted. Close this and look again.')
  if (c.action === 'fill_set') {
    const wanted = [...new Set(c.add)]
    const players = (
      await db.query<Placed & { pooled: boolean; presented: boolean }>(
        `SELECT e.id,g.name,NULLIF(p.category,$3) AS now,NULLIF(p.category,$3) AS set,p.player_id IS NOT NULL AS pooled,
 EXISTS(SELECT 1 FROM auction_lots l WHERE l.event_id=$1 AND l.player_id=e.id) AS presented
 FROM tournament_entries e JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id
 LEFT JOIN auction_players p ON p.event_id=e.event_id AND p.player_id=e.id
 WHERE e.event_id=$1 AND e.id=ANY($2::uuid[]) AND e.kind='player' AND e.status='approved' ORDER BY g.name,e.id`,
        [id, [...wanted, ...c.remove], openSet],
      )
    ).rows
    const adding = players.filter((p) => wanted.includes(p.id))
    ensure(
      adding.length === wanted.length,
      409,
      'A player is no longer in this tournament. Check the list and save again.',
    )
    unmoved(ensure, c.seen, adding, set.name)
    // Taking someone out of a set they have left changes nothing.
    const moving = players.filter((p) => (wanted.includes(p.id) ? p.now !== set.name : p.now === set.name))
    const late = moving.filter((p) => p.presented).map((p) => p.name)
    ensure(
      !late.length,
      409,
      `${late.join(', ')} ${late.length === 1 ? 'was' : 'were'} already presented and cannot change the set any more.`,
    )
    await add(db, id, wanted, set.name)
    await db.query(
      `UPDATE auction_players SET category=CASE WHEN player_id=ANY($2::uuid[]) THEN $3 ELSE $4 END
 WHERE event_id=$1 AND player_id=ANY($5::uuid[])`,
      [id, wanted, set.name, openSet, moving.map((p) => p.id)],
    )
    await save(await setsOf(db, id, sets))
    const members = await db.query<{ id: string; name: string }>(
      `SELECT e.id,g.name FROM auction_players p JOIN tournament_entries e ON e.event_id=p.event_id AND e.id=p.player_id
 JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id WHERE p.event_id=$1 AND p.category=$2 ORDER BY g.name,e.id`,
      [id, set.name],
    )
    const after = members.rows.map((p) => p.name)
    const added = new Set(moving.filter((p) => wanted.includes(p.id)).map((p) => p.id))
    const kept = members.rows.filter((p) => !added.has(p.id)).map((p) => p.name)
    const gone = moving.filter((p) => !wanted.includes(p.id)).map((p) => p.name)
    return { about: set.name, ...changed({ players: [...kept, ...gone] }, { players: after }) }
  }
  const members = await db.query<{ presented: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM auction_lots l WHERE l.event_id=$1 AND l.player_id=p.player_id) AS presented
 FROM auction_players p WHERE p.event_id=$1 AND p.category=$2`,
    [id, set.name],
  )
  ensure(
    !members.rows.some((p) => p.presented),
    409,
    `A player of ${set.name} was already presented, so this set stays as it is.`,
  )
  const move = (to: string) =>
    db.query('UPDATE auction_players SET category=$3 WHERE event_id=$1 AND category=$2', [id, set.name, to])
  if (c.action === 'delete_set') {
    const count = members.rows.length
    fresh(c.seen, count, 0, `${set.name} now has ${count} ${count === 1 ? 'player' : 'players'}.`)
    await move(openSet)
    await save(await setsOf(db, id, sets.filter((s) => s !== set)))
    return { about: set.name }
  }
  const { name = set.name, base = set.base } = c
  if (c.base !== undefined) {
    const price = set.base ?? auction.base
    fresh(c.seen, { base: set.base }, { base: c.base }, `The opening price is now ${price} points.`)
    ensure(base === null || base <= auction.budget, 400, 'Opening price must fit within the team purse.')
  }
  if (name !== set.name) {
    ensure(!isOpen(name), 409, `${openSet} is the list of players without a set. Choose another name.`)
    ensure(
      !names.some((n) => n !== set.name && n.toLowerCase() === name.toLowerCase()),
      409,
      'A set with this name already exists.',
    )
    await move(name)
  }
  await save(sets.map((s) => (s === set ? { name, base } : s)))
  return {
    about: set.name,
    ...changed({ name: set.name, openingPrice: set.base }, { name, openingPrice: base }),
  }
}
const inPool = async (db: PoolClient, id: string, players: string[]) =>
  (
    await db.query('SELECT 1 FROM auction_players WHERE event_id=$1 AND player_id=ANY($2::uuid[])', [
      id,
      players,
    ])
  ).rowCount

const record = (
  db: PoolClient,
  id: string,
  version: number,
  userId: string,
  action: 'undo' | 'correct' | 'assign' | 'release',
  playerId: string,
  teamId: string | null = null,
  amount: number | null = null,
) =>
  db.query(
    `INSERT INTO auction_changes(event_id,version,action,player_id,team_id,amount,actor_id)
 VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [id, version, action, playerId, teamId, amount, userId],
  )

// The organizer's word is final, so this works at any price the purse allows
// and also after the auction. Only an open lot has to be closed first, because
// the leading team's purse is spoken for.
async function assign(
  db: PoolClient,
  id: string,
  userId: string,
  c: Extract<Action, { action: 'assign' }>,
  ensure: typeof check,
) {
  ensure(!(await openLot(db, id)), 409, 'Close the current player first.')
  const version = c.version + 1
  // The refund trigger gives back what the earlier team paid.
  const removed = await db.query('DELETE FROM auction_sales WHERE event_id=$1 AND player_id=$2', [id, c.playerId])
  if (!c.teamId) {
    ensure(removed.rowCount, 409, 'This player is not in a team.')
    await record(db, id, version, userId, 'release', c.playerId)
    return
  }
  await add(db, id, [c.playerId])
  ensure(await inPool(db, id, [c.playerId]), 400, 'Choose an approved player from this tournament.')
  const team = (
    await db.query('SELECT balance FROM auction_teams WHERE event_id=$1 AND team_id=$2', [id, c.teamId])
  ).rows[0]
  ensure(team, 400, 'Choose a team in this auction.')
  ensure(team.balance >= c.amount, 409, 'Insufficient points in this team’s purse.')
  await db.query(
    `INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,assigned,actor_id)
 VALUES($1,$2,$3,$4,$5,true,$6)`,
    [id, c.playerId, c.teamId, c.amount, version, userId],
  )
  await record(db, id, version, userId, 'assign', c.playerId, c.teamId, c.amount)
}

async function play(
  db: PoolClient,
  id: string,
  userId: string,
  auction: NonNullable<Session['auction']>,
  c: Extract<Action, { version: number }>,
  ensure: typeof check,
) {
  if (c.action === 'assign') return assign(db, id, userId, c, ensure)
  const lot = await openLot(db, id)
  const version = c.version + 1
  if (c.action === 'finish') {
    ensure(!lot, 409, 'Close the current player first.')
    const pending = await db.query(
      `SELECT 1 FROM auction_players p WHERE p.event_id=$1
  AND NOT EXISTS(SELECT 1 FROM auction_lots l WHERE l.event_id=$1 AND l.player_id=p.player_id)
  AND NOT EXISTS(SELECT 1 FROM auction_sales s WHERE s.event_id=$1 AND s.player_id=p.player_id) LIMIT 1`,
      [id],
    )
    ensure(!pending.rowCount, 409, 'Present all remaining players before finishing.')
    return
  }
  if (c.action === 'present' || c.action === 'retain') {
    ensure(!lot, 409, 'Close the current player first.')
    const available = await db.query(
      `SELECT 1 FROM auction_players p WHERE p.event_id=$1 AND p.player_id=$2
  AND NOT EXISTS(SELECT 1 FROM auction_sales WHERE event_id=$1 AND player_id=$2)`,
      [id, c.playerId],
    )
    ensure(available.rowCount, 409, 'Choose an available or unsold player.')
    if (c.action === 'present') {
      await db.query('INSERT INTO auction_lots(event_id,player_id,opened) VALUES($1,$2,$3)', [
        id,
        c.playerId,
        version,
      ])
      return
    }
    ensure(
      auction.retention &&
        !(await db.query('SELECT 1 FROM auction_lots WHERE event_id=$1 LIMIT 1', [id])).rowCount,
      409,
      'Retention must be enabled and completed before the first player is presented.',
    )
  }
  if (c.action === 'retain' || c.action === 'bid' || c.action === 'correct') {
    const team = (
      await db.query('SELECT balance FROM auction_teams WHERE event_id=$1 AND team_id=$2', [id, c.teamId])
    ).rows[0]
    ensure(team, 400, 'Choose a team in this auction.')
    ensure(team.balance >= c.amount, 409, 'Insufficient points in this team’s purse.')
    if (c.action === 'retain') {
      await db.query(
        `INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,actor_id)
   VALUES($1,$2,$3,$4,$5,$6)`,
        [id, c.playerId, c.teamId, c.amount, version, userId],
      )
      return
    }
  }
  ensure(lot && lot.playerId === c.playerId, 409, 'This player is no longer live. Refresh the auction.')
  const settings = rulesFor(auction, lot.category)
  if (c.action === 'undo' || c.action === 'correct') {
    ensure(lot.teamId, 409, 'There is no bid to correct.')
    const amount = c.action === 'correct' ? c.amount : null
    if (c.action === 'correct') {
      ensure(c.amount >= settings.base, 400, `The lowest bid is the opening price, ${settings.base}.`)
      ensure(c.amount !== lot.amount || c.teamId !== lot.teamId, 409, 'This is already the leading bid.')
    }
    // The last bid was the mistake. A lower amount also takes back every bid
    // at or above it, so the highest one left always leads.
    await db.query(
      `UPDATE auction_bids SET voided=$3 WHERE event_id=$1 AND lot_id=$2 AND voided IS NULL
   AND (amount=$4 OR amount>=$5::integer)`,
      [id, lot.id, version, lot.amount, amount],
    )
    if (c.action === 'correct')
      await db.query(
        `INSERT INTO auction_bids(event_id,version,lot_id,team_id,amount,actor_id)
   VALUES($1,$2,$3,$4,$5,$6)`,
        [id, version, lot.id, c.teamId, c.amount, userId],
      )
    await db.query(
      `UPDATE auction_lots l SET team_id=b.team_id,amount=b.amount
   FROM (SELECT 1) x LEFT JOIN LATERAL (SELECT team_id,amount FROM auction_bids
     WHERE event_id=$1 AND lot_id=$2 AND voided IS NULL ORDER BY amount DESC LIMIT 1) b ON true
   WHERE l.event_id=$1 AND l.id=$2`,
      [id, lot.id],
    )
    if (c.action === 'undo') await record(db, id, version, userId, 'undo', c.playerId, lot.teamId, lot.amount)
    else await record(db, id, version, userId, 'correct', c.playerId, c.teamId, c.amount)
    return
  }
  if (c.action === 'bid') {
    ensure(lot.teamId !== c.teamId, 409, 'This team already leads.')
    ensure(
      isValidBid(settings, nextPrice(settings, lot.amount), c.amount),
      409,
      `Bid ${nextPrice(settings, lot.amount)} or use a higher valid increment.`,
    )
    await db.query(
      `INSERT INTO auction_bids(event_id,version,lot_id,team_id,amount,actor_id)
  VALUES($1,$2,$3,$4,$5,$6)`,
      [id, version, lot.id, c.teamId, c.amount, userId],
    )
    await db.query('UPDATE auction_lots SET team_id=$3,amount=$4 WHERE event_id=$1 AND id=$2', [
      id,
      lot.id,
      c.teamId,
      c.amount,
    ])
  } else {
    await db.query('UPDATE auction_lots SET status=$3,closed=$4 WHERE event_id=$1 AND id=$2', [
      id,
      lot.id,
      lot.teamId ? 'sold' : 'unsold',
      version,
    ])
    // The sale trigger debits the purse exactly once, in this transaction.
    if (lot.teamId)
      await db.query(
        `INSERT INTO auction_sales(event_id,player_id,team_id,amount,version,lot_id,actor_id)
   VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [id, c.playerId, lot.teamId, lot.amount, version, lot.id, userId],
      )
  }
}

async function access(
  db: PoolClient,
  id: string,
  userId: string,
  c: Extract<Action, { action: 'invite' | 'claim' | 'revoke' }>,
  key: string,
  ensure: typeof check,
) {
  if (c.action === 'claim') {
    const assigned = await db.query(
      'SELECT 1 FROM auction_grants WHERE event_id=$1 AND user_id=$2 AND NOT revoked',
      [id, userId],
    )
    ensure(!assigned.rowCount, 409, 'You already have a role in this auction.')
    const claimed = await db.query(
      `UPDATE auction_grants SET user_id=$3 WHERE event_id=$1 AND digest=$2
    AND user_id IS NULL AND NOT revoked AND expires_at>clock_timestamp()`,
      [id, hash(c.code), userId],
    )
    ensure(claimed.rowCount, 403, 'This code is invalid, expired or already used.')
    return
  }
  const removed = await db.query(
    `UPDATE auction_grants SET revoked=true
 WHERE event_id=$1 AND team_id IS NOT DISTINCT FROM $2::uuid AND NOT revoked`,
    [id, c.teamId],
  )
  if (c.action === 'revoke') {
    ensure(removed.rowCount, 409, 'There is no active invitation or assignment.')
    return
  }
  if (c.teamId)
    ensure(
      (await db.query('SELECT 1 FROM auction_teams WHERE event_id=$1 AND team_id=$2', [id, c.teamId]))
        .rowCount,
      400,
      'Choose a team in this auction.',
    )
  const grantId = randomUUID()
  await db.query(
    `INSERT INTO auction_grants(id,event_id,role,team_id,digest,expires_at)
 VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '24 hours')`,
    [grantId, id, c.teamId ? 'owner' : 'auctioneer', c.teamId, hash(codeFor(grantId, key))],
  )
  return grantId
}

// Everything an auction added. The tournament keeps its teams and players.
// The caller holds the tournament lock.
export async function removeAuction(db: PoolClient, id: string) {
  for (const table of ['changes', 'sales', 'bids', 'lots', 'grants', 'receipts', 'players', 'teams'])
    await db.query(`DELETE FROM auction_${table} WHERE event_id=$1`, [id])
  await db.query('DELETE FROM auctions WHERE event_id=$1', [id])
}

// Whether access changed without a new version since the last one.
const hidden = async (db: PoolClient, id: string, version: number) =>
  !!(
    await db.query(
      `SELECT 1 FROM auction_receipts WHERE event_id=$1 AND (result->>'version')::int=$2
       AND result ? 'quiet' LIMIT 1`,
      [id, version],
    )
  ).rowCount

// What an activity record says about a corrected bid, a squad place or access.
type Told = Extract<Action, { action: 'undo' | 'correct' | 'assign' }> | Extract<AuctionCommand, { action: 'invite' | 'revoke' }>
const told = (c: AuctionCommand): c is Told => ['undo', 'correct', 'assign', 'invite', 'revoke'].includes(c.action)
export const nameOf = async (db: PoolClient, id: string, entry: string | null | undefined): Promise<string | null> =>
  (
    await db.query<{ name: string }>(
      `SELECT COALESCE(g.name,e.name) AS name FROM tournament_entries e
       LEFT JOIN guests g ON g.id=e.guest_id AND g.event_id=e.event_id WHERE e.event_id=$1 AND e.id=$2`,
      [id, entry ?? null],
    )
  ).rows[0]?.name ?? null
const unused = 'unused invitation'
async function facts(db: PoolClient, id: string, c: Told) {
  if ('expectedVersion' in c) {
    const grant = (
      await db.query<{ name: string | null }>(
        `SELECT u.name FROM auction_grants g LEFT JOIN users u ON u.id=g.user_id
         WHERE g.event_id=$1 AND g.team_id IS NOT DISTINCT FROM $2::uuid AND NOT g.revoked`,
        [id, c.teamId],
      )
    ).rows[0]
    return { access: grant ? (grant.name ?? unused) : null }
  }
  const place =
    c.action === 'assign'
      ? (
          await db.query<{ teamId: string; amount: number }>(
            'SELECT team_id AS "teamId",amount FROM auction_sales WHERE event_id=$1 AND player_id=$2',
            [id, c.playerId],
          )
        ).rows[0]
      : await openLot(db, id)
  return { team: await nameOf(db, id, place?.teamId), amount: place?.amount ?? null }
}

export function registerAuctions(api: Router, services: Services) {
  const { route, auth, audit } = services
  const check: Services['check'] = services.check
  const path = '/auctions/:id'
  api.get(
    path,
    route(async (ctx) => {
      const state = await lockAuction(ctx, uuid.parse(ctx.req.params.id), false, check)
      return snapshot(ctx.db, state)
    }),
  )
  // A wrong purse or a missing team can be put right until the first player.
  api.delete(
    path,
    auth(async (ctx) => {
      const { db, user } = ctx
      const { id, manager, auction } = await lockAuction(ctx, uuid.parse(ctx.req.params.id), true, check)
      check(manager)
      const seen = z.strictObject({ version }).parse(ctx.req.body)
      // Already reset, so a repeated request has nothing to add.
      if (!auction) return { id }
      const begun = await db.query('SELECT 1 FROM auction_lots WHERE event_id=$1 LIMIT 1', [id])
      check(!auction.finished && !begun.rowCount, 409, 'The auction has started, so its setup cannot be reset.')
      check(seen.version === auction.version, 409, 'The auction changed. Check it again before resetting.')
      await removeAuction(db, id)
      await db.query('UPDATE tournaments SET auction_version=$2 WHERE event_id=$1', [id, auction.version])
      await signingsUndone(db, id)
      ctx.announce(id)
      await audit(db, user, 'auction.reset', id)
      return { id }
    }),
  )
  api.post(
    path,
    auth(async (ctx): Promise<AuctionReceipt | { error: string }> => {
      const { db, req, user } = ctx
      const key = z.uuidv4().toLowerCase().parse(req.get('Idempotency-Key'))
      const c = command.parse(req.body)
      const s = await lockAuction(ctx, uuid.parse(req.params.id), true, check)
      const { id, auction } = s
      authorize(s, c, check)
      const keys = [id, user.id, hash('request:' + key).slice(0, 32)]
      const digest = hash(JSON.stringify(c))
      const prior = (
        await db.query(
          `SELECT digest,result FROM auction_receipts
   WHERE event_id=$1 AND user_id=$2 AND request_key=$3`,
          keys,
        )
      ).rows[0]
      if (prior) {
        check(prior.digest === digest, 409, 'This request ID has already been used for a different action.')
        if (c.action === 'claim')
          check(
            (
              await db.query(
                `SELECT 1 FROM auction_grants WHERE event_id=$1
   AND user_id=$2 AND digest=$3 AND NOT revoked`,
                [id, user.id, hash(c.code)],
              )
            ).rowCount,
            403,
            'This assignment was revoked.',
          )
        const { version, grantId } = prior.result
        return grantId ? { version, code: codeFor(grantId, key) } : { version }
      }
      let grantId: string | undefined
      let before = {}
      // More players, other sets or another owner change no price, so they must not refuse
      // the next bid. An older app says nothing about the assignment it replaces,
      // only which version it saw, so its changes still count.
      const swap = (c.action === 'claim' || ('expectedVersion' in c && c.seen !== undefined)) && !!(await openLot(db, id))
      const quiet = c.action === 'add' || aboutSets(c) || swap
      let arranged = {}
      let version = (auction?.version ?? 0) + (quiet ? 0 : 1)
      if (c.action === 'setup') {
        check(!auction, 409, 'This tournament already has an auction.')
        await setup(db, id, c, check)
        version = (await db.query('SELECT version FROM auctions WHERE event_id=$1', [id])).rows[0].version
      } else {
        check(auction, 409, 'Set up the auction first.')
        // A squad can still be put right after the auction.
        check(!auction.finished || c.action === 'assign', 409, 'This auction has finished.')
        // It cannot name what it replaces, and a quiet change left the version as
        // it was. With another version it looks again before it asks again.
        if ('expectedVersion' in c && c.seen === undefined && (await hidden(db, id, auction.version))) {
          await db.query('UPDATE auctions SET version=version+1 WHERE event_id=$1', [id])
          ctx.announce(id)
          // Throwing would undo the new version.
          ctx.res.status(409)
          return { error: 'Access may have changed. Review the latest assignment.' }
        }
        if ('expectedVersion' in c) {
          const now = await db.query<{ stamp: string }>(
            `SELECT ${grantStamp} AS stamp FROM auction_grants g
             WHERE event_id=$1 AND team_id IS NOT DISTINCT FROM $2::uuid AND NOT revoked`,
            [id, c.teamId],
          )
          check(
            c.seen === undefined ? c.expectedVersion === auction.version : c.seen === (now.rows[0]?.stamp ?? null),
            409,
            'Access may have changed. Review the latest assignment.',
          )
        }
        if (told(c)) before = await facts(db, id, c)
        if ('version' in c) {
          check(
            c.version === auction.version,
            409,
            'The auction changed. Refresh and check the current player and price.',
          )
          await play(db, id, user.id, auction, c, check)
        } else if (c.action === 'add') {
          const players = [...new Set(c.players)]
          await add(db, id, players, c.category)
          check(
            (await inPool(db, id, players)) === players.length,
            409,
            'A player is no longer in this tournament. Check the list and try again.',
          )
        } else if (aboutSets(c)) arranged = await arrangeSets(db, id, auction, c, check)
        else grantId = await access(db, id, user.id, c, key, check)
        await db.query('UPDATE auctions SET version=$2,finished=finished OR $3 WHERE event_id=$1', [
          id,
          version,
          c.action === 'finish',
        ])
      }
      await db.query(
        'INSERT INTO auction_receipts(event_id,user_id,request_key,digest,result) VALUES($1,$2,$3,$4,$5)',
        [...keys, digest, { version, grantId, ...(swap && { quiet: true }) }],
      )
      ctx.announce(id)
      const details: Record<string, unknown> = c.action === 'claim' ? {} : { ...c }
      if (told(c)) {
        details.about = await nameOf(db, id, 'playerId' in c ? c.playerId : c.teamId)
        Object.assign(details, changed(before, await facts(db, id, c)))
      } else if (c.action === 'claim') Object.assign(details, changed({ access: unused }, { access: user.name }))
      // A repeated set change did nothing.
      if (!aboutSets(c) || Object.keys(arranged).length)
        await audit(db, user, 'auction.' + c.action, id, { ...details, ...arranged, version, admin: user.admin })
      if (c.action === 'close' || c.action === 'retain' || (c.action === 'assign' && c.teamId)) await playerSold(db, user.id, id, c.playerId)
      if (c.action === 'finish') await auctionFinished(db, user.id, id)
      return grantId ? { version, code: codeFor(grantId, key) } : { version }
    }),
  )
}
