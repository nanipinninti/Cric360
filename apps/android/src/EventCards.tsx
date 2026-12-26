import { router, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { ChevronRight } from "./icons";
import { hue, type Summary } from "./shared";
import { useTheme } from "./theme";
import { Button, Card, Chips, Mark, SearchBox, Txt } from "./ui";
import { plain } from "./words";

type Filter = { label: string; test: (t: Summary) => boolean };
// Tournaments or auctions, with search and filters.
export function EventCards({
  items,
  noun,
  filters,
  describe,
  state,
  to,
}: {
  items: Summary[];
  noun: string;
  filters: Filter[];
  describe: (t: Summary) => string;
  state: (t: Summary) => { text: string; tone: "on" | "off" | "action" };
  to: (id: string) => Href;
}) {
  const { colors } = useTheme();
  const [query, search] = useState("");
  const [active, choose] = useState("");
  const [limit, more] = useState(12);
  const useful = filters.filter(
    (f, i) => !i || (items.some(f.test) && !items.every(f.test)),
  );
  const chosen = useful.find((f) => f.label === active) ?? useful[0];
  const text = plain(query);
  const found = items.filter(
    (t) => chosen.test(t) && plain(t.name).includes(text),
  );
  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 12 }}>
        <SearchBox
          label={"Search " + noun}
          value={query}
          change={(q) => {
            search(q);
            more(12);
          }}
        />
        {useful.length > 1 && (
          <Chips
            label={"Filter " + noun}
            options={useful.map((f) => [f.label, f.label] as const)}
            value={chosen.label}
            change={(f) => {
              choose(f);
              more(12);
            }}
          />
        )}
      </View>
      {found.slice(0, limit).map((t) => {
        const { text, tone } = state(t);
        const color = {
          on: colors.good,
          off: colors.dim,
          action: colors.accent,
        }[tone];
        return (
          <Card key={t.id}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={[t.name, describe(t), text].join(". ")}
              onPress={() => router.push(to(t.id))}
              style={({ pressed }) => ({
                padding: 18,
                gap: 14,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
              >
                <Mark
                  name={t.name}
                  logo={t.logoUrl}
                  index={hue(t.id)}
                  size={41}
                />
                <View style={{ flex: 1, gap: 3 }}>
                  <Txt kind="card">{t.name}</Txt>
                  <Txt kind="note" tone="dim">
                    {describe(t)}
                  </Txt>
                </View>
                <ChevronRight size={17} color={colors.dim} />
              </View>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                }}
              >
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: color,
                  }}
                />
                <Txt kind="caption" color={color}>
                  {text}
                </Txt>
              </View>
            </Pressable>
          </Card>
        );
      })}
      {!found.length && (
        <View style={{ paddingVertical: 28, gap: 6, alignItems: "center" }}>
          <Txt kind="section">No matching {noun}</Txt>
          <Txt tone="dim">Try another name or filter.</Txt>
        </View>
      )}
      {found.length > limit && (
        <Button onPress={() => more(limit + 24)}>
          {"Show more · " + (found.length - limit)}
        </Button>
      )}
    </View>
  );
}
