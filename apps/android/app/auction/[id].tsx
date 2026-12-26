import { useLocalSearchParams } from "expo-router";
import { useCallback, useRef } from "react";
import { View } from "react-native";
import { Panel } from "../../src/Board";
import { watchRoom } from "../../src/live";
import { useRemote } from "../../src/remote";
import { display, pts, teamFor, type Room } from "../../src/shared";
import { board, useTheme } from "../../src/theme";
import { Card, Empty, Loaded, Mark, Screen, Txt } from "../../src/ui";
import { plural } from "../../src/words";

export default function Auction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const socket = useRef<ReturnType<typeof watchRoom>>(undefined);
  const watch = useCallback(
    (changed: () => void) => {
      const mine = (socket.current = watchRoom(id, changed));
      return () => {
        mine.stop();
        if (socket.current === mine) socket.current = undefined;
      };
    },
    [id],
  );
  const room = useRemote<Room>(
    "/auctions/" + encodeURIComponent(id),
    // The live line brings the news. Without it, ask often.
    () => (socket.current?.live() ? 30_000 : 2500),
    watch,
  );
  return (
    <Screen title={room.data?.name ?? "Auction"} back remote={room}>
      <Loaded remote={room} what="auction">
        {(data) =>
          data.settings ? (
            <Floor room={data} />
          ) : (
            <Empty title="The auction is being prepared." />
          )
        }
      </Loaded>
    </Screen>
  );
}

function Floor({ room }: { room: Room }) {
  const { colors } = useTheme();
  const now = display(room);
  const { player, team, price, state } = now;
  const index = (id?: string) => room.teams.findIndex((t) => t.id === id);
  const headline = {
    finished: "Auction finished",
    bid: "Highest bid",
    opening: "Opening price",
    sold: "Sold",
    unsold: "Unsold",
    retained: "Retained",
    available: "Waiting for the next player",
    live: "On the floor",
    waiting: "Waiting for the first player",
  }[state];
  const left = room.players.filter((p) => p.status === "available").length;
  const showPlayer = player && state !== "finished";
  return (
    <>
      <Panel>
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={[
            headline,
            showPlayer && player.name + ", " + player.category,
            showPlayer && price != null && price + " points",
            showPlayer && team?.name,
          ]
            .filter(Boolean)
            .join(". ")}
          style={{ padding: 20, gap: 14, alignItems: "center" }}
        >
          {showPlayer && (
            <>
              <Mark
                name={player.name}
                logo={player.photoUrl}
                size={132}
                round
              />
              <View style={{ alignItems: "center", gap: 2 }}>
                <Txt
                  kind="title"
                  color={board.ink}
                  style={{ textAlign: "center" }}
                >
                  {player.name}
                </Txt>
                <Txt color={board.dim}>{player.category}</Txt>
              </View>
            </>
          )}
          <View style={{ alignItems: "center" }}>
            <Txt kind="strong" color={board.dim}>
              {headline}
            </Txt>
            {showPlayer && price != null && state !== "unsold" && (
              <Txt
                weight="black"
                size={44}
                color={board.gold}
                maxFontSizeMultiplier={1.3}
              >
                {pts(price)}
              </Txt>
            )}
          </View>
          {showPlayer && team && (
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Mark
                name={team.name}
                index={index(team.id)}
                logo={team.logoUrl}
                size={32}
              />
              <Txt kind="strong" color={board.ink} style={{ flexShrink: 1 }}>
                {team.name}
              </Txt>
            </View>
          )}
          {state === "finished" && (
            <Txt color={board.ink} style={{ textAlign: "center" }}>
              {plural(now.assigned, "player")} joined{" "}
              {plural(room.teams.length, "team")}.
            </Txt>
          )}
        </View>
      </Panel>
      {room.live && now.bids.length > 0 && (
        <View style={{ gap: 10 }}>
          <Txt kind="heading">Bids</Txt>
          <Card>
            {now.bids.slice(0, 5).map((b, i) => (
              <View
                key={b.version}
                style={{
                  flexDirection: "row",
                  gap: 10,
                  padding: 13,
                  borderTopWidth: i ? 1 : 0,
                  borderTopColor: colors.line,
                }}
              >
                <Txt weight={i ? "regular" : "bold"} style={{ flex: 1 }}>
                  {teamFor(room, b.teamId)?.name}
                </Txt>
                <Txt weight={i ? "regular" : "bold"}>{pts(b.amount ?? 0)}</Txt>
              </View>
            ))}
          </Card>
        </View>
      )}
      <View style={{ gap: 12 }}>
        <Txt kind="heading">Teams</Txt>
        {!room.finished && (
          <Txt kind="small" tone="dim">
            {plural(left, "player")} still to come
          </Txt>
        )}
        {now.counts.map(({ team, squad }) => (
          <Card key={team.id}>
            <View
              accessible
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                padding: 14,
              }}
            >
              <Mark
                name={team.name}
                index={index(team.id)}
                logo={team.logoUrl}
                size={40}
              />
              <View style={{ flex: 1 }}>
                <Txt kind="strong">{team.name}</Txt>
                <Txt kind="small" tone="dim">
                  {plural(squad.length, "player")}, {pts(team.remaining)} left
                </Txt>
              </View>
            </View>
            {squad.map((p) => (
              <View
                key={p.id}
                accessible
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                }}
              >
                <Mark name={p.name} logo={p.photoUrl} size={34} round />
                <Txt style={{ flex: 1 }}>{p.name}</Txt>
                <Txt kind="label" weight="bold">
                  {p.status === "retained" ? "Retained" : pts(p.price ?? 0)}
                </Txt>
              </View>
            ))}
          </Card>
        ))}
      </View>
    </>
  );
}
