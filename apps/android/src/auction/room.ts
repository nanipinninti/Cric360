import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { send as post, useAccount } from "../account";
import { ApiError } from "../api";
import { watchRoom } from "../live";
import { useRemote } from "../remote";
import {
  firstRun,
  followRun,
  recallRun,
  runKey,
  type AuctionCommand,
  type AuctionReceipt,
  type Room,
  type Run,
} from "../shared";
import { uuid } from "../submit";

export type Send = (command: AuctionCommand) => Promise<boolean>;
export type Desk = {
  room: Room;
  locked: boolean;
  pending: boolean;
  send: Send;
};

// Remembered on this phone, so a closed lot or a restart changes nothing. It is
// read only when the room is confirmed, because an old copy of the room cannot
// tell whether the setup was reset. Undefined until then.
export function useRun(room: Room, fresh: boolean) {
  const key = runKey(room.id);
  const [run, set] = useState<Run>();
  const now = useRef(room);
  now.current = room;
  useEffect(() => {
    if (!fresh || run) return;
    let here = true;
    void AsyncStorage.getItem(key)
      .catch(() => null)
      .then((saved) => here && set(recallRun(now.current, saved)));
    return () => {
      here = false;
    };
  }, [fresh, run, key]);
  const keep = useCallback(
    (next: Run) => {
      set(next);
      // Without storage the choice lasts until the room is closed.
      void (
        next.set || next.again
          ? AsyncStorage.setItem(key, JSON.stringify(next))
          : AsyncStorage.removeItem(key)
      ).catch(() => {});
    },
    [key],
  );
  useEffect(() => {
    if (!run || !fresh || !room.conductor) return;
    const next = followRun(room, run);
    if (next !== run) keep(next);
  }, [room, run, fresh, keep]);
  return { run: run ?? firstRun, ready: !!run, choose: keep };
}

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
      const reread = () => {
        check(true);
        void changed().finally(() => ask.current === changed && check(false));
      };
      const mine = (socket.current = watchRoom(
        id,
        () => void changed(),
        reread,
      ));
      ask.current = changed;
      reread();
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
    // A price must not look current for long. The website waits as long.
    5000,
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
