import { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  History,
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
  score as replay,
  type Ball,
  type Match,
  type Setup,
  type Score,
  type Team,
} from "../../../packages/contracts/src/quick";
import "./quick.css";

const names = (s: string) =>
  s
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
function Roster({ side }: { side: string }) {
  const [list, setList] = useState("");
  return (
    <div className="qc-roster">
      <Field label={"Team " + side}>
        <input
          name={"team" + side}
          required
          pattern=".*\S.*"
          maxLength={50}
          placeholder={side === "A" ? "e.g. Harbor XI" : "e.g. Ridge CC"}
        />
      </Field>
      <Field label={"Players " + side}>
        <textarea
          name={"players" + side}
          required
          rows={4}
          placeholder={"One name per line"}
          value={list}
          onChange={(e) => setList(e.target.value)}
        />
      </Field>
      <span className="qc-meta">
        {names(list).length} / 15 players ·{" "}
        {side === "A" ? "Bats first" : "Bowls first"}
      </span>
    </div>
  );
}

export function SetupView({
  submit,
  busy,
  serverError,
}: {
  submit: (setup: Setup) => void;
  busy: boolean;
  serverError: string;
}) {
  const [error, fail] = useState("");
  return (
    <section className="qc qc-setup">
      <Title
        label="Quick cricket"
        title="Quick match"
        detail="Add 2–15 guest players per side in batting order. Separate names with commas or line breaks."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const data = new FormData(e.currentTarget);
          const field = (key: string) => String(data.get(key)).trim();
          const squad = (side: string): Team => ({
            name: field("team" + side),
            players: names(field("players" + side)),
          });
          const teams: [Team, Team] = [squad("A"), squad("B")];
          const setup: Setup = {
            teams,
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
          <Roster side="A" />
          <Roster side="B" />
        </div>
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
              <Switch name="lastMan">Last man standing</Switch>
            </div>
          </details>
        </div>
        <span className="qc-meta">
          Team and player names will appear on a public scorecard. Use display
          names only.
        </span>
        {(error || serverError) && (
          <Notice tone="error">{error || serverError}</Notice>
        )}
        <Button tone="primary" disabled={busy} aria-busy={busy}>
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
  [b.runs || "", short[b.extra], b.wicket === "none" ? "" : "W"].join("") ||
  "0";
const describe = (b: Ball, setup: Setup) =>
  [
    b.extra !== "none" && extras[b.extra],
    total(b, setup) + (total(b, setup) === 1 ? " run" : " runs"),
    b.wicket !== "none" && wickets[b.wicket],
  ]
    .filter(Boolean)
    .join(" · ");
type RecordBall = (index: number, ball: Ball) => void;
type Edit = { index: number; ball: Ball; revision: number; title: string };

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
  const [ball, set] = useState(edit.ball),
    [error, fail] = useState("");
  const { index } = edit;
  const correction = edit.title === "Edit delivery";
  const stale = edit.revision !== match.changes.length;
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
            Current · {describe(edit.ball, match.setup)}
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
        <Field label="Dismissal">
          <select
            value={ball.wicket}
            onChange={(e) =>
              set({ ...ball, wicket: e.target.value as Ball["wicket"] })
            }
          >
            {Object.entries(wickets).map(([key, v]) => (
              <option key={key} value={key}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <span className="qc-meta">
          Runs exclude automatic penalties. A dismissal applies to the striker.
        </span>
        <strong>{describe(ball, match.setup)}</strong>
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
                ball.extra === edit.ball.extra &&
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

type CardProps = { match: Match; score: Score; record?: RecordBall };
export function MatchView({ match, score, record }: CardProps) {
  const { setup } = match;
  const [edit, open] = useState<Edit>();
  const inn = score.innings.length - 1,
    current = score.innings[inn];
  const team = setup.teams[inn],
    field = setup.teams[1 - inn];
  const [choice, choose] = useState({ start: -1, index: 0 });
  const end = score.result !== "";
  const left = setup.overs * 6 - current.legal;
  const target = score.innings[0].runs + 1;
  const atStart =
    score.balls.length === current.start ||
    (current.legal % 6 === 0 && legal(score.balls[score.balls.length - 1]));
  const eligible = (i: number) =>
    !setup.maxOvers || current.bowlers[i].balls < setup.maxOvers * 6;
  const bowler = atStart
    ? choice.start === score.balls.length
      ? choice.index
      : field.players.findIndex((_, i) => eligible(i))
    : current.bowler;
  const change = (index: number, ball: Ball, title: string) =>
    open({
      index,
      ball:
        index === score.adjusted
          ? match.changes
              .slice()
              .reverse()
              .find((c) => c.index === index)!.ball
          : ball,
      title,
      revision: match.changes.length,
    });
  const submit = (runs: number, extra: Ball["extra"] = "none") =>
    record?.(score.balls.length, { runs, extra, bowler, wicket: "none" });
  const special = (title: string, wicket: Ball["wicket"] = "none") =>
    change(
      score.balls.length,
      { runs: 0, extra: "none", bowler, wicket },
      title,
    );
  const canWrite = !!record && !end;
  const last = score.balls.length - 1;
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
      <div className={canWrite ? "qc-grid qc-play" : "qc-play"}>
        <div>
          <div
            className={end ? "qc-board qc-final" : "qc-board"}
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="qc-kicker">
              {end ? "Final" : inn ? "Second innings" : "First innings"} ·{" "}
              {setup.overs} {setup.overs === 1 ? "over" : "overs"}
              {current.freeHit && !end && (
                <strong className="qc-free">Free hit</strong>
              )}
            </div>
            {end && (
              <div className="qc-opener">
                <strong>{setup.teams[0].name}</strong>
                <b>
                  {score.innings[0].runs}/{score.innings[0].wickets}
                </b>
                <span>{overs(score.innings[0].legal)} ov</span>
              </div>
            )}
            <div className="qc-score">
              <strong>{team.name}</strong>
              <b>
                {current.runs}/{current.wickets}
              </b>
              <span>{overs(current.legal)} ov</span>
            </div>
            <div>
              {score.result ||
                (inn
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
          {!end && (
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
        {canWrite && (
          <div
            className="qc-pad"
            onFocusCapture={(event) => {
              if (event.target.matches(":focus-visible"))
                event.target.scrollIntoView({ block: "nearest" });
            }}
          >
            <Field label="Bowler">
              <select
                value={bowler}
                disabled={!atStart}
                onChange={(e) =>
                  choose({ start: score.balls.length, index: +e.target.value })
                }
              >
                {field.players.map((name, i) => (
                  <option key={i} disabled={atStart && !eligible(i)} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="qc-keys">
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <Button
                  key={n}
                  className={n === 4 || n === 6 ? "qc-boundary" : ""}
                  onClick={() => submit(n)}
                >
                  {n}
                </Button>
              ))}
              <Button
                aria-label="More extras"
                onClick={() => special("More extras")}
              >
                Extras
              </Button>
              <Button onClick={() => submit(0, "wide")}>Wide</Button>
              <Button onClick={() => submit(0, "noBall")}>No-ball</Button>
              <Button
                tone="danger"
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
            </div>
          </div>
        )}
      </div>
      {score.innings
        .map((_, idx) => (
          <InningsCard
            key={idx}
            match={match}
            score={score}
            idx={idx}
            edit={
              record
                ? (index) => change(index, score.balls[index], "Edit delivery")
                : undefined
            }
          />
        ))
        .reverse()}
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
}: {
  match: Match;
  score: Score;
  idx: number;
  edit?: (i: number) => void;
}) {
  const { setup, changes } = match;
  const inn = score.innings[idx],
    team = setup.teams[idx],
    field = setup.teams[1 - idx];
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
          <span className="qc-meta">Innings {idx + 1}</span>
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
                {team.players[i]}
                <small>
                  {bat.out !== "none"
                    ? wickets[bat.out]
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
                      field.players[i],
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
                              : b.runs === 6 || b.runs === 4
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
                        aria-description={describe(b, setup)}
                        title={describe(b, setup)}
                        onClick={() => edit(i)}
                      >
                        {face}
                      </button>
                    ) : (
                      <span key={i} title={describe(b, setup)}>
                        <span className="sr">{describe(b, setup)}</span>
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
                      · {describe(b, setup)}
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
