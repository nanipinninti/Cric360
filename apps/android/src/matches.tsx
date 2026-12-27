import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useAccount } from "./account";
import { ChevronRight } from "./icons";
import type { Remote } from "./remote";
import type { Feed, FeedMatch } from "./shared";
import { useTheme } from "./theme";
import { Chips, Loaded, Mark, Txt } from "./ui";
import { when } from "./words";

const tabs = [
  ["following", "Following"],
  ["live", "Live"],
  ["upcoming", "Upcoming"],
  ["recent", "Results"],
] as const;
type Tab = (typeof tabs)[number][0];
const empty: Record<Tab, string> = {
  following:
    "Nothing here yet. Follow a tournament, team or player to see their matches first.",
  live: "No match is being scored right now.",
  upcoming: "No upcoming fixtures.",
  recent: "No results yet.",
};

export function MatchBoard({
  feed,
  small,
}: {
  feed: Remote<Feed>;
  small?: boolean;
}) {
  const { colors } = useTheme();
  const { owner } = useAccount();
  const [wanted, pick] = useState<Tab>();
  const shown = tabs.filter(([t]) => t !== "following" || owner);
  // Signing out takes the first tab away.
  const picked = shown.find(([t]) => t === wanted)?.[0];
  return (
    <Loaded remote={feed} what="matches">
      {(data) => {
        const tab =
          picked ?? shown.find(([t]) => data[t].length)?.[0] ?? "upcoming";
        return (
          <View>
            {/* The page heading above it says the same. */}
            {!small && (
              <Txt
                accessibilityRole="header"
                weight="figure"
                size={28}
                style={{ marginBottom: 10 }}
              >
                Matches
              </Txt>
            )}
            <Chips
              label="Filter matches"
              options={shown.map(([t, name]) => [
                t,
                t === "live" && data.live.length
                  ? name + " " + data.live.length
                  : name,
              ])}
              value={tab}
              change={pick}
            />
            <View
              style={{
                marginTop: 14,
                borderTopWidth: 1,
                borderTopColor: colors.line,
              }}
            >
              {data[tab].map((m) => (
                <Row key={m.id} m={m} stale={feed.stale} />
              ))}
              {!data[tab].length && (
                <Txt kind="note" tone="dim" style={{ paddingVertical: 16 }}>
                  {empty[tab]}
                </Txt>
              )}
            </View>
          </View>
        );
      }}
    </Loaded>
  );
}

function Row({ m, stale }: { m: FeedMatch; stale: boolean }) {
  const { colors } = useTheme();
  // An old score is never called live.
  const live = m.status === "live" && !stale;
  const state =
    m.status === "upcoming"
      ? when(m.startsAt)
      : m.result ||
        (live
          ? "In progress"
          : m.status === "live"
            ? "Last known score"
            : "Not finished");
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[
        live ? "Live" : "",
        m.event + ", " + m.stage,
        m.sides
          .map((s) =>
            s.runs === null
              ? s.name
              : `${s.name} ${s.runs} for ${s.wickets}, ${s.overs} overs`,
          )
          .join(" versus "),
        state,
      ]
        .filter(Boolean)
        .join(". ")}
      onPress={() => router.push(`/card/${m.id}`)}
      android_ripple={{ color: colors.soft }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 18,
        paddingVertical: 14,
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <Txt kind="helper" tone="dim">
          {live && (
            <Txt kind="helper" weight="bold" tone="live">
              Live{"  "}
            </Txt>
          )}
          {m.event}, {m.stage}
        </Txt>
        {m.sides.map((s) => (
          <View
            key={s.id}
            style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <Mark name={s.name} logo={s.logoUrl} />
            <Txt kind="nav" style={{ flex: 1 }}>
              {s.name}
            </Txt>
            {s.runs !== null && (
              <Txt kind="nav" weight="bold">
                {s.runs}/{s.wickets}{" "}
                <Txt kind="caption" tone="dim">
                  {s.overs} ov
                </Txt>
              </Txt>
            )}
          </View>
        ))}
        <Txt kind="nav">{state}</Txt>
      </View>
      <ChevronRight size={18} color={colors.dim} />
    </Pressable>
  );
}
