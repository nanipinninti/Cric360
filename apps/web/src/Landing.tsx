import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Pause, Play, Undo2 } from "lucide-react";
import type { Summary } from "../../../packages/contracts/src/tournament";
import { api } from "./model";
import { Ground, Sky, type Shot } from "./Ground";
import { measurePace } from "./pace";
import batter from "./batter.svg";
import bowler from "./bowler.svg";
import keeper from "./keeper.svg";
import "./home.css";

// A self-contained chase for visitors to play. Nothing here is saved.
type Hit = 0 | 1 | 2 | 3 | 4 | 6 | "W";
type Batter = { name: string; runs: number; balls: number };
export type Chase = {
  runs: number;
  wickets: number;
  balls: number;
  over: Hit[];
  crease: [Batter, Batter];
  facing: 0 | 1;
};
const target = 105,
  limit = 60;
const start: Chase = {
  runs: 84,
  wickets: 3,
  balls: 48,
  over: [],
  crease: [
    { name: "A. Rao", runs: 38, balls: 24 },
    { name: "S. Khan", runs: 16, balls: 9 },
  ],
  facing: 0,
};
const over = (s: Chase) =>
  s.runs >= target || s.balls === limit || s.wickets === 10;
export function play(s: Chase, hit: Hit): Chase {
  if (over(s)) return s;
  const runs = hit === "W" ? 0 : hit;
  const crease: Chase["crease"] = [{ ...s.crease[0] }, { ...s.crease[1] }];
  if (hit === "W") {
    // Nobody follows the tenth wicket.
    if (s.wickets < 9)
      crease[s.facing] = { name: "New batter", runs: 0, balls: 0 };
  } else {
    crease[s.facing].runs += runs;
    crease[s.facing].balls++;
  }
  const balls = s.balls + 1;
  const swaps = (runs % 2) + (balls % 6 === 0 ? 1 : 0);
  return {
    runs: s.runs + runs,
    wickets: s.wickets + (hit === "W" ? 1 : 0),
    balls,
    over: [...(s.balls % 6 === 0 ? [] : s.over), hit],
    crease,
    facing: swaps === 1 ? (s.facing === 0 ? 1 : 0) : s.facing,
  };
}
const count = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");
function verdict(s: Chase, home: string, away: string) {
  if (s.runs >= target)
    return (
      `${home} win by ${count(10 - s.wickets, "wicket")}` +
      (s.balls < limit ? ` with ${count(limit - s.balls, "ball")} left` : "")
    );
  if (s.runs === target - 1) return "Scores level. It’s a tie";
  return `${away} win by ${count(target - 1 - s.runs, "run")}`;
}
const keys: Hit[] = [0, 1, 2, 3, 4, 6, "W"];

export function Hero({
  tag,
  home,
  away,
  title,
  children,
  scorecard,
}: {
  tag: string;
  home: { name: string; badge: ReactNode };
  away: { name: string; badge: ReactNode };
  title: string;
  children: ReactNode;
  scorecard?: (chase: Chase) => void;
}) {
  const [past, record] = useState<Chase[]>([start]);
  const [paused, pause] = useState(() => {
    try {
      return localStorage.getItem("cric-motion") === "off";
    } catch {
      return false;
    }
  });
  const [seen, see] = useState(true);
  // One six over the ropes opens the page. It does not touch the score.
  const [shot, fire] = useState<Shot | undefined>(
    paused || document.documentElement.hasAttribute("data-lite")
      ? undefined
      : { id: 0, hit: 6 },
  );
  const scene = useRef<HTMLDivElement>(null);
  // Nothing moves while the ground is out of view.
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => see(e.isIntersecting));
    watch.observe(scene.current!);
    const stop = measurePace();
    return () => {
      watch.disconnect();
      stop();
    };
  }, []);
  const s = past[past.length - 1];
  const done = over(s);
  const first = useRef<HTMLButtonElement>(null);
  const left = limit - s.balls;
  const need = target - s.runs;
  function hit(h: Hit) {
    if (done) return;
    record([...past, play(s, h)]);
    fire((p) => ({ id: (p?.id ?? 0) + 1, hit: h }));
  }
  return (
    <section className="hm-hero">
      <div
        className="hm-scene"
        ref={scene}
        data-still={paused || !seen || undefined}
      >
        <Sky />
        <Ground shot={shot} />
        <div className="hm-wrap hm-copy">
          <h1>{title}</h1>
          {children}
        </div>
        <button
          type="button"
          className="hm-pause"
          aria-label={
            paused ? "Play background motion" : "Pause background motion"
          }
          onClick={() => {
            pause(!paused);
            try {
              localStorage.setItem("cric-motion", paused ? "on" : "off");
            } catch {
              // The choice still holds until the page closes.
            }
          }}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
      <div className="hm-wrap">
        <div className="hm-chase" role="group" aria-label="Play the chase">
          <div className="hm-score">
            <div className="hm-line">
              {home.badge}
              <span className="hm-tag">{tag}</span>
            </div>
            <p className="hm-total">
              <strong key={s.runs + "/" + s.wickets}>
                {s.runs}/{s.wickets}
              </strong>
              <span>
                {Math.floor(s.balls / 6)}.{s.balls % 6} ov
              </span>
            </p>
            <div className="hm-line hm-away">
              {away.badge}
              <span>104/6</span>
            </div>
          </div>
          <div className="hm-play">
            <p className="hm-need" role="status">
              {shot?.hit === "W" && (
                <span className="sr">
                  Wicket. {s.runs} for {s.wickets}.{" "}
                </span>
              )}
              {done ? (
                verdict(s, home.name, away.name)
              ) : (
                <>
                  {count(need, "run")} needed from {count(left, "ball")}
                </>
              )}
            </p>
            <div className="hm-over">
              <span className="sr">
                This over:{" "}
                {s.over.map((b) => (b === "W" ? "wicket" : b)).join(", ") ||
                  "no balls yet"}
              </span>
              {Array.from({ length: 6 }, (_, i) => (
                <b key={i} aria-hidden data-ball={s.over[i]}>
                  {s.over[i] === 0 ? "•" : s.over[i]}
                </b>
              ))}
            </div>
            <dl className="hm-bats">
              {s.crease.map((b, i) => (
                <div key={i} data-facing={!done && s.facing === i}>
                  <dt>
                    {b.name}
                    {!done && s.facing === i && (
                      <span className="sr"> on strike</span>
                    )}
                  </dt>
                  <dd>
                    {b.runs} <small>({b.balls})</small>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="hm-pad">
            <header>
              {done ? (
                <button
                  type="button"
                  className="hm-card"
                  onClick={() => {
                    fire(undefined);
                    record([start]);
                    first.current?.focus();
                  }}
                >
                  Play again
                </button>
              ) : (
                <p>Tap what happens next ball.</p>
              )}
              {scorecard && (
                <button
                  type="button"
                  className="hm-card"
                  onClick={() => scorecard(s)}
                >
                  Scorecard <ChevronRight size={15} />
                </button>
              )}
            </header>
            <div>
              {keys.map((k) => (
                <button
                  key={k}
                  ref={k === 0 ? first : undefined}
                  type="button"
                  aria-disabled={done}
                  aria-label={k === "W" ? "Wicket" : count(k, "run")}
                  data-key={k}
                  onClick={() => hit(k)}
                >
                  {k}
                </button>
              ))}
              <button
                type="button"
                className="hm-undo"
                aria-label="Undo last ball"
                aria-disabled={past.length === 1}
                onClick={() => {
                  if (past.length === 1) return;
                  fire(undefined);
                  record(past.slice(0, -1));
                }}
              >
                <Undo2 size={20} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const formats: Record<string, string> = { "round-robin": "round robin" };
export function OpenEvents() {
  const [items, set] = useState<Summary[]>();
  const [canCreate, allow] = useState(false);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    fail(false);
    api<{ canCreate: boolean; items: Summary[] }>(
      "/tournaments",
      "GET",
      undefined,
      "",
      undefined,
      AbortSignal.timeout(12000),
    )
      .then((r) => {
        if (!current) return;
        allow(r.canCreate);
        set(r.items.filter((t) => t.open));
      })
      .catch(() => current && fail(true));
    return () => {
      current = false;
    };
  }, [attempt]);
  const empty = items?.length === 0;
  return (
    <section className="hm-wrap hm-open" aria-busy={!items && !failed}>
      <div>
        <h2>{empty ? "Run your own tournament" : "Open for entries"}</h2>
        <p>
          {failed
            ? "Tournaments could not load. Check your connection and try again."
            : empty
              ? "Verified organizers collect entries, schedule fixtures and publish standings that update as matches are scored."
              : "Enter on your own or bring a team. You don’t need an account."}
        </p>
        {failed ? (
          <button
            type="button"
            className="btn secondary"
            onClick={() => retry(attempt + 1)}
          >
            Try again
          </button>
        ) : empty ? (
          <a
            className="btn secondary"
            href={canCreate ? "/tournaments" : "/organizer"}
          >
            {canCreate ? "Create a tournament" : "Request organizer access"}
          </a>
        ) : (
          <a className="btn secondary" href="/tournaments">
            See all tournaments
          </a>
        )}
      </div>
      {!items && !failed && <div className="hm-wait" aria-hidden />}
      {items && items.length > 0 && (
        <ul>
          {items.slice(0, 5).map((t) => (
            <li key={t.id}>
              <a href={"/tournaments/" + t.id}>
                <strong>{t.name}</strong>
                <span>
                  {(formats[t.format] ?? t.format) + ", "}
                  {count(t.overs, "over")} a side
                  {t.auction && ", player auction"}
                </span>
                <ChevronRight size={20} aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
export function AuctionBand() {
  return (
    <section className="hm-auction">
      <div className="hm-wrap">
        <div>
          <h2>Auction night, on the big screen</h2>
          <p>
            Owners bid from their phones while the room follows on a projector.
            Every purse and squad updates as each player is sold.
          </p>
          <a className="btn hm-gold" href="/auction">
            Watch auctions
          </a>
        </div>
        <div className="hm-squad" aria-hidden>
          <img src={bowler} alt="" />
          <img src={keeper} alt="" />
          <img src={batter} alt="" />
        </div>
      </div>
    </section>
  );
}
