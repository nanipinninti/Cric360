import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { useAccount } from "../../src/account";
import { Follow } from "../../src/Follow";
import { useRemote } from "../../src/remote";
import { publicLine, type PublicProfile } from "../../src/shared";
import { Career, forget } from "../../src/Stats";
import { board } from "../../src/theme";
import {
  Avatar,
  Button,
  Crumbs,
  Empty,
  Loaded,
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
  // Nothing about somebody who went private stays on this phone.
  const closed = found.gone && !own;
  useEffect(() => {
    if (closed) void forget((owner?.id ?? "") + "/players/" + id);
  }, [closed, owner?.id, id]);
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
  const { owner } = useAccount();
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
      <Career key={(owner?.id ?? "") + id} id={id} />
    </>
  );
}
