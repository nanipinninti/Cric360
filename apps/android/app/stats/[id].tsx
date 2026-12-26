import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../../src/account";
import { RefreshCw } from "../../src/icons";
import { useRemote } from "../../src/remote";
import type { TournamentStats } from "../../src/shared";
import { TournamentFigures } from "../../src/Stats";
import { Crumbs, Kicker, Loaded, Screen, TextLink, Txt } from "../../src/ui";
import { useLatest } from "../../src/useSave";

export default function StatsPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner } = useAccount();
  return <Stats key={(owner?.id ?? "") + id} id={id} />;
}
function Stats({ id }: { id: string }) {
  const remote = useRemote<TournamentStats>(
    "/tournaments/" + encodeURIComponent(id) + "/stats",
    60_000,
  );
  const [stats, put] = useLatest(remote);
  const reload = () => void remote.reload();
  return (
    <Screen remote={remote}>
      <Crumbs to={`/tournaments/${id}`} label="Tournament">
        <TextLink icon={RefreshCw} onPress={reload}>
          {remote.refreshing ? "Refreshing…" : "Refresh"}
        </TextLink>
      </Crumbs>
      <Loaded remote={{ ...remote, data: stats }} what="statistics">
        {(s) => (
          <>
            <View style={{ gap: 6 }}>
              <Kicker>Statistics</Kicker>
              <Txt kind="title">{s.name}</Txt>
            </View>
            <TournamentFigures stats={s} update={put} reload={reload} />
          </>
        )}
      </Loaded>
    </Screen>
  );
}
