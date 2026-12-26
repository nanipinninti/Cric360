import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { saveProfile, useAccount } from "../src/account";
import { message } from "../src/api";
import { Mine } from "../src/forms";
import type { Profile } from "../src/shared";
import {
  Button,
  Crumbs,
  Empty,
  LinkRow,
  Notice,
  Screen,
  Title,
  Txt,
} from "../src/ui";
import { Sharing } from "./profile";

export default function Privacy() {
  const { owner } = useAccount();
  return (
    <Screen>
      <Crumbs to="/settings" label="Back" />
      <Title
        label="Account"
        title="Profile privacy"
        detail="Control your public player page."
      />
      <Mine>
        {({ profile }) =>
          profile ? (
            <Choices
              key={owner!.id + profile.visible + profile.photoPublic}
              id={owner!.id}
              profile={profile}
            />
          ) : (
            <Empty title="Create a profile first. Only your name is required.">
              <Button
                tone="primary"
                onPress={() => router.navigate("/profile")}
              >
                Create profile
              </Button>
            </Empty>
          )
        }
      </Mine>
    </Screen>
  );
}

function Choices({ id, profile }: { id: string; profile: Profile }) {
  const { visible, photoPublic } = profile;
  const [draft, edit] = useState({ visible, photoPublic });
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const same = draft.visible === visible && draft.photoPublic === photoPublic;
  return (
    <>
      <Sharing
        draft={draft}
        change={(part) => edit((d) => ({ ...d, ...part }))}
      />
      <View style={{ gap: 14, marginTop: 20 }}>
        <Notice>
          Your email and birth date stay hidden. A public profile includes your
          name, nickname, location, jersey number and cricket details.
        </Notice>
        {!!error && <Notice>{error}</Notice>}
        <Button
          tone="primary"
          busy={busy}
          onPress={() => {
            wait(true);
            fail("");
            const { photoUrl: _, ...rest } = profile;
            saveProfile({ ...rest, ...draft })
              .catch((e) => fail(message(e)))
              .finally(() => wait(false));
          }}
        >
          {busy ? "Saving…" : "Save visibility"}
        </Button>
        <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
          {same
            ? visible
              ? "Your player page is public."
              : "Your player page is private."
            : "Not saved yet."}
        </Txt>
      </View>
      {visible && (
        <LinkRow
          title="View public profile"
          detail="See what spectators can view"
          onPress={() => router.push(`/player/${id}`)}
        />
      )}
    </>
  );
}
