import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { message } from "./api";
import { Ask } from "./forms";
import { OwnPhoto } from "./OwnPhoto";
import { choosePicture, pictureForm, type Picked } from "./photos";
import { Avatar, Button, Loading, Mark, Notice, Txt } from "./ui";

// Chooses, shows, uploads and removes one picture.
export function PhotoPicker({
  photo: { name, photoUrl },
  noun = "photo",
  size = 220,
  save,
  children,
}: {
  photo: { name: string; photoUrl: string | null };
  noun?: "photo" | "logo";
  size?: number;
  // Nothing means remove it.
  save: (picture: FormData | null) => Promise<unknown>;
  // Who can see it.
  children?: ReactNode;
}) {
  const logo = noun === "logo";
  const thing = logo ? "Logo" : "Photograph";
  const [picked, pick] = useState<Picked>();
  const uri = picked?.uri ?? "";
  const [stage, move] = useState<"" | "opening" | "saving">("");
  const [error, fail] = useState("");
  const [done, tell] = useState("");
  // The picture the question is about.
  const [asking, ask] = useState<string | null>(null);
  useEffect(() => {
    if (!asking || asking === photoUrl) return;
    ask(null);
    fail(`The ${noun} changed. Review the current ${noun} before removing it.`);
  }, [asking, photoUrl, noun]);
  const open = async () => {
    fail("");
    tell("");
    move("opening");
    try {
      const next = await choosePicture(logo);
      if (next) pick(next);
    } catch {
      fail("Unable to read this image. Choose another photo.");
    }
    move("");
  };
  const send = async (remove = false) => {
    if (stage || (!remove && !picked)) return;
    fail("");
    move("saving");
    try {
      await save(remove ? null : pictureForm(picked!));
      pick(undefined);
      tell(thing + (remove ? " removed." : " saved."));
    } catch (e) {
      fail(message(e));
    }
    move("");
  };
  return (
    <>
      <View style={{ alignItems: "center", gap: 14, marginBottom: 20 }}>
        {logo ? (
          <Mark name={name} logo={uri || photoUrl} size={size} />
        ) : uri ? (
          <Avatar name={name} photo={uri} size={size} />
        ) : (
          <OwnPhoto profile={{ name, photoUrl }} size={size} />
        )}
        <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
          {uri ? "Not saved yet" : done || (photoUrl ? "" : "Initials only")}
        </Txt>
      </View>
      <View style={{ gap: 12 }}>
        {!!error && <Notice>{error}</Notice>}
        {stage === "saving" ? (
          <Loading label={`Saving ${noun}…`} />
        ) : (
          <>
            {!!uri && (
              <Button tone="primary" onPress={() => void send()}>
                {"Upload " + noun}
              </Button>
            )}
            <Button
              tone={uri || photoUrl ? "secondary" : "primary"}
              busy={stage === "opening"}
              onPress={() => void open()}
            >
              {uri ? "Change " + noun : photoUrl ? "Replace" : "Choose " + noun}
            </Button>
            {uri ? (
              <Button onPress={() => pick(undefined)}>Cancel</Button>
            ) : (
              photoUrl && (
                <Button tone="danger" onPress={() => ask(photoUrl)}>
                  Remove
                </Button>
              )
            )}
          </>
        )}
        {children}
      </View>
      {asking && (
        <Ask
          title={`Remove this ${logo ? "logo" : "photograph"}?`}
          detail={`Initials will replace the ${noun} everywhere it appears.`}
          no="Cancel"
          yes={"Remove " + noun}
          onNo={() => ask(null)}
          onYes={() => {
            ask(null);
            void send(true);
          }}
        />
      )}
    </>
  );
}
