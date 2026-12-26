import { Mark } from "./identity";
import type { PlayerEditorHandle } from "./PlayerEditor";
import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronDown,
  History,
  Compass,
  Pencil,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  Actions,
  Button,
  DataTable,
  Dialog,
  Field,
  Notice,
  Switch,
  Title,
} from "./ui";
import {
  arrival,
  assumed,
  boundary,
  nobody,
  preview,
  untouched,
  batted,
  missing,
  nextBatters,
  nextBowlers,
  seated,
  samePlaces,
  canField,
  canShoot,
  score as replay,
  tidy,
  entered,
  restored,
  shots,
  tossText,
  type Ball,
  type Match,
  type Setup,
  type Score,
  type Shot,
  type Team,
  type Toss,
} from "../../../packages/contracts/src/quick";
import {
  arrivals,
  onStrike,
  boardKicker,
  boardText,
  describe,
  dial,
  extras,
  inningsDetail,
  overs,
  rate,
  shotNames,
  token,
  wickets,
} from "../../../packages/contracts/src/scorecard";
import { Analysis } from "./Analysis";
import { Views } from "./Stats";
import { TossForm } from "./Toss";
import "./quick.css";

import { Roster, useSquads, lineup } from "./QuickRoster";
export function SetupView({
  submit,
  busy,
  serverError,
  csrf,
}: {
  submit: (setup: Setup) => void;
  busy: boolean;
  serverError: string;
  csrf: string;
}) {
  const squads = useSquads();
  const first = useRef<PlayerEditorHandle>(null);
  const second = useRef<PlayerEditorHandle>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    if (error || serverError)
      feedback.current?.scrollIntoView({ block: "center" });
  }, [error, serverError]);
  return (
    <section className="qc qc-setup">
      <Title
        label="Quick cricket"
        title="Quick match"
        detail="Add the players of both sides. The toss comes next."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || squads.saving) return;
          if (!first.current?.read() || !second.current?.read()) {
            fail("");
            return;
          }
          const data = new FormData(e.currentTarget);
          const field = (key: string) => String(data.get(key)).trim();
          const teams: [Team, Team] = [lineup(data, "A"), lineup(data, "B")];
          const setup: Setup = {
            teams,
            oneTip: data.has("oneTip"),
            superOver: data.has("superOver"),
            retireAt: +field("retireAt"),
            powerplay: +field("powerplay"),
            powerplayStart: +field("powerplayStart"),
            overs: +field("overs"),
            maxOvers: +field("maxOvers"),
            wide: +field("wide"),
            noBall: +field("noBall"),
            lastMan: data.has("lastMan"),
            freeHit: data.has("freeHit"),
          };
          try {
            replay(setup, []);
          } catch (err) {
            fail((err as Error).message);
            return;
          }
          fail("");
          submit(setup);
        }}
      >
        <div className="qc-grid">
          <Roster ref={first} squads={squads} csrf={csrf} side="A" />
          <Roster ref={second} squads={squads} csrf={csrf} side="B" />
        </div>
        {squads.failed && (
          <Notice tone="error">
            Saved squads unavailable. Refresh to retry or enter players
            manually.
          </Notice>
        )}
        <div className="qc-format">
          <Field label="Overs">
            <input
              type="number"
              name="overs"
              min="1"
              max="50"
              defaultValue="5"
              required
            />
          </Field>
          <details>
            <summary>
              <SlidersHorizontal size={17} />
              Local rules
              <ChevronDown size={17} />
            </summary>
            <div className="qc-rules">
              <Field label="Wide runs">
                <input
                  type="number"
                  name="wide"
                  min="1"
                  max="5"
                  defaultValue="1"
                  required
                />
              </Field>
              <Field label="No-ball runs">
                <input
                  type="number"
                  name="noBall"
                  min="1"
                  max="5"
                  defaultValue="1"
                  required
                />
              </Field>
              <Field label="Overs per bowler (0 for unlimited)">
                <input
                  type="number"
                  name="maxOvers"
                  min="0"
                  max="50"
                  defaultValue="0"
                  required
                />
              </Field>
              <Switch name="freeHit" defaultChecked>
                Free hit after no-ball
              </Switch>
              <Field label="Retire at runs (0 off, no return)">
                <input
                  required
                  name="retireAt"
                  type="number"
                  min="0"
                  max="999"
                  defaultValue="0"
                />
              </Field>
              <div className="qc-grid">
                <Field label="Powerplay start">
                  <input
                    required
                    type="number"
                    name="powerplayStart"
                    min="1"
                    max="50"
                    defaultValue="1"
                  />
                </Field>
                <Field label="End over (0 off)">
                  <input
                    required
                    name="powerplay"
                    type="number"
                    min="0"
                    max="50"
                    defaultValue="0"
                  />
                </Field>
              </div>
              <Switch name="oneTip">One-tip-one-hand catches</Switch>
              <Switch name="superOver">Super Over on a tie</Switch>
              <small className="qc-meta">
                One extra over per side, chasing side first. Two wickets
                maximum. No retirement or last man. A second tie stands.
              </small>
              <Switch name="lastMan">Last man standing</Switch>
            </div>
          </details>
        </div>
        <span className="qc-meta">
          Team and player names will appear on a public scorecard. Use display
          names only.
        </span>
        {(error || serverError) && (
          <div ref={feedback}>
            <Notice tone="error">{error || serverError}</Notice>
          </div>
        )}
        <Button
          tone="primary"
          disabled={busy || squads.saving}
          aria-busy={busy || squads.saving}
        >
          {busy ? "Creating match…" : "Create match"}
          <ArrowRight size={18} />
        </Button>
      </form>
    </section>
  );
}

type RecordBall = (index: number, ball: Ball) => void;
type Edit = {
  index: number;
  ball: Ball;
  revision: number;
  // The match when this opened. Players here are positions in its lineups.
  setup: Setup;
  title: string;
  fielders: string[];
  batters: string[];
  // Who could come in for this delivery, when somebody did.
  free?: boolean[];
  // The delivery as stored, when this corrects one.
  recorded?: Ball;
  // An earlier correction needs an answer here, even if nothing changes.
  ask: boolean;
};
const correcting = "Edit delivery",
  returning = "Put back delivery";
function Editor({
  edit,
  match,
  close,
  record,
}: {
  edit: Edit;
  match: Match;
  // With the delivery that now needs a batter, if there is one.
  close: (next?: number) => void;
  record: RecordBall;
}) {
  const [ball, change] = useState(tidy(edit.ball)),
    [error, fail] = useState("");
  const [removing, remove] = useState(false);
  const set = (next: Ball) => change(tidy(next));
  const { index } = edit;
  const correction = edit.title === correcting;
  const back = edit.title === returning;
  const stale =
    edit.revision !== match.changes.length ||
    !samePlaces(edit.setup, match.setup);
  return (
    <Dialog
      title={removing ? "Remove delivery?" : edit.title}
      eyebrow={"Delivery " + (index + 1)}
      onClose={() => close()}
    >
      <form
        className="qc-edit"
        onChange={() => fail("")}
        onSubmit={(e) => {
          e.preventDefault();
          if (stale) return;
          const kept =
            edit.recorded && !edit.ask
              ? untouched(ball, edit.ball, edit.recorded)
              : ball;
          const sent: Ball = removing
            ? { ...edit.recorded!, removed: true }
            : correction && ball.bowler !== edit.ball.bowler
              ? { ...kept, whole: true }
              : kept;
          const next = { ball: sent, index, id: crypto.randomUUID() };
          let ask: number | undefined;
          try {
            replay(match.setup, [...match.changes, next]);
            ask = assumed(match.setup, match.changes, next);
          } catch (err) {
            fail((err as Error).message);
            return;
          }
          record(index, sent);
          close(ask);
        }}
      >
        {correction && (
          <span className="qc-meta">
            Current ·{" "}
            {describe(
              edit.ball,
              match.setup,
              false,
              edit.fielders,
              edit.batters,
            )}
          </span>
        )}
        {removing && (
          <p>
            The score is worked out again without this delivery. It stays in the
            correction history, where you can put it back.
          </p>
        )}
        {back && (
          <span className="qc-meta">
            The score is worked out again with this delivery in its old place.
          </span>
        )}
        <fieldset className="qc-fields" hidden={removing}>
          {edit.ask && (
            <Notice>
              {edit.ball.wicket === "runOut"
                ? "Your correction changed who was at which end. Check who was out."
                : "Your correction changed who came in. Check the new batter."}
            </Notice>
          )}
          {edit.free &&
            ball.batters?.map((slot, n, both) => (
              <Field key={n} label={arrivals(both.length)[n]}>
                <select
                  value={slot}
                  onChange={(e) =>
                    set({
                      ...ball,
                      batters: both.map((b, k) =>
                        k === n ? +e.target.value : b,
                      ),
                    })
                  }
                >
                  {edit.batters.map((name, i) => (
                    <option
                      key={i}
                      value={i}
                      disabled={
                        !edit.free![i] || (i !== slot && both.includes(i))
                      }
                    >
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
            ))}
          <div className="qc-grid">
            <Field label="Extra">
              <select
                value={ball.extra}
                onChange={(e) =>
                  set({ ...ball, extra: e.target.value as Ball["extra"] })
                }
              >
                {Object.entries(extras).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Runs">
              <select
                value={ball.runs}
                onChange={(e) => set({ ...ball, runs: +e.target.value })}
              >
                {[0, 1, 2, 3, 4, 5, 6].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
          </div>
          {ball.wicket === "none" && (
            <Field label="Run type">
              <select
                value={ball.kind ?? ""}
                onChange={(e) => {
                  const { kind, ...other } = ball;
                  set(
                    e.target.value
                      ? { ...other, kind: e.target.value as Ball["kind"] }
                      : other,
                  );
                }}
              >
                <option value="">4 &amp; 6 as boundaries</option>
                <option value="completed">Completed runs only</option>
                <option value="overthrow">Overthrow boundary (+4)</option>
              </select>
            </Field>
          )}
          {ball.kind === "overthrow" && (
            <span className="qc-meta">
              Enter runs completed at the throw. The boundary adds four only if
              play is still live.
            </span>
          )}
          {!ball.kind && (
            <Field label="Dismissal">
              <select
                value={ball.wicket}
                onChange={(e) =>
                  set({ ...ball, wicket: e.target.value as Ball["wicket"] })
                }
              >
                {Object.entries(wickets)
                  .filter(([key]) => key !== "oneTip" || match.setup.oneTip)
                  .map(([key, v]) => (
                    <option key={key} value={key}>
                      {v}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {ball.wicket === "runOut" && (
            <RunOut {...{ ball, set, edit, match }} />
          )}
          {canField(ball) && (
            <Field label="Fielder (optional)">
              <select
                value={ball.fielder ?? ""}
                onChange={(e) => {
                  const { fielder: _, ...other } = ball;
                  set(
                    e.target.value
                      ? { ...other, fielder: +e.target.value }
                      : other,
                  );
                }}
              >
                <option value="">Not recorded</option>
                {edit.fielders.map((name, i) => (
                  <option
                    key={i}
                    value={i}
                    disabled={ball.wicket === "stumped" && i === ball.bowler}
                  >
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {canShoot(ball) && (
            <Field label="Shot direction (optional)">
              <select
                value={ball.shot ?? ""}
                onChange={(e) => {
                  const { shot: _, ...other } = ball;
                  set(
                    e.target.value
                      ? { ...other, shot: e.target.value as Shot }
                      : other,
                  );
                }}
              >
                <option value="">Not recorded</option>
                {shots.map((s) => (
                  <option key={s} value={s}>
                    {shotNames[s]}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {ball.kind !== "overthrow" && (
            <span className="qc-meta">
              {ball.wicket === "runOut"
                ? "Runs are those completed before the run-out. Exclude automatic penalties."
                : "Exclude automatic penalties. Except for a run-out, the striker is out."}
            </span>
          )}
          {correction && !edit.ask && (
            <>
              <Field label="Bowler of the whole over">
                <select
                  value={ball.bowler}
                  onChange={(e) => set({ ...ball, bowler: +e.target.value })}
                >
                  {edit.fielders.map((name, i) => (
                    <option key={i} value={i}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Button type="button" tone="quiet" onClick={() => remove(true)}>
                <Trash2 size={15} aria-hidden /> Remove this delivery
              </Button>
            </>
          )}
          <strong>{describe(ball, match.setup, false, edit.fielders)}</strong>
        </fieldset>
        {(stale || error) && (
          <Notice tone="error">
            {stale ? "Score changed. Close and reopen the delivery." : error}
          </Notice>
        )}
        <Actions>
          <Button
            type="button"
            onClick={() => {
              fail("");
              if (removing) remove(false);
              else close();
            }}
          >
            {removing ? "Keep it" : "Cancel"}
          </Button>
          <Button
            disabled={
              stale ||
              (correction &&
                !removing &&
                !edit.ask &&
                ball.bowler === edit.ball.bowler &&
                ball.batters?.join() === edit.ball.batters?.join() &&
                ball.runs === edit.ball.runs &&
                ball.kind === edit.ball.kind &&
                ball.extra === edit.ball.extra &&
                ball.shot === edit.ball.shot &&
                ball.fielder === edit.ball.fielder &&
                ball.out === edit.ball.out &&
                ball.crossed === edit.ball.crossed &&
                ball.wicket === edit.ball.wicket)
            }
            tone={removing ? "danger" : "primary"}
          >
            {removing
              ? "Remove delivery"
              : back
                ? "Put back"
                : correction
                  ? "Save correction"
                  : "Record ball"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

// Who was out, and at which end the other one is.
function RunOut({
  ball,
  set,
  edit,
  match,
}: {
  ball: Ball;
  set: (ball: Ball) => void;
  edit: Edit;
  match: Match;
}) {
  const now = preview(match.setup, match.changes, edit.index, ball);
  if (!now || now.partner === nobody) return null;
  const { out: _, crossed: __, ...other } = ball;
  const { out, crossed } = ball;
  return (
    <>
      <Field label="Who was out">
        <select
          value={out ?? ""}
          onChange={(e) =>
            set({
              ...other,
              ...(crossed ? { crossed } : {}),
              ...(e.target.value ? { out: "partner" } : {}),
            })
          }
        >
          <option value="">{edit.batters[now.striker]} (striker)</option>
          <option value="partner">
            {edit.batters[now.partner]} (non-striker)
          </option>
        </select>
      </Field>
      <Field label="Did they cross on the unfinished run?">
        <select
          value={crossed ? "yes" : ""}
          onChange={(e) =>
            set({
              ...other,
              ...(out ? { out } : {}),
              ...(e.target.value ? { crossed: true } : {}),
            })
          }
        >
          <option value="">No</option>
          <option value="yes">Yes, before the wicket fell</option>
        </select>
      </Field>
      {now.next && (
        <span className="qc-meta" role="status">
          {onStrike(now.next, edit.batters)}
        </span>
      )}
    </>
  );
}

type CardProps = {
  match: Match;
  score: Score;
  record?: RecordBall;
  // Before the first ball. Rejects when it could not be saved.
  saveToss?: (toss: Toss) => Promise<void>;
  offline?: boolean;
  award?: ReactNode;
  // Public profiles by "side:slot".
  profiles?: Map<string, string>;
};
export function MatchView({
  match,
  score,
  record,
  saveToss,
  offline = false,
  award,
  profiles,
}: CardProps) {
  const { setup } = match;
  const [edit, open] = useState<Edit>();
  const [view, show] = useState<"card" | "analysis">("card");
  const [aiming, aim] = useState(false);
  const [shot, direct] = useState<Shot>();
  const inn = score.innings.length - 1,
    current = score.innings[inn];
  const team = setup.teams[current.side],
    field = setup.teams[1 - current.side];
  const tieBreak = inn >= 2;
  const first = score.innings[tieBreak ? 2 : 0];

  const [choice, choose] = useState({ start: -1, setup, index: 0 });
  const end = score.result !== "";
  const atStart = score.opening;
  const limit = tieBreak ? 0 : setup.maxOvers;
  const allowed = nextBowlers(limit, current);
  // The scorer names every bowler. A guess would count for the wrong player.
  const bowler = !atStart
    ? current.bowler
    : choice.start === score.balls.length &&
        samePlaces(choice.setup, setup) &&
        allowed[choice.index]
      ? choice.index
      : -1;
  const unnamed = bowler < 0;
  // Nobody is sent in to bat either. The scorer says who it is.
  const [entering, enter] = useState<{
    start: number;
    setup: Setup;
    picks: (number | undefined)[];
  }>({ start: -1, setup, picks: [] });
  const needed = missing(current);
  const free = nextBatters(current);
  const picks = Array.from({ length: needed }, (_, n) => {
    const slot =
      entering.start === score.balls.length && samePlaces(entering.setup, setup)
        ? entering.picks[n]
        : undefined;
    return slot !== undefined && free[slot] ? slot : undefined;
  });
  const batters = picks.filter((slot) => slot !== undefined);
  const absent = batters.length < needed;
  const arriving = needed ? { batters } : {};
  const blocked = unnamed || absent;
  const { striker, partner } = seated(current, picks);
  const refusal = (i: number) =>
    !atStart || allowed[i]
      ? ""
      : i === current.bowler
        ? " · bowled the last over"
        : " · no overs left";
  const change = (index: number, ball: Ball, title: string, ask = false) => {
    const { side } =
      score.innings.filter((i) => i.start <= index).at(-1) ?? current;
    const recorded = entered(setup, match.changes).at(index);
    const came = recorded && arrival(setup, match.changes, index);
    open({
      index,
      ball: {
        ...(title === returning ? ball : (recorded ?? ball)),
        ...(came ? { batters: came.joined } : {}),
      },
      title,
      revision: match.changes.length,
      setup,
      fielders: setup.teams[1 - side].players,
      batters: setup.teams[side].players,
      free: came?.free,
      recorded,
      ask,
    });
  };
  // After a correction that needs another batter, ask for that one.
  const [follow, ask] = useState<{ index: number; revision: number }>();
  useEffect(() => {
    if (!follow || match.changes.length < follow.revision) return;
    ask(undefined);
    if (match.changes.length === follow.revision)
      change(follow.index, score.balls[follow.index], correcting, true);
  });
  const submit = (runs: number, extra: Ball["extra"] = "none") => {
    record?.(
      score.balls.length,
      tidy({ runs, extra, bowler, wicket: "none", shot, ...arriving }),
    );
    direct(undefined);
  };
  const special = (title: string, wicket: Ball["wicket"] = "none") => {
    change(
      score.balls.length,
      {
        runs: 0,
        extra: "none",
        bowler,
        wicket,
        ...arriving,
        ...(shot ? { shot } : {}),
      },
      title,
    );
  };
  // Keep a chosen direction until its ball is recorded, even if the wicket or
  // extras form is cancelled.
  useEffect(() => direct(undefined), [score.balls.length, current.side]);
  const canWrite = !!record && !end;
  const fresh = match.changes.length === 0;
  const [skipped, skip] = useState(false);
  const [again, redo] = useState(false);
  const waiting = fresh && !setup.toss && !skipped;
  const tossing = canWrite && fresh && (again || waiting);
  // The control that was used disappears, so the focus needs a new place.
  const play = useRef<HTMLDivElement>(null);
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    play.current
      ?.querySelector<HTMLElement>(
        tossing ? ".qc-tossing h2" : ".qc-pad select:enabled",
      )
      ?.focus();
  }, [tossing]);
  const { last } = score;
  // The buttons are disabled after a wicket or an over, so a keyboard moves on
  // to the next batter or bowler.
  const counted = useRef(score.balls.length);
  useEffect(() => {
    if (counted.current === score.balls.length) return;
    counted.current = score.balls.length;
    const at = document.activeElement;
    if (
      blocked &&
      (at === document.body || at?.matches(".qc-keys button, .qc-shot button"))
    )
      play.current
        ?.querySelector<HTMLElement>(".qc-pad select:enabled")
        ?.focus();
  }, [score.balls.length, blocked]);
  return (
    <section className="qc">
      <Title
        label={end ? "Result" : canWrite ? "Live scoring" : "Quick cricket"}
        title={
          canWrite
            ? setup.teams[0].name + " v " + setup.teams[1].name
            : "Scorecard"
        }
        tab={setup.teams[0].name + " v " + setup.teams[1].name}
        detail={
          canWrite
            ? undefined
            : setup.teams[0].name + " v " + setup.teams[1].name
        }
      />
      <div ref={play} className={canWrite ? "qc-grid qc-play" : "qc-play"}>
        <div>
          <div
            className={end ? "qc-board qc-final" : "qc-board"}
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="qc-kicker">
              {boardKicker(setup, score)}
              {current.freeHit && !end && (
                <strong className="qc-free">Free hit</strong>
              )}
            </div>
            {end && first !== current && (
              <div className="qc-opener">
                <strong>
                  <Mark
                    name={setup.teams[first.side].name}
                    logo={match.logos?.[first.side]}
                  />
                  {setup.teams[first.side].name}
                </strong>
                <b>
                  {first.runs}/{first.wickets}
                </b>
                <span>{overs(first.legal)} ov</span>
              </div>
            )}
            <div className="qc-score">
              <strong>
                <Mark name={team.name} logo={match.logos?.[current.side]} />
                {team.name}
              </strong>
              <b>
                {current.runs}/{current.wickets}
              </b>
              <span>{overs(current.legal)} ov</span>
            </div>
            <div>{boardText(setup, score, waiting)}</div>
          </div>
          {setup.toss && (
            <p className="qc-toss" role="status">
              {tossText(setup)}.
              {canWrite && fresh && !tossing && (
                <Button
                  tone="quiet"
                  onClick={() => {
                    acted.current = true;
                    redo(true);
                  }}
                >
                  Change toss
                </Button>
              )}
            </p>
          )}
          {score.capped !== undefined && (
            <p className="qc-meta" role="status">
              Target reached · only {score.balls[score.capped].runs} completed{" "}
              {score.balls[score.capped].runs === 1
                ? "run counts"
                : "runs count"}{" "}
              on delivery {score.capped + 1}.
            </p>
          )}
          {!end && !tossing && !waiting && (
            <div className="qc-bats">
              {[striker, partner]
                .filter((i) => i >= 0)
                .map((i) => (
                  <div key={i}>
                    <span>
                      {team.players[i]}
                      {i === striker ? " *" : ""}
                    </span>
                    <b>
                      {current.batters[i].runs}{" "}
                      <small>({current.batters[i].balls})</small>
                    </b>
                  </div>
                ))}
            </div>
          )}
        </div>
        {tossing && saveToss && (
          <TossForm
            setup={setup}
            offline={offline}
            save={async (toss) => {
              acted.current = true;
              try {
                await saveToss(toss);
                redo(false);
              } catch (e) {
                acted.current = false;
                throw e;
              }
            }}
            skip={() => {
              acted.current = true;
              skip(true);
              redo(false);
            }}
          />
        )}
        {canWrite && !tossing && (
          <div
            className="qc-pad"
            onFocusCapture={(event) => {
              if (event.target.matches(":focus-visible"))
                event.target.scrollIntoView({ block: "nearest" });
            }}
          >
            {picks.map((slot, n) => (
              <Field key={needed + ":" + n} label={arrivals(needed)[n]}>
                <select
                  className={slot === undefined ? "qc-unnamed" : undefined}
                  aria-describedby={
                    slot === undefined ? "qc-absent" : undefined
                  }
                  value={slot ?? ""}
                  onChange={(e) =>
                    enter({
                      start: score.balls.length,
                      setup,
                      picks: picks.map((p, k) =>
                        k === n ? +e.target.value : p,
                      ),
                    })
                  }
                >
                  {slot === undefined && (
                    <option value="" disabled>
                      Choose the batter
                    </option>
                  )}
                  {team.players.map(
                    (name, i) =>
                      free[i] && (
                        <option
                          key={i}
                          value={i}
                          disabled={i !== slot && picks.includes(i)}
                        >
                          {name}
                        </option>
                      ),
                  )}
                </select>
              </Field>
            ))}
            {absent && (
              <p id="qc-absent" className="qc-next">
                {needed === 2
                  ? "Choose the two batters who start."
                  : "Choose who comes in to bat."}
              </p>
            )}
            <Field label="Bowler">
              <select
                className={unnamed ? "qc-unnamed" : undefined}
                aria-describedby={unnamed ? "qc-unnamed" : undefined}
                value={unnamed ? "" : bowler}
                disabled={!atStart}
                onChange={(e) =>
                  choose({
                    start: score.balls.length,
                    setup,
                    index: +e.target.value,
                  })
                }
              >
                {unnamed && (
                  <option value="" disabled>
                    Choose the bowler
                  </option>
                )}
                {field.players.map((name, i) => (
                  <option key={i} disabled={!!refusal(i)} value={i}>
                    {name + refusal(i)}
                  </option>
                ))}
              </select>
            </Field>
            {unnamed && (
              <p id="qc-unnamed" className="qc-next">
                Choose who bowls over {Math.floor(current.legal / 6) + 1} to
                start scoring.
              </p>
            )}
            {aiming && (
              <fieldset className="qc-shot">
                <legend>
                  Optional. Choose a direction, then record the ball.
                </legend>
                {dial.map((s) => (
                  <Button
                    key={s}
                    aria-pressed={shot === s}
                    onClick={() => direct(shot === s ? undefined : s)}
                  >
                    {shotNames[s]}
                  </Button>
                ))}
              </fieldset>
            )}
            <div className="qc-keys">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <Button
                  key={n}
                  disabled={blocked}
                  className={n === 4 || n === 6 ? "qc-boundary" : ""}
                  onClick={() => submit(n)}
                >
                  {n}
                </Button>
              ))}
              <Button
                aria-label="More extras"
                disabled={blocked}
                onClick={() => special("More extras")}
              >
                Extras
              </Button>
              <Button disabled={blocked} onClick={() => submit(0, "wide")}>
                Wide
              </Button>
              <Button disabled={blocked} onClick={() => submit(0, "noBall")}>
                No-ball
              </Button>
              <Button
                tone="danger"
                disabled={blocked}
                onClick={() =>
                  special("Wicket", current.freeHit ? "runOut" : "bowled")
                }
              >
                Wicket
              </Button>
            </div>
            <div className="qc-tools">
              <Button
                tone="quiet"
                disabled={last < 0}
                onClick={() => change(last, score.balls[last], correcting)}
              >
                <Pencil size={15} aria-hidden /> Edit last
                {last >= 0 ? " · " + token(score.balls[last]) : ""}
              </Button>
              <Button
                tone="quiet"
                aria-expanded={aiming}
                onClick={() => {
                  aim(!aiming);
                  direct(undefined);
                }}
              >
                <Compass size={15} aria-hidden />
                Shot direction
              </Button>
            </div>
          </div>
        )}
      </div>
      {award}
      {last >= 0 && (
        <div className="qc-views">
          <Views
            label="Match details"
            value={view}
            change={show}
            options={[
              ["card", "Scorecard"],
              ["analysis", "Analysis"],
            ]}
          />
        </div>
      )}
      {view === "analysis" && last >= 0 ? (
        <Analysis match={match} />
      ) : waiting ? (
        <section className="qc-innings">
          <div className="qc-grid">
            {setup.teams.map((side) => (
              <div key={side.name}>
                <h2>{side.name}</h2>
                <ol className="qc-lineup" aria-label={side.name + " players"}>
                  {side.players.map((name, i) => (
                    <li key={name}>
                      {name}
                      {side.captain === i ? " (c)" : ""}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      ) : (
        score.innings
          .map((_, idx) => (
            <InningsCard
              key={idx}
              match={match}
              score={score}
              idx={idx}
              profiles={profiles}
              edit={
                record
                  ? (index) =>
                      score.balls[index].removed
                        ? change(
                            index,
                            restored(setup, match.changes, index),
                            returning,
                          )
                        : change(index, score.balls[index], correcting)
                  : undefined
              }
            />
          ))
          .reverse()
      )}
      {edit && record && (
        <Editor
          key={edit.revision + ":" + edit.index}
          edit={edit}
          record={record}
          match={match}
          close={(index) => {
            open(undefined);
            if (index !== undefined)
              ask({ index, revision: match.changes.length + 1 });
          }}
        />
      )}
    </section>
  );
}

function InningsCard({
  match,
  score,
  idx,
  edit,
  profiles,
}: {
  match: Match;
  score: Score;
  idx: number;
  edit?: (i: number) => void;
  profiles?: Map<string, string>;
}) {
  const { setup, changes } = match;
  const inn = score.innings[idx],
    team = setup.teams[inn.side],
    field = setup.teams[1 - inn.side];
  const { end, groups, dismissal } = inningsDetail(match, score, idx);
  const person = (side: number, slot: number) => {
    const name = setup.teams[side].players[slot],
      profile = profiles?.get(side + ":" + slot);
    return profile ? <a href={"/player/" + profile}>{name}</a> : name;
  };
  const versions = new Map<number, Ball[]>();
  for (const c of changes) {
    if (c.index >= inn.start && c.index < end) {
      const list = versions.get(c.index) ?? [];
      list.push(c.ball);
      versions.set(c.index, list);
    }
  }
  const history = [...versions].filter(([, items]) => items.length > 1);
  return (
    <section className="qc-innings">
      <div className="qc-summary">
        <div>
          <span className="qc-meta">
            {idx >= 2
              ? "Super Over · innings " + (idx - 1)
              : "Innings " + (idx + 1)}
          </span>
          <h2>{team.name}</h2>
        </div>
        <div>
          <strong>
            {inn.runs}/{inn.wickets}
          </strong>
          <span className="qc-meta">
            {overs(inn.legal)} ov · {inn.extras} extras
          </span>
        </div>
      </div>
      <div className="qc-grid">
        <div>
          <DataTable
            caption={team.name + " batting"}
            columns={["Batting", "R", "B", "4s", "6s", "SR"]}
            rows={batted(inn).map((i) => {
              const bat = inn.batters[i];
              return [
                <span>
                  {person(inn.side, i)}
                  {team.captain === i ? " (c)" : ""}
                  <small>
                    {bat.retired
                      ? "Retired"
                      : bat.out !== "none"
                        ? dismissal(i, bat.out)
                        : i === inn.striker || i === inn.partner
                          ? "Not out"
                          : "Did not bat"}
                  </small>
                </span>,
                bat.runs,
                bat.balls,
                bat.fours,
                bat.sixes,
                rate(bat.runs, bat.balls, 100),
              ];
            })}
          />
          <DataTable
            caption={field.name + " bowling"}
            columns={["Bowling", "O", "R", "W", "Econ"]}
            rows={inn.bowlers.flatMap((bowler, i) =>
              groups.some((g) => g.bowler === i)
                ? [
                    [
                      person(1 - inn.side, i),
                      overs(bowler.balls),
                      bowler.runs,
                      bowler.wickets,
                      rate(bowler.runs, bowler.balls),
                    ],
                  ]
                : [],
            )}
          />
        </div>
        <section>
          <h3>Over by over</h3>
          <p className="qc-meta">
            {!groups.length
              ? "Waiting for the first delivery."
              : edit
                ? "Select a delivery to correct the score."
                : "Wd · Wide, Nb · No-ball, W · Wicket"}
          </p>
          {groups
            .map(({ indexes, runs, bowler }, over) => (
              <div key={over} className="qc-over">
                <div>
                  <span>
                    Over {over + 1} · {field.players[bowler]}
                    {idx < 2 &&
                    over + 1 >= (setup.powerplayStart ?? 1) &&
                    over < (setup.powerplay ?? 0)
                      ? " · Powerplay"
                      : ""}
                  </span>
                  <b>
                    {runs} {runs === 1 ? "run" : "runs"}
                  </b>
                </div>
                <div className="qc-balls">
                  {indexes.map((i) => {
                    const b = score.balls[i],
                      changed = versions.get(i)!.length > 1;
                    const face = (
                      <span
                        className="qc-token"
                        data-tone={
                          b.wicket !== "none"
                            ? "out"
                            : b.extra !== "none"
                              ? "extra"
                              : boundary(b)
                                ? "boundary"
                                : "normal"
                        }
                      >
                        {token(b)}
                        {changed && <Pencil aria-hidden size={10} />}
                      </span>
                    );
                    return edit ? (
                      <button
                        key={i}
                        type="button"
                        aria-label={"Edit delivery " + (i + 1)}
                        aria-description={describe(
                          b,
                          setup,
                          true,
                          field.players,
                        )}
                        title={describe(b, setup, true, field.players)}
                        onClick={() => edit(i)}
                      >
                        {face}
                      </button>
                    ) : (
                      <span
                        key={i}
                        title={describe(b, setup, true, field.players)}
                      >
                        <span className="sr">
                          {describe(b, setup, true, field.players)}
                        </span>
                        {face}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))
            .reverse()}
          {history.length > 0 && (
            <div className="qc-history">
              <h3>
                <History aria-hidden size={17} />
                Correction history
              </h3>
              {history.map(([i, balls]) => (
                <div key={i}>
                  <strong>Delivery {i + 1}</strong>
                  {balls.map((b, j) => (
                    <div className="qc-meta" key={j}>
                      {j === 0
                        ? "Original"
                        : j === balls.length - 1
                          ? "Corrected"
                          : "Edit " + j}{" "}
                      ·{" "}
                      {b.removed
                        ? "Removed"
                        : describe(
                            b,
                            setup,
                            false,
                            field.players,
                            balls.some(
                              (o) => o.batters?.join() !== b.batters?.join(),
                            )
                              ? team.players
                              : undefined,
                          )}
                    </div>
                  ))}
                  {edit && score.balls[i].removed && (
                    <Button tone="quiet" onClick={() => edit(i)}>
                      <Undo2 size={15} aria-hidden /> Put back delivery {i + 1}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
