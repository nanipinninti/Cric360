import { useLocalSearchParams } from "expo-router";
import { Share, View } from "react-native";
import { site } from "../../src/api";
import { ScoreBoard } from "../../src/Board";
import { Award, Link2 } from "../../src/icons";
import { useRemote } from "../../src/remote";
import {
  describe,
  inningsDetail,
  overs,
  rate,
  readScore,
  token,
  tossText,
  type Match,
  type MatchAward,
  type Score,
} from "../../src/shared";
import { useTheme } from "../../src/theme";
import {
  Card,
  Crumbs,
  Loaded,
  Screen,
  Table,
  TextLink,
  Title,
  Txt,
} from "../../src/ui";
import { plural } from "../../src/words";

export default function Scorecard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const match = useRemote<Match>("/quick/" + encodeURIComponent(id), 5000);
  const score = match.data && readScore(match.data.setup, match.data.changes);
  return (
    <Screen remote={match}>
      <Crumbs to="/" label="Back">
        {score &&
          (match.stale
            ? "Last known score"
            : score.result
              ? "Final"
              : "Live updates")}
      </Crumbs>
      <Loaded remote={match} what="scorecard">
        {(data) => <Sheet match={data} score={score!} id={id} />}
      </Loaded>
    </Screen>
  );
}

function Sheet({
  match,
  score,
  id,
}: {
  match: Match;
  score: Score;
  id: string;
}) {
  const { colors } = useTheme();
  const { setup } = match;
  const toss = tossText(setup);
  const now = score.innings[score.innings.length - 1];
  const batting = setup.teams[now.side];
  return (
    <>
      <TextLink
        icon={Link2}
        onPress={() =>
          void Share.share({ message: site + "/card/" + id }).catch(() => {})
        }
      >
        Share link
      </TextLink>
      <Title
        label={score.result ? "Result" : "Quick cricket"}
        title="Scorecard"
        detail={setup.teams[0].name + " v " + setup.teams[1].name}
      />
      <ScoreBoard match={match} score={score} />
      {!!toss && (
        <Txt kind="note" tone="dim" style={{ marginTop: 12 }}>
          {toss}.
        </Txt>
      )}
      {!score.result && (match.changes.length > 0 || !!setup.toss) && (
        <View style={{ marginTop: 8 }}>
          {[now.striker, now.partner]
            .filter((i) => i >= 0)
            .map((i) => {
              const on = i === now.striker;
              return (
                <View
                  key={i}
                  accessible
                  accessibilityLabel={`${batting.players[i]}${on ? ", on strike" : ""}, ${now.batters[i].runs} from ${now.batters[i].balls}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    minHeight: 46,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.line,
                  }}
                >
                  <Txt
                    kind="nav"
                    tone={on ? "accent" : "ink"}
                    style={{ flex: 1 }}
                  >
                    {batting.players[i]}
                    {on ? " *" : ""}
                  </Txt>
                  <Txt kind="nav" weight="bold" tone={on ? "accent" : "ink"}>
                    {now.batters[i].runs}{" "}
                    <Txt kind="helper" tone="dim">
                      ({now.batters[i].balls})
                    </Txt>
                  </Txt>
                </View>
              );
            })}
        </View>
      )}
      {!!score.result && <Best match={match} id={id} />}
      {score.innings
        .map((_, idx) => (
          <Innings key={idx} match={match} score={score} idx={idx} />
        ))
        .reverse()}
    </>
  );
}

function Best({ match, id }: { match: Match; id: string }) {
  const { colors } = useTheme();
  const { data } = useRemote<MatchAward>(
    "/quick/" + encodeURIComponent(id) + "/award",
    60_000,
  );
  const place = data?.finished ? (data.chosen ?? data.recommended) : null;
  if (!data || !place) return null;
  const team = match.setup.teams[place.side];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        marginTop: 16,
        paddingVertical: 12,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <Award size={26} color={colors.gold} />
      <View accessible style={{ flex: 1 }}>
        <Txt kind="helper" tone="dim">
          Player of the match
        </Txt>
        <Txt weight="bold" size={18}>
          {team.players[place.slot]}
        </Txt>
        <Txt kind="helper" tone="dim">
          {team.name},{" "}
          {data.chosen
            ? "chosen by the organizer"
            : "recommended with " +
              plural(data.recommended!.points, "award point")}
        </Txt>
      </View>
    </View>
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
  const { colors } = useTheme();
  const { setup } = match;
  const inn = score.innings[idx];
  const team = setup.teams[inn.side],
    field = setup.teams[1 - inn.side];
  const { groups, dismissal } = inningsDetail(match, score, idx);
  const person = (name: string, note?: string) => (
    <>
      <Txt kind="caption" weight="strong">
        {name}
      </Txt>
      {!!note && (
        <Txt size={12.2} tone="dim">
          {note}
        </Txt>
      )}
    </>
  );
  return (
    <Card style={{ marginTop: 32, padding: 14, paddingTop: 16 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          marginBottom: 18,
        }}
      >
        <View style={{ flex: 1 }}>
          <Txt kind="helper" tone="dim">
            {idx >= 2
              ? "Super Over · innings " + (idx - 1)
              : "Innings " + (idx + 1)}
          </Txt>
          <Txt accessibilityRole="header" weight="bold" size={18}>
            {team.name}
          </Txt>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Txt weight="bold" size={20}>
            {inn.runs}/{inn.wickets}
          </Txt>
          <Txt kind="helper" tone="dim">
            {overs(inn.legal)} ov · {inn.extras} extras
          </Txt>
        </View>
      </View>
      <Table
        shaded
        caption="Batting"
        columns={[
          ["R", 29],
          ["B", 29],
          ["4s", 29],
          ["6s", 27],
          ["SR", 58],
        ]}
        rows={inn.batters.map((bat, i) => {
          const name = team.players[i] + (team.captain === i ? " (c)" : "");
          const note = bat.retired
            ? "Retired"
            : bat.out !== "none"
              ? dismissal(i, bat.out)
              : i === inn.striker || i === inn.partner
                ? "Not out"
                : "Did not bat";
          return {
            key: String(i),
            name: name + ", " + note,
            title: person(name, note),
            cells: [
              bat.runs,
              bat.balls,
              bat.fours,
              bat.sixes,
              rate(bat.runs, bat.balls, 100),
            ].map(String),
          };
        })}
      />
      <View style={{ height: 20 }} />
      <Table
        shaded
        caption="Bowling"
        columns={[
          ["O", 38],
          ["R", 36],
          ["W", 34],
          ["Econ", 62],
        ]}
        rows={inn.bowlers.flatMap((b, i) =>
          groups.some((g) => g.bowler === i)
            ? [
                {
                  key: String(i),
                  name: field.players[i],
                  title: person(field.players[i]),
                  cells: [
                    overs(b.balls),
                    b.runs,
                    b.wickets,
                    rate(b.runs, b.balls),
                  ].map(String),
                },
              ]
            : [],
        )}
      />
      <Txt kind="card" style={{ marginTop: 30, marginBottom: 4 }}>
        Over by over
      </Txt>
      <Txt kind="helper" tone="dim">
        {groups.length
          ? "Wd · Wide, Nb · No-ball, W · Wicket"
          : "Waiting for the first delivery."}
      </Txt>
      {groups
        .map(({ indexes, runs, bowler }, over) => {
          const power =
            idx < 2 &&
            over + 1 >= (setup.powerplayStart ?? 1) &&
            over < (setup.powerplay ?? 0);
          const title =
            "Over " +
            (over + 1) +
            " · " +
            field.players[bowler] +
            (power ? " · Powerplay" : "");
          const balls = indexes.map((i) => score.balls[i]);
          return (
            <View
              key={over}
              accessible
              accessibilityLabel={
                title +
                ", " +
                plural(runs, "run") +
                ". " +
                balls
                  .map((b) => describe(b, setup, true, field.players))
                  .join(". ")
              }
              style={{
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Txt kind="helper" style={{ flex: 1 }}>
                  {title}
                </Txt>
                <Txt kind="helper" weight="bold">
                  {plural(runs, "run")}
                </Txt>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 11,
                  marginLeft: 5,
                }}
              >
                {balls.map((b, i) => {
                  const [back, ink] =
                    b.wicket !== "none"
                      ? [colors.danger + "1a", colors.danger]
                      : b.extra !== "none"
                        ? [colors.good + "1a", colors.good]
                        : !b.kind && (b.runs === 4 || b.runs === 6)
                          ? [colors.accent, colors.onAccent]
                          : [colors.soft, colors.ink];
                  return (
                    <View
                      key={i}
                      style={{
                        minWidth: 34,
                        minHeight: 34,
                        paddingHorizontal: 5,
                        borderRadius: 9,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: back,
                      }}
                    >
                      <Txt kind="button" color={ink}>
                        {token(b)}
                      </Txt>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
        .reverse()}
    </Card>
  );
}
