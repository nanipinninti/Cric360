import { isDeepStrictEqual } from 'node:util'
import type { check } from './app.js'

// Someone else saved something different since the sender looked. A repeat
// of a request that already worked is not a conflict.
export const freshness = (ensure: typeof check) =>
  function fresh<T>(seen: T | undefined, now: T, wanted: T, text: string) {
    ensure(
      seen === undefined || isDeepStrictEqual(seen, now) || isDeepStrictEqual(wanted, now),
      409,
      `Another organizer changed this while it was open. ${text} Replace it with yours, or close this to keep it.`,
      now,
    )
  }

// The same for players put into a set. `now` names where each of them is.
export type Placed = { id: string; name: string; now: string | null; set: string | null }
export function unmoved(ensure: typeof check, seen: Record<string, string | null> | undefined, players: Placed[], to: string) {
  if (!seen) return
  const moved = players.filter((p) => p.now !== to && p.id in seen && seen[p.id] !== p.now)
  ensure(
    !moved.length,
    409,
    `Another organizer changed this while it was open. ${moved.map((p) => `${p.name} is now in ${p.set ?? 'no set'}.`).join(' ')} Move them here anyway, or close this to keep it.`,
    Object.fromEntries(players.map((p) => [p.id, p.now])),
  )
}
