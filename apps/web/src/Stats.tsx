import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Award, ChevronDown, RefreshCw, X } from "lucide-react";
import type { Match, Setup } from "../../../packages/contracts/src/quick";
import {
  awardRules,
  battingAverage,
  bowlingAverage,
  dismissals,
  economy,
  matchLines,
  strikeRate,
  type AwardKind,
  type Career as CareerData,
  type Line,
  type MatchAward,
  type MatchPlayer,
  type PlayerTotal,
  type TournamentStats,
} from "../../../packages/contracts/src/stats";
import {
  Action,
  Actions,
  Button,
  DataTable,
  Dialog,
  Field,
  moveChoice,
  Notice,
  Skeleton,
  Title,
} from "./ui";
import { api, ApiError, type Session } from "./model";
import { ShareButton, slug } from "./Share";
import "./stats.css";

const message = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : "Connection interrupted. Check your connection and retry.";
const fixed = (n: number | null, digits = 2) =>
  n === null ? "–" : n.toFixed(digits);
const overs = (balls: number) => Math.floor(balls / 6) + "." + (balls % 6);
const best = (l: Line) => (l.best ? l.best.wickets + "/" + l.best.runs : "–");
const highest = (l: Line) =>
  l.innings ? l.highest + (l.highestNotOut ? "*" : "") : "–";
const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

export function Views<T extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  change: (value: T) => void;
}) {
  return (
    <div
      className="chips"
      role="group"
      aria-label={label}
      onKeyDown={moveChoice}
    >
      {options.map(([key, text]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === value}
          onClick={() => change(key)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
function useSave(csrf: string) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const lock = useRef(false);
  async function save<T>(
    path: string,
    body: object,
    done: (result: T) => void,
    conflict?: () => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      done(
        await api<T>(
          path,
          "POST",
          body,
          csrf,
          undefined,
          AbortSignal.timeout(15000),
        ),
      );
    } catch (err) {
      fail(message(err));
      if (err instanceof ApiError && err.status === 409) conflict?.();
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { busy, error, save };
}
function Weights({ rules }: { rules: MatchAward["rules"] }) {
  const w = awardRules[rules];
  return (
    <details className="cup-fold">
      <summary>
        How recommendations work
        <ChevronDown size={16} />
      </summary>
      <p>
        Batting: {w.run} point per run, {w.four} extra per four, {w.six} extra
        per six, {w.fifty} for a fifty and {w.hundred} for a hundred. Bowling:{" "}
        {w.wicket} per wicket, {w.threeWickets} for three wickets in an innings
        and {w.fiveWickets} for five. Fielding: {w.catch} per catch, {w.runOut}{" "}
        per run-out and {w.stumping} per stumping. All-round awards need both
        runs and wickets. Super Overs do not count.
      </p>
    </details>
  );
}
function Choose({
  title,
  options,
  current,
  recommended,
  busy,
  error,
  submit,
  close,
}: {
  title: string;
  options: { group: string; players: { key: string; name: string }[] }[];
  current: string | null;
  recommended: string | null;
  busy: boolean;
  error: string;
  submit: (key: string | null) => void;
  close: () => void;
}) {
  const [value, set] = useState(current ?? "");
  return (
    <Dialog title={title} eyebrow="Organizer decision" onClose={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) submit(value || null);
        }}
      >
        <p>
          Your choice replaces the recommendation and stays after score
          corrections.
        </p>
        <Field label="Player">
          <select value={value} onChange={(e) => set(e.target.value)}>
            <option value="">
              {recommended
                ? "Use recommendation: " + recommended
                : "Use recommendation"}
            </option>
            {options.map((o) => (
              <optgroup key={o.group} label={o.group}>
                {o.players.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy || value === (current ?? "")}>
            {busy ? "Saving…" : "Save award"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

// Name only what the player did. Nobody's image shows a row of zeros.
function playerFigures(l: Line) {
  const list: { value: string; label: string }[] = [];
  if (l.innings)
    list.push({
      value: l.runs + (l.notOuts ? "*" : ""),
      label: "off " + plural(l.balls, "ball"),
    });
  if (l.spells)
    list.push({
      value: best(l),
      label: "in " + overs(l.legal) + " overs",
    });
  if (dismissals(l))
    list.push({
      value: String(dismissals(l)),
      label: "in the field",
    });
  return list;
}
export function MatchAwardCard({
  match,
  finished,
  csrf,
}: {
  match: Match;
  finished: boolean;
  csrf: string;
}) {
  const url = "/quick/" + match.id + "/award";
  const [award, set] = useState<MatchAward>();
  const [open, show] = useState(false);
  const { busy, error, save } = useSave(csrf);
  const [failed, miss] = useState(false);
  const [attempt, again] = useState(0);
  const revision = match.changes.length;
  useEffect(() => {
    if (!finished) return;
    let live = true;
    api<MatchAward>(url)
      .then((a) => {
        if (!live) return;
        set(a);
        miss(false);
      })
      .catch(() => {
        if (!live) return;
        // A corrected score can change the award, so drop the old one.
        set(undefined);
        miss(true);
      });
    return () => {
      live = false;
    };
  }, [url, revision, finished, attempt]);
  if (finished && failed && !award)
    return (
      <p>
        Player of the match could not load.{" "}
        <button
          type="button"
          className="text"
          onClick={() => again(attempt + 1)}
        >
          Retry
        </button>
      </p>
    );
  if (!finished || !award?.finished) return null;
  const { teams } = match.setup;
  const place = award.chosen ?? award.recommended;
  if (!place && !award.manager) return null;
  const named = (p: { side: number; slot: number }) =>
    teams[p.side].players[p.slot];
  return (
    <div className="aw-match">
      <Award size={26} aria-hidden />
      <div>
        <small>Player of the match</small>
        <strong>{place ? named(place) : "Not chosen"}</strong>
        {place && (
          <small>
            {teams[place.side].name},{" "}
            {award.chosen
              ? "chosen by the organizer"
              : "recommended with " +
                plural(award.recommended!.points, "award point")}
          </small>
        )}
      </div>
      {place && (
        <ShareButton
          about="player of the match"
          card={() => {
            const name = named(place);
            const line = matchLines(match.setup, match.changes).lines[
              place.side
            ][place.slot];
            return {
              kind: "player",
              file: slug(name, "player of the match"),
              label: "Player of the match",
              context: teams.map((t) => t.name).join(" v "),
              name,
              team: teams[place.side].name,
              figures: playerFigures(line),
            };
          }}
        />
      )}
      {award.manager && (
        <Button onClick={() => show(true)}>
          Change<span className="sr"> player of the match</span>
        </Button>
      )}
      {open && (
        <Choose
          title="Player of the match"
          busy={busy}
          error={error}
          close={() => show(false)}
          current={award.chosen && award.chosen.side + ":" + award.chosen.slot}
          recommended={award.recommended && named(award.recommended)}
          options={teams.map((t, side) => ({
            group: t.name,
            players: t.players.map((name, slot) => ({
              name,
              key: side + ":" + slot,
            })),
          }))}
          submit={(key) => {
            const [side, slot] = (key ?? "").split(":").map(Number);
            void save<MatchAward>(
              url,
              { version: award.version, player: key ? { side, slot } : null },
              (next) => {
                set(next);
                show(false);
              },
              () => again(attempt + 1),
            );
          }}
        />
      )}
    </div>
  );
}

// Links are places in the lineups, so they load again when those change.
export function useMatchPlayers(id: string, offline: boolean, lineups: string) {
  const [list, set] = useState<MatchPlayer[]>([]);
  useEffect(() => {
    if (offline || !lineups) return;
    let live = true;
    api<MatchPlayer[]>("/quick/" + id + "/players")
      .then((l) => live && set(l))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id, offline, lineups]);
  return [list, set] as const;
}
export function LinkPlayers({
  id,
  setup,
  started,
  list,
  update,
  csrf,
  close,
}: {
  id: string;
  setup: Setup;
  started: boolean;
  list: MatchPlayer[];
  update: (list: MatchPlayer[]) => void;
  csrf: string;
  close: () => void;
}) {
  const { busy, error, save } = useSave(csrf);
  const url = "/quick/" + id + "/players";
  const [sure, ask] = useState("");
  const linked = (side: number, slot: number) =>
    list.some((p) => p.side === side && p.slot === slot);
  return (
    <Dialog title="Link player accounts" eyebrow="Statistics" onClose={close}>
      <p>
        {started
          ? "Accounts can only be added before the first ball. You can still remove one."
          : "Ask a registered player for the player code on their statistics page. This match will count in their totals."}
      </p>
      {!started && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              data = new FormData(form);
            const [side, slot] = String(data.get("place"))
              .split(":")
              .map(Number);
            void save<MatchPlayer[]>(
              url,
              {
                side,
                slot,
                code: String(data.get("code")).trim(),
                name: setup.teams[side].players[slot],
              },
              (next) => {
                update(next);
                form.reset();
              },
            );
          }}
        >
          <Field label="Player in this match">
            <select name="place" required defaultValue="">
              <option value="" disabled>
                Choose player
              </option>
              {setup.teams.map((t, side) => (
                <optgroup key={side} label={t.name}>
                  {t.players.map((name, slot) => (
                    <option
                      key={slot}
                      value={side + ":" + slot}
                      disabled={linked(side, slot)}
                    >
                      {name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          <Field label="Player code">
            <input
              name="code"
              required
              maxLength={20}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </Field>
          <Button tone="primary" disabled={busy}>
            {busy ? "Saving…" : "Link player"}
          </Button>
        </form>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {list.length > 0 ? (
        <ul className="st-links">
          {list.map((p) => {
            const name = setup.teams[p.side].players[p.slot];
            const key = p.side + ":" + p.slot;
            const remove = () =>
              save<MatchPlayer[]>(
                url,
                { side: p.side, slot: p.slot, code: null, name },
                (next) => {
                  ask("");
                  update(next);
                },
              );
            if (sure === key)
              return (
                <li key={key} className="st-sure">
                  <p>
                    Remove {name}'s account? This match leaves their statistics
                    and cannot be linked again.
                  </p>
                  <Actions>
                    <Button autoFocus onClick={() => ask("")}>
                      Keep
                    </Button>
                    <Button tone="danger" disabled={busy} onClick={remove}>
                      Remove account
                    </Button>
                  </Actions>
                </li>
              );
            return (
              <li key={key}>
                <span>
                  {name}, {setup.teams[p.side].name}
                </span>
                <Button
                  tone="quiet"
                  disabled={busy}
                  onClick={() => (started ? ask(key) : void remove())}
                >
                  <X size={16} aria-hidden />
                  Remove<span className="sr"> {name}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>No accounts linked yet.</p>
      )}
    </Dialog>
  );
}

type Board = "batting" | "bowling" | "fielding";
const boards = [
  ["batting", "Batting"],
  ["bowling", "Bowling"],
  ["fielding", "Fielding"],
] as const;
function Leaders({ players }: { players: PlayerTotal[] }) {
  const [board, pick] = useState<Board>("batting");
  const [all, more] = useState(false);
  const order = {
    batting: (a: Line, b: Line) =>
      b.runs - a.runs || (strikeRate(b) ?? 0) - (strikeRate(a) ?? 0),
    bowling: (a: Line, b: Line) =>
      b.wickets - a.wickets ||
      (economy(a) ?? Infinity) - (economy(b) ?? Infinity) ||
      0,
    fielding: (a: Line, b: Line) => dismissals(b) - dismissals(a),
  }[board];
  const list = players
    .filter(({ line: l }) =>
      board === "batting"
        ? l.innings
        : board === "bowling"
          ? l.spells
          : dismissals(l),
    )
    .sort((a, b) => order(a.line, b.line) || a.name.localeCompare(b.name));
  const columns = {
    batting: ["M", "Inn", "Runs", "HS", "Avg", "SR", "50", "100", "4s", "6s"],
    bowling: ["M", "Overs", "Runs", "Wkts", "Best", "Avg", "Econ"],
    fielding: ["M", "Catches", "Run-outs", "Stumpings", "Total"],
  }[board];
  const cells = (l: Line) =>
    ({
      batting: [
        l.matches,
        l.innings,
        <strong>{l.runs}</strong>,
        highest(l),
        fixed(battingAverage(l)),
        fixed(strikeRate(l), 1),
        l.fifties,
        l.hundreds,
        l.fours,
        l.sixes,
      ],
      bowling: [
        l.matches,
        overs(l.legal),
        l.conceded,
        <strong>{l.wickets}</strong>,
        best(l),
        fixed(bowlingAverage(l)),
        fixed(economy(l)),
      ],
      fielding: [
        l.matches,
        l.catches,
        l.runOuts,
        l.stumpings,
        <strong>{dismissals(l)}</strong>,
      ],
    })[board];
  return (
    <section>
      <h2>Leaders</h2>
      <Views
        label="Statistics"
        value={board}
        options={boards}
        change={(b) => {
          pick(b);
          more(false);
        }}
      />
      {list.length ? (
        <>
          <div
            className="st-scroll"
            tabIndex={0}
            role="region"
            aria-label={board + " leaders"}
          >
            <DataTable
              caption={board + " statistics"}
              columns={["Player", ...columns]}
              rows={list.slice(0, all ? undefined : 10).map((p) => [
                <span key={p.key}>
                  {p.name}
                  <small>{p.team}</small>
                </span>,
                ...cells(p.line),
              ])}
            />
          </div>
          {!all && list.length > 10 && (
            <Button onClick={() => more(true)}>
              Show all {list.length} players
            </Button>
          )}
        </>
      ) : (
        <p>
          {board === "fielding"
            ? "No fielder has been recorded yet. Scorers can name the fielder when they enter a dismissal."
            : "No deliveries recorded yet."}
        </p>
      )}
    </section>
  );
}
const awardNames: Record<AwardKind, string> = {
  player: "Player of the tournament",
  batting: "Best batter",
  bowling: "Best bowler",
  fielding: "Best fielder",
  allRound: "Best all-rounder",
};
function Awards({
  stats,
  csrf,
  update,
}: {
  stats: TournamentStats;
  csrf: string;
  update: (stats: TournamentStats) => void;
}) {
  const [open, show] = useState<AwardKind>();
  const { busy, error, save } = useSave(csrf);
  const find = (key?: string | null) =>
    stats.players.find((p) => p.key === key);
  const editing = stats.awards.find((a) => a.kind === open);
  const teams = [...new Set(stats.players.map((p) => p.team))];
  return (
    <section>
      <h2>Awards</h2>
      <p>
        {stats.finished
          ? "Based on every completed match."
          : "Leaders so far. Recommendations change as matches are scored."}
      </p>
      <ul className="aw-list">
        {stats.awards.map((a) => {
          const player = find(a.chosen ?? a.recommended?.key);
          return (
            <li key={a.kind} className={a.kind === "player" ? "aw-lead" : ""}>
              <div>
                <span>{awardNames[a.kind]}</span>
                <strong>{player?.name ?? "Not decided"}</strong>
                <small>
                  {player
                    ? player.team +
                      ", " +
                      (a.chosen
                        ? "chosen by the organizer"
                        : plural(a.recommended!.points, "award point"))
                    : a.kind === "allRound"
                      ? "Needs runs and wickets"
                      : "Needs recorded play"}
                </small>
              </div>
              {stats.manager && stats.players.length > 0 && (
                <Button onClick={() => show(a.kind)}>
                  Change<span className="sr"> {awardNames[a.kind]}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Weights rules={stats.rules} />
      {editing && (
        <Choose
          key={editing.kind}
          title={awardNames[editing.kind]}
          busy={busy}
          error={error}
          close={() => show(undefined)}
          current={editing.chosen}
          recommended={find(editing.recommended?.key)?.name ?? null}
          options={teams.map((group) => ({
            group,
            players: stats.players.filter((p) => p.team === group),
          }))}
          submit={(player) =>
            save<TournamentStats>(
              "/tournaments/" + stats.id + "/awards",
              { kind: editing.kind, version: editing.version, player },
              (next) => {
                update(next);
                show(undefined);
              },
            )
          }
        />
      )}
    </section>
  );
}
export function StatsPage({ id, session }: { id: string; session: Session }) {
  const [stats, set] = useState<TournamentStats>();
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const n = ++latest.current;
    wait(true);
    api<TournamentStats>(
      "/tournaments/" + id + "/stats",
      "GET",
      undefined,
      "",
      undefined,
      AbortSignal.timeout(12000),
    )
      .then((s) => {
        if (n !== latest.current) return;
        set(s);
        fail("");
      })
      .catch((e) => {
        if (n === latest.current) fail(message(e));
      })
      .finally(() => {
        if (n === latest.current) wait(false);
      });
  }, [id]);
  useEffect(() => {
    refresh();
    const visible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", visible);
    addEventListener("online", visible);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", visible);
      removeEventListener("online", visible);
    };
  }, [refresh]);
  return (
    <div className="cup">
      <div className="cup-bar">
        <a href={"/tournaments/" + id}>
          <ArrowLeft size={16} />
          Tournament
        </a>
        <button type="button" disabled={pending} onClick={refresh}>
          <RefreshCw size={15} />
          {pending ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error && (
        <Notice tone="error">
          {stats ? "Showing last known statistics. " : ""}
          {error}
        </Notice>
      )}
      {stats ? (
        <>
          <Title label="Statistics" title={stats.name} />
          {stats.players.length === 0 ? (
            <div className="blank">
              <Award size={28} />
              <h2>No statistics yet</h2>
              <p>Player figures and awards appear once a match is scored.</p>
            </div>
          ) : (
            <div className="st-page">
              <Awards
                stats={stats}
                csrf={session.csrf}
                update={(next) => {
                  latest.current++;
                  wait(false);
                  set(next);
                }}
              />
              <Leaders players={stats.players} />
              {stats.matches.length > 0 && (
                <section>
                  <h2>Players of the match</h2>
                  <ul className="aw-list">
                    {stats.matches.map((m) => (
                      <li key={m.quickId}>
                        <div>
                          <strong>{m.player ?? "Not decided"}</strong>
                          <small>
                            {m.teams[0]} v {m.teams[1]}, {m.stage}
                          </small>
                        </div>
                        <Action to={"card/" + m.quickId}>
                          Scorecard
                          <span className="sr">
                            {" "}
                            for {m.teams[0]} v {m.teams[1]}
                          </span>
                        </Action>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="qc-meta">
                Figures come from recorded deliveries, including matches in
                progress, and update after every correction. Super Overs are
                left out.
                {stats.uncredited > 0 &&
                  " " +
                    plural(stats.uncredited, "dismissal") +
                    (stats.uncredited === 1 ? " has" : " have") +
                    " no fielder recorded."}
              </p>
            </div>
          )}
        </>
      ) : (
        !error && <Skeleton label="Opening statistics…" />
      )}
    </div>
  );
}

function Code({ session }: { session: Session }) {
  const { busy, error, save } = useSave(session.csrf);
  const [code, set] = useState("");
  const [sure, ask] = useState(false);
  const [copied, copy] = useState(false);
  const load = (replace: boolean) =>
    save<{ code: string }>("/me/code", { replace }, (r) => {
      set(r.code);
      copy(false);
      ask(false);
    });
  return (
    <section>
      <h2>Your player code</h2>
      <p>
        Give this code to the person setting up a match before the first ball.
        That match then counts in your statistics.
      </p>
      <div className="st-code">
        {code ? (
          <>
            <output>{code}</output>
            <Button
              onClick={() =>
                navigator.clipboard.writeText(code).then(
                  () => copy(true),
                  () => {},
                )
              }
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
            </Button>
            <Button tone="quiet" onClick={() => ask(true)}>
              Replace code
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => load(false)}>
            {busy ? "Loading…" : "Show my code"}
          </Button>
        )}
      </div>
      {error && !sure && <Notice tone="error">{error}</Notice>}
      {sure && (
        <Dialog title="Replace your player code?" onClose={() => ask(false)}>
          <p>
            The old code stops working. Matches already linked to you stay in
            your statistics.
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          <Actions>
            <Button onClick={() => ask(false)}>Keep code</Button>
            <Button tone="primary" disabled={busy} onClick={() => load(true)}>
              Replace code
            </Button>
          </Actions>
        </Dialog>
      )}
    </section>
  );
}
function Figures({
  caption,
  items,
}: {
  caption: string;
  items: [string, string | number][];
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{caption}</h2>
      <dl className="st-figures">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export function Career({ id, session }: { id: string; session: Session }) {
  const [loaded, set] = useState<{ query: string; data: CareerData }>();
  const [error, fail] = useState("");
  const [filter, choose] = useState({ event: "", season: "", overs: "" });
  const [attempt, again] = useState(0);
  const [leaving, leave] = useState<CareerData["matches"][number]>();
  const [busy, wait] = useState(false);
  const [problem, warn] = useState("");
  const query = new URLSearchParams(
    Object.entries(filter).filter(([, v]) => v),
  ).toString();
  useEffect(() => {
    let live = true;
    api<CareerData>("/players/" + id + "/career" + (query && "?" + query))
      .then((c) => {
        if (!live) return;
        set({ query, data: c });
        fail("");
        // Removing a match can take its filter option away.
        choose((f) => {
          const next = {
            event:
              (f.event === "quick" && c.quick) ||
              c.events.some((e) => e.id === f.event)
                ? f.event
                : "",
            season: c.seasons.some((s) => String(s) === f.season)
              ? f.season
              : "",
            overs: c.overs.some((o) => String(o) === f.overs) ? f.overs : "",
          };
          return next.event === f.event &&
            next.season === f.season &&
            next.overs === f.overs
            ? f
            : next;
        });
      })
      .catch((e) => live && fail(message(e)));
    return () => {
      live = false;
    };
  }, [id, query, attempt]);
  const data = loaded?.data;
  if (!data)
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
      <Skeleton label="Loading statistics…" />
    );
  const l = data.line;
  const any = data.seasons.length > 0;
  // Never show one filter's figures under another filter's name.
  const current = loaded.query === query;
  return (
    <div className="st-page">
      {data.own && <Code session={session} />}
      {!any ? (
        <section>
          <h2>Statistics</h2>
          <p>
            {data.own
              ? "No linked matches yet. Figures appear here once a match with your player code is scored."
              : "No linked matches yet."}
          </p>
        </section>
      ) : (
        <>
          <section>
            <h2>Statistics</h2>
            <div className="st-filters">
              <Field label="Competition">
                <select
                  value={filter.event}
                  onChange={(e) => choose({ ...filter, event: e.target.value })}
                >
                  <option value="">All matches</option>
                  {data.quick && <option value="quick">Quick matches</option>}
                  {data.events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Season">
                <select
                  value={filter.season}
                  onChange={(e) =>
                    choose({ ...filter, season: e.target.value })
                  }
                >
                  <option value="">All seasons</option>
                  {data.seasons.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Format">
                <select
                  value={filter.overs}
                  onChange={(e) => choose({ ...filter, overs: e.target.value })}
                >
                  <option value="">All formats</option>
                  {data.overs.map((o) => (
                    <option key={o} value={o}>
                      {plural(o, "over")}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {error && (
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
            )}
            <p role="status">
              {!current
                ? error
                  ? ""
                  : "Loading statistics…"
                : data.matches.length
                  ? plural(l.matches, "match").replace("matchs", "matches")
                  : "No matches fit these filters."}
            </p>
          </section>
          {current && data.matches.length > 0 && (
            <>
              <Figures
                caption="Batting"
                items={[
                  ["Innings", l.innings],
                  ["Runs", l.runs],
                  ["Highest score", highest(l)],
                  ["Average", fixed(battingAverage(l))],
                  ["Strike rate", fixed(strikeRate(l), 1)],
                  ["Fifties", l.fifties],
                  ["Hundreds", l.hundreds],
                  ["Fours", l.fours],
                  ["Sixes", l.sixes],
                ]}
              />
              <Figures
                caption="Bowling"
                items={[
                  ["Overs", overs(l.legal)],
                  ["Wickets", l.wickets],
                  ["Best figures", best(l)],
                  ["Average", fixed(bowlingAverage(l))],
                  ["Economy", fixed(economy(l))],
                ]}
              />
              <Figures
                caption="Fielding"
                items={[
                  ["Catches", l.catches],
                  ["Run-outs", l.runOuts],
                  ["Stumpings", l.stumpings],
                ]}
              />
              <section>
                <h2>Matches</h2>
                <ul className="aw-list">
                  {data.matches.map((m) => (
                    <li key={m.id}>
                      <div>
                        <strong>
                          {m.line.innings
                            ? m.line.runs + (m.line.notOuts ? "*" : "")
                            : "Did not bat"}
                          {m.line.best && ", " + best(m.line)}
                        </strong>
                        <small>
                          {m.team} v {m.opponent},{" "}
                          {new Date(m.played).toLocaleDateString(undefined, {
                            dateStyle: "medium",
                          })}
                        </small>
                      </div>
                      <Actions>
                        <Action to={"card/" + m.id}>
                          Scorecard
                          <span className="sr">
                            {" "}
                            for {m.team} v {m.opponent}
                          </span>
                        </Action>
                        {data.own && (
                          <Button tone="quiet" onClick={() => leave(m)}>
                            Remove
                            <span className="sr">
                              {" "}
                              {m.team} v {m.opponent}
                            </span>
                          </Button>
                        )}
                      </Actions>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </>
      )}
      {leaving && (
        <Dialog
          title="Remove this match?"
          onClose={() => {
            warn("");
            leave(undefined);
          }}
        >
          <p>
            {leaving.team} v {leaving.opponent} will no longer count in your
            statistics. The scorecard stays public. You cannot link it again.
          </p>
          {problem && <Notice tone="error">{problem}</Notice>}
          <Actions>
            <Button
              onClick={() => {
                warn("");
                leave(undefined);
              }}
            >
              Keep match
            </Button>
            <Button
              tone="danger"
              disabled={busy}
              onClick={() => {
                wait(true);
                warn("");
                api("/me/matches/" + leaving.id, "DELETE", {}, session.csrf)
                  .then(() => {
                    leave(undefined);
                    again(attempt + 1);
                  })
                  .catch((e) => warn(message(e)))
                  .finally(() => wait(false));
              }}
            >
              Remove match
            </Button>
          </Actions>
        </Dialog>
      )}
    </div>
  );
}
