import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../../src/account";
import { Follow } from "../../src/Follow";
import { useRemote } from "../../src/remote";
import { publicLine, type PublicProfile } from "../../src/shared";
import { board } from "../../src/theme";
import {
  Avatar,
  Button,
  Crumbs,
  Empty,
  LinkRow,
  Loaded,
  openSite,
  Panel,
  Screen,
  Txt,
} from "../../src/ui";

export default function Player() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner, me } = useAccount();
  const found = useRemote<PublicProfile>(
    "/players/" + encodeURIComponent(id),
    60_000,
  );
  const own = owner?.id === id;
  // A private profile stays readable to its owner.
  const mine = own && found.gone ? me?.profile : undefined;
  return (
    <Screen remote={found}>
      <Crumbs to="/search" label="Back" />
      {mine ? (
        <Card id={id} player={mine} />
      ) : found.gone ? (
        own && me ? (
          <Empty title="Create your player profile to collect statistics.">
            <Button tone="primary" onPress={() => router.navigate("/profile")}>
              Create profile
            </Button>
          </Empty>
        ) : (
          <Empty title="This profile is private or unavailable." />
        )
      ) : (
        <Loaded remote={found} what="player">
          {(player) => <Card id={id} player={player} open />}
        </Loaded>
      )}
    </Screen>
  );
}

function Card({
  id,
  player,
  open,
}: {
  id: string;
  player: Omit<PublicProfile, "photoPublic" | "visible">;
  // Anyone can see it, so it can be followed.
  open?: boolean;
}) {
  return (
    <>
      <Panel style={{ gap: 14, paddingVertical: 26 }}>
        <Avatar name={player.name} photo={player.photoUrl} size={96} />
        <Txt
          accessibilityRole="header"
          weight="figure"
          size={36}
          color={board.ink}
        >
          {player.name}
        </Txt>
        {!!publicLine(player) && (
          <Txt color={board.dim}>{publicLine(player)}</Txt>
        )}
        {open && (
          <Follow
            board
            kind="player"
            id={id}
            name={player.name}
            style={{ alignSelf: "flex-start" }}
          />
        )}
      </Panel>
      {open && (
        <View style={{ marginTop: 14 }}>
          <LinkRow
            title="Career statistics"
            detail="Opens the website"
            onPress={() => openSite("/player/" + id)}
          />
        </View>
      )}
    </>
  );
}
