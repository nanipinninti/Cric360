import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { check, now, send } from "./account";
import { ApiError, request } from "./api";
import { journalPrefix } from "./saved";
import {
  checkMatch,
  UnreadableMatch,
  nextStep,
  openJournal,
  taken,
  waiting,
  withBall,
  type Ball,
  type Journal,
  type Match,
  type Toss,
} from "./shared";
import { uuid } from "./submit";

const place = (actor: string, id: string) => journalPrefix + actor + ":" + id;
export const forgetMatch = (actor: string, id: string) => {
  journals.delete(place(actor, id));
  return AsyncStorage.removeItem(place(actor, id)).catch(() => {});
};
// One copy of each match for every screen that shows it, newer than the phone's
// storage or the same.
const journals = new Map<string, Journal>();
// Writes reach the phone in the order they were made.
let writes: Promise<boolean> = Promise.resolve(true);
async function keep(key: string, text: string) {
  try {
    await AsyncStorage.setItem(key, text);
    return true;
  } catch {
    // Copies of other pages can be read again. A ball cannot.
    try {
      const keys = await AsyncStorage.getAllKeys();
      await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith("read")));
      await AsyncStorage.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }
}

// Keeps one match on the phone and sends its deliveries in order. A delivery is
// saved here before it is sent, so a lost connection or a closed app loses
// nothing. Use one component per match and account.
export function useScoring(actor: string, id: string) {
  const key = place(actor, id);
  const [journal, show] = useState(() => journals.get(key));
  const [problem, report] = useState("");
  // Whether the score on the screen is the server's newest.
  const [link, say] = useState<"asking" | "on" | "off">("asking");
  const [gone, end] = useState(false);
  const ended = useRef(false);
  const [conflict, block] = useState<Match>();
  const blocked = useRef(false);
  const [storageError, full] = useState(false);
  const failed = useRef(false);
  // The phone could not say whether balls are waiting here.
  const [unread, miss] = useState(false);
  const [attempt, again] = useState(0);
  const sync = useRef<() => void>(() => {});

  const store = useCallback(
    (next: Journal) => {
      journals.set(key, next);
      show(next);
      const text = JSON.stringify(next);
      writes = writes.then(async () => {
        const ok = await keep(key, text);
        failed.current = !ok;
        full(!ok);
        return ok;
      });
      return writes;
    },
    [key],
  );
  const pause = (remote: Match | undefined, why = "") => {
    blocked.current = !!remote;
    block(remote);
    report(why);
  };

  useFocusEffect(
    useCallback(() => {
      let active = true,
        ready = false,
        running = false,
        more = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      async function run() {
        if (!active || !ready || ended.current) return;
        if (running) {
          more = true;
          return;
        }
        running = true;
        let checked = false;
        try {
          // The server's version first, also after an answer that got lost.
          let remote = checkMatch(await request<Match>("/quick/" + id));
          while (active) {
            const local = journals.get(key);
            if (!remote.canScore && local?.match.canScore && !checked) {
              // Perhaps only the session ended. Renew it before believing this.
              checked = true;
              await check();
              if (!active) break;
              remote = checkMatch(await request<Match>("/quick/" + id));
              continue;
            }
            const step = nextStep(
              local,
              remote,
              now().owner?.id === actor && remote.canScore,
            );
            if (step.do === "wait") break;
            if (step.do === "take") {
              void store(taken(remote));
              pause(undefined);
              say("on");
              break;
            }
            if (step.ack && step.ack > local!.ack)
              void store({ ...local!, ack: step.ack, seen: Date.now() });
            if (step.do === "block") {
              pause(remote, step.why);
              break;
            }
            // On the phone first. When it cannot save, the server still can.
            await writes;
            if (!active) break;
            remote = checkMatch(
              await send<Match>("/quick/" + id + "/changes", "POST", step.body),
            );
            if (remote.changes.length <= step.ack)
              throw new Error("Missing delivery acknowledgement");
          }
        } catch (e) {
          if (!active) return;
          say("off");
          if (e instanceof ApiError && e.status === 404) {
            ended.current = true;
            end(true);
            report("");
          } else if (e instanceof ApiError)
            report(
              e.status === 409
                ? "Score changed elsewhere. Checking the latest score…"
                : e.message,
            );
          else if (e instanceof UnreadableMatch) report(e.message);
          // The line above the score already says that the phone is offline.
          else if (!blocked.current) report("");
        } finally {
          running = false;
          if (active && more) {
            more = false;
            void run();
          }
        }
      }
      sync.current = () => void run();
      const front = (on: boolean) => {
        clearInterval(timer);
        if (!on) return;
        void run();
        timer = setInterval(run, 5000);
      };
      const begin = async () => {
        await writes;
        if (!journals.has(key)) {
          const saved = openJournal(await AsyncStorage.getItem(key), id);
          if (saved && !journals.has(key)) journals.set(key, saved);
        }
        if (!active) return;
        ready = true;
        miss(false);
        show(journals.get(key));
        front(AppState.currentState !== "background");
      };
      // Never taken for "nothing saved": that would remove balls not sent yet.
      begin().catch(() => active && miss(true));
      const listener = AppState.addEventListener("change", (s) =>
        front(s === "active"),
      );
      return () => {
        active = false;
        clearInterval(timer);
        listener.remove();
      };
    }, [actor, id, key, store, attempt]),
  );

  return {
    journal,
    problem,
    link,
    gone,
    conflict,
    storageError,
    unread,
    pending: waiting(journal),
    // Returns what the rules do not allow, or an empty text. `revision` is the
    // number of changes on the screen when the button was pressed.
    record(index: number, ball: Ball, revision: number): string {
      const base = journals.get(key);
      if (!base?.match.canScore || blocked.current || failed.current || gone)
        return "Scoring is paused.";
      // A second tap before the first ball is on the screen.
      if (base.match.changes.length !== revision) return "";
      let next: Journal;
      try {
        next = withBall(base, index, ball, uuid());
      } catch (e) {
        return (e as Error).message;
      }
      void store(next);
      report("");
      sync.current();
      return "";
    },
    async toss(choice: Toss) {
      const match = checkMatch(
        await send<Match>("/quick/" + id + "/toss", "POST", choice),
      );
      // A ball recorded meanwhile stays, and the next sync compares both.
      if (!waiting(journals.get(key))) void store(taken(match));
      sync.current();
    },
    discard() {
      if (!conflict) return;
      void store(taken(conflict));
      pause(undefined);
      sync.current();
    },
    retry() {
      const mine = journals.get(key);
      if (mine && failed.current) void store(mine);
      if (unread) again((n) => n + 1);
      sync.current();
    },
  };
}
