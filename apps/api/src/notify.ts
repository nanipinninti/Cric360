import type { PoolClient } from 'pg'
import type { NoticeKind } from '../../../packages/contracts/src/engage.ts'
import type { Score } from '../../../packages/contracts/src/quick.ts'
import { mailReady } from './mail.js'

type Note = { key: string; kind: NoticeKind; title: string; body: string; path: string }

// Runs in the transaction that caused the update, so a rolled-back action never
// announces itself. The account and key pair makes every retry harmless. A
// changed outcome replaces the earlier message instead of adding another.
export async function notify(db: PoolClient, actor: string, note: Note, recipients: string, values: unknown[]) {
  const sent = await db.query(
    `INSERT INTO notifications(user_id,key,kind,title,body,path)
     SELECT u.id,$1,$2::text,$3,$4,$5 FROM users u LEFT JOIN notification_settings s ON s.user_id=u.id
     WHERE NOT u.suspended AND u.id<>$6 AND u.id IN (${recipients})
       AND CASE $2::text WHEN 'match' THEN COALESCE(s.matches,true) WHEN 'auction' THEN COALESCE(s.auctions,true) ELSE true END
     ORDER BY u.id
     ON CONFLICT(user_id,key) DO UPDATE SET title=excluded.title,body=excluded.body,read_at=NULL,created_at=now()
       WHERE (notifications.title,notifications.body) IS DISTINCT FROM (excluded.title,excluded.body)
     RETURNING id`,
    [note.key, note.kind, note.title, note.body, note.path, actor, ...values],
  )
  await queueMail(db, sent.rows, note.key)
}
// Anyone signed in can ask for access and anyone at all can register, so these
// alerts send each person at most one email of each kind an hour. The app still shows all.
const publicAlerts = ['request:', 'entries:']
// A newer message replaces one that has not left yet.
async function queueMail(db: PoolClient, rows: { id: string }[], key: string) {
  if (!rows.length || !mailReady()) return
  const ids = rows.map((r) => r.id)
  await db.query(
    "UPDATE email_outbox SET status='skipped' WHERE notification_id=ANY($1::uuid[]) AND status='pending'",
    [ids],
  )
  const family = publicAlerts.find((start) => key.startsWith(start))
  // Two alerts at the same moment take turns, so both cannot pass the limit.
  if (family)
    await db.query(
      `SELECT 1 FROM notification_settings WHERE email AND user_id IN (SELECT user_id FROM notifications WHERE id=ANY($1::uuid[]))
       ORDER BY user_id FOR UPDATE`,
      [ids],
    )
  // An email still waiting counts however old it is, unless its alert was read
  // and it will never leave. For the others next_at is when it was last tried.
  await db.query(
    `INSERT INTO email_outbox(notification_id,title,body)
     SELECT n.id,n.title,n.body FROM notifications n JOIN notification_settings s ON s.user_id=n.user_id AND s.email
     WHERE n.id=ANY($1::uuid[]) AND NOT EXISTS(
       SELECT 1 FROM email_outbox o JOIN notifications m ON m.id=o.notification_id
       WHERE m.user_id=n.user_id AND starts_with(m.key,$2)
         AND ((o.status='pending' AND m.read_at IS NULL)
           OR (o.status IN ('sent','failed') AND o.next_at>now()-interval '1 hour')))`,
    [ids, family ?? null],
  )
}

// $7 is the match. Followers of a linked player count only while that profile
// is public. Linked players always hear about their own matches.
const matchFollowers = `
  SELECT w.user_id FROM follows w JOIN tournament_fixtures f ON f.quick_id=$7
    AND ((w.kind='event' AND w.target_id=f.event_id) OR (w.kind='team' AND w.target_id IN (f.home,f.away)))
  UNION SELECT w.user_id FROM follows w JOIN match_players l ON l.user_id=w.target_id AND l.match_id=$7
    JOIN profiles p ON p.user_id=l.user_id AND p.visible JOIN users o ON o.id=l.user_id AND NOT o.suspended
    WHERE w.kind='player'
  UNION SELECT user_id FROM match_players WHERE match_id=$7`

export async function fixtureScheduled(db: PoolClient, actor: string, id: string, teams: string[], event: string, stage: string) {
  const { name } = (await db.query('SELECT name FROM events WHERE id=$1', [event])).rows[0]
  await notify(
    db,
    actor,
    {
      key: 'fixture:' + id,
      kind: 'match',
      title: teams.join(' v ') + ' is scheduled',
      body: name + ', ' + stage,
      path: 'card/' + id,
    },
    matchFollowers,
    [id],
  )
}
// Only the latest news about a schedule matters. Read messages send no email.
const settleMoves = (db: PoolClient, id: string, except = '') =>
  db.query(
    'UPDATE notifications SET read_at=now() WHERE starts_with(key,$1) AND key<>$2 AND read_at IS NULL',
    ['moved:' + id + ':', except],
  )
// Called before and after the change with one key, so followers of the old and
// the new teams each get it once.
export async function fixtureMoved(
  db: PoolClient,
  actor: string,
  id: string,
  change: string,
  before: string[],
  after: string[],
  event: string,
) {
  const { name } = (await db.query('SELECT name FROM events WHERE id=$1', [event])).rows[0]
  const key = 'moved:' + id + ':' + change
  await settleMoves(db, id, key)
  const old = before.join(' v '),
    now = after.join(' v ')
  await notify(
    db,
    actor,
    {
      key,
      kind: 'match',
      title: old === now ? now + ' has a new time' : old + ' is now ' + now,
      body: name + '. Open the tournament to see the schedule.',
      path: 'tournaments/' + event,
    },
    matchFollowers,
    [id],
  )
}
export async function fixtureRemoved(
  db: PoolClient,
  actor: string,
  id: string,
  teams: string[],
  event: string,
  upcoming: boolean,
) {
  const { name } = (await db.query('SELECT name FROM events WHERE id=$1', [event])).rows[0]
  await notify(
    db,
    actor,
    {
      key: 'removed:' + id,
      kind: 'match',
      title: teams.join(' v ') + (upcoming ? ' was cancelled' : ' was deleted'),
      body: name + (upcoming ? '' : '. Its score no longer counts.'),
      path: 'tournaments/' + event,
    },
    matchFollowers,
    [id],
  )
  // Earlier messages keep their text, but their link would open nothing.
  // Email that has not left yet is dropped once its message counts as read.
  await db.query(
    'UPDATE notifications SET path=$1,read_at=COALESCE(read_at,now()) WHERE path=$2',
    ['tournaments/' + event, 'card/' + id],
  )
  await settleMoves(db, id)
}
// Compare the replayed score before and after an accepted change.
export async function matchMoved(
  db: PoolClient,
  actor: string,
  id: string,
  teams: string[],
  before: Score,
  after: Score,
) {
  const versus = teams.join(' v ')
  const totals = after.innings
    .slice(0, 2)
    .map((i) => teams[i.side] + ' ' + i.runs + '/' + i.wickets)
    .join(', ')
  if (!before.balls.length && after.balls.length)
    await notify(
      db,
      actor,
      { key: 'start:' + id, kind: 'match', title: versus + ' has started', body: 'Follow the live score.', path: 'card/' + id },
      matchFollowers,
      [id],
    )
  const key = 'result:' + id
  const outcome =
    after.result && (after.result !== before.result || totals !== summary(before, teams))
      ? // Nobody is named by this result, and a side may not have batted.
        after.abandoned
        ? { title: after.result, body: versus + (after.last < 0 ? '' : ' · ' + totals) }
        : { title: after.result, body: totals }
      : before.result && !after.result
        ? { title: versus + ' result withdrawn', body: before.abandoned ? 'Play continues.' : 'The score was corrected and play continues.' }
        : undefined
  if (!outcome) return
  // A withdrawal only concerns people who were told the result.
  await notify(
    db,
    actor,
    { key, kind: 'match', ...outcome, path: 'card/' + id },
    after.result
      ? matchFollowers
      : `SELECT user_id FROM notifications WHERE key='result:'||$7::text AND user_id IN (${matchFollowers.replaceAll('$7', '$7::uuid')})`,
    [id],
  )
  // Anyone else holding the old outcome gets the right text without an alert:
  // the scorer, and people who stopped following or switched updates off.
  await db.query(
    `UPDATE notifications SET title=$2,body=$3,read_at=COALESCE(read_at,now())
     WHERE key=$1 AND (title,body) IS DISTINCT FROM ($2,$3)`,
    [key, outcome.title, outcome.body],
  )
}
function summary(score: Score, teams: string[]) {
  return score.innings
    .slice(0, 2)
    .map((i) => teams[i.side] + ' ' + i.runs + '/' + i.wickets)
    .join(', ')
}
export async function playerSold(db: PoolClient, actor: string, event: string, player: string) {
  const row = (
    await db.query(
      `SELECT g.name AS player,t.name AS team,s.amount,e.name AS event FROM auction_sales s
       JOIN tournament_entries p ON p.id=s.player_id JOIN guests g ON g.id=p.guest_id
       JOIN tournament_entries t ON t.id=s.team_id JOIN events e ON e.id=s.event_id
       WHERE s.event_id=$1 AND s.player_id=$2`,
      [event, player],
    )
  ).rows[0]
  if (!row) return
  // Team followers hear about each signing. Tournament followers get one
  // message at the end instead of one per lot.
  await notify(
    db,
    actor,
    {
      key: 'sale:' + event + ':' + player,
      kind: 'auction',
      title: row.team + ' signed ' + row.player,
      body: row.amount + ' points, ' + row.event,
      path: 'auction/' + event,
    },
    `SELECT user_id FROM follows WHERE kind='team' AND target_id=(SELECT team_id FROM auction_sales WHERE event_id=$7 AND player_id=$8)
     UNION SELECT user_id FROM tournament_entries WHERE id=$8 AND user_id IS NOT NULL`,
    [event, player],
  )
}
export async function auctionFinished(db: PoolClient, actor: string, event: string) {
  const { name } = (await db.query('SELECT name FROM events WHERE id=$1', [event])).rows[0]
  await notify(
    db,
    actor,
    { key: 'auction:' + event, kind: 'auction', title: name + ' auction has finished', body: 'See every squad and purse.', path: 'auction/' + event },
    `SELECT user_id FROM follows WHERE (kind='event' AND target_id=$7)
      OR (kind='team' AND target_id IN (SELECT team_id FROM auction_teams WHERE event_id=$7))`,
    [event],
  )
}
export function tellAccount(db: PoolClient, actor: string, user: string, note: Omit<Note, 'kind'>) {
  return notify(db, actor, { ...note, kind: 'account' }, 'SELECT $7::uuid', [user])
}
export async function playerAdded(db: PoolClient, actor: string, user: string, event: string, entry: string) {
  const { name } = (await db.query('SELECT name FROM events WHERE id=$1', [event])).rows[0]
  await tellAccount(db, actor, user, {
    key: 'added:' + entry,
    title: 'You were added to ' + name,
    body: 'Open the tournament to see it. You can leave if this is a mistake.',
    path: 'tournaments/' + event,
  })
}
// The reason stays on the administration page, never in an email.
export function accessRequested(db: PoolClient, user: { id: string; name: string }, id: string) {
  return notify(
    db,
    user.id,
    {
      key: 'request:' + id,
      kind: 'account',
      title: user.name + ' asked for organizer access',
      body: 'Open administration to review the request.',
      path: 'admin',
    },
    'SELECT id FROM users WHERE admin',
    [],
  )
}
// One administrator has decided, so the others have nothing left to do.
export function requestReviewed(db: PoolClient, id: string) {
  return db.query('UPDATE notifications SET read_at=now() WHERE key=$1 AND read_at IS NULL', ['request:' + id])
}

async function waiting(db: PoolClient, event: string) {
  const { name, count } = (
    await db.query<{ name: string; count: number }>(
      `SELECT name,(SELECT count(*)::int FROM tournament_entries WHERE event_id=$1 AND status='pending') AS count
       FROM events WHERE id=$1`,
      [event],
    )
  ).rows[0]
  const title =
    count === 0
      ? 'Every entry is reviewed in ' + name
      : count === 1
        ? '1 entry is waiting in ' + name
        : count + ' entries are waiting in ' + name
  return { count, title }
}
// Anyone can register without an account, so a tournament has one alert with a
// running count. It rings again only after the last one was read. Names typed
// by the public stay out of it, because it can also leave as an email.
const organizers = `
  SELECT user_id FROM roles WHERE event_id=$EVENT AND role='organizer'
  UNION SELECT creator_id FROM tournaments JOIN users ON users.id=creator_id AND admin WHERE event_id=$EVENT`
export async function entryReceived(db: PoolClient, actor: string | undefined, event: string) {
  const { title } = await waiting(db, event)
  const key = 'entries:' + event
  // An organizer who adds an entry sees the new count without an alert.
  await recount(db, event, title, '(read_at IS NULL OR user_id=$4::uuid)', actor ?? null)
  await notify(
    db,
    actor ?? '00000000-0000-0000-0000-000000000000',
    { key, kind: 'account', title, body: 'Open the tournament to approve or reject.', path: 'tournaments/' + event },
    organizers.replaceAll('$EVENT', '$7'),
    [event],
  )
}
// Keep the count true for every organizer, and quiet once nothing is left.
export async function entriesReviewed(db: PoolClient, event: string) {
  const { count, title } = await waiting(db, event)
  await recount(db, event, title, '$4::text IS NULL', null)
  if (!count) await db.query('UPDATE notifications SET read_at=now() WHERE key=$1 AND read_at IS NULL', ['entries:' + event])
}
// Only today's organizers get the new count, in the app and in waiting email.
async function recount(db: PoolClient, event: string, title: string, where: string, value: string | null) {
  await db.query(
    `WITH changed AS (
       UPDATE notifications SET title=$2,created_at=CASE WHEN read_at IS NULL THEN now() ELSE created_at END
       WHERE key='entries:'||$1::text AND user_id IN (${organizers.replaceAll('$EVENT', '$3')}) AND ${where} RETURNING id)
     UPDATE email_outbox SET title=$2 WHERE status='pending' AND notification_id IN (SELECT id FROM changed)`,
    [event, title, event, value],
  )
}
// Someone who no longer runs a tournament has nothing left to review in it.
export function organizerRemoved(db: PoolClient, event: string, user: string) {
  return db.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND key=$2 AND read_at IS NULL', [
    user,
    'entries:' + event,
  ])
}
async function forget(db: PoolClient, which: string, value: unknown) {
  await db.query(
    `DELETE FROM email_outbox WHERE notification_id IN (SELECT id FROM notifications WHERE ${which})`,
    [value],
  )
  await db.query(`DELETE FROM notifications WHERE ${which}`, [value])
}
// Players placed in a team before the auction was reset are in none now.
export const signingsUndone = (db: PoolClient, event: string) =>
  forget(db, 'starts_with(key,$1)', 'sale:' + event + ':')

// Followers and everyone who took part hear about it. Older messages about it
// would open nothing, so they go.
export async function tournamentRemoved(
  db: PoolClient,
  actor: string,
  event: string,
  name: string,
  matches: string[],
) {
  const paths = ['tournaments/' + event, 'auction/' + event, ...matches.map((id) => 'card/' + id)]
  await forget(db, 'path=ANY($1::text[])', paths)
  await notify(
    db,
    actor,
    {
      key: 'gone:' + event,
      kind: 'account',
      title: name + ' was deleted',
      body: 'Its matches and results are no longer available.',
      path: 'tournaments',
    },
    `SELECT user_id FROM follows WHERE (kind='event' AND target_id=$7)
       OR (kind='team' AND target_id IN (SELECT id FROM tournament_entries WHERE event_id=$7))
     UNION SELECT account_id FROM tournament_entries WHERE event_id=$7 AND status<>'rejected' AND account_id IS NOT NULL
     UNION SELECT user_id FROM roles WHERE event_id=$7
     UNION SELECT user_id FROM auction_grants WHERE event_id=$7 AND user_id IS NOT NULL AND NOT revoked
     UNION SELECT p.user_id FROM match_players p JOIN tournament_fixtures f ON f.quick_id=p.match_id WHERE f.event_id=$7`,
    [event],
  )
}
