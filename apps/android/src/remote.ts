import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { ApiError, get, message } from "./api";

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

// The number changes when saved answers from an older app no longer fit.
const prefix = "read1:";
async function save(path: string, text: string) {
  try {
    await AsyncStorage.setItem(prefix + path, text);
  } catch {
    // Most likely full. These are only copies, so start again.
    const keys = await AsyncStorage.getAllKeys().catch(() => []);
    await AsyncStorage.multiRemove(
      keys.filter((k) => k.startsWith("read")),
    ).catch(() => {});
  }
}

// Reads one public page of data while its screen is open and the app is in
// front. The last answer is kept on the phone for the next visit or no signal.
export function useRemote<T>(
  path: string,
  // Milliseconds between reads, or a function that decides after each one.
  every: number | (() => number),
  watch?: (changed: () => void) => () => void,
): Remote<T> {
  const [state, set] = useState<State<T> & { path: string }>({
    path,
    error: "",
    stale: false,
    gone: false,
  });
  const [refreshing, spin] = useState(false);
  const reading = useRef<{ stop: () => void; again: boolean } | null>(null);
  const saved = useRef("");
  const settings = useRef({ every, watch });
  settings.current = { every, watch };

  const load = useCallback(async () => {
    if (reading.current) {
      // This answer may be older than the news that asked for another.
      reading.current.again = true;
      return;
    }
    const controller = new AbortController();
    const mine = { stop: () => controller.abort(), again: false };
    reading.current = mine;
    const timer = setTimeout(mine.stop, 12_000);
    try {
      const data = await get<T>(path, controller.signal);
      if (reading.current !== mine) return;
      const text = JSON.stringify(data);
      set((old) => ({
        path,
        error: "",
        stale: false,
        gone: false,
        // The same object again means nothing on the screen has to be redrawn.
        data:
          old.path === path && JSON.stringify(old.data) === text
            ? old.data
            : data,
      }));
      if (saved.current !== path + text) {
        saved.current = path + text;
        void save(path, text);
      }
    } catch (error) {
      if (reading.current !== mine) return;
      const gone = error instanceof ApiError && error.status === 404;
      if (gone) void AsyncStorage.removeItem(prefix + path).catch(() => {});
      set((old) => {
        const data = gone || old.path !== path ? undefined : old.data;
        return { path, data, error: message(error), stale: !!data, gone };
      });
    } finally {
      clearTimeout(timer);
      if (reading.current === mine) {
        reading.current = null;
        if (mine.again) void load();
      }
    }
  }, [path]);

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
        unwatch = settings.current.watch?.(() => void load());
      };
      void AsyncStorage.getItem(prefix + path)
        .then((saved) => {
          if (open && saved)
            set((old) =>
              old.path === path && (old.data || old.gone)
                ? old
                : {
                    path,
                    data: JSON.parse(saved),
                    error: old.path === path ? old.error : "",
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
    }, [path, load]),
  );

  const reload = useCallback(async () => {
    spin(true);
    await load();
    spin(false);
  }, [load]);
  const mine = state.path === path;
  return {
    data: mine ? state.data : undefined,
    error: mine ? state.error : "",
    stale: mine && state.stale,
    gone: mine && state.gone,
    reload,
    refreshing,
  };
}
