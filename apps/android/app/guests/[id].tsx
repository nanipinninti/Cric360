import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { send, useAccount } from "../../src/account";
import { useSave } from "../../src/deskParts";
import { Field, Mine, Toggle } from "../../src/forms";
import { ChevronDown, ChevronUp } from "../../src/icons";
import { OwnPhoto } from "../../src/OwnPhoto";
import { PhotoPicker } from "../../src/PhotoPicker";
import { useRemote } from "../../src/remote";
import { managedEvents, type Guest } from "../../src/shared";
import { useTheme } from "../../src/theme";
import {
  Button,
  Crumbs,
  Empty,
  Loaded,
  Notice,
  Screen,
  Section,
  Title,
  Txt,
} from "../../src/ui";

export default function GuestsPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, owner } = useAccount();
  return (
    <Screen>
      <Crumbs to={`/tournaments/${id}`} label="Back" />
      <Mine>
        {(me) => {
          const event = managedEvents(me, !!session?.user?.admin).find(
            (e) => e.id === id,
          );
          return event ? (
            <Guests key={owner!.id + id} id={id} name={event.name} />
          ) : (
            <Empty title="Event unavailable or access denied." />
          );
        }}
      </Mine>
    </Screen>
  );
}

function Guests({ id, name }: { id: string; name: string }) {
  const path = "/events/" + id + "/guests";
  const guests = useRemote<Guest[]>(path, 30_000);
  const [open, expand] = useState("");
  return (
    <>
      <Title
        label={name}
        title="Guest participants"
        detail="Players who registered with their account show their own public photo. A photo you share here replaces it."
      />
      <Loaded remote={guests} what="participants">
        {(list) => (
          <>
            <Txt kind="section">Players · {list.length}</Txt>
            {!list.length && (
              <Txt kind="note" tone="dim">
                No guests yet. Add a player to get started.
              </Txt>
            )}
            {list.map((g) => (
              <Row
                key={g.id}
                guest={g}
                path={path + "/" + g.id}
                open={open === g.id}
                toggle={() => expand(open === g.id ? "" : g.id)}
                reload={guests.reload}
              />
            ))}
            <Add path={path} reload={guests.reload} />
          </>
        )}
      </Loaded>
    </>
  );
}

function Row({
  guest: g,
  path,
  open,
  toggle,
  reload,
}: {
  guest: Guest;
  path: string;
  open: boolean;
  toggle: () => void;
  reload: () => Promise<void>;
}) {
  const { colors } = useTheme();
  const state = g.photoUrl
    ? g.photoPublic
      ? "Photo shared"
      : "Private photo"
    : "Initials only";
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: colors.line }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={g.name + ", " + state}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={toggle}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          minHeight: 62,
          paddingVertical: 8,
        }}
      >
        <OwnPhoto profile={g} size={40} />
        <View style={{ flex: 1 }}>
          <Txt kind="nav">{g.name}</Txt>
          <Txt kind="caption" tone="dim">
            {state}
          </Txt>
        </View>
        <Icon size={17} color={colors.ink} />
      </Pressable>
      {open && (
        <View style={{ paddingVertical: 14, gap: 18 }}>
          <PhotoPicker
            photo={g}
            size={150}
            save={(picture) =>
              send(
                path + "/photo",
                picture ? "POST" : "DELETE",
                picture ?? {},
              ).finally(reload)
            }
          >
            <Txt kind="helper" tone="dim">
              Private on upload
            </Txt>
          </PhotoPicker>
          {/* A new photo needs a new permission. */}
          <Edit
            key={g.name + String(g.photoPublic) + g.photoUrl}
            guest={g}
            path={path}
            reload={reload}
          />
          <Button onPress={toggle}>Close</Button>
        </View>
      )}
    </View>
  );
}

function Edit({
  guest: g,
  path,
  reload,
}: {
  guest: Guest;
  path: string;
  reload: () => Promise<void>;
}) {
  const { submit, busy, error, fail } = useSave();
  const [name, type] = useState(g.name);
  // Only a permission that was changed here is sent, so another organizer's
  // decision stays.
  const [choice, allow] = useState<boolean>();
  const shared = choice ?? g.photoPublic;
  return (
    <View>
      <Field
        label="Guest name"
        editable={!busy}
        value={name}
        onChangeText={(text) => {
          type(text);
          fail("");
        }}
      />
      {g.photoUrl && (
        <Toggle
          label="I have permission to show this photo publicly"
          value={shared}
          disabled={busy}
          change={allow}
        />
      )}
      <View style={{ gap: 12, marginTop: 12 }}>
        {g.photoUrl && !g.photoPublic && (
          <Txt kind="note" tone="dim">
            The tournament page shows this photo after you turn this on and
            save.
          </Txt>
        )}
        {!!error && <Notice>{error}</Notice>}
        <Button
          tone="primary"
          busy={busy}
          onPress={() =>
            name.trim()
              ? void submit(
                  path,
                  {
                    name: name.trim(),
                    ...(g.photoUrl &&
                      choice !== undefined && { photoPublic: choice }),
                    photoUrl: g.photoUrl,
                  },
                  () => {
                    allow(undefined);
                    void reload();
                  },
                  reload,
                  "PATCH",
                )
              : fail("Enter a name.")
          }
        >
          {busy ? "Saving…" : "Save guest"}
        </Button>
      </View>
    </View>
  );
}

function Add({ path, reload }: { path: string; reload: () => Promise<void> }) {
  const { submit, busy, error, fail } = useSave();
  const [name, type] = useState("");
  const [added, note] = useState("");
  return (
    <Section title="Add guest">
      <Field
        label="Player name"
        autoCapitalize="words"
        editable={!busy}
        value={name}
        onChangeText={(text) => {
          type(text);
          note("");
          fail("");
        }}
      />
      <View style={{ gap: 12 }}>
        {!!error && <Notice>{error}</Notice>}
        {!!added && <Notice>{added} is added.</Notice>}
        <Button
          tone="primary"
          busy={busy}
          onPress={() => {
            const chosen = name.trim();
            if (!chosen) return fail("Enter a name.");
            void submit(
              path,
              { name: chosen },
              () => {
                note(chosen);
                type("");
                void reload();
              },
              reload,
            );
          }}
        >
          {busy ? "Adding…" : "Add guest"}
        </Button>
        <Notice>
          Select a player to add a photo. Photos start private and need
          permission before sharing.
        </Notice>
      </View>
    </Section>
  );
}
