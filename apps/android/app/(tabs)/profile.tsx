import Constants from "expo-constants";
import { Linking, View } from "react-native";
import { site } from "../../src/api";
import { useTheme, type Choice } from "../../src/theme";
import { Button, Screen, Segments, Txt } from "../../src/ui";

const choices = [
  ["system", "Phone"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const satisfies readonly (readonly [Choice, string])[];

export default function Profile() {
  const { choice, choose } = useTheme();
  return (
    <Screen title="Profile">
      <View style={{ gap: 12 }}>
        <Txt kind="heading">Your account</Txt>
        <Txt>
          You can follow scores, tournaments and auctions here without an
          account. To score, bid or edit your profile, use the website for now.
        </Txt>
        <Button primary onPress={() => void Linking.openURL(site + "/signin")}>
          Open the website
        </Button>
      </View>
      <View style={{ gap: 12 }}>
        <Txt kind="heading">Appearance</Txt>
        <Segments
          label="Appearance"
          options={choices}
          value={choice}
          change={choose}
        />
      </View>
      <Txt kind="small" tone="dim">
        Version {Constants.expoConfig?.version}
      </Txt>
    </Screen>
  );
}
