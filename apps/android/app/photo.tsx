import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";
import { savePhoto, useAccount } from "../src/account";
import { message } from "../src/api";
import { Ask, Mine } from "../src/forms";
import { OwnPhoto } from "../src/OwnPhoto";
import type { Profile } from "../src/shared";
import {
  Avatar,
  Button,
  Crumbs,
  Empty,
  LinkRow,
  Loading,
  Notice,
  Screen,
  Title,
  Txt,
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

// The same square size as on the website. A large photo is made smaller here,
// so little is sent on a slow connection.
const side = 768;
async function choose() {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    // Android's own page to move, cut and turn the photo.
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
    exif: false,
  });
  const photo = picked.assets?.[0];
  if (picked.canceled || !photo) return null;
  const cut = Math.min(photo.width, photo.height);
  const work = ImageManipulator.manipulate(photo.uri);
  // Not every phone's editor keeps to a square.
  if (photo.width !== photo.height)
    work.crop({
      originX: Math.floor((photo.width - cut) / 2),
      originY: Math.floor((photo.height - cut) / 2),
      width: cut,
      height: cut,
    });
  if (cut > side) work.resize({ width: side, height: side });
  const image = await work.renderAsync();
  const saved = await image.saveAsync({
    format: SaveFormat.WEBP,
    compress: 0.9,
    base64: true,
  });
  return { uri: saved.uri, base64: saved.base64! };
}
type Picked = { uri: string; base64: string };
function form({ base64 }: Picked) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const data = new FormData();
  if (Platform.OS === "web")
    data.append("photo", new Blob([bytes]), "photo.webp");
  // Expo's fetch sends an object with bytes. It refuses a file address.
  else
    data.append("photo", {
      name: "photo.webp",
      type: "image/webp",
      bytes: async () => bytes,
    } as unknown as Blob);
  return data;
}

function Picker({ profile }: { profile: Profile }) {
  const [picked, pick] = useState<Picked>();
  const uri = picked?.uri ?? "";
  const [stage, move] = useState<"" | "opening" | "saving">("");
  const [error, fail] = useState("");
  const [done, tell] = useState("");
  const [asking, ask] = useState(false);
  const shown = profile.visible && profile.photoPublic;
  const open = async () => {
    fail("");
    tell("");
    move("opening");
    try {
      const next = await choose();
      if (next) pick(next);
    } catch {
      fail("Unable to read this image. Choose another photo.");
    }
    move("");
  };
  const save = async (remove = false) => {
    if (!remove && !picked) return;
    fail("");
    move("saving");
    try {
      await savePhoto(remove ? null : form(picked!));
      pick(undefined);
      tell(remove ? "Photograph removed." : "Photograph saved.");
    } catch (e) {
      fail(message(e));
    }
    move("");
  };
  return (
    <>
      <View style={{ alignItems: "center", gap: 14, marginBottom: 20 }}>
        {uri ? (
          <Avatar name={profile.name} photo={uri} size={220} />
        ) : (
          <OwnPhoto profile={profile} size={220} />
        )}
        <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
          {uri
            ? "Not saved yet"
            : done || (profile.photoUrl ? "" : "Initials only")}
        </Txt>
      </View>
      <View style={{ gap: 12 }}>
        {!!error && <Notice>{error}</Notice>}
        {stage === "saving" ? (
          <Loading label="Saving photo…" />
        ) : (
          <>
            {!!uri && (
              <Button tone="primary" onPress={() => void save()}>
                Upload photo
              </Button>
            )}
            <Button
              tone={uri || profile.photoUrl ? "secondary" : "primary"}
              busy={stage === "opening"}
              onPress={() => void open()}
            >
              {uri
                ? "Change photo"
                : profile.photoUrl
                  ? "Replace"
                  : "Choose photo"}
            </Button>
            {uri ? (
              <Button onPress={() => pick(undefined)}>Cancel</Button>
            ) : (
              profile.photoUrl && (
                <Button tone="danger" onPress={() => ask(true)}>
                  Remove
                </Button>
              )
            )}
          </>
        )}
        <Notice>
          {shown
            ? "Anyone can see it on your player page, and in tournaments and auctions you join."
            : "Only you can see it. You can change this in profile privacy."}
        </Notice>
      </View>
      <LinkRow
        title="Profile privacy"
        onPress={() => router.navigate("/privacy")}
      />
      {asking && (
        <Ask
          title="Remove this photograph?"
          detail="Initials will replace the photo everywhere it appears."
          no="Cancel"
          yes="Remove photo"
          onNo={() => ask(false)}
          onYes={() => {
            ask(false);
            void save(true);
          }}
        />
      )}
    </>
  );
}
