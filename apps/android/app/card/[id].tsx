import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Balls, ScoreBoard } from "../../src/Board";
import { useRemote } from "../../src/remote";
import { scoreline } from "../../src/scoreline";
import {
  describe,
  inningsDetail,
  overs,
  rate,
  readScore,
  tossText,
  type Match,
  type Score,
} from "../../src/shared";
import { board } from "../../src/theme";
import {
  Card,
  Empty,
  Loaded,
  Screen,
  Segments,
  Table,
  Txt,
} from "../../src/ui";
import { plural } from "../../src/words";

export default function Scorecard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const match = useRemote<Match>("/quick/" + encodeURIComponent(id), 5000);
  return (
    <Screen title="Scorecard" back remote={match}>
      <Loaded remote={match} what="scorecard">
        {(data) => <Sheet match={data} stale={match.stale} />}
      </Loaded>
    </Screen>
  );
}

function Sheet({ match, stale }: { match: Match; stale: boolean }) {
  const { setup } = match;
  const score = readScore(setup, match.changes);
  const line = scoreline(match, score);
  const [picked, pick] = useState<string>();
  const shown = picked ?? String(line.idx);
  const toss = tossText(setup);
  return (
    <>
      <ScoreBoard
        line={line}
        logos={match.logos}
        heading={plural(setup.overs, "over") + " a side"}
        live={line.started && !line.ended && !stale}
      >
        {line.started && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 20 }}>
            {line.rates.map(([name, value]) => (
              <Txt key={name} kind="small" color={board.dim}>
                {name}{" "}
                <Txt kind="small" weight="bold" color={board.ink}>
                  {value}
                </Txt>
              </Txt>
            ))}
          </View>
        )}
      </ScoreBoard>
      {!!toss && line.started && (
        <Txt kind="small" tone="dim">
          {toss}.
        </Txt>
      )}
      {line.started ? (
        <>
          {score.innings.length > 1 && (
            <Segments
              label="Choose an innings"
              value={shown}
              change={pick}
              options={score.innings.map(
                (inn, i) =>
                  [
                    String(i),
                    setup.teams[inn.side].name + (i > 1 ? ", Super Over" : ""),
                  ] as const,
              )}
            />
          )}
          <Innings
            match={match}
            score={score}
            idx={Math.min(+shown, line.idx)}
          />
        </>
      ) : (
        setup.teams.map((team) => (
          <View key={team.name} style={{ gap: 8 }}>
            <Txt kind="heading">{team.name}</Txt>
            <Card style={{ padding: 14, gap: 6 }}>
              {team.players.map((name, i) => (
                <Txt key={name}>
                  {name}
                  {team.captain === i ? " (c)" : ""}
                </Txt>
              ))}
            </Card>
          </View>
        ))
      )}
    </>
  );
}

function Innings({
  match,
  score,
  idx,
}: {
  match: Match;
  score: Score;
  idx: number;
}) {
  const { setup } = match;
  const inn = score.innings[idx];
  const team = setup.teams[inn.side],
    field = setup.teams[1 - inn.side];
  const { groups, dismissal } = inningsDetail(match, score, idx);
  // Only the innings being played has someone on strike.
  const open = idx === score.innings.length - 1 && !score.result;
  const waiting: string[] = [];
  const batting = inn.batters.flatMap((bat, i) => {
    const name = team.players[i] + (team.captain === i ? " (c)" : "");
    const there = i === inn.striker || i === inn.partner;
    if (!bat.retired && bat.out === "none" && !there) {
      waiting.push(name);
      return [];
    }
    const state = bat.retired
      ? "Retired"
      : bat.out !== "none"
        ? dismissal(i, bat.out)
        : open && i === inn.striker
          ? "On strike"
          : "Not out";
    return [
      {
        key: String(i),
        name: name + ", " + state,
        title: (
          <>
            <Txt kind="label" weight="bold">
              {name}
            </Txt>
            <Txt kind="small" tone="dim">
              {state}
            </Txt>
          </>
        ),
        cells: [
          bat.runs,
          bat.balls,
          bat.fours,
          bat.sixes,
          rate(bat.runs, bat.balls, 100),
        ].map(String),
      },
    ];
  });
  const bowling = inn.bowlers.flatMap((b, i) =>
    groups.some((g) => g.bowler === i)
      ? [
          {
            key: String(i),
            name: field.players[i],
            title: <Txt kind="label">{field.players[i]}</Txt>,
            cells: [
              overs(b.balls),
              b.runs,
              b.wickets,
              rate(b.runs, b.balls),
            ].map(String),
          },
        ]
      : [],
  );
  return (
    <>
      <View style={{ gap: 4 }}>
        <Txt kind="heading">
          {team.name} {inn.runs}/{inn.wickets}
        </Txt>
        <Txt kind="small" tone="dim">
          {overs(inn.legal)} overs, {plural(inn.extras, "extra")}
        </Txt>
      </View>
      <Table
        caption="Batting"
        columns={[
          ["R", 30],
          ["B", 30],
          ["4s", 28],
          ["6s", 26],
          ["SR", 62],
        ]}
        rows={batting}
      />
      {waiting.length > 0 && (
        <Txt kind="small" tone="dim">
          {open ? "Yet to bat" : "Did not bat"}: {waiting.join(", ")}
        </Txt>
      )}
      {bowling.length > 0 && (
        <Table
          caption="Bowling"
          columns={[
            ["O", 36],
            ["R", 34],
            ["W", 30],
            ["Econ", 52],
          ]}
          strong={2}
          rows={bowling}
        />
      )}
      <View style={{ gap: 12 }}>
        <Txt kind="heading">Over by over</Txt>
        {groups.length ? (
          <Card>
            {groups
              .map((g, over) => {
                const balls = g.indexes.map((i) => score.balls[i]);
                const title =
                  "Over " + (over + 1) + ", " + field.players[g.bowler];
                return (
                  <View
                    key={over}
                    accessible
                    accessibilityLabel={
                      title +
                      ", " +
                      plural(g.runs, "run") +
                      ". " +
                      balls
                        .map((b) => describe(b, setup, true, field.players))
                        .join(". ")
                    }
                    style={{ padding: 14, gap: 9 }}
                  >
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <Txt kind="label" style={{ flex: 1 }}>
                        {title}
                      </Txt>
                      <Txt kind="label" weight="bold">
                        {plural(g.runs, "run")}
                      </Txt>
                    </View>
                    <Balls list={balls} />
                  </View>
                );
              })
              .reverse()}
          </Card>
        ) : (
          <Empty title="Waiting for the first ball." />
        )}
      </View>
    </>
  );
}
