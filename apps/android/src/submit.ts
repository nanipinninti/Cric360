import { useEffect, useRef, useState } from "react";
import { send, useAccount } from "./account";
import { ApiError } from "./api";
import { nowSeen } from "./shared";

export const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/[x]/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );

// One submission at a time. Trying the same again after a lost connection uses
// the same key, so the server never saves it twice.
export function useSubmit(
  lost = "Connection lost. Your entry is still here. Try again.",
) {
  const { owner } = useAccount();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  // Sent, but nobody knows whether it arrived.
  // Someone else saved something different. The next press replaces it.
  const [clash, know] = useState<{ path: string; now: unknown }>();
  const [uncertain, remember] = useState<object>();
  const lock = useRef(false);
  const keys = useRef(new Map<string, string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function submit<T = { id: string }>(
    path: string,
    // `seen` in it is what the form showed when it opened.
    input: object,
    done: (answer: T) => void,
    // Reads again what the page shows, when the answer says it is out of date
    // or no answer came.
    reread?: () => unknown,
    method = "POST",
  ) {
    if (lock.current) return;
    const body =
      clash?.path === path && "seen" in input
        ? { ...input, seen: nowSeen(input.seen, clash.now) }
        : input;
    lock.current = true;
    fail("");
    wait(true);
    const signature = JSON.stringify([owner?.id, method, path, body]);
    const key = keys.current.get(signature) ?? uuid();
    keys.current.set(signature, key);
    try {
      const answer = await send<T>(path, method, body, key);
      remember(undefined);
      keys.current.delete(signature);
      if (alive.current) done(answer);
    } catch (e) {
      if (e instanceof ApiError && e.changed !== undefined)
        know({
          path,
          now: clash?.path === path ? nowSeen(clash.now, e.changed) : e.changed,
        });
      const refused = e instanceof ApiError && e.status < 500;
      remember(refused ? undefined : body);
      fail(e instanceof ApiError ? e.message : lost);
      if (!refused || [403, 404, 409].includes(e.status)) await reread?.();
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { submit, busy, error, fail, uncertain, clash: !!clash };
}
