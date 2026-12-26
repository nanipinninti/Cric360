import { EventCards } from "../../src/EventCards";
import { useRemote } from "../../src/remote";
import { description, type Summary } from "../../src/shared";
import { RefreshCw } from "../../src/icons";
import { Crumbs, TextLink, Empty, Loaded, Screen, Title } from "../../src/ui";

export default function Tournaments() {
  const cups = useRemote<{ items: Summary[] }>("/tournaments", 60_000);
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
        {({ items }) =>
          items.length ? (
            <EventCards
              items={items}
              noun="tournaments"
              filters={[
                { label: "All", test: () => true },
                { label: "Open", test: (t) => t.open },
                { label: "With auction", test: (t) => t.auction },
              ]}
              describe={description}
              state={(t) =>
                t.open
                  ? { text: "Registration open", tone: "on" }
                  : { text: "Registration closed", tone: "off" }
              }
              to={(id) => `/tournaments/${id}`}
            />
          ) : (
            <Empty title="No tournaments yet." />
          )
        }
      </Loaded>
    </Screen>
  );
}
