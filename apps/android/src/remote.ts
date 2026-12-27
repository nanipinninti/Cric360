import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { check, now, useAccount } from "./account";
import { ApiError, message, personal, request } from "./api";
import { prefix } from "./saved";

type State<T> = {
  data?: T;
  error: string;
  // From an earlier visit or before the connection was lost.
  stale: boolean;
  // The server says this does not exist, so nothing old is shown.
  gone: boolean;
};
export type Remote<T> = State<T> & {
  reload: () => Promise<void>;
  refreshing: boolean;
};

// Organizers receive people's email addresses, and the names of the accounts
// behind an auction. Those never stay on the phone.
const kept = (data: unknown) =>
  JSON.stringify(data, (name, value) =>
    name === "entries" ? [] : name === "access" ? undefined : value,
  );
// Accounts, and photos that nobody else may see yet, are not kept at all.
const never = (path: string) => /^\/(admin|events)(\/|$)/.test(path);
async function save(key: string, text: string) {
  try {
    await AsyncStorage.setItem(prefix + key, text);
  } catch {
    // Most likely full. These are only copies, so start again.
    const keys = await AsyncStorage.getAllKeys().catch(() => []);
    await AsyncStorage.multiRemove(
      keys.filter((k) => k.startsWith("read")),
    ).catch(() => {});
  }
}

const manages = (data: unknown) =>
  !!(data as { manager?: boolean } | undefined)?.manager;

// Reads one page of data while its screen is open and the app is in
// front. The last answer is kept on the phone for the next visit or no signal.
export function useRemote<T>(
  path: string,
  // Milliseconds between reads, or a function that decides after each one.
  every: number | (() => number),
  watch?: (changed: () => Promise<void>) => () => void,
  // How long to wait for one answer before what is shown counts as old.
  patience = 12_000,
): Remote<T> {
  // One account never sees what was saved for another.
  const { owner, session } = useAccount();
  const key = (owner?.id ?? "") + path;
  const [state, set] = useState<State<T> & { key: string }>({
    key,
    error: "",
    stale: false,
    gone: false,
  });
  const [refreshing, spin] = useState(false);
  const reading = useRef<{
    stop: () => void;
    again: boolean;
    // Also after the reads that were asked for in the meantime.
    done: Promise<void>;
  } | null>(null);
  const saved = useRef("");
  const settings = useRef({ every, watch });
  settings.current = { every, watch };

  // What this page showed last, for this account.
  const shown = useRef<T>(undefined);
  shown.current = state.key === key ? state.data : undefined;

  const load = useCallback(async (): Promise<void> => {
    if (reading.current) {
      // This answer may be older than the news that asked for another.
      reading.current.again = true;
      return reading.current.done;
    }
    const controller = new AbortController();
    let end = () => {};
    const done = new Promise<void>((resolve) => (end = resolve));
    const mine = { stop: () => controller.abort(), again: false, done };
    reading.current = mine;
    const timer = setTimeout(mine.stop, patience);
    try {
      const ask = () => request<T>(path, { signal: controller.signal });
      const mayAsk = personal(path) && !!now().owner;
      let data: T;
      try {
        data = await ask();
        // Perhaps only the session ended, and this answer is for a stranger.
        if (mayAsk && manages(shown.current) && !manages(data)) {
          await check();
          data = await ask();
        }
      } catch (error) {
        if (!mayAsk || !(error instanceof ApiError) || error.status !== 401)
          throw error;
        await check();
        data = await ask();
      }
      if (reading.current !== mine) return;
      const text = JSON.stringify(data);
      set((old) => ({
        key,
        error: "",
        stale: false,
        gone: false,
        // The same object again means nothing on the screen has to be redrawn.
        data:
          old.key === key && JSON.stringify(old.data) === text
            ? old.data
            : data,
      }));
      if (saved.current !== key + text) {
        saved.current = key + text;
        if (!never(path)) void save(key, kept(data));
      }
    } catch (error) {
      if (reading.current !== mine) return;
      const gone =
        error instanceof ApiError &&
        (error.status === 404 ||
          // Nothing of these pages stays for somebody who lost access.
          (never(path) && [401, 403].includes(error.status)));
      if (gone) void AsyncStorage.removeItem(prefix + key).catch(() => {});
      set((old) => {
        const data = gone || old.key !== key ? undefined : old.data;
        return { key, data, error: message(error), stale: !!data, gone };
      });
    } finally {
      clearTimeout(timer);
      if (reading.current === mine) {
        reading.current = null;
        if (mine.again) await load();
      }
      end();
    }
  }, [path, key, patience]);

  useFocusEffect(
    useCallback(() => {
      let open = true;
      let timer: ReturnType<typeof setTimeout>;
      let unwatch: (() => void) | undefined;
      const wait = () => {
        clearTimeout(timer);
        const { every } = settings.current;
        timer = setTimeout(tick, typeof every === "function" ? every() : every);
      };
      const tick = () => void load().finally(() => open && active && wait());
      let active = false;
      const run = (on: boolean) => {
        if (on === active) return;
        active = on;
        clearTimeout(timer);
        unwatch?.();
        unwatch = undefined;
        if (!on) return;
        tick();
        // The time to the next read follows from what the watcher knows now.
        unwatch = settings.current.watch?.(async () => {
          await load();
          if (open && active) wait();
        });
      };
      void AsyncStorage.getItem(prefix + key)
        .then((saved) => {
          if (open && saved)
            set((old) =>
              old.key === key && (old.data || old.gone)
                ? old
                : {
                    key,
                    data: JSON.parse(saved),
                    error: old.key === key ? old.error : "",
                    stale: true,
                    gone: false,
                  },
            );
        })
        .catch(() => {});
      run(AppState.currentState !== "background");
      const front = AppState.addEventListener("change", (s) =>
        run(s === "active"),
      );
      return () => {
        open = false;
        run(false);
        front.remove();
        reading.current?.stop();
        reading.current = null;
      };
    }, [key, load]),
  );

  // A new session can be allowed to see more.
  const csrf = useRef(session?.csrf);
  useEffect(() => {
    const before = csrf.current;
    csrf.current = session?.csrf;
    if (before && session?.csrf && before !== session.csrf && personal(path))
      void load();
  }, [session?.csrf, path, load]);

  const reload = useCallback(async () => {
    spin(true);
    await load();
    spin(false);
  }, [load]);
  const mine = state.key === key;
  return {
    data: mine ? state.data : undefined,
    error: mine ? state.error : "",
    stale: mine && state.stale,
    gone: mine && state.gone,
    reload,
    refreshing,
  };
}
