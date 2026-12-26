import { useRef, useState } from "react";
import { send, useAccount } from "./account";
import { ApiError } from "./api";

export const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/[x]/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );

// One submission at a time. Trying the same again after a lost connection uses
// the same key, so the server never saves it twice.
export function useSubmit() {
  const { owner } = useAccount();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  // Sent, but nobody knows whether it arrived.
  const [uncertain, remember] = useState<object>();
  const lock = useRef(false);
  const keys = useRef(new Map<string, string>());
  async function submit<T>(
    path: string,
    body: object,
    done: (answer: T) => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    fail("");
    wait(true);
    const signature = JSON.stringify([owner?.id, path, body]);
    const key = keys.current.get(signature) ?? uuid();
    keys.current.set(signature, key);
    try {
      const answer = await send<T>(path, "POST", body, key);
      remember(undefined);
      keys.current.delete(signature);
      done(answer);
    } catch (e) {
      remember(e instanceof ApiError && e.status < 500 ? undefined : body);
      fail(
        e instanceof ApiError
          ? e.message
          : "Connection lost. Your entry is still here. Try again.",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { submit, busy, error, fail, uncertain };
}
