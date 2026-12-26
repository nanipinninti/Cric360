import { useCallback, useEffect, useRef, useState } from "react";
import { send as post, useAccount } from "../account";
import { ApiError } from "../api";
import { watchRoom } from "../live";
import { useRemote } from "../remote";
import type { AuctionCommand, AuctionReceipt, Room } from "../shared";
import { uuid } from "../submit";

export type Send = (command: AuctionCommand) => Promise<boolean>;
export type Desk = {
  room: Room;
  locked: boolean;
  pending: boolean;
  send: Send;
};

// The room as the server last confirmed it, and one action at a time.
export function useRoom(id: string) {
  const { session } = useAccount();
  const path = "/auctions/" + encodeURIComponent(id);
  const socket = useRef<ReturnType<typeof watchRoom>>(undefined);
  const ask = useRef<() => Promise<void>>(undefined);
  // The phone was away, so what is on the screen may be long over.
  const [returning, check] = useState(true);
  const watch = useCallback(
    (changed: () => Promise<void>) => {
      const mine = (socket.current = watchRoom(id, () => void changed()));
      ask.current = changed;
      check(true);
      void changed().finally(() => ask.current === changed && check(false));
      return () => {
        mine.stop();
        if (socket.current === mine) socket.current = undefined;
        ask.current = undefined;
      };
    },
    [id],
  );
  const remote = useRemote<Room>(
    path,
    // The live line brings the news. Without it, ask often.
    () => (socket.current?.live() ? 30_000 : 2500),
    watch,
  );
  // A renewed session can have another role here.
  useEffect(() => void ask.current?.(), [session?.csrf]);

  const [pending, wait] = useState(false);
  const [problem, fail] = useState("");
  // Sent, but nobody knows whether it arrived.
  const [unknown, hold] = useState<{ command: AuctionCommand; key: string }>();
  const [code, show] = useState("");
  const writing = useRef(false);
  const fresh = !!remote.data && !remote.stale && !returning;

  async function run(command: AuctionCommand, key: string) {
    if (writing.current || !fresh || (unknown && unknown.key !== key))
      return false;
    writing.current = true;
    wait(true);
    fail("");
    let done = false;
    try {
      const receipt = await post<AuctionReceipt>(path, "POST", command, key);
      hold(undefined);
      if (receipt.code) show(receipt.code);
      done = true;
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) {
        hold(undefined);
        fail(e.message);
      } else hold({ command, key });
    }
    // Nothing else can be sent before the room shows what became of it.
    await ask.current?.();
    writing.current = false;
    wait(false);
    return done;
  }
  return {
    remote,
    fresh,
    pending,
    locked: !fresh || pending || !!unknown,
    send: (command: AuctionCommand) => run(command, uuid()),
    unknown,
    // The same key again, so the server never does it twice.
    retry: () => unknown && void run(unknown.command, unknown.key),
    problem,
    dismiss: () => {
      hold(undefined);
      fail("");
    },
    code,
    closeCode: () => show(""),
    refresh: () => ask.current?.() ?? Promise.resolve(),
  };
}
