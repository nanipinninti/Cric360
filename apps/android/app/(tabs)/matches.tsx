import { View } from "react-native";
import { MatchBoard } from "../../src/matches";
import { useRemote } from "../../src/remote";
import type { Feed } from "../../src/shared";
import { useTheme } from "../../src/theme";
import { Screen, Txt } from "../../src/ui";

export default function Matches() {
  const { colors } = useTheme();
  const feed = useRemote<Feed>("/feed", 20_000);
  return (
    <Screen remote={feed}>
      <View
        style={{
          paddingVertical: 18,
          marginBottom: 16,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        <Txt kind="title">Matches</Txt>
      </View>
      <MatchBoard small feed={feed} />
    </Screen>
  );
}
