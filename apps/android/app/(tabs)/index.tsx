import { router } from "expo-router";
import { View } from "react-native";
import { Balls, ScoreBoard } from "../../src/Board";
import { MatchList } from "../../src/matches";
import { useRemote } from "../../src/remote";
import { scoreline } from "../../src/scoreline";
import {
  inningsDetail,
  readScore,
  type Feed,
  type FeedMatch,
  type Match,
  type Summary,
} from "../../src/shared";
import { board } from "../../src/theme";
import { TournamentList } from "../../src/tournaments";
import { Button, Empty, Loaded, Screen, Txt } from "../../src/ui";

export default function Home() {
  const feed = useRemote<Feed>("/feed", 20_000);
  const cups = useRemote<{ items: Summary[] }>("/tournaments", 60_000);
  const reload = async () => {
    await Promise.all([feed.reload(), cups.reload()]);
  };
  return (
    <Screen remote={{ reload, refreshing: feed.refreshing || cups.refreshing }}>
      <Loaded remote={feed} what="matches">
        {({ live, upcoming, recent }) => {
          const [first, ...others] = live;
          const next = [...others, ...upcoming].slice(0, 4);
          return (
            <>
              {first && (
                <LiveNow key={first.id} match={first} old={feed.stale} />
              )}
              {next.length > 0 && (
                <Section title={others.length ? "Matches" : "Upcoming matches"}>
                  <MatchList list={next} />
                </Section>
              )}
              {recent.length > 0 && (
                <Section title="Latest results">
                  <MatchList list={recent.slice(0, 3)} />
                </Section>
              )}
              {!first && !next.length && !recent.length && (
                <Empty title="No matches yet. Fixtures and live scores appear here." />
              )}
            </>
          );
        }}
      </Loaded>
      {!!cups.data?.items.length && (
        <Section title="Tournaments">
          <TournamentList list={cups.data.items.slice(0, 4)} />
          {cups.data.items.length > 4 && (
            <Button onPress={() => router.navigate("/tournaments")}>
              All tournaments
            </Button>
          )}
        </Section>
      )}
    </Screen>
  );
}
function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Txt kind="heading">{title}</Txt>
      {children}
    </View>
  );
}

function LiveNow({ match, old }: { match: FeedMatch; old: boolean }) {
  const { data, stale } = useRemote<Match>("/quick/" + match.id, 8000);
  // Until the full match arrives, the list already knows the score.
  if (!data) return <MatchList list={[match]} />;
  const score = readScore(data.setup, data.changes);
  const line = scoreline(data, score);
  const over = inningsDetail(data, score, line.idx).groups.at(-1);
  const balls = over?.indexes.map((i) => score.balls[i]) ?? [];
  return (
    <ScoreBoard
      line={line}
      logos={data.logos}
      heading={match.event}
      live={!line.ended && !stale && !old}
    >
      {balls.length > 0 && (
        <View style={{ gap: 8 }}>
          <Txt kind="small" color={board.dim}>
            Latest over, {over!.runs} {over!.runs === 1 ? "run" : "runs"}
          </Txt>
          <Balls list={balls} dark />
        </View>
      )}
      <Button onPress={() => router.push(`/card/${match.id}`)}>
        Full scorecard
      </Button>
    </ScoreBoard>
  );
}
