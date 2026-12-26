import { router, useLocalSearchParams } from "expo-router";
import { Share, View } from "react-native";
import { site } from "../../src/api";
import { ScoreBoard } from "../../src/Board";
import { Award, KeyRound, Link2 } from "../../src/icons";
import { useRemote } from "../../src/remote";
import { useAccount } from "../../src/account";
import { Batters, Innings, Notes } from "../../src/Innings";
import {
  readScore,
  tossText,
  type Match,
  type MatchAward,
  type Score,
} from "../../src/shared";
import { useTheme } from "../../src/theme";
import {
  Button,
  Crumbs,
  Loaded,
  Screen,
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
  const { setup } = match;
  const { owner } = useAccount();
  const toss = tossText(setup);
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
      {match.canScore && !!owner ? (
        <Button
          style={{ marginBottom: 14 }}
          onPress={() => router.push(`/quick/${id}`)}
        >
          {score.result ? "Correct score" : "Score match"}
        </Button>
      ) : (
        <TextLink icon={KeyRound} onPress={() => router.push(`/quick/${id}`)}>
          {owner
            ? "Join as scorer"
            : score.result
              ? "Sign in for corrections"
              : "Sign in to score"}
        </TextLink>
      )}
      <Title
        label={score.result ? "Result" : "Quick cricket"}
        title="Scorecard"
        detail={setup.teams[0].name + " v " + setup.teams[1].name}
      />
      <ScoreBoard match={match} score={score} />
      <Notes score={score} />
      {!!toss && (
        <Txt kind="note" tone="dim" style={{ marginTop: 12 }}>
          {toss}.
        </Txt>
      )}
      {!score.result && (match.changes.length > 0 || !!setup.toss) && (
        <Batters match={match} score={score} />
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
