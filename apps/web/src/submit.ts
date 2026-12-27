import { useEffect, useRef, useState } from "react";
import { nowSeen } from "../../../packages/contracts/src/tournament";
import { api, ApiError } from "./model";

export const message = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : "Connection interrupted. Check your connection and retry.";

// Keep retry keys in this form only. Never put entry details in browser storage.
export function useSubmit(csrf: string) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  // Someone else saved something different. The next press replaces it.
  const [clash, know] = useState<{ path: string; now: unknown }>();
  const [uncertain, remember] = useState<object>();
  const lock = useRef(false),
    keys = useRef(new Map<string, string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function submit(
    path: string,
    // `seen` in it is what the form showed when it opened.
    input: object,
    done: (id: string) => void,
    conflict?: () => void,
    method = "POST",
  ) {
    if (lock.current) return;
    const body =
      clash?.path === path && "seen" in input
        ? { ...input, seen: nowSeen(input.seen, clash.now) }
        : input;
    lock.current = true;
    const pressed = document.activeElement;
    fail("");
    wait(true);
    const signature = JSON.stringify([path, body]);
    const key = keys.current.get(signature) ?? crypto.randomUUID();
    keys.current.set(signature, key);
    try {
      const result = await api<{ id: string }>(
        path,
        method,
        body,
        csrf,
        key,
        AbortSignal.timeout(15000),
      );
      remember(undefined);
      keys.current.delete(signature);
      if (alive.current) done(result.id);
    } catch (err) {
      if (err instanceof ApiError && err.changed !== undefined)
        know({
          path,
          now:
            clash?.path === path
              ? nowSeen(clash.now, err.changed)
              : err.changed,
        });
      // Something the page still shows has changed or is gone.
      if (err instanceof ApiError && [404, 409].includes(err.status))
        conflict?.();
      remember(err instanceof ApiError && err.status < 500 ? undefined : body);
      fail(message(err));
    } finally {
      lock.current = false;
      wait(false);
      // A button loses the focus while it is disabled. Give it back, so a
      // keyboard stays beside the message.
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          pressed instanceof HTMLElement &&
          pressed.isConnected
        )
          pressed.focus();
      });
    }
  }
  return { submit, busy, error, fail, uncertain, clash: !!clash };
}
