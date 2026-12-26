import { router } from "expo-router";
import { View } from "react-native";
import type { FeedMatch } from "./shared";
import { useTheme } from "./theme";
import { Card, LinkRow, Mark, Txt } from "./ui";
import { when } from "./words";

export function MatchList({ list }: { list: FeedMatch[] }) {
  const { colors } = useTheme();
  return (
    <Card>
      {list.map((m, i) => {
        const state =
          m.status === "upcoming"
            ? when(m.startsAt)
            : m.result ||
              (m.status === "live" ? "In progress" : "Not finished");
        return (
          <View
            key={m.id}
            style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}
          >
            <LinkRow
              onPress={() => router.push(`/card/${m.id}`)}
              label={[
                m.status === "live" ? "Live" : "",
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
            >
              <Txt kind="small" tone="dim" numberOfLines={1}>
                {m.status === "live" && (
                  <Txt kind="small" weight="bold" tone="live">
                    Live{"  "}
                  </Txt>
                )}
                {m.event}, {m.stage}
              </Txt>
              {m.sides.map((s) => (
                <View
                  key={s.id}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingVertical: 3,
                  }}
                >
                  <Mark name={s.name} logo={s.logoUrl} size={28} />
                  <Txt kind="strong" numberOfLines={2} style={{ flex: 1 }}>
                    {s.name}
                  </Txt>
                  {s.runs !== null && (
                    <Txt kind="strong">
                      {s.runs}/{s.wickets}{" "}
                      <Txt kind="small" tone="dim">
                        {s.overs}
                      </Txt>
                    </Txt>
                  )}
                </View>
              ))}
              <Txt
                kind="small"
                weight="medium"
                tone={m.status === "upcoming" ? "good" : "accent"}
              >
                {state}
              </Txt>
            </LinkRow>
          </View>
        );
      })}
    </Card>
  );
}
