import { useRef, useState } from "react";
import { send } from "./account";
import { ApiError } from "./api";
import type { Remote } from "./remote";

// For changes that the server recognises when they arrive twice, so they need
// no key. One at a time.
export function useSave() {
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const lock = useRef(false);
  async function save<T>(
    path: string,
    method: "POST" | "DELETE",
    body: object,
    done: (result: T) => void,
    conflict?: () => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      done(await send<T>(path, method, body));
    } catch (e) {
      fail(
        e instanceof ApiError
          ? e.message
          : "Connection lost, so this may not be saved yet. Try again.",
      );
      if (e instanceof ApiError && e.status === 409) conflict?.();
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { busy, error, fail, save };
}

// The newest data: what was last read, or the answer to a change since then.
export function useLatest<T>({ data, reload }: Remote<T>) {
  const [answer, set] = useState<{ value: T; after: T | undefined }>();
  return [
    answer && answer.after === data ? answer.value : data,
    (value: T) => {
      set({ value, after: data });
      void reload();
    },
  ] as const;
}
