import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { Hero } from "../../src/Hero";
import { ChevronRight } from "../../src/icons";
import { MatchBoard } from "../../src/matches";
import { useRemote } from "../../src/remote";
import { count, description, type Feed, type Summary } from "../../src/shared";
import { board, useTheme } from "../../src/theme";
import { Button, openSite, Screen, Txt, Picture } from "../../src/ui";

export default function Home() {
  const feed = useRemote<Feed>("/feed", 20_000);
  const cups = useRemote<{ items: Summary[] }>("/tournaments", 60_000);
  const reload = async () => {
    await Promise.all([feed.reload(), cups.reload()]);
  };
  return (
    <Screen
      lead={<Hero />}
      remote={{ reload, refreshing: feed.refreshing || cups.refreshing }}
    >
      <View style={{ paddingVertical: 44 }}>
        <MatchBoard feed={feed} />
      </View>
      {cups.data && (
        <OpenEvents items={cups.data.items.filter((t) => t.open)} />
      )}
      <AuctionBand />
    </Screen>
  );
}

function OpenEvents({ items }: { items: Summary[] }) {
  const { colors } = useTheme();
  const empty = !items.length;
  return (
    <View
      style={{
        paddingVertical: 44,
        borderTopWidth: 1,
        borderTopColor: colors.line,
      }}
    >
      <Txt accessibilityRole="header" weight="figure" size={28}>
        {empty ? "Run your own tournament" : "Open for entries"}
      </Txt>
      <Txt kind="note" tone="dim" style={{ marginTop: 14, marginBottom: 20 }}>
        {empty
          ? "Verified organizers collect entries, schedule fixtures and publish standings that update as matches are scored."
          : "Enter on your own or bring a team. You don’t need an account."}
      </Txt>
      <Button
        style={{ alignSelf: "flex-start" }}
        hint={empty ? "Opens the website" : undefined}
        onPress={() =>
          empty ? openSite("/organizer") : router.navigate("/tournaments")
        }
      >
        {empty ? "Request organizer access" : "See all tournaments"}
      </Button>
      <View style={{ marginTop: 12 }}>
        {items.slice(0, 5).map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="link"
            accessibilityLabel={t.name + ". " + description(t)}
            onPress={() => router.push(`/tournaments/${t.id}`)}
            android_ripple={{ color: colors.soft }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 16,
              paddingVertical: 16,
              paddingHorizontal: 4,
              borderBottomWidth: 1,
              borderBottomColor: colors.line,
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="figure" size={20.8}>
                {t.name}
              </Txt>
              <Txt tone="dim">
                {description(t).split(" · ")[0]}, {count(t.overs, "over")} a
                side
                {t.auction && ", player auction"}
              </Txt>
            </View>
            <ChevronRight size={20} color={colors.accent} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const squad = [
  [require("../../assets/art/bowler.webp"), { left: "-2%", width: "52%" }],
  [require("../../assets/art/keeper.webp"), { right: "-6%", width: "52%" }],
  [require("../../assets/art/batter.webp"), { left: "24%", width: "52%" }],
] as const;
function AuctionBand() {
  return (
    <View
      style={{
        // Edge to edge, like the website.
        marginHorizontal: -16,
        paddingTop: 44,
        overflow: "hidden",
        backgroundColor: board.panel,
      }}
    >
      <View style={{ paddingHorizontal: 16 }}>
        <Txt
          accessibilityRole="header"
          weight="figure"
          size={33.6}
          color={board.ink}
        >
          Auction night, on the big screen
        </Txt>
        <Txt
          kind="note"
          color="#cbdcf3"
          style={{ marginTop: 16, marginBottom: 24 }}
        >
          Owners bid from their phones while the room follows on a projector.
          Every purse and squad updates as each player is sold.
        </Txt>
        <Button
          tone="gold"
          style={{ alignSelf: "flex-start" }}
          onPress={() => router.navigate("/auctions")}
        >
          Watch auctions
        </Button>
      </View>
      <View style={{ height: 230 }}>
        {squad.map(([source, place], i) => (
          <Picture
            key={i}
            source={source}

            contentFit="contain"
            contentPosition="bottom"
            style={{ position: "absolute", bottom: 0, height: 200, ...place }}
          />
        ))}
      </View>
    </View>
  );
}
