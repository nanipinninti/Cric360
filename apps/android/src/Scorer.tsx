import { useEffect, useState } from "react";
import { View } from "react-native";
import { Compass, Pencil, Trash2 } from "./icons";
import { Choice, Sheet } from "./forms";
import { message } from "./api";
import {
  arrival,
  arrivals,
  assumed,
  nobody,
  onStrike,
  preview,
  untouched,
  entered,
  restored,
  battingFirst,
  canField,
  canShoot,
  describe,
  dial,
  extras,
  missing,
  nextBatters,
  nextBowlers,
  samePlaces,
  score as replay,
  shotNames,
  tidy,
  token,
  wickets,
  type Ball,
  type Match,
  type Score,
  type Setup,
  type Shot,
  type Toss,
} from "./shared";
import { uuid } from "./submit";
import { useTheme } from "./theme";
import { Button, Notice, TextLink, Txt } from "./ui";

// Returns what the rules do not allow, or an empty text.
export type Record = (index: number, ball: Ball, revision: number) => string;

// Scoring opens after the toss, because it decides whose innings comes first.
export function TossForm({
  setup,
  offline,
  save,
  skip,
}: {
  setup: Setup;
  offline: boolean;
  save: (toss: Toss) => Promise<void>;
  skip: () => void;
}) {
  const [winner, win] = useState(setup.toss?.winner);
  const [chose, choose] = useState(setup.toss?.chose);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const { teams } = setup;
  const toss =
    winner === undefined || chose === undefined ? undefined : { winner, chose };
  return (
    <View style={{ gap: 18, marginTop: 18 }}>
      <Txt kind="section">Toss</Txt>
      <Choice
        label="Who won the toss?"
        value={winner}
        change={win}
        options={[
          [0, teams[0].name],
          [1, teams[1].name],
        ]}
      />
      <Choice
        label="What did they choose?"
        value={chose}
        change={choose}
        options={[
          ["bat", "Bat first"],
          ["bowl", "Bowl first"],
        ]}
      />
      {!!error && <Notice>{error}</Notice>}
      {offline && <Notice>Connect to the internet to save the toss.</Notice>}
      <Button
        tone="primary"
        busy={busy || offline || !toss}
        onPress={() => {
          if (!toss) return;
          wait(true);
          fail("");
          save(toss).catch((e) => {
            fail(message(e));
            wait(false);
          });
        }}
      >
        {busy
          ? "Saving…"
          : toss
            ? "Save · " + teams[battingFirst({ toss })].name + " bat first"
            : "Save toss"}
      </Button>
      <Button busy={busy} onPress={skip}>
        {setup.toss
          ? "Keep the saved toss"
          : "Skip toss · " + teams[0].name + " bat first"}
      </Button>
    </View>
  );
}

export type Edit = {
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
export const correction = "Edit delivery";
export const returning = "Put back delivery";
export function editOf(
  match: Match,
  score: Score,
  index: number,
  title: string,
  ball?: Ball,
  ask = false,
): Edit {
  const inn =
    score.innings.filter((i) => i.start <= index).at(-1) ??
    score.innings[score.innings.length - 1];
  const back = !ball && !!score.balls[index].removed;
  if (back) {
    title = returning;
    ball = restored(match.setup, match.changes, index);
  }
  const recorded = ball
    ? undefined
    : entered(match.setup, match.changes)[index];
  const came = ball ? undefined : arrival(match.setup, match.changes, index);
  return {
    index,
    title,
    ask,
    // As it was entered, not as it counted.
    ball: {
      ...(ball ?? recorded!),
      ...(came ? { batters: came.joined } : {}),
    },
    batters: match.setup.teams[inn.side].players,
    free: came?.free,
    recorded,
    revision: match.changes.length,
    setup: match.setup,
    fielders: match.setup.teams[1 - inn.side].players,
  };
}
const entries = <T extends string>(names: { [key in T]: string }) =>
  Object.entries(names) as [T, string][];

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
      <Choice
        label="Who was out"
        value={out ?? ""}
        change={(who) =>
          set({
            ...other,
            ...(crossed ? { crossed } : {}),
            ...(who ? { out: who } : {}),
          })
        }
        options={[
          ["", edit.batters[now.striker] + " (striker)"] as const,
          ["partner", edit.batters[now.partner] + " (non-striker)"] as const,
        ]}
      />
      <Choice
        label="Did they cross on the unfinished run?"
        value={crossed ? "yes" : ""}
        change={(yes) =>
          set({
            ...other,
            ...(out ? { out } : {}),
            ...(yes ? { crossed: true as const } : {}),
          })
        }
        options={[
          ["", "No"] as const,
          ["yes", "Yes, before the wicket fell"] as const,
        ]}
      />
      {now.next && (
        <Txt kind="helper" weight="bold" accessibilityLiveRegion="polite">
          {onStrike(now.next, edit.batters)}
        </Txt>
      )}
    </>
  );
}

export function Editor({
  edit,
  match,
  close,
  record,
}: {
  edit: Edit;
  match: Match;
  // With the delivery that now needs a batter, if there is one.
  close: (next?: number) => void;
  record: Record;
}) {
  const [ball, change] = useState(tidy(edit.ball));
  const [error, fail] = useState("");
  const [removing, remove] = useState(false);
  const set = (next: Ball) => {
    fail("");
    change(tidy(next));
  };
  const { index } = edit;
  const correcting = edit.title === correction;
  const stale =
    edit.revision !== match.changes.length ||
    !samePlaces(edit.setup, match.setup);
  const same =
    correcting &&
    !removing &&
    !edit.ask &&
    ball.batters?.join() === edit.ball.batters?.join() &&
    (
      [
        "runs",
        "kind",
        "extra",
        "shot",
        "fielder",
        "wicket",
        "out",
        "crossed",
        "bowler",
      ] as const
    ).every((k) => ball[k] === edit.ball[k]);
  return (
    <Sheet
      title={removing ? "Remove delivery?" : edit.title}
      detail={"Delivery " + (index + 1)}
      close={() => close()}
      foot={
        <>
          {!removing && (
            <Txt weight="bold" accessibilityLiveRegion="polite">
              {describe(ball, match.setup, false, edit.fielders)}
            </Txt>
          )}
          {(stale || !!error) && (
            <Notice>
              {stale ? "Score changed. Close and reopen the delivery." : error}
            </Notice>
          )}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button
              style={{ flex: 1 }}
              onPress={() => {
                fail("");
                if (removing) remove(false);
                else close();
              }}
            >
              {removing ? "Keep it" : "Cancel"}
            </Button>
            <Button
              tone={removing ? "danger" : "primary"}
              style={{ flex: 2 }}
              busy={stale || same}
              onPress={() => {
                const kept =
                  edit.recorded && !edit.ask
                    ? untouched(ball, edit.ball, edit.recorded)
                    : ball;
                const sent: Ball = removing
                  ? { ...edit.recorded!, removed: true }
                  : correcting && ball.bowler !== edit.ball.bowler
                    ? { ...kept, whole: true }
                    : kept;
                const next = { ball: sent, index, id: uuid() };
                let ask: number | undefined;
                try {
                  replay(match.setup, [...match.changes, next]);
                  ask = assumed(match.setup, match.changes, next);
                } catch (e) {
                  return fail((e as Error).message);
                }
                const refused = record(index, sent, edit.revision);
                if (refused) fail(refused);
                else close(ask);
              }}
            >
              {removing
                ? "Remove delivery"
                : edit.title === returning
                  ? "Put back"
                  : correcting
                    ? "Save correction"
                    : "Record ball"}
            </Button>
          </View>
        </>
      }
    >
      {correcting && (
        <Txt kind="helper" tone="dim">
          Current ·{" "}
          {describe(edit.ball, match.setup, false, edit.fielders, edit.batters)}
        </Txt>
      )}
      {removing ? (
        <Txt>
          The score is worked out again without this delivery. It stays in the
          correction history, where you can put it back.
        </Txt>
      ) : (
        <>
          {edit.title === returning && (
            <Txt kind="helper" tone="dim">
              The score is worked out again with this delivery in its old place.
            </Txt>
          )}
          {edit.ask && (
            <Notice>
              {edit.ball.wicket === "runOut"
                ? "Your correction changed who was at which end. Check who was out."
                : "Your correction changed who came in. Check the new batter."}
            </Notice>
          )}
          {edit.free &&
            ball.batters?.map((slot, n, both) => (
              <Choice
                key={n}
                label={arrivals(both.length)[n]}
                value={slot}
                change={(i) =>
                  set({
                    ...ball,
                    batters: both.map((b, k) => (k === n ? i : b)),
                  })
                }
                options={edit.batters.flatMap((name, i) =>
                  edit.free![i] && (i === slot || !both.includes(i))
                    ? [[i, name] as const]
                    : [],
                )}
              />
            ))}
          {!ball.kind && (
            <Choice
              label="Dismissal"
              value={ball.wicket}
              change={(wicket) => set({ ...ball, wicket })}
              options={entries<Ball["wicket"]>(wickets).filter(
                ([key]) => key !== "oneTip" || match.setup.oneTip,
              )}
            />
          )}
          <Choice
            label="Extra"
            value={ball.extra}
            change={(extra) => set({ ...ball, extra })}
            options={entries<Ball["extra"]>(extras)}
          />
          <Choice
            label="Runs"
            value={ball.runs}
            change={(runs) => set({ ...ball, runs })}
            options={[0, 1, 2, 3, 4, 5, 6].map((n) => [n, String(n)] as const)}
          />
          {ball.wicket === "none" && (
            <Choice
              label="Run type"
              value={ball.kind ?? ""}
              change={(next) => {
                const { kind: _, ...other } = ball;
                set(next ? { ...other, kind: next } : other);
              }}
              options={[
                ["", "4 & 6 as boundaries"],
                ["completed", "Completed runs only"],
                ["overthrow", "Overthrow boundary (+4)"],
              ]}
            />
          )}
          {ball.wicket === "runOut" && (
            <RunOut {...{ ball, set, edit, match }} />
          )}
          {canField(ball) && (
            <Choice
              label="Fielder (optional)"
              value={ball.fielder}
              change={(fielder) => set({ ...ball, fielder })}
              clear={() => {
                const { fielder: _, ...other } = ball;
                set(other);
              }}
              options={edit.fielders.map(
                (name, i) =>
                  [
                    i,
                    name,
                    ball.wicket === "stumped" && i === ball.bowler
                      ? "bowling"
                      : undefined,
                  ] as const,
              )}
            />
          )}
          {canShoot(ball) && (
            <Choice
              label="Shot direction (optional)"
              value={ball.shot}
              change={(shot) => set({ ...ball, shot })}
              clear={() => {
                const { shot: _, ...other } = ball;
                set(other);
              }}
              options={dial.map((s) => [s, shotNames[s]] as const)}
            />
          )}
          <Txt kind="helper" tone="dim">
            {ball.kind === "overthrow"
              ? "Enter runs completed at the throw. The boundary adds four only if play is still live."
              : ball.wicket === "runOut"
                ? "Runs are those completed before the run-out. Exclude automatic penalties."
                : "Exclude automatic penalties. Except for a run-out, the striker is out."}
          </Txt>
          {correcting && !edit.ask && (
            <>
              <Choice
                label="Bowler of the whole over"
                value={ball.bowler}
                change={(bowler) => set({ ...ball, bowler })}
                options={edit.fielders.map((name, i) => [i, name] as const)}
              />
              <TextLink
                icon={Trash2}
                onPress={() => {
                  fail("");
                  remove(true);
                }}
              >
                Remove this delivery
              </TextLink>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

// Who comes in for the next ball. Nobody is sent in without the scorer.
export type Entering = {
  start: number;
  setup: Setup;
  picks: (number | undefined)[];
};
export function entrants(match: Match, score: Score, entering?: Entering) {
  const { setup } = match;
  const current = score.innings[score.innings.length - 1];
  const free = nextBatters(current);
  const picks = Array.from({ length: missing(current) }, (_, n) => {
    const slot =
      entering?.start === score.balls.length &&
      samePlaces(entering.setup, setup)
        ? entering.picks[n]
        : undefined;
    return slot !== undefined && free[slot] ? slot : undefined;
  });
  return { free, picks };
}

// The buttons a scorer uses for every ball.
export function Pad({
  match,
  score,
  record,
  open,
  entering,
  enter,
}: {
  entering?: Entering;
  enter: (next?: Entering) => void;
  match: Match;
  score: Score;
  record: Record;
  open: (edit: Edit) => void;
}) {
  const { colors } = useTheme();
  const { setup } = match;
  const inn = score.innings.length - 1,
    current = score.innings[inn];
  const field = setup.teams[1 - current.side];
  const count = score.balls.length;
  const [choice, choose] = useState({ start: -1, setup, index: 0 });
  const [aiming, aim] = useState(false);
  const [shot, direct] = useState<Shot>();
  const [error, fail] = useState("");
  // A direction belongs to the next ball only.
  useEffect(() => direct(undefined), [count, current.side]);
  const atStart = score.opening;
  const limit = inn >= 2 ? 0 : setup.maxOvers;
  const allowed = nextBowlers(limit, current);
  // The scorer names every bowler. A guess would count for the wrong player.
  const bowler = !atStart
    ? current.bowler
    : choice.start === count &&
        samePlaces(choice.setup, setup) &&
        allowed[choice.index]
      ? choice.index
      : -1;
  const team = setup.teams[current.side];
  const { free, picks } = entrants(match, score, entering);
  const batters = picks.filter((slot) => slot !== undefined);
  const arriving = picks.length ? { batters } : {};
  const absent = batters.length < picks.length;
  const unnamed = bowler < 0;
  const submit = (runs: number, extra: Ball["extra"] = "none") =>
    fail(
      record(
        count,
        tidy({ runs, extra, bowler, wicket: "none", shot, ...arriving }),
        match.changes.length,
      ),
    );
  const special = (title: string, wicket: Ball["wicket"] = "none") =>
    open(
      editOf(match, score, count, title, {
        runs: 0,
        extra: "none",
        bowler,
        wicket,
        ...arriving,
        ...(shot ? { shot } : {}),
      }),
    );
  const key = (
    text: string,
    press: () => void,
    width: "23%" | "31%",
    look: object = {},
    label?: string,
  ) => (
    <Button
      key={text}
      label={label}
      onPress={press}
      style={{
        flexGrow: 1,
        flexBasis: width,
        minHeight: 54,
        paddingHorizontal: 3,
        ...look,
      }}
    >
      {text}
    </Button>
  );
  if (unnamed || absent)
    return (
      <View style={{ gap: 14, marginTop: 18 }}>
        {picks.map((slot, n) => (
          <Choice
            key={picks.length + ":" + n}
            label={arrivals(picks.length)[n]}
            value={slot}
            change={(i) =>
              enter({
                start: count,
                setup,
                picks: picks.map((p, k) => (k === n ? i : p)),
              })
            }
            options={team.players.flatMap((name, i) =>
              free[i] && (i === slot || !picks.includes(i))
                ? [[i, name] as const]
                : [],
            )}
          />
        ))}
        {atStart && (
          <Choice
            label="Bowler"
            value={unnamed ? undefined : bowler}
            change={(index) => choose({ start: count, setup, index })}
            options={field.players.map(
              (name, i) =>
                [
                  i,
                  name,
                  allowed[i]
                    ? undefined
                    : i === current.bowler
                      ? "bowled the last over"
                      : "no overs left",
                ] as const,
            )}
          />
        )}
        <Txt kind="note" tone="accent" accessibilityLiveRegion="polite">
          {absent
            ? picks.length === 2
              ? "Choose the two batters who start."
              : "Choose who comes in to bat."
            : `Choose who bowls over ${Math.floor(current.legal / 6) + 1} to start scoring.`}
        </Txt>
        {score.last >= 0 && last()}
      </View>
    );
  function last() {
    return (
      <TextLink
        icon={Pencil}
        onPress={() => open(editOf(match, score, score.last, correction))}
      >
        {"Edit last · " + token(score.balls[score.last])}
      </TextLink>
    );
  }
  return (
    <View style={{ gap: 10, marginTop: 10 }}>
      {picks.length > 0 && (
        <View
          style={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}
        >
          <Txt kind="nav" tone="dim" style={{ flex: 1 }}>
            {picks.length === 2 ? "Opening" : "New batter"}{" "}
            <Txt kind="nav">
              {batters.map((i) => team.players[i]).join(" and ")}
            </Txt>
          </Txt>
          <TextLink label="Change batters" onPress={() => enter()}>
            Change
          </TextLink>
        </View>
      )}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 48,
        }}
      >
        <Txt kind="nav" tone="dim" style={{ flex: 1 }}>
          Bowler <Txt kind="nav">{field.players[bowler]}</Txt>
        </Txt>
        {atStart && (
          <TextLink
            label="Change bowler"
            onPress={() => choose({ start: -1, setup, index: 0 })}
          >
            Change
          </TextLink>
        )}
      </View>
      {aiming && (
        <Choice
          label="Optional. Choose a direction, then record the ball."
          value={shot}
          change={direct}
          clear={() => direct(undefined)}
          options={dial.map((s) => [s, shotNames[s]] as const)}
        />
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {[0, 1, 2, 3, 4, 5, 6].map((n) =>
          key(
            String(n),
            () => submit(n),
            "23%",
            n === 4 || n === 6
              ? {
                  backgroundColor: colors.accent + "1f",
                  borderColor: colors.accent,
                }
              : {},
          ),
        )}
        {key("Extras", () => special("More extras"), "23%", {}, "More extras")}
        {key("Wide", () => submit(0, "wide"), "31%")}
        {key("No-ball", () => submit(0, "noBall"), "31%")}
        <Button
          tone="danger"
          style={{ flexGrow: 1, flexBasis: "31%", minHeight: 54 }}
          onPress={() =>
            special("Wicket", current.freeHit ? "runOut" : "bowled")
          }
        >
          Wicket
        </Button>
      </View>
      {!!error && <Notice>{error}</Notice>}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          columnGap: 16,
        }}
      >
        {score.last >= 0 && last()}
        <TextLink
          icon={Compass}
          onPress={() => {
            aim(!aiming);
            direct(undefined);
          }}
        >
          {aiming ? "Hide directions" : "Shot direction"}
        </TextLink>
      </View>
    </View>
  );
}
