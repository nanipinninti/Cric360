import { router } from "expo-router";
import { savePhoto, useAccount } from "../src/account";
import { Mine } from "../src/forms";
import { PhotoPicker } from "../src/PhotoPicker";
import type { Profile } from "../src/shared";
import {
  Button,
  Crumbs,
  Empty,
  LinkRow,
  Notice,
  Screen,
  Title,
} from "../src/ui";

export default function Photo() {
  const { owner } = useAccount();
  return (
    <Screen>
      <Crumbs to="/profile" label="Back" />
      <Mine>
        {({ profile }) => (
          <>
            <Title
              label="Players"
              title="Player photo"
              detail={profile?.name ?? owner!.name}
            />
            {profile ? (
              <Picker key={owner!.id} profile={profile} />
            ) : (
              <Empty title="Create a profile first. Only your name is required.">
                <Button
                  tone="primary"
                  onPress={() => router.navigate("/profile")}
                >
                  Create profile
                </Button>
              </Empty>
            )}
          </>
        )}
      </Mine>
    </Screen>
  );
}

function Picker({ profile }: { profile: Profile }) {
  return (
    <>
      <PhotoPicker photo={profile} save={savePhoto}>
        <Notice>
          {profile.visible && profile.photoPublic
            ? "Anyone can see it on your player page, and in tournaments and auctions you join."
            : "Only you can see it. You can change this in profile privacy."}
        </Notice>
      </PhotoPicker>
      <LinkRow
        title="Profile privacy"
        onPress={() => router.navigate("/privacy")}
      />
    </>
  );
}
