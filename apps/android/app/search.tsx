import { router } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Follow } from "../src/Follow";
import { useRemote } from "../src/remote";
import type { SearchResult } from "../src/shared";
import {
  Crumbs,
  LinkRow,
  Loaded,
  Mark,
  Screen,
  SearchBox,
  Section,
  Txt,
} from "../src/ui";

export default function Search() {
  const [query, type] = useState("");
  const [asked, ask] = useState("");
  // Wait for a pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => ask(query.trim()), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [query]);
  const found = useRemote<SearchResult>(
    "/search?q=" + encodeURIComponent(asked),
    60_000,
  );
  return (
    <Screen remote={found}>
      <Crumbs to="/" label="Back" />
      <Txt kind="title" style={{ marginBottom: 14 }}>
        Search
      </Txt>
      <SearchBox
        label="Search teams, players and tournaments"
        value={query}
        change={type}
      />
      <Loaded remote={found} what="results">
        {({ teams, players, tournaments }) => (
          <>
            {teams.length + players.length + tournaments.length === 0 && (
              <Txt tone="dim" style={{ paddingVertical: 24 }}>
                {asked
                  ? "No matches. Try another name."
                  : "Teams appear here once an organizer approves them."}
              </Txt>
            )}
            {teams.length > 0 && (
              <Section title="Teams">
                {teams.map((t) => (
                  <LinkRow
                    key={t.id}
                    side={
                      <Follow compact kind="team" id={t.id} name={t.name} />
                    }
                    label={t.name + ", " + t.event}
                    onPress={() => router.push(`/tournaments/${t.eventId}`)}
                    title={
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 9,
                        }}
                      >
                        <Mark name={t.name} logo={t.logoUrl} />
                        <Txt kind="card" style={{ flex: 1 }}>
                          {t.name}
                        </Txt>
                      </View>
                    }
                    detail={t.event}
                  />
                ))}
              </Section>
            )}
            {players.length > 0 && (
              <Section title="Players">
                {players.map((p) => (
                  <LinkRow
                    key={p.id}
                    side={
                      <Follow compact kind="player" id={p.id} name={p.name} />
                    }
                    title={p.name}
                    detail={p.detail}
                    onPress={() => router.push(`/player/${p.id}`)}
                  />
                ))}
              </Section>
            )}
            {tournaments.length > 0 && (
              <Section title="Tournaments">
                {tournaments.map((t) => (
                  <LinkRow
                    key={t.id}
                    side={
                      <Follow compact kind="event" id={t.id} name={t.name} />
                    }
                    title={t.name}
                    detail={
                      t.open ? "Registration open" : "Registration closed"
                    }
                    onPress={() => router.push(`/tournaments/${t.id}`)}
                  />
                ))}
              </Section>
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}
