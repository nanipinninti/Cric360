import Constants from "expo-constants";
import { router } from "expo-router";
import { View } from "react-native";
import { Flag, Globe, Search, Users } from "../../src/icons";
import { useTheme, type Choice } from "../../src/theme";
import {
  Chips,
  LinkRow,
  openSite,
  Screen,
  Section,
  Title,
  Txt,
} from "../../src/ui";

const choices = [
  ["system", "Same as phone"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const satisfies readonly (readonly [Choice, string])[];

export default function More() {
  const { choice, choose } = useTheme();
  return (
    <Screen>
      <Title
        label="Menu"
        title="Explore Cric360"
        detail="Follow scores, tournaments and auctions without an account."
      />
      <LinkRow
        icon={Search}
        title="Search"
        onPress={() => router.navigate("/search")}
      />
      <LinkRow
        icon={Users}
        title="Teams"
        onPress={() => router.navigate("/search")}
      />
      <LinkRow
        icon={Flag}
        title="Auction"
        onPress={() => router.navigate("/auctions")}
      />
      <LinkRow
        icon={Globe}
        title="Open the website"
        detail="To score, bid, register or edit your profile"
        onPress={() => openSite("/")}
      />
      <Section title="Appearance">
        <Chips
          label="Appearance"
          options={choices}
          value={choice}
          change={choose}
        />
      </Section>
      <View style={{ marginTop: 28 }}>
        <Txt kind="helper" tone="dim">
          Version {Constants.expoConfig?.version}
        </Txt>
      </View>
    </Screen>
  );
}
