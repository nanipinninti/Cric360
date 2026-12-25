import { useEffect, useState } from "react";
import { Bell, Gavel, Trophy, UserRound } from "lucide-react";
import type {
  Inbox,
  NoticeSettings,
} from "../../../packages/contracts/src/engage";
import { api, ApiError, type Session } from "./model";
import { Action, Actions, Button, Notice, Skeleton, Switch, Title } from "./ui";
import { FollowButton, useEngage } from "./Follow";
import { routePath } from "./routes";
import "./engage.css";

const icons = { match: Trophy, auction: Gavel, account: UserRound };
const ago = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function when(date: string) {
  const minutes = Math.round((Date.now() - new Date(date).getTime()) / 60000);
  if (minutes < 60) return ago.format(-minutes, "minute");
  if (minutes < 1440) return ago.format(-Math.round(minutes / 60), "hour");
  if (minutes < 10080) return ago.format(-Math.round(minutes / 1440), "day");
  return new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });
}
const message = (e: unknown) =>
  e instanceof ApiError
    ? e.message
    : "Connection interrupted. Check your connection and retry.";

export function UpdateList({ limit }: { limit?: number }) {
  const { inbox, failed, csrf, setInbox, refresh } = useEngage();
  const [error, fail] = useState("");
  if (!inbox)
    return failed ? (
      <Notice tone="error">
        Updates could not load.{" "}
        <button type="button" className="text" onClick={refresh}>
          Retry
        </button>
      </Notice>
    ) : (
      <p role="status">Loading updates…</p>
    );
  const items = inbox.items.slice(0, limit);
  const read = (body: { ids: string[] } | { through: string }) =>
    api<Inbox>("/me/notifications/read", "POST", body, csrf)
      .then((next) => {
        setInbox(next);
        fail("");
      })
      .catch((e) => fail(message(e)));
  if (!items.length)
    return (
      <p>
        No updates yet. Follow a tournament, team or player to hear about their
        matches.
      </p>
    );
  return (
    <>
      {error && <Notice tone="error">{error}</Notice>}
      <ul className="en-updates">
        {items.map((n) => {
          const Icon = icons[n.kind];
          return (
            <li key={n.id} data-unread={!n.read || undefined}>
              <a
                href={routePath(n.path)}
                onClick={() => {
                  if (!n.read) void read({ ids: [n.id] });
                }}
              >
                <Icon size={18} aria-hidden />
                <span>
                  <b>{n.title}</b>
                  <span>{n.body}</span>
                  <small>
                    {when(n.createdAt)}
                    {!n.read && <span className="sr">, unread</span>}
                  </small>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {inbox.unread > 0 && (
        <Button
          tone="quiet"
          onClick={() => void read({ through: inbox.items[0].createdAt })}
        >
          Mark all as read
        </Button>
      )}
    </>
  );
}

function Preferences({ session }: { session: Session }) {
  const [saved, set] = useState<NoticeSettings>();
  const [error, fail] = useState("");
  const [state, mark] = useState<"" | "saving" | "saved">("");
  const [attempt, again] = useState(0);
  useEffect(() => {
    let live = true;
    api<NoticeSettings>("/me/updates")
      .then((s) => {
        if (!live) return;
        set(s);
        fail("");
      })
      .catch((e) => live && fail(message(e)));
    return () => {
      live = false;
    };
  }, [attempt]);
  if (!saved)
    return error ? (
      <Notice tone="error">
        {error}{" "}
        <button
          type="button"
          className="text"
          onClick={() => again(attempt + 1)}
        >
          Retry
        </button>
      </Notice>
    ) : (
      <Skeleton label="Loading choices…" />
    );
  const save = (change: Partial<NoticeSettings>) => {
    const { matches, auctions, email } = { ...saved, ...change };
    const before = saved;
    set({ ...saved, ...change });
    mark("saving");
    fail("");
    api<NoticeSettings>(
      "/me/updates",
      "PUT",
      { matches, auctions, email },
      session.csrf,
    )
      .then((next) => {
        set(next);
        mark("saved");
      })
      .catch((e) => {
        // Show what the server still has, never an unsaved choice.
        set(before);
        mark("");
        fail(message(e));
      });
  };
  const busy = state === "saving";
  return (
    <div className="en-choices">
      <Switch
        checked={saved.matches}
        disabled={busy}
        onChange={(e) => save({ matches: e.target.checked })}
      >
        Match schedules, starts and results
      </Switch>
      <Switch
        checked={saved.auctions}
        disabled={busy}
        onChange={(e) => save({ auctions: e.target.checked })}
      >
        Auction signings and results
      </Switch>
      <Switch
        checked={saved.email}
        disabled={busy || (!saved.emailAvailable && !saved.email)}
        onChange={(e) => save({ email: e.target.checked })}
      >
        Also send these by email
      </Switch>
      {!saved.emailAvailable && (
        <p>Email updates are not available on this server yet.</p>
      )}
      <span role="status" className={state === "saved" ? "en-saved" : "sr"}>
        {state === "saved" ? "Saved" : ""}
      </span>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
const groups = [
  ["event", "Tournaments"],
  ["team", "Teams"],
  ["player", "Players"],
] as const;
export function UpdatesPage({ session }: { session: Session }) {
  const { follows, failed, refresh } = useEngage();
  return (
    <>
      <Title
        label="My cricket"
        title="Updates"
        detail="News about the tournaments, teams and players you follow."
      />
      <div className="en-page">
        <section>
          <h2>Latest</h2>
          <UpdateList />
        </section>
        <div>
          <section>
            <h2>Following</h2>
            {!follows ? (
              failed ? (
                <Notice tone="error">
                  What you follow could not load.{" "}
                  <button type="button" className="text" onClick={refresh}>
                    Retry
                  </button>
                </Notice>
              ) : (
                <p role="status">Loading…</p>
              )
            ) : follows.length === 0 ? (
              <>
                <p>You are not following anything yet.</p>
                <Actions>
                  <Action to="tournaments">Find a tournament</Action>
                  <Action to="search">Search teams and players</Action>
                </Actions>
              </>
            ) : (
              groups.map(([kind, label]) => {
                const list = follows.filter((f) => f.kind === kind);
                return (
                  list.length > 0 && (
                    <div key={kind}>
                      <h3>{label}</h3>
                      <ul className="en-follows">
                        {list.map((f) => (
                          <li key={f.id}>
                            <a href={routePath(f.path)}>
                              {f.name}
                              {f.detail && <small>{f.detail}</small>}
                            </a>
                            <FollowButton
                              compact
                              kind={kind}
                              id={f.id}
                              name={f.name}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                );
              })
            )}
          </section>
          <section>
            <h2>What to send</h2>
            <Preferences session={session} />
          </section>
        </div>
      </div>
    </>
  );
}
export function UnreadBell() {
  const { inbox } = useEngage();
  const count = inbox?.unread ?? 0;
  return (
    <>
      <Bell size={19} aria-hidden />
      {count > 0 && (
        <span className="en-count" aria-hidden>
          {count > 9 ? "9+" : count}
        </span>
      )}
    </>
  );
}
