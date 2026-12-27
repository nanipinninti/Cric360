import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import type {
  Feed,
  FeedMatch,
  SearchResult,
} from "../../../packages/contracts/src/engage";
import { api } from "./model";
import { FollowButton, useEngage } from "./Follow";
import { Mark } from "./identity";
import { moveChoice, Notice, Skeleton } from "./ui";
import "./engage.css";

// Refresh quietly while the page is open. Keep the last answer on failure.
export function useFeed(active: boolean) {
  const { user, follows } = useEngage();
  const [feed, set] = useState<{ owner: string | null; data: Feed }>();
  const [failed, fail] = useState(false);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const n = ++latest.current;
    api<Feed>(
      "/feed",
      "GET",
      undefined,
      "",
      undefined,
      AbortSignal.timeout(12000),
    )
      .then((data) => {
        if (n !== latest.current) return;
        set({ owner: user, data });
        fail(false);
      })
      .catch(() => n === latest.current && fail(true));
  }, [user]);
  const watched = follows?.map((f) => f.id).join();
  useEffect(() => {
    if (!active) return;
    refresh();
    const tick = () => {
      if (!document.hidden) refresh();
    };
    const timer = setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    addEventListener("online", tick);
    return () => {
      latest.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      removeEventListener("online", tick);
    };
  }, [refresh, watched, active]);
  // Never show one account's followed matches to the next.
  const data = feed && {
    ...feed.data,
    following: feed.owner === user ? feed.data.following : [],
  };
  return { feed: data, failed, refresh };
}
export const hasMatches = (f?: Feed) =>
  !!f && f.live.length + f.upcoming.length + f.recent.length > 0;

function time(date: string) {
  return new Date(date).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
function Row({ m }: { m: FeedMatch }) {
  return (
    <li>
      <a className="en-match" data-status={m.status} href={"/card/" + m.id}>
        <span className="en-where">
          {m.status === "live" && <b>Live</b>}
          {m.event}, {m.stage}
        </span>
        <span className="en-sides">
          {m.sides.map((s) => (
            <span key={s.id}>
              <Mark name={s.name} logo={s.logoUrl} />
              <span>{s.name}</span>
              {s.runs !== null && (
                <strong>
                  {s.runs}/{s.wickets} <small>{s.overs} ov</small>
                </strong>
              )}
            </span>
          ))}
        </span>
        <span className="en-state">
          {m.status === "upcoming" ? (
            <time dateTime={m.startsAt}>{time(m.startsAt)}</time>
          ) : (
            m.result || (m.status === "live" ? "In progress" : "Not finished")
          )}
        </span>
        <ChevronRight size={18} aria-hidden />
      </a>
    </li>
  );
}
export function MatchesFailed({ retry }: { retry: () => void }) {
  return (
    <Notice tone="error">
      Matches could not load.{" "}
      <button type="button" className="text" onClick={retry}>
        Retry
      </button>
    </Notice>
  );
}
type Tab = "following" | "live" | "upcoming" | "recent";
const names: Record<Tab, string> = {
  following: "Following",
  live: "Live",
  upcoming: "Upcoming",
  recent: "Results",
};
export function MatchBoard({
  feed,
  failed,
  titled = true,
}: {
  feed: Feed;
  failed: boolean;
  // Not below a page heading that says the same.
  titled?: boolean;
}) {
  const [picked, pick] = useState<Tab>();
  const { user } = useEngage();
  const tabs = (Object.keys(names) as Tab[]).filter(
    (t) => t !== "following" || user,
  );
  const first = tabs.find((t) => feed[t].length) ?? "upcoming";
  const tab = picked && tabs.includes(picked) ? picked : first;
  const list = feed[tab];
  return (
    <section className="en-board">
      <div>
        {titled && <h2>Matches</h2>}
        <div
          className="chips"
          role="group"
          aria-label="Filter matches"
          onKeyDown={moveChoice}
        >
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tab}
              onClick={() => pick(t)}
            >
              {names[t]}
              {feed[t].length > 0 && t === "live" && " " + feed[t].length}
            </button>
          ))}
        </div>
      </div>
      {failed && (
        <Notice tone="error">
          Showing the last known scores. Reconnecting…
        </Notice>
      )}
      {list.length ? (
        <ul>
          {list.map((m) => (
            <Row key={m.id} m={m} />
          ))}
        </ul>
      ) : (
        <p>
          {tab === "following"
            ? "Nothing here yet. Follow a tournament, team or player to see their matches first."
            : tab === "live"
              ? "No match is being scored right now."
              : tab === "upcoming"
                ? "No upcoming fixtures."
                : "No results yet."}
        </p>
      )}
    </section>
  );
}

export function Directory({
  query,
  set,
}: {
  query: string;
  set: (q: string) => void;
}) {
  const [found, show] = useState<SearchResult>();
  const [failed, fail] = useState(false);
  const [attempt, again] = useState(0);
  const text = query.trim();
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () => {
        api<SearchResult>(
          "/search?q=" + encodeURIComponent(text),
          "GET",
          undefined,
          "",
          undefined,
          AbortSignal.timeout(12000),
        )
          .then((r) => {
            if (!live) return;
            show(r);
            fail(false);
          })
          .catch(() => live && fail(true));
      },
      text ? 200 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, attempt]);
  const total = found
    ? found.teams.length + found.tournaments.length + found.players.length
    : 0;
  return (
    <section className="en-directory">
      <label className="cr-search">
        <Search size={20} />
        <input
          aria-label="Search teams, players and tournaments"
          placeholder="Search teams, players and tournaments"
          type="search"
          maxLength={80}
          value={query}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <span role="status" className="sr">
        {found && !failed ? total + " results" : ""}
      </span>
      {failed && (
        <Notice tone="error">
          Search is unavailable.{" "}
          <button
            type="button"
            className="text"
            onClick={() => again(attempt + 1)}
          >
            Retry
          </button>
        </Notice>
      )}
      {!found && !failed && <Skeleton label="Searching…" />}
      {found && total === 0 && (
        <p>
          {text
            ? "No matches. Try another name."
            : "Teams appear here once an organizer approves them."}
        </p>
      )}
      {found && found.teams.length > 0 && (
        <>
          <h2>Teams</h2>
          <ul className="en-follows">
            {found.teams.map((t) => (
              <li key={t.id}>
                <a href={"/tournaments/" + t.eventId}>
                  <span className="cup-side-name">
                    <Mark name={t.name} logo={t.logoUrl} />
                    {t.name}
                  </span>
                  <small>{t.event}</small>
                </a>
                <FollowButton compact kind="team" id={t.id} name={t.name} />
              </li>
            ))}
          </ul>
        </>
      )}
      {found && found.players.length > 0 && (
        <>
          <h2>Players</h2>
          <ul className="en-follows">
            {found.players.map((p) => (
              <li key={p.id}>
                <a href={"/player/" + p.id}>
                  {p.name}
                  {p.detail && <small>{p.detail}</small>}
                </a>
                <FollowButton compact kind="player" id={p.id} name={p.name} />
              </li>
            ))}
          </ul>
        </>
      )}
      {found && found.tournaments.length > 0 && (
        <>
          <h2>Tournaments</h2>
          <ul className="en-follows">
            {found.tournaments.map((t) => (
              <li key={t.id}>
                <a href={"/tournaments/" + t.id}>
                  {t.name}
                  <small>
                    {t.open ? "Registration open" : "Registration closed"}
                  </small>
                </a>
                <FollowButton compact kind="event" id={t.id} name={t.name} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
