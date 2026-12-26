import {
  battingFirst,
  lineupsOf,
  readScore,
  entered,
  samePlaces,
  score,
  type Ball,
  type Change,
  type Match,
} from "./quick.ts";

// A match on the scorer's own device. The server has the first `ack` changes.
// The rest wait there, also after a restart without a connection.
export type Journal = { match: Match; ack: number; seen: number };
export const waiting = (j?: Journal) =>
  j ? j.match.changes.length - j.ack : 0;
// The match arrived, but this version cannot work out its score.
export class UnreadableMatch extends Error {}
export function checkMatch(m: Match) {
  try {
    readScore(m.setup, m.changes);
  } catch (e) {
    throw new UnreadableMatch((e as Error).message);
  }
  return m;
}
// Something saved that cannot be trusted is never used for scoring.
export function openJournal(raw: string | null, id: string) {
  try {
    if (!raw) return;
    const journal: Journal = JSON.parse(raw);
    checkMatch(journal.match);
    if (
      journal.match.id === id &&
      Number.isInteger(journal.ack) &&
      journal.ack >= 0 &&
      journal.ack <= journal.match.changes.length
    )
      return journal;
  } catch {
    // Unreadable is the same as absent.
  }
}
export const taken = (match: Match): Journal => ({
  match,
  ack: match.changes.length,
  seen: Date.now(),
});
// Throws when the rules do not allow this delivery.
export function withBall(
  { match, ...rest }: Journal,
  index: number,
  ball: Ball,
  id: string,
): Journal {
  const changes = [...match.changes, { index, ball, id }];
  score(match.setup, changes);
  return { ...rest, match: { ...match, changes } };
}

export type Step =
  // The server's version is the newest.
  | { do: "take" }
  // This answer is older than what is already known.
  | { do: "wait" }
  // `ack` when the server has more of these changes than this device knew.
  | { do: "block"; why: string; ack?: number }
  | { do: "send"; ack: number; change: Change; body: object };
// What to do with the server's version of the match.
export function nextStep(
  local: Journal | undefined,
  remote: Match,
  mayWrite: boolean,
): Step {
  // A lost acknowledgement may be followed by a newer write from another scorer.
  const acknowledged =
    local &&
    remote.changes.length >= local.match.changes.length &&
    local.match.changes
      .slice(local.ack)
      .every((c, index) => remote.changes[local.ack + index].id === c.id);
  if (!local || !waiting(local) || acknowledged)
    return local && remote.changes.length < local.ack
      ? { do: "wait" }
      : { do: "take" };
  if (!mayWrite)
    return {
      do: "block",
      why: "Scoring access unavailable. Your pending changes are still on this device.",
    };
  const n = remote.changes.length;
  if (
    n < local.ack ||
    remote.changes.some((c, i) => c.id !== local.match.changes[i]?.id)
  )
    return {
      do: "block",
      why: "Score changed elsewhere. Review both versions before discarding local changes.",
    };
  // Nobody's ball may move to the other team.
  if (!samePlaces(remote.setup, local.match.setup))
    return {
      do: "block",
      why:
        (battingFirst(remote.setup) !== battingFirst(local.match.setup)
          ? "The toss was recorded on another device and changed who bats first."
          : "The lineups were changed on another device.") +
        " Choose Use server score, then record these deliveries again.",
    };
  const change = local.match.changes[n];
  if (
    remote.setup.noResult !== undefined &&
    change.index >= entered(remote.setup, remote.changes).length
  )
    return {
      do: "block",
      ack: n,
      why: "The organizer ended this match without a result. Your deliveries stay on this device and are sent when the match resumes.",
    };
  // An older offline scorer could queue a now-invalid winner. Validate each
  // prefix before sending, even if a later edit repairs the draft.
  try {
    score(remote.setup, [...remote.changes, change]);
  } catch {
    return {
      do: "block",
      ack: n,
      why:
        "Delivery " +
        (change.index + 1) +
        " conflicts with the scoring rules. Review the draft, choose Use server score, then re-enter valid pending deliveries. If a penalty wins, record it alone.",
    };
  }
  return {
    do: "send",
    ack: n,
    change,
    body: {
      revision: n,
      // Left out when it is the usual side, which an older server accepts.
      ...(battingFirst(local.match.setup) ? { first: 1 } : {}),
      ...(n ? {} : { players: lineupsOf(local.match.setup) }),
      change,
    },
  };
}
