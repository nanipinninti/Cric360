import { createTransport } from 'nodemailer'
import type { Pool } from 'pg'

export type Message = { id: string; to: string; subject: string; text: string }
export type Transport = (message: Message) => Promise<unknown>
const settings = () => ({
  url: process.env.CRIC_SMTP_URL,
  from: process.env.CRIC_MAIL_FROM,
  site: process.env.CRIC_PUBLIC_URL?.replace(/\/$/, ''),
})
// Email stays off until all three values exist. In-app updates never depend on it.
export function mailReady() {
  const { url, from, site } = settings()
  return !!(url && from && site)
}
export function smtp(): Transport {
  const { url, from, site } = settings()
  const mailer = createTransport({ url: url!, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }, { from })
  return ({ id, to, subject, text }) =>
    mailer.sendMail({
      to,
      subject,
      text,
      // A stable identity lets receivers drop a repeat after a crash.
      messageId: `<${id}@${new URL(site!).hostname}>`,
      headers: { 'List-Unsubscribe': `<${site}/updates>` },
    })
}
const limit = 5
// Lease one row, send it with no transaction open, then record the outcome. A
// slow mail server never holds a lock that a scorer is waiting for. If the
// process stops while sending, the lease ends and the message is tried again.
export async function deliver(pool: Pool, send: Transport): Promise<number> {
  const { site } = settings()
  let sent = 0
  // A process that keeps stopping mid-send also runs out of attempts.
  await pool.query(
    `UPDATE email_outbox SET status='failed',error=COALESCE(error,'STOPPED')
     WHERE status='pending' AND attempts>=$1 AND next_at<=now()`,
    [limit],
  )
  for (let n = 0; n < 50; n++) {
    const row = (
      await pool.query(
        `WITH due AS (
           SELECT id FROM email_outbox WHERE status='pending' AND next_at<=now() AND attempts<$1
           ORDER BY next_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
         UPDATE email_outbox o SET attempts=attempts+1,next_at=now()+interval '10 minutes'
         FROM due,notifications n JOIN users u ON u.id=n.user_id LEFT JOIN notification_settings s ON s.user_id=u.id
         WHERE o.id=due.id AND n.id=o.notification_id
         RETURNING o.id,o.title,o.body,o.attempts,n.path,u.email,
           (COALESCE(s.email,false) AND n.read_at IS NULL AND NOT u.suspended AND u.subject NOT LIKE 'demo:%') AS wanted`,
        [limit],
      )
    ).rows[0]
    if (!row) break
    let status = 'skipped',
      failure: string | null = null
    // Checked again here: consent, and whether it was read or settled meanwhile.
    if (row.wanted)
      try {
        await send({
          id: row.id,
          to: row.email,
          subject: row.title,
          text: [row.title, row.body, '', `${site}/${row.path}`, '', `Change your updates: ${site}/updates`].join('\n'),
        })
        status = 'sent'
        sent++
      } catch (error) {
        status = row.attempts >= limit ? 'failed' : 'pending'
        // Keep a short code only. Server replies can repeat the address.
        failure = String((error as { code?: unknown }).code ?? 'SEND').slice(0, 40)
      }
    await pool.query(
      `UPDATE email_outbox SET status=$2,error=$3,next_at=now()+make_interval(mins => (2^attempts)::int)
       WHERE id=$1 AND status='pending'`,
      [row.id, status, failure],
    )
  }
  return sent
}
export function startMail(pool: Pool) {
  if (!mailReady()) return () => {}
  const send = smtp()
  let busy = false
  const timer = setInterval(() => {
    if (busy) return
    busy = true
    deliver(pool, send)
      .catch(() => console.error('Email delivery stopped early. The next run retries it.'))
      .finally(() => {
        busy = false
      })
  }, 10_000)
  return () => clearInterval(timer)
}
