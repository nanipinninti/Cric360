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
  nextBowlers,
  samePlaces,
  canField,
  canShoot,
  score as replay,
  shots,
  tossText,
  trace,
  type Ball,
  type Match,
  type Setup,
  type Score,
  type Shot,
  type Team,
  type Toss,
} from "../../../packages/contracts/src/quick";
import { Analysis, shotNames } from "./Analysis";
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
        detail="Set the batting order for both sides. The toss comes next."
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

const extras = {
  none: "None",
  wide: "Wide",
  noBall: "No-ball",
  bye: "Bye",
  legBye: "Leg bye",
};
const wickets = {
  none: "None",
  bowled: "Bowled",
  caught: "Caught",
  oneTip: "One-tip-one-hand",
  runOut: "Run out",
  stumped: "Stumped",
  lbw: "LBW",
};
const short = { none: "", wide: "Wd", noBall: "Nb", bye: "B", legBye: "Lb" };
const legal = (ball: Ball) => ball.extra !== "noBall" && ball.extra !== "wide";
const total = (b: Ball, s: Setup) =>
  b.runs + (b.extra === "wide" ? s.wide : b.extra === "noBall" ? s.noBall : 0);
const overs = (n: number) => Math.floor(n / 6) + "." + (n % 6);
const rate = (runs: number, balls: number, factor = 6) =>
  balls ? ((runs * factor) / balls).toFixed(2) : "–";
const token = (b: Ball) =>
  [
    b.runs || "",
    b.kind === "overthrow" ? "OT" : "",
    short[b.extra],
    b.wicket === "none" ? "" : "W",
  ].join("") || "0";
const describe = (
  b: Ball,
  setup: Setup,
  effective = false,
  fielders?: string[],
) =>
  [
    b.kind === "completed"
      ? "Completed"
      : b.kind === "overthrow"
        ? "Overthrow + 4"
        : "",
    b.extra !== "none" && extras[b.extra],
    total(b, setup) +
      (!effective && b.kind === "overthrow" ? 4 : 0) +
      (b.kind !== "overthrow" && total(b, setup) === 1 ? " run" : " runs"),
    b.wicket !== "none" && wickets[b.wicket],
    b.shot && shotNames[b.shot],
    b.fielder !== undefined && fielders?.[b.fielder],
  ]
    .filter(Boolean)
    .join(" · ");
type RecordBall = (index: number, ball: Ball) => void;
type Edit = {
  index: number;
  ball: Ball;
  revision: number;
  // The match when this opened. Players here are positions in its lineups.
  setup: Setup;
  title: string;
  fielders: string[];
};
// Drop optional details that no longer fit after another field changes.
function tidy({ shot, fielder, ...ball }: Ball): Ball {
  return {
    ...ball,
    ...(shot && canShoot(ball) ? { shot } : {}),
    ...(fielder !== undefined && canField(ball) ? { fielder } : {}),
  };
}
// Two rows of the field, off side to leg side. Behind the batter comes first.
const dial: Shot[] = [
  "third",
  "point",
  "squareLeg",
  "fineLeg",
  "longOff",
  "cover",
  "midwicket",
  "longOn",
];

function Editor({
  edit,
  match,
  close,
  record,
}: {
  edit: Edit;
  match: Match;
  close: () => void;
  record: RecordBall;
}) {
  const [ball, change] = useState(tidy(edit.ball)),
    [error, fail] = useState("");
  const set = (next: Ball) => change(tidy(next));
  const { index } = edit;
  const correction = edit.title === "Edit delivery";
  const stale =
    edit.revision !== match.changes.length ||
    !samePlaces(edit.setup, match.setup);
  return (
    <Dialog
      title={edit.title}
      eyebrow={"Delivery " + (index + 1)}
      onClose={close}
    >
      <form
        className="qc-edit"
        onChange={() => fail("")}
        onSubmit={(e) => {
          e.preventDefault();
          if (stale) return;
          try {
            replay(match.setup, [
              ...match.changes,
              { ball, index, id: crypto.randomUUID() },
            ]);
          } catch (err) {
            fail((err as Error).message);
            return;
          }
          record(index, ball);
          close();
        }}
      >
        {correction && (
          <span className="qc-meta">
            Current · {describe(edit.ball, match.setup, false, edit.fielders)}
          </span>
        )}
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
            Exclude automatic penalties. Wickets apply to the striker.
          </span>
        )}
        <strong>{describe(ball, match.setup, false, edit.fielders)}</strong>
        {(stale || error) && (
          <Notice tone="error">
            {stale ? "Score changed. Close and reopen the delivery." : error}
          </Notice>
        )}
        <Actions>
          <Button type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={
              stale ||
              (correction &&
                ball.runs === edit.ball.runs &&
                ball.kind === edit.ball.kind &&
                ball.extra === edit.ball.extra &&
                ball.shot === edit.ball.shot &&
                ball.fielder === edit.ball.fielder &&
                ball.wicket === edit.ball.wicket)
            }
            tone="primary"
          >
            {correction ? "Save correction" : "Record ball"}
          </Button>
        </Actions>
      </form>
    </Dialog>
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
  const tieBreak = inn >= 2,
    chasing = inn % 2 === 1;
  const length = tieBreak ? 1 : setup.overs;
  const first = score.innings[tieBreak ? 2 : 0];
  const powerplay =
    !tieBreak &&
    !score.result &&
    current.legal >= ((setup.powerplayStart ?? 1) - 1) * 6 &&
    current.legal < (setup.powerplay ?? 0) * 6;

  const [choice, choose] = useState({ start: -1, setup, index: 0 });
  const end = score.result !== "";
  const left = length * 6 - current.legal;
  const target = first.runs + 1;
  const atStart =
    score.balls.length === current.start ||
    (current.legal % 6 === 0 && legal(score.balls[score.balls.length - 1]));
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
  const refusal = (i: number) =>
    !atStart || allowed[i]
      ? ""
      : i === current.bowler
        ? " · bowled the last over"
        : " · no overs left";
  const change = (index: number, ball: Ball, title: string) =>
    open({
      index,
      ball:
        index < score.balls.length
          ? match.changes
              .slice()
              .reverse()
              .find((c) => c.index === index)!.ball
          : ball,
      title,
      revision: match.changes.length,
      setup,
      fielders:
        setup.teams[
          1 -
            (score.innings.filter((i) => i.start <= index).at(-1) ?? current)
              .side
        ].players,
    });
  const submit = (runs: number, extra: Ball["extra"] = "none") => {
    record?.(
      score.balls.length,
      tidy({ runs, extra, bowler, wicket: "none", shot }),
    );
    direct(undefined);
  };
  const special = (title: string, wicket: Ball["wicket"] = "none") => {
    change(
      score.balls.length,
      { runs: 0, extra: "none", bowler, wicket, ...(shot ? { shot } : {}) },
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
        tossing ? ".qc-tossing h2" : ".qc-pad select",
      )
      ?.focus();
  }, [tossing]);
  const last = score.balls.length - 1;
  // The button of the over's last ball is disabled now, so a keyboard moves on
  // to the next bowler.
  const counted = useRef(score.balls.length);
  useEffect(() => {
    if (counted.current === score.balls.length) return;
    counted.current = score.balls.length;
    const at = document.activeElement;
    if (
      unnamed &&
      (at === document.body || at?.matches(".qc-keys button, .qc-shot button"))
    )
      play.current?.querySelector<HTMLElement>(".qc-pad select")?.focus();
  }, [score.balls.length, unnamed]);
  return (
    <section className="qc">
      <Title
        label={end ? "Result" : canWrite ? "Live scoring" : "Quick cricket"}
        title={
          canWrite
            ? setup.teams[0].name + " v " + setup.teams[1].name
            : "Scorecard"
        }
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
              {tieBreak
                ? "Super Over"
                : powerplay && current.freeHit
                  ? chasing
                    ? "2nd"
                    : "1st"
                  : end
                    ? "Final"
                    : chasing
                      ? "Second innings"
                      : "First innings"}{" "}
              ·{" "}
              {powerplay
                ? "Powerplay"
                : length + (length === 1 ? " over" : " overs")}
              {current.freeHit && !end && (
                <strong className="qc-free">Free hit</strong>
              )}
            </div>
            {end && (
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
            <div>
              {score.result ||
                (waiting
                  ? "Waiting for the toss"
                  : chasing
                    ? "Need " +
                      (target - current.runs) +
                      " from " +
                      left +
                      " · Target " +
                      target
                    : "Run rate " +
                      rate(current.runs, current.legal) +
                      " · " +
                      left +
                      (left === 1 ? " ball left" : " balls left"))}
            </div>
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
              {[current.striker, current.partner]
                .filter((i) => i >= 0)
                .map((i) => (
                  <div key={i}>
                    <span>
                      {team.players[i]}
                      {i === current.striker ? " *" : ""}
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
                  disabled={unnamed}
                  className={n === 4 || n === 6 ? "qc-boundary" : ""}
                  onClick={() => submit(n)}
                >
                  {n}
                </Button>
              ))}
              <Button
                aria-label="More extras"
                disabled={unnamed}
                onClick={() => special("More extras")}
              >
                Extras
              </Button>
              <Button disabled={unnamed} onClick={() => submit(0, "wide")}>
                Wide
              </Button>
              <Button disabled={unnamed} onClick={() => submit(0, "noBall")}>
                No-ball
              </Button>
              <Button
                tone="danger"
                disabled={unnamed}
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
                onClick={() => change(last, score.balls[last], "Edit delivery")}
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
      {score.balls.length > 0 && (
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
      {view === "analysis" && score.balls.length > 0 ? (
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
                      change(index, score.balls[index], "Edit delivery")
                  : undefined
              }
            />
          ))
          .reverse()
      )}
      {edit && record && (
        <Editor
          edit={edit}
          record={record}
          match={match}
          close={() => open(undefined)}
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
  const end = score.innings[idx + 1]?.start ?? score.balls.length;
  const groups: { indexes: number[]; runs: number; bowler: number }[] = [];
  let counted = 0;
  for (let n = inn.start; n < end; n++) {
    const b = score.balls[n],
      over = Math.floor(counted / 6);
    const group = (groups[over] ??= { indexes: [], runs: 0, bowler: b.bowler });
    group.indexes.push(n);
    group.runs += total(b, setup);
    if (legal(b)) counted++;
  }
  // Name the fielder and bowler beside a dismissal when they are known.
  const fallen = new Map<number, Ball>();
  for (const f of trace(setup, changes).facings)
    if (f.innings === idx && f.ball.wicket !== "none")
      fallen.set(f.striker, f.ball);
  const dismissal = (slot: number, wicket: Ball["wicket"]) => {
    const b = fallen.get(slot);
    const by =
      b?.fielder === undefined ? "" : " by " + field.players[b.fielder];
    const bowled =
      b && wicket !== "runOut" ? field.players[b.bowler] : undefined;
    return (
      wickets[wicket] +
      by +
      (bowled
        ? wicket === "bowled"
          ? " by " + bowled
          : ", bowled by " + bowled
        : "")
    );
  };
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
            rows={inn.batters.map((bat, i) => [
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
            ])}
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
                              : !b.kind && (b.runs === 6 || b.runs === 4)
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
                      · {describe(b, setup, false, field.players)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
