import { router } from "expo-router";
import { View } from "react-native";
import { EventCards } from "../src/EventCards";
import { useRemote } from "../src/remote";
import { length, type Summary } from "../src/shared";
import { Button, Crumbs, Empty, Loaded, Screen, Title } from "../src/ui";

export default function Auctions() {
  const cups = useRemote<{ items: Summary[] }>("/tournaments", 60_000);
  return (
    <Screen remote={cups}>
      <Crumbs to="/" label="Back" />
      <Title
        label="Tournament hub"
        title="Auctions"
        detail="Follow live bids, team purses and final squads."
      />
      <Loaded remote={cups} what="auctions">
        {({ items }) => {
          const rooms = items
            .filter((t) => t.auction || t.manager)
            .sort((a, b) => Number(b.auction) - Number(a.auction));
          return rooms.length ? (
            <EventCards
              items={rooms}
              noun="auctions"
              filters={[
                { label: "All", test: () => true },
                { label: "Rooms", test: (t) => t.auction },
                { label: "Ready to set up", test: (t) => !t.auction },
              ]}
              describe={(t) => length(t.overs) + " per side"}
              state={(t) => ({
                text: t.auction ? "View auction" : "Set up auction",
                tone: "action",
              })}
              to={(id) => `/auction/${id}`}
            />
          ) : (
            <Empty title="No auctions yet. Organizers can create one from their tournament." />
          );
        }}
      </Loaded>
      <View style={{ marginTop: 20 }}>
        <Button onPress={() => router.navigate("/tournaments")}>
          Browse tournaments
        </Button>
      </View>
    </Screen>
  );
}
