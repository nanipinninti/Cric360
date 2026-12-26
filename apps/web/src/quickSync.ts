import { useCallback, useEffect, useRef, useState } from "react";
import {
  battingFirst,
  lineupsOf,
  samePlaces,
  score,
  readScore,
  type Match,
  type Ball,
  type Toss,
} from "../../../packages/contracts/src/quick";
import { api, ApiError, type Session } from "./model";

const actorKey = "cric-quick-active";
export function rememberScorer(id?: string) {
  try {
    if (id) localStorage.setItem(actorKey, id);
    else localStorage.removeItem(actorKey);
  } catch {
    /* Private storage may be blocked. */
  }
}
export function lastScorer() {
  try {
    return localStorage.getItem(actorKey);
  } catch {
    return null;
  }
}
const journalKey = (actor: string | null, id: string) =>
  "cric-quick:v1:" + actor + ":" + id;
export function forgetMatch(actor: string | null, id: string) {
  try {
    localStorage.removeItem(journalKey(actor, id));
  } catch {
    /* Private storage may be blocked. */
  }
}
type Journal = { match: Match; ack: number; seen: number };
function checkMatch(m: Match) {
  readScore(m.setup, m.changes);
  return m;
}
function read(key: string): Journal | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const journal: Journal = JSON.parse(raw);
      checkMatch(journal.match);
      if (
        journal.match.id === key.split(":").at(-1) &&
        Number.isInteger(journal.ack) &&
        journal.ack >= 0 &&
        journal.ack <= journal.match.changes.length
      )
        return journal;
    }
  } catch {
    /* A failed cache read cannot authorize a write. */
  }
}
function pending(j?: Journal) {
  return j ? j.match.changes.length - j.ack : 0;
}
export function useQuickSync(
  id: string,
  session: Session | undefined,
  actor: string | null,
) {
  const key = journalKey(actor, id);
  const [journal, show] = useState(() => (actor ? read(key) : undefined));
  const current = useRef(journal);
  const [problem, report] = useState("");
  const [stale, setStale] = useState(true);
  const [gone, setGone] = useState(false);
  const deleted = useRef(false);
  const [conflict, block] = useState<Match>();
  const [storageError, storageFailed] = useState(false);
  const [refresh, reload] = useState(0);
  const sync = useRef(() => {});
  const path = "/quick/" + id;
  const store = useCallback(
    (next: Journal, local = false) => {
      if (actor) {
        try {
          // Never replace another tab's pending deliveries with an older snapshot.
          const saved = read(key);
          if (
            saved &&
            (pending(saved) || saved.ack > next.ack) &&
            saved.match.changes.at(-1)?.id !==
              current.current?.match.changes.at(-1)?.id
          ) {
            report("Scoring changed in another tab. Reload before continuing.");
            return false;
          }
          localStorage.setItem(key, JSON.stringify(next));
          storageFailed(false);
        } catch {
          storageFailed(true);
          if (local) return false;
        }
      }
      current.current = next;
      show(next);
      return true;
    },
    [actor, key],
  );
  useEffect(() => {
    let active = true,
      running = false,
      again = false;
    function offline() {
      setStale(true);
    }
    async function run() {
      if (!active || deleted.current) return;
      if (!navigator.onLine) {
        offline();
        return;
      }
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        // Check the authoritative prefix first, including after lost acknowledgements.
        let remote = checkMatch(
          await api<Match>(
            path,
            "GET",
            undefined,
            "",
            undefined,
            AbortSignal.timeout(8000),
          ),
        );
        while (active) {
          const local = current.current;
          // A lost acknowledgement may be followed by a newer write from another scorer.
          const acknowledged =
            local &&
            remote.changes.length >= local.match.changes.length &&
            local.match.changes
              .slice(local.ack)
              .every(
                (c, index) => remote.changes[local.ack + index].id === c.id,
              );
          if (!local || !pending(local) || acknowledged) {
            if (local && remote.changes.length < local.ack) break;
            if (
              store({
                match: remote,
                ack: remote.changes.length,
                seen: Date.now(),
              })
            ) {
              setStale(false);
              report("");
              block(undefined);
            }
            break;
          }
          if (
            !actor ||
            !session?.user ||
            session.user.id !== actor ||
            !remote.canScore
          ) {
            report(
              "Scoring access unavailable. Your pending changes are still on this device.",
            );
            block(remote);
            break;
          }
          const n = remote.changes.length;
          if (
            n < local.ack ||
            remote.changes.some((c, i) => c.id !== local.match.changes[i]?.id)
          ) {
            block(remote);
            report(
              "Score changed elsewhere. Review both versions before discarding local changes.",
            );
            break;
          }
          // Nobody's ball may move to the other team.
          if (!samePlaces(remote.setup, local.match.setup)) {
            block(remote);
            report(
              (battingFirst(remote.setup) !== battingFirst(local.match.setup)
                ? "The toss was recorded on another device and changed who bats first."
                : "The lineups were changed on another device.") +
                " Choose Use server score, then record these deliveries again.",
            );
            break;
          }
          if (n > local.ack && !store({ ...local, ack: n, seen: Date.now() }))
            break;
          // An older offline scorer could queue a now-invalid winner. Validate
          // each prefix before sending, even if a later edit repairs the draft.
          try {
            score(remote.setup, [...remote.changes, local.match.changes[n]]);
          } catch {
            block(remote);
            report(
              "Delivery " +
                (local.match.changes[n].index + 1) +
                " conflicts with the scoring rules. Review the draft, choose Use server score, then re-enter valid pending deliveries. If a penalty wins, record it alone.",
            );
            break;
          }
          remote = checkMatch(
            await api<Match>(
              path + "/changes",
              "POST",
              {
                revision: n,
                // Left out when it is the usual side, which an older server accepts.
                ...(battingFirst(local.match.setup) ? { first: 1 } : {}),
                ...(n ? {} : { players: lineupsOf(local.match.setup) }),
                change: local.match.changes[n],
              },
              session.csrf,
              undefined,
              AbortSignal.timeout(10000),
            ),
          );
          if (remote.changes.length <= n)
            throw Error("Missing delivery acknowledgement");
        }
      } catch (e) {
        if (!active) return;
        setStale(true);
        if (e instanceof ApiError && e.status === 404 && current.current) {
          deleted.current = true;
          setGone(true);
          report("");
        } else if (e instanceof ApiError) {
          report(
            e.status === 409
              ? "Score changed elsewhere. Checking the latest score…"
              : e.message,
          );
        } else report("Could not reach the match. Check your connection.");
      } finally {
        running = false;
        if (active && again) {
          again = false;
          void run();
        }
      }
    }
    sync.current = () => void run();
    function changed(e: StorageEvent) {
      if (e.key === key) {
        const next = read(key);
        if (next) {
          current.current = next;
          show(next);
          if (pending(next)) void run();
        }
      }
    }
    window.addEventListener("storage", changed);
    window.addEventListener("online", run);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", run);
    const timer = setInterval(() => {
      if (!document.hidden) void run();
    }, 5000);
    void run();
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("storage", changed);
      window.removeEventListener("online", run);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", run);
    };
  }, [key, session, actor, path, store, refresh]);
  function record(index: number, ball: Ball) {
    const base = current.current;
    if (!base || !actor || !base.match.canScore || conflict || gone) return;
    if (lastScorer() !== actor) {
      report("Account changed. Reopen this match to continue.");
      return;
    }
    const match = {
      ...base.match,
      changes: [
        ...base.match.changes,
        { index, ball, id: crypto.randomUUID() },
      ],
    };
    try {
      score(match.setup, match.changes);
    } catch (err) {
      report((err as Error).message);
      return;
    }
    if (store({ ...base, match }, true)) {
      report("");
      sync.current();
    }
  }
  function discard() {
    if (
      conflict &&
      store(
        { match: conflict, seen: Date.now(), ack: conflict.changes.length },
        true,
      )
    ) {
      block(undefined);
      report("");
      sync.current();
    }
  }
  async function toss(choice: Toss) {
    const match = checkMatch(
      await api<Match>(
        path + "/toss",
        "POST",
        choice,
        session?.csrf ?? "",
        undefined,
        AbortSignal.timeout(10000),
      ),
    );
    // A ball recorded meanwhile stays, and the next sync compares both.
    if (!pending(current.current))
      store({ match, ack: match.changes.length, seen: Date.now() });
    // An answer already on its way may still be from before the toss.
    sync.current();
  }
  return {
    journal,
    record,
    toss,
    pending: pending(journal),
    problem,
    stale,
    conflict,
    gone,
    discard,
    storageError,
    retry: () => reload((v) => v + 1),
  };
}
