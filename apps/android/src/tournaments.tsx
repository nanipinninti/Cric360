import { router } from "expo-router";
import { View } from "react-native";
import type { Summary } from "./shared";
import { useTheme } from "./theme";
import { Card, LinkRow, Mark, Txt } from "./ui";
import { formatOf } from "./words";

export function TournamentList({ list }: { list: Summary[] }) {
  const { colors } = useTheme();
  return (
    <Card>
      {list.map((t, i) => (
        <View
          key={t.id}
          style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}
        >
          <LinkRow
            onPress={() => router.push(`/tournaments/${t.id}`)}
            label={
              t.name +
              ". " +
              formatOf(t) +
              (t.open ? ". Registration open" : "") +
              (t.auction ? ". Player auction" : "")
            }
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Mark name={t.name} logo={t.logoUrl} size={44} index={i} />
              <View style={{ flex: 1 }}>
                <Txt kind="strong">{t.name}</Txt>
                <Txt kind="small" tone="dim">
                  {formatOf(t)}
                </Txt>
                {t.open && (
                  <Txt kind="small" weight="medium" tone="good">
                    Registration open
                  </Txt>
                )}
              </View>
            </View>
          </LinkRow>
        </View>
      ))}
    </Card>
  );
}
