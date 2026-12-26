import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Star } from "lucide-react";
import type {
  Followed,
  FollowKind,
  Inbox,
} from "../../../packages/contracts/src/engage";
import { api, ApiError, type Session } from "./model";
import { Notice } from "./ui";

type Engage = {
  user: string | null;
  csrf: string;
  follows?: Followed[];
  setFollow: (kind: FollowKind, id: string, list: Followed[]) => void;
  inbox?: Inbox;
  setInbox: (inbox: Inbox) => void;
  failed: boolean;
  refresh: () => void;
};
const Context = createContext<Engage>({
  user: null,
  csrf: "",
  setFollow: () => {},
  setInbox: () => {},
  failed: false,
  refresh: () => {},
});
export const useEngage = () => useContext(Context);

// Everything here belongs to one account. A new account starts empty, and a
// late answer for the previous one is dropped.
export function EngageProvider({
  session,
  children,
}: {
  session?: Session;
  children: ReactNode;
}) {
  const user = session?.user?.id ?? null;
  const [state, set] = useState<{
    owner: string | null;
    follows?: Followed[];
    inbox?: Inbox;
    failed: boolean;
  }>({ owner: null, failed: false });
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const n = ++latest.current;
    if (!user) return;
    Promise.all([
      api<Followed[]>("/me/follows"),
      api<Inbox>("/me/notifications"),
    ])
      .then(([follows, inbox]) => {
        if (n === latest.current)
          set({ owner: user, follows, inbox, failed: false });
      })
      .catch(() => {
        if (n === latest.current)
          set((s) =>
            s.owner === user
              ? { ...s, failed: true }
              : { owner: user, failed: true },
          );
      });
  }, [user]);
  useEffect(() => {
    refresh();
    if (!user) return;
    const tick = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    addEventListener("online", tick);
    return () => {
      latest.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      removeEventListener("online", tick);
    };
  }, [refresh, user]);
  const mine = state.owner === user;
  const value = useMemo<Engage>(
    () => ({
      user,
      csrf: session?.csrf ?? "",
      follows: mine ? state.follows : undefined,
      inbox: mine ? state.inbox : undefined,
      failed: mine && state.failed,
      // Answers can arrive out of order. Take only the item each one is about.
      setFollow: (kind, id, list) => {
        latest.current++;
        // Pressed before the list was there. The answer has all of it, and the
        // rest that was still on its way is asked for again.
        if (!mine || !state.follows) {
          set({ owner: user, follows: list, failed: false });
          refresh();
          return;
        }
        const same = (f: Followed) => f.kind === kind && f.id === id;
        set((s) =>
          s.owner === user
            ? {
                ...s,
                follows: [
                  ...(s.follows ?? []).filter((f) => !same(f)),
                  ...list.filter(same),
                ].sort((a, b) => a.name.localeCompare(b.name)),
              }
            : s,
        );
      },
      setInbox: (inbox) => {
        latest.current++;
        set((s) => (s.owner === user ? { ...s, inbox } : s));
      },
      refresh,
    }),
    [user, session?.csrf, state, mine, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function FollowButton({
  kind,
  id,
  name,
  compact = false,
}: {
  kind: FollowKind;
  id: string;
  name: string;
  compact?: boolean;
}) {
  const { user, csrf, follows, setFollow } = useEngage();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (kind === "player" && id === user) return null;
  const on = !!follows?.some((f) => f.kind === kind && f.id === id);
  if (!user)
    return compact ? null : (
      <a className="btn secondary" href="/signin">
        <Star size={17} aria-hidden />
        Sign in to follow
      </a>
    );
  return (
    <span className="follow">
      <button
        type="button"
        className={compact ? "icon" : "btn secondary"}
        data-on={on || undefined}
        aria-pressed={compact ? on : undefined}
        aria-label={compact ? "Follow " + name : undefined}
        disabled={busy}
        onClick={() => {
          wait(true);
          fail("");
          api<Followed[]>("/me/follows", "PUT", { kind, id, follow: !on }, csrf)
            .then((list) => setFollow(kind, id, list))
            .catch((e) =>
              fail(
                e instanceof ApiError
                  ? e.message
                  : "Not saved. Check your connection.",
              ),
            )
            .finally(() => wait(false));
        }}
      >
        <Star size={compact ? 19 : 17} aria-hidden />
        {!compact && (
          <span>
            {on ? "Following" : "Follow"}
            <span className="sr"> {name}</span>
          </span>
        )}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
    </span>
  );
}
