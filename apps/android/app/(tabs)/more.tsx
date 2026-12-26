import Constants from "expo-constants";
import { router } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../../src/account";
import {
  Bell,
  CirclePlay,
  Flag,
  Globe,
  LockKeyhole,
  Search,
  Settings,
  UserRound,
  Users,
} from "../../src/icons";
import { useTheme, type Choice } from "../../src/theme";
import { SignOut } from "../../src/forms";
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
  const { owner, me } = useAccount();
  return (
    <Screen>
      <Title
        label={owner ? "My cricket" : "Menu"}
        title={owner ? me?.profile?.name || owner.name : "Explore Cric360"}
        detail={
          owner
            ? "Your profile, updates and the teams you follow."
            : "Follow scores, tournaments and auctions without an account."
        }
      />
      {owner ? (
        <>
          <LinkRow
            icon={CirclePlay}
            title="Score a match"
            onPress={() => router.navigate("/quick")}
          />
          <LinkRow
            icon={Bell}
            title="Updates"
            onPress={() => router.navigate("/updates")}
          />
          <LinkRow
            icon={UserRound}
            title="Player profile"
            onPress={() => router.navigate("/profile")}
          />
          <LinkRow
            icon={Settings}
            title="Account settings"
            onPress={() => router.navigate("/settings")}
          />
          <LinkRow
            icon={LockKeyhole}
            title="Profile privacy"
            onPress={() => router.navigate("/privacy")}
          />
        </>
      ) : (
        <LinkRow
          icon={UserRound}
          title="Sign in"
          onPress={() => router.navigate("/signin")}
        />
      )}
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
        detail="The same pages in a browser"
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
      {owner && <SignOut />}
      <View style={{ marginTop: 28 }}>
        <Txt kind="helper" tone="dim">
          Version {Constants.expoConfig?.version}
        </Txt>
      </View>
    </Screen>
  );
}
