import { router, type Href } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../../src/account";
import { NewTournament } from "../../src/Desk";
import { EventCards } from "../../src/EventCards";
import { useRemote } from "../../src/remote";
import { description, type Summary } from "../../src/shared";
import { RefreshCw } from "../../src/icons";
import {
  Button,
  Crumbs,
  TextLink,
  Empty,
  Loaded,
  Screen,
  Title,
  Txt,
} from "../../src/ui";

export default function Tournaments() {
  const { owner } = useAccount();
  const cups = useRemote<{ canCreate: boolean; items: Summary[] }>(
    "/tournaments",
    60_000,
  );
  return (
    <Screen remote={cups}>
      <Crumbs to="/" label="Home">
        <TextLink icon={RefreshCw} onPress={() => void cups.reload()}>
          Refresh
        </TextLink>
      </Crumbs>
      <Title
        label="Competition"
        title="Tournaments"
        detail="Find a competition, register or follow the results."
      />
      <Loaded remote={cups} what="tournaments">
        {({ items, canCreate }) => (
          <>
            {items.length ? (
              <EventCards
                items={items}
                noun="tournaments"
                filters={[
                  { label: "All", test: () => true },
                  { label: "Open", test: (t) => t.open },
                  { label: "With auction", test: (t) => t.auction },
                  { label: "Managed by me", test: (t) => t.manager },
                ]}
                describe={(t) =>
                  description(t) + (t.manager ? " · Manage" : "")
                }
                state={(t) =>
                  t.open
                    ? { text: "Registration open", tone: "on" }
                    : { text: "Registration closed", tone: "off" }
                }
                to={(id) => `/tournaments/${id}`}
              />
            ) : (
              <Empty title="No tournaments yet." />
            )}
            <View style={{ marginTop: 24 }}>
              {canCreate ? (
                <NewTournament />
              ) : (
                <View style={{ gap: 12 }}>
                  <Txt kind="section">Host a tournament</Txt>
                  <Txt tone="dim">
                    Verified organizers can create tournaments, review entries
                    and schedule matches.
                  </Txt>
                  <Button
                    onPress={() =>
                      router.navigate(
                        (owner ? "/organizer" : "/signin") as Href,
                      )
                    }
                  >
                    {owner ? "Organizer verification" : "Sign in"}
                  </Button>
                </View>
              )}
            </View>
          </>
        )}
      </Loaded>
    </Screen>
  );
}
