import { isDeepStrictEqual } from 'node:util'

// What an activity record keeps of a change: only the details that differ, as
// words and names an administrator can read. Never an email address or a code.
export function changed(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = Object.keys(after).filter((key) => !isDeepStrictEqual(before[key] ?? null, after[key] ?? null))
  const only = (from: Record<string, unknown>) => Object.fromEntries(keys.map((key) => [key, from[key] ?? null]))
  return { before: only(before), after: only(after) }
}
