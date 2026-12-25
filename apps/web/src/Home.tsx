import { useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Crown,
  Flame,
  Mountain,
  Sailboat,
  Search,
  Shield,
  Star,
  Swords,
  Waves,
  Castle,
  Trophy,
} from "lucide-react";
import { Dialog, moveChoice } from "./ui";
import type { Session, Me } from "./model";
import { AuctionBand, Hero, OpenEvents, type Chase } from "./Landing";
import "./cricket.css";

type Props = { session: Session; me?: Me; route?: string };
const teams = {
  "Harbor XI": [Castle, "#195aa8", "#fff"],
  "Ridge CC": [Mountain, "#832343", "#f8dabd"],
  "Fort XI": [Swords, "#046041", "#ffe586"],
  "Bay CC": [Waves, "#054568", "#7deaff"],
  "Lake CC": [Sailboat, "#016769", "#c9ffff"],
  Royals: [Crown, "#26225c", "#ffdf71"],
  Tigers: [Flame, "#ab420a", "#fff"],
  Stars: [Star, "#572574", "#ffe793"],
  Lions: [Shield, "#813918", "#ffe699"],
} as const;
type Team = keyof typeof teams;
export function TeamBadge({ name }: { name: Team }) {
  const [Symbol, color, ink] = teams[name];
  return (
    <span className="cr-team">
      <span className="cr-crest" aria-hidden="true">
        <span style={{ background: color, color: ink }}>
          <Symbol size={16} strokeWidth={2.4} />
        </span>
      </span>
      {name}
    </span>
  );
}

const windows = {
  ground: "1000 169 481 187",
  night: "1002 444 479 122",
  match: "528 110 400 245",
};
export function CricketPhoto({ scene }: { scene: keyof typeof windows }) {
  return (
    <svg
      className={"cr-photo cr-" + scene}
      aria-hidden="true"
      viewBox={windows[scene]}
      preserveAspectRatio={
        scene === "match" ? "xMidYMin slice" : "xMidYMid slice"
      }
    >
      <image width="1536" height="1024" href="/local-art/hero.png" />
    </svg>
  );
}
type Detail = { title: string; body: ReactNode };
type Open = (detail: Detail) => void;
function Stats({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: (string | number | ReactNode)[][];
}) {
  return (
    <table
      className={title === "Group A" ? "cr-table cr-standing" : "cr-table"}
      aria-label={title}
    >
      <thead>
        <tr>
          <th scope="col">{title}</th>
          {headers.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([first, ...values], i) => (
          <tr key={i}>
            <th scope="row">{first}</th>
            {values.map((v, k) => (
              <td key={headers[k]}>{v}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function OverSummary() {
  return (
    <span className="cr-balls" aria-label="Last over, 14 runs">
      <span>Last over</span>
      {[1, 4, 0, 1, 2, 6].map((v, i) => (
        <b
          key={i}
          aria-label={v === 0 ? "Dot ball" : undefined}
          className={v >= 4 ? "cr-boundary" : ""}
        >
          {v || "•"}
        </b>
      ))}
      <span>14 runs</span>
    </span>
  );
}
function Innings() {
  return (
    <>
      <Stats
        title="Batting"
        headers={["R", "B", "4s", "6s", "SR"]}
        rows={[
          ["A. Rao *", 38, 24, 4, 2, "158.33"],
          ["S. Khan", 16, 9, 1, 1, "177.78"],
        ]}
      />
      <Stats
        title="Bowling"
        headers={["O", "M", "R", "W", "Econ"]}
        rows={[["V. Patel", "2.0", 0, 22, 1, "11.00"]]}
      />
    </>
  );
}
// Follows the balls a visitor has played on the home page.
function ChasePreview({ chase }: { chase: Chase }) {
  const need = 105 - chase.runs,
    left = 60 - chase.balls;
  const overs = Math.floor(chase.balls / 6) + "." + (chase.balls % 6);
  return (
    <div className="cr-detail">
      <div className="cr-summary">
        <TeamBadge name="Harbor XI" />
        <strong>
          {chase.runs}/{chase.wickets}
        </strong>
        <span>{overs} ov</span>
        <TeamBadge name="Ridge CC" />
        <strong>104/6</strong>
        <span>10 ov</span>
        <b>
          {need <= 0
            ? "Harbor XI won"
            : left === 0 || chase.wickets === 10
              ? need === 1
                ? "Match tied"
                : "Ridge CC won"
              : `${need} ${need === 1 ? "run" : "runs"} needed from ${left} ${left === 1 ? "ball" : "balls"}`}
        </b>
      </div>
      <Stats
        title="At the crease"
        headers={["R", "B", "SR"]}
        rows={chase.crease.map((b) => [
          b.name,
          b.runs,
          b.balls,
          b.balls ? ((b.runs * 100) / b.balls).toFixed(2) : "–",
        ])}
      />
    </div>
  );
}
function FixturePreview() {
  return (
    <div className="cr-detail">
      <div className="cr-summary">
        <TeamBadge name="Harbor XI" />
        <strong>84/3</strong>
        <span>8.0 ov</span>
        <TeamBadge name="Ridge CC" />
        <strong>104/6</strong>
        <span>10 ov</span>
        <b>21 runs needed from 12 balls after 8 overs</b>
      </div>
      <Innings />
    </div>
  );
}
export function ScoreHero({ open }: { open: Open }) {
  return (
    <section className="cr-feature" aria-label="Featured demonstration match">
      <div className="cr-board">
        <CricketPhoto scene="match" />
        <div className="cr-meta">
          <b>Live</b> Marina Cup · T10 <span>Demo</span>
        </div>
        <div className="cr-pulse">
          <TeamBadge name="Harbor XI" />
          <strong>84/3</strong>
          <span>
            8.0 <small>ov</small>
          </span>
        </div>
        <div className="cr-target">
          <TeamBadge name="Ridge CC" />
          <b>104/6</b> <span>10 ov</span>
        </div>
        <div className="cr-chase">
          <span>
            <b>21</b> needed off <b>12</b>
          </span>
          <span>Target 105</span>
        </div>
        <div className="cr-progress" aria-hidden="true" />
      </div>
      <div className="cr-strip">
        <OverSummary />
        <button
          onClick={() =>
            open({ title: "Marina Cup · T10", body: <FixturePreview /> })
          }
        >
          Scorecard <ChevronRight size={15} />
        </button>
      </div>
      <Innings />
    </section>
  );
}
const group: [Team, number][] = [
  ["Harbor XI", 3],
  ["Ridge CC", 2],
  ["Fort XI", 1],
  ["Bay CC", 0],
];
function Standings() {
  return (
    <Stats
      title="Group A"
      headers={["P", "W", "Pts"]}
      rows={group.map(([name, w]) => [<TeamBadge name={name} />, 3, w, w * 2])}
    />
  );
}
const cups = [
  ["Marina Cup", "Chennai", 8, "ground"],
  ["City League", "Bengaluru", 16, "night"],
] as const;
function Tournaments({ open, table = true }: { open: Open; table?: boolean }) {
  return (
    <section className="cr-cups">
      <h2>Tournaments</h2>
      {cups.map(([title, city, count, scene]) => (
        <button
          className="cr-tournament"
          key={title}
          onClick={() =>
            open({
              title,
              body: (
                <div className="cr-detail cr-cupDetail">
                  <p>
                    {city} · {count} teams
                  </p>
                  <CricketPhoto scene={scene} />
                  {scene === "ground" ? (
                    <Standings />
                  ) : (
                    <div className="cr-previewFact">
                      <TeamBadge name="Lake CC" />
                      <strong>52/1</strong>
                      <span>Live · vs Lions</span>
                    </div>
                  )}
                </div>
              ),
            })
          }
        >
          <CricketPhoto scene={scene} />
          <span className="cr-caption">
            <strong>{title}</strong>
            <small>
              {city} · {count} teams
            </small>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {table && <Standings />}
    </section>
  );
}
type Fixture = [Team, Team, string, string];
const schedule = {
  Live: [
    ["Harbor XI", "Ridge CC", "84/3", "Marina Cup · 8.0 ov"],
    ["Lake CC", "Lions", "52/1", "City League · 5.2 ov"],
  ],
  Upcoming: [
    ["Fort XI", "Royals", "16:30", "Marina Cup"],
    ["Lake CC", "Tigers", "18:00", "City League"],
    ["Stars", "Lions", "19:30", "City League"],
  ],
  Results: [
    ["Bay CC", "Fort XI", "Fort XI won", "Marina Cup · 74/5 vs 75/2"],
    ["Stars", "Lake CC", "Stars won", "City League · 86/3 vs 71/6"],
  ],
} satisfies Record<string, Fixture[]>;
type Tab = keyof typeof schedule;
function Matches({ open, initial }: { open: Open; initial: Tab }) {
  const [tab, set] = useState(initial);
  const firstMatch = useRef<HTMLButtonElement>(null);
  function filter(next: Tab) {
    set(next);
    requestAnimationFrame(() => {
      const row = firstMatch.current;
      if (row && row.getBoundingClientRect().bottom > innerHeight - 90) {
        row.scrollIntoView({
          block: "nearest",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        });
      }
    });
  }
  return (
    <section className="cr-matches" data-filter={tab}>
      <div className="cr-switch">
        <h2>Matches</h2>
        <div role="group" aria-label="Filter matches" onKeyDown={moveChoice}>
          {(Object.keys(schedule) as Tab[]).map((k) => (
            <button key={k} aria-pressed={k === tab} onClick={() => filter(k)}>
              {k}
              {k === "Live" && (
                <span className="cr-count" aria-hidden="true">
                  {schedule.Live.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <h3 aria-live="polite">
        {tab === "Upcoming"
          ? "Today · IST"
          : tab === "Live"
            ? "Live now"
            : "Recent matches"}
      </h3>
      {schedule[tab].map(([a, b, status, detail], i) => (
        <button
          key={a}
          ref={i === 0 ? firstMatch : undefined}
          className="cr-line"
          onClick={() =>
            open({
              title: a + " v " + b,
              body:
                a === "Harbor XI" ? (
                  <FixturePreview />
                ) : (
                  <div className="cr-previewFact">
                    <span>{detail}</span>
                    <strong>
                      {status}
                      {tab === "Upcoming" ? " IST" : ""}
                    </strong>
                  </div>
                ),
            })
          }
        >
          <span className="cr-fixture">
            <small>{detail.split(" · ")[0]}</small>
            <span className="cr-pair">
              <TeamBadge name={a} />
              <span className="cr-versus">v</span>
              <TeamBadge name={b} />
            </span>
          </span>
          <span className="cr-status">{status}</span>
          <ChevronRight size={15} />
        </button>
      ))}
    </section>
  );
}
const headings: Record<string, string> = {
  teams: "Teams",
  matches: "Matches",
  tournaments: "Tournaments",
  search: "Search",
};
function Actions() {
  return (
    <div className="hm-actions">
      <a className="btn hm-gold" href="/quick">
        Score a match
      </a>
      <a className="btn hm-clear" href="/tournaments">
        Find a tournament
      </a>
    </div>
  );
}
function heading(session: Session, me?: Me) {
  const name = me?.profile?.name || session.user?.name;
  return name
    ? "Welcome back, " + name.trim().split(/\s+/)[0]
    : "Big-match cricket for your local ground";
}
const pitchLine =
  "Score every ball, run the tournament and auction the squads. Everyone follows live from one link.";
function MyCricket({ session, me }: Props) {
  if (!session.user) return null;
  const hosts = me?.events.some(
    (e) =>
      session.user?.admin ||
      me.roles.some((r) => r.role === "organizer" && r.eventId === e.id),
  );
  return (
    <nav className="hm-wrap hm-mine" aria-label="My cricket">
      <a href="/profile">Player profile</a>
      <a href="/organizer">
        Organizer access
        {me?.application && <small>{me.application.status}</small>}
      </a>
      {hosts && <a href="/guests">Guest participants</a>}
      {session.user.admin && <a href="/admin">Super Admin dashboard</a>}
      <a href="/settings">Account and privacy</a>
    </nav>
  );
}
function Matchday({ session, me }: Props) {
  const [selected, open] = useState<Detail>();
  return (
    <>
      <Hero
        title={heading(session, me)}
        tag="Demo"
        home={{ name: "Harbor XI", badge: <TeamBadge name="Harbor XI" /> }}
        away={{ name: "Ridge CC", badge: <TeamBadge name="Ridge CC" /> }}
        scorecard={(chase) =>
          open({
            title: "Marina Cup · T10",
            body:
              chase.balls === 48 ? (
                <FixturePreview />
              ) : (
                <ChasePreview chase={chase} />
              ),
          })
        }
      >
        <p>{pitchLine}</p>
        <Actions />
      </Hero>
      <MyCricket session={session} me={me} />
      <div className="hm-wrap hm-day">
        <div>
          <Matches open={open} initial="Upcoming" />
          <Standings />
        </div>
        <Tournaments open={open} table={false} />
      </div>
      <OpenEvents />
      <AuctionBand />
      {selected && (
        <Dialog
          title={selected.title}
          eyebrow="Demo preview"
          onClose={() => open(undefined)}
        >
          {selected.body}
        </Dialog>
      )}
    </>
  );
}
function Demo({ page, me, session }: Props & { page: string }) {
  const [selected, open] = useState<Detail>();
  const [query, set] = useState("");
  const name = me?.profile?.name || session.user?.name;
  const directory = page === "teams" || page === "search";
  const results = (Object.keys(teams) as Team[]).filter((t) =>
    t.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="cr-intro">
        <div>
          <h1>{headings[page]}</h1>
          <p>Demo fixtures and standings</p>
        </div>
        {name && page === "matches" && (
          <div className="quickEntry">
            <a href="/quick">
              Quick match <ChevronRight size={16} />
            </a>
          </div>
        )}
      </div>
      <div className="cr-columns">
        <div>
          {directory ? (
            <section className="cr-directory">
              <h2 className="sr">Teams</h2>
              <label className="cr-search">
                <Search size={20} />
                <input
                  aria-label="Search teams"
                  placeholder="Search teams"
                  type="search"
                  value={query}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <span role="status" className="sr">
                {results.length} teams found
              </span>
              {results.length === 0 ? (
                <p>No matching teams. Try another name.</p>
              ) : (
                results.map((t) => (
                  <button
                    key={t}
                    className="cr-line"
                    onClick={() =>
                      open({
                        title: t,
                        body: (
                          <div className="cr-previewFact">
                            <TeamBadge name={t} />
                            <p>
                              {group.some(([name]) => name === t)
                                ? "Marina Cup · Group A"
                                : "Demo team"}
                            </p>
                          </div>
                        ),
                      })
                    }
                  >
                    <TeamBadge name={t} />
                    <ChevronRight size={16} />
                  </button>
                ))
              )}
            </section>
          ) : page === "tournaments" ? (
            <Tournaments open={open} />
          ) : (
            <>
              <Matches open={open} initial="Live" />
              <ScoreHero open={open} />
            </>
          )}
        </div>
        <div className="cr-side">
          {page === "tournaments" ? (
            <Matches open={open} initial="Upcoming" />
          ) : (
            <Tournaments open={open} />
          )}
        </div>
      </div>
      {selected && (
        <Dialog
          title={selected.title}
          eyebrow="Demo preview"
          onClose={() => open(undefined)}
        >
          {selected.body}
        </Dialog>
      )}
    </>
  );
}
export function Home({ session, me, route = "home" }: Props) {
  const managed =
    me?.events.filter(
      (e) =>
        session.user?.admin ||
        me.roles.some((r) => r.eventId === e.id && r.role === "organizer"),
    ) ?? [];
  const empty = {
    tournaments: [
      "No tournaments yet",
      "Published tournaments and group standings will appear here.",
    ],
    teams: [
      "No teams yet",
      "Team listings will appear when they are available.",
    ],
    search: ["No teams to search", "Published teams will be searchable here."],
  }[route] ?? [
    "No matches yet",
    "Upcoming fixtures and recent results will appear here when they are available.",
  ];
  return (
    <div className="cricket">
      {session.demo ? (
        route === "home" ? (
          <Matchday session={session} me={me} />
        ) : (
          <Demo key={route} page={route} session={session} me={me} />
        )
      ) : (
        <>
          {route === "home" ? (
            <>
              <Hero
                title={heading(session, me)}
                tag="Practice"
                home={{ name: "Home side", badge: <b>Home side</b> }}
                away={{ name: "Visitors", badge: <b>Visitors</b> }}
              >
                <p>{pitchLine}</p>
                <Actions />
              </Hero>
              <MyCricket session={session} me={me} />
            </>
          ) : (
            <h1>{headings[route] || "Cric360"}</h1>
          )}
          <div
            className={
              route === "home" ? "cr-columns hm-wrap hm-start" : "cr-columns"
            }
          >
            <section className="cr-empty">
              <Trophy size={32} />
              <h2>{empty[0]}</h2>
              <p>{empty[1]}</p>
              <a href={session.user ? "/profile" : "/signin"}>
                {session.user
                  ? "Your player profile"
                  : "Sign in to get started"}
              </a>
            </section>
            {session.user && (
              <div className="cr-side">
                <h2>Your events</h2>
                {managed.length ? (
                  managed.map((e) => (
                    <a className="cr-line" key={e.id} href={"/guests/" + e.id}>
                      {e.name}
                      <ChevronRight size={16} />
                    </a>
                  ))
                ) : (
                  <p>No tournaments to manage yet.</p>
                )}
              </div>
            )}
          </div>
          {route === "home" && (
            <>
              <OpenEvents />
              <AuctionBand />
            </>
          )}
        </>
      )}
    </div>
  );
}
