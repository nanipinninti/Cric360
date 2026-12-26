import { useState } from "react";
import { MatchList } from "../../src/matches";
import { useRemote } from "../../src/remote";
import type { Feed } from "../../src/shared";
import { Empty, Loaded, Screen, Segments } from "../../src/ui";

const tabs = [
  ["live", "Live"],
  ["upcoming", "Upcoming"],
  ["recent", "Results"],
] as const;
type Tab = (typeof tabs)[number][0];
const empty: Record<Tab, string> = {
  live: "No match is being scored right now.",
  upcoming: "No upcoming fixtures.",
  recent: "No results yet.",
};

export default function Matches() {
  const feed = useRemote<Feed>("/feed", 20_000);
  const [picked, pick] = useState<Tab>();
  return (
    <Screen title="Matches" remote={feed}>
      <Loaded remote={feed} what="matches">
        {(data) => {
          const tab =
            picked ?? tabs.find(([t]) => data[t].length)?.[0] ?? "upcoming";
          return (
            <>
              <Segments
                label="Filter matches"
                options={tabs}
                value={tab}
                change={pick}
              />
              {data[tab].length ? (
                <MatchList list={data[tab]} />
              ) : (
                <Empty title={empty[tab]} />
              )}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}
