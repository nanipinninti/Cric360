import { useCallback, useEffect, useRef, useState } from "react";
import type { Ball, Match, Toss } from "../../../packages/contracts/src/quick";
import {
  checkMatch,
  UnreadableMatch,
  nextStep,
  openJournal,
  taken,
  waiting as pending,
  withBall,
  type Journal,
} from "../../../packages/contracts/src/journal";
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
function read(key: string): Journal | undefined {
  try {
    return openJournal(localStorage.getItem(key), key.split(":").at(-1)!);
  } catch {
    /* A failed cache read cannot authorize a write. */
  }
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
          const step = nextStep(
            local,
            remote,
            !!actor && session?.user?.id === actor && remote.canScore,
          );
          if (step.do === "wait") break;
          if (step.do === "take") {
            if (store(taken(remote))) {
              setStale(false);
              report("");
              block(undefined);
            }
            break;
          }
          if (step.do === "block") {
            if (step.ack && step.ack > local!.ack)
              store({ ...local!, ack: step.ack, seen: Date.now() });
            block(remote);
            report(step.why);
            break;
          }
          const n = step.ack;
          if (n > local!.ack && !store({ ...local!, ack: n, seen: Date.now() }))
            break;
          remote = checkMatch(
            await api<Match>(
              path + "/changes",
              "POST",
              step.body,
              session!.csrf,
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
        } else if (e instanceof UnreadableMatch) report(e.message);
        else report("Could not reach the match. Check your connection.");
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
    let next: Journal;
    try {
      next = withBall(base, index, ball, crypto.randomUUID());
    } catch (err) {
      report((err as Error).message);
      return;
    }
    if (store(next, true)) {
      report("");
      sync.current();
    }
  }
  function discard() {
    if (conflict && store(taken(conflict), true)) {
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
    if (!pending(current.current)) store(taken(match));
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
