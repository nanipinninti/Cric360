import { Search } from "../../src/icons";
import { useState } from "react";
import { TextInput, View } from "react-native";
import { useRemote } from "../../src/remote";
import type { Summary } from "../../src/shared";
import { useTheme } from "../../src/theme";
import { TournamentList } from "../../src/tournaments";
import { Empty, Loaded, Screen } from "../../src/ui";

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export default function Tournaments() {
  const { colors } = useTheme();
  const cups = useRemote<{ items: Summary[] }>("/tournaments", 60_000);
  const [query, search] = useState("");
  return (
    <Screen title="Tournaments" remote={cups}>
      <Loaded remote={cups} what="tournaments">
        {({ items }) => {
          const list = items.filter((t) =>
            plain(t.name).includes(plain(query)),
          );
          return items.length ? (
            <>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  minHeight: 50,
                  paddingHorizontal: 14,
                  borderRadius: 14,
                  backgroundColor: colors.soft,
                }}
              >
                <Search size={20} color={colors.dim} />
                <TextInput
                  accessibilityLabel="Search tournaments"
                  placeholder="Search tournaments"
                  placeholderTextColor={colors.dim}
                  value={query}
                  onChangeText={search}
                  maxLength={80}
                  autoCorrect={false}
                  returnKeyType="search"
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    fontFamily: "GoogleSansFlex_400Regular",
                    fontSize: 16,
                    color: colors.ink,
                  }}
                />
              </View>
              {list.length ? (
                <TournamentList list={list} />
              ) : (
                <Empty title={`No tournament matches “${query.trim()}”.`} />
              )}
            </>
          ) : (
            <Empty title="No tournaments yet." />
          );
        }}
      </Loaded>
    </Screen>
  );
}
