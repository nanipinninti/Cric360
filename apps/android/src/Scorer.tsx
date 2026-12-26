import { useEffect, useState } from "react";
import { View } from "react-native";
import { Compass, Pencil } from "./icons";
import { Choice, Sheet } from "./forms";
import { message } from "./api";
import {
  battingFirst,
  canField,
  canShoot,
  describe,
  dial,
  extras,
  legal,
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
};
export const correction = "Edit delivery";
export function editOf(
  match: Match,
  score: Score,
  index: number,
  title: string,
  ball?: Ball,
): Edit {
  const inn =
    score.innings.filter((i) => i.start <= index).at(-1) ??
    score.innings[score.innings.length - 1];
  return {
    index,
    title,
    // As it was entered, not as it counted.
    ball: ball ?? match.changes.filter((c) => c.index === index).at(-1)!.ball,
    revision: match.changes.length,
    setup: match.setup,
    fielders: match.setup.teams[1 - inn.side].players,
  };
}
const entries = <T extends string>(names: { [key in T]: string }) =>
  Object.entries(names) as [T, string][];

export function Editor({
  edit,
  match,
  close,
  record,
}: {
  edit: Edit;
  match: Match;
  close: () => void;
  record: Record;
}) {
  const [ball, change] = useState(tidy(edit.ball));
  const [error, fail] = useState("");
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
    (["runs", "kind", "extra", "shot", "fielder", "wicket"] as const).every(
      (k) => ball[k] === edit.ball[k],
    );
  return (
    <Sheet
      title={edit.title}
      detail={"Delivery " + (index + 1)}
      close={close}
      foot={
        <>
          <Txt weight="bold" accessibilityLiveRegion="polite">
            {describe(ball, match.setup, false, edit.fielders)}
          </Txt>
          {(stale || !!error) && (
            <Notice>
              {stale ? "Score changed. Close and reopen the delivery." : error}
            </Notice>
          )}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button style={{ flex: 1 }} onPress={close}>
              Cancel
            </Button>
            <Button
              tone="primary"
              style={{ flex: 2 }}
              busy={stale || same}
              onPress={() => {
                try {
                  replay(match.setup, [
                    ...match.changes,
                    { ball, index, id: uuid() },
                  ]);
                } catch (e) {
                  return fail((e as Error).message);
                }
                const refused = record(index, ball, edit.revision);
                if (refused) fail(refused);
                else close();
              }}
            >
              {correcting ? "Save correction" : "Record ball"}
            </Button>
          </View>
        </>
      }
    >
      {correcting && (
        <Txt kind="helper" tone="dim">
          Current · {describe(edit.ball, match.setup, false, edit.fielders)}
        </Txt>
      )}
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
          : "Exclude automatic penalties. Wickets apply to the striker."}
      </Txt>
    </Sheet>
  );
}

// The buttons a scorer uses for every ball.
export function Pad({
  match,
  score,
  record,
  open,
}: {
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
  const atStart =
    count === current.start ||
    (current.legal % 6 === 0 && legal(score.balls[count - 1]));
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
  const unnamed = bowler < 0;
  const submit = (runs: number, extra: Ball["extra"] = "none") =>
    fail(
      record(
        count,
        tidy({ runs, extra, bowler, wicket: "none", shot }),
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
      busy={unnamed}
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
  if (unnamed)
    return (
      <View style={{ gap: 14, marginTop: 18 }}>
        <Choice
          label="Bowler"
          value={undefined as number | undefined}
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
        <Txt kind="note" tone="accent" accessibilityLiveRegion="polite">
          Choose who bowls over {Math.floor(current.legal / 6) + 1} to start
          scoring.
        </Txt>
        {count > 0 && last()}
      </View>
    );
  function last() {
    return (
      <TextLink
        icon={Pencil}
        onPress={() => open(editOf(match, score, count - 1, correction))}
      >
        {"Edit last · " + token(score.balls[count - 1])}
      </TextLink>
    );
  }
  return (
    <View style={{ gap: 10, marginTop: 10 }}>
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
        {count > 0 && last()}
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
