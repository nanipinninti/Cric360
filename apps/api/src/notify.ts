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
  await queueMail(db, sent.rows)
}
// A newer message replaces one that has not left yet.
async function queueMail(db: PoolClient, rows: { id: string }[]) {
  if (!rows.length || !mailReady()) return
  const ids = [rows.map((r) => r.id)]
  await db.query(
    "UPDATE email_outbox SET status='skipped' WHERE notification_id=ANY($1::uuid[]) AND status='pending'",
    ids,
  )
  await db.query(
    `INSERT INTO email_outbox(notification_id,title,body)
     SELECT n.id,n.title,n.body FROM notifications n JOIN notification_settings s ON s.user_id=n.user_id AND s.email
     WHERE n.id=ANY($1::uuid[])`,
    ids,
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
  if (!before.balls.length)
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
      ? { title: after.result, body: totals }
      : before.result && !after.result
        ? { title: versus + ' result withdrawn', body: 'The score was corrected and play continues.' }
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
