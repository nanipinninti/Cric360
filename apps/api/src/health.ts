import type { Pool } from 'pg'
import { within, type Bus } from './live.js'

// How long a part may take before it counts as not answering.
const patience = 2000
// Everybody who asks at the same moment shares one question, so a public
// address cannot fill the database pool. Why something failed is never told.
function probe(ask: () => Promise<unknown>) {
  let asking: Promise<unknown> | undefined
  return () =>
    within((asking ??= ask().finally(() => (asking = undefined))), patience).then(
      () => true,
      () => false,
    )
}
export function watchHealth(pool: Pool, bus: Bus | null) {
  // A question that hangs closes its connection, so a later one can succeed.
  const question = { text: 'SELECT 1', query_timeout: patience }
  const database = probe(async () => pool.query(question))
  const hearing = probe(async () => bus?.healthy())
  // How open auction rooms learn of a change: through Redis, inside this one
  // server, or not at all. Without it they ask by themselves.
  const live = async () => (!bus ? ('none' as const) : (await hearing()) ? bus.kind : ('down' as const))
  return { database, live }
}
