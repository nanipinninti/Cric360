import { router, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { Share } from "react-native";
import { site } from "../../src/api";
import { ScoreBoard } from "../../src/Board";
import { KeyRound, Link2 } from "../../src/icons";
import { Insights } from "../../src/Insights";
import { useRemote } from "../../src/remote";
import { useAccount } from "../../src/account";
import { Batters, Innings, Notes } from "../../src/Innings";
import { readScore, tossText, type Match, type Score } from "../../src/shared";
import {
  Button,
  Crumbs,
  Loaded,
  Notice,
  Screen,
  TextLink,
  Title,
  Txt,
} from "../../src/ui";

export default function Scorecard() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const match = useRemote<Match>("/quick/" + encodeURIComponent(id), 5000);
  const [score, problem] = useMemo(() => {
    if (!match.data) return [];
    try {
      return [readScore(match.data.setup, match.data.changes)];
    } catch (e) {
      return [undefined, (e as Error).message];
    }
  }, [match.data]);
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
        {(data) =>
          score ? (
            <Sheet match={data} score={score} id={id} live={!match.stale} />
          ) : (
            <Notice>{problem}</Notice>
          )
        }
      </Loaded>
    </Screen>
  );
}

function Sheet({
  match,
  score,
  id,
  live,
}: {
  match: Match;
  score: Score;
  id: string;
  live: boolean;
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
      <Insights match={match} score={score} live={live}>
        {score.innings
          .map((_, idx) => (
            <Innings key={idx} match={match} score={score} idx={idx} />
          ))
          .reverse()}
      </Insights>
    </>
  );
}
