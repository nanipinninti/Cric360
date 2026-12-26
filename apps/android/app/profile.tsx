import { router, useNavigation, usePreventRemove } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { saveProfile, useAccount } from "../src/account";
import { message } from "../src/api";
import { Ask, Field, Mine, Toggle } from "../src/forms";
import { Camera, Minus, Plus } from "../src/icons";
import { styles, type Profile } from "../src/shared";
import { useTheme } from "../src/theme";
import {
  Button,
  Chips,
  Crumbs,
  LinkRow,
  Notice,
  Screen,
  Section,
  Title,
  Txt,
} from "../src/ui";

export default function ProfilePage() {
  const { owner } = useAccount();
  return (
    <Screen>
      <Crumbs to="/settings" label="Back" />
      <Mine>
        {(me) => (
          <Editor key={owner!.id} profile={me.profile} name={owner!.name} />
        )}
      </Mine>
    </Screen>
  );
}

const blank = {
  name: "",
  nickname: "",
  location: "",
  batting: "",
  bowling: "",
  playingRole: "",
  jersey: "",
  dob: "",
  visible: true,
  photoPublic: true,
};
type Draft = typeof blank;
const draftOf = (profile: Profile | null, name: string): Draft => {
  if (!profile) return { ...blank, name };
  const { photoUrl: _, ...rest } = profile;
  return { ...blank, ...rest };
};
// People type a birth date day first. The server keeps year-month-day.
const shown = (dob: string) => dob.split("-").reverse().join("/");
function birthday(text: string): string | undefined {
  if (!text) return "";
  const [d, m, y] = text.split("/");
  const dob = [y, m, d].join("-");
  const date = new Date(dob);
  return /^\d{4}-\d\d-\d\d$/.test(dob) &&
    !isNaN(+date) &&
    date <= new Date() &&
    date.toISOString().slice(0, 10) === dob
    ? dob
    : undefined;
}
const slashes = (text: string) =>
  [/^\d{1,2}/, /^\d{2}(\d{1,2})/, /^\d{4}(\d{1,4})/]
    .map((part) => {
      const found = text.replace(/\D/g, "").match(part);
      return found?.[1] ?? found?.[0];
    })
    .filter(Boolean)
    .join("/");

function Editor({ profile, name }: { profile: Profile | null; name: string }) {
  const [saved, keep] = useState(() => draftOf(profile, name));
  const [draft, edit] = useState(saved);
  const [born, type] = useState(shown(saved.dob));
  const [problem, point] = useState<{ name?: string; dob?: string }>({});
  const [state, mark] = useState<"" | "saving" | "saved">("");
  const [error, fail] = useState("");
  const change = (part: Partial<Draft>) => {
    edit((d) => ({ ...d, ...part }));
    mark("");
  };
  const dirty =
    born !== shown(saved.dob) ||
    (Object.keys(blank) as (keyof Draft)[]).some((k) => draft[k] !== saved[k]);

  // Changes from the website appear, unless this form has its own.
  const incoming = JSON.stringify(draftOf(profile, name));
  const last = useRef(incoming);
  useEffect(() => {
    if (last.current === incoming || dirty) return;
    last.current = incoming;
    const next: Draft = JSON.parse(incoming);
    keep(next);
    edit(next);
    type(shown(next.dob));
  }, [incoming, dirty]);

  const navigation = useNavigation();
  const [leaving, leave] =
    useState<Parameters<typeof navigation.dispatch>[0]>();
  const [free, release] = useState(false);
  usePreventRemove(dirty && !free, ({ data }) => leave(data.action));
  // Leave only after the guard above is really gone, or it asks again.
  useEffect(() => {
    if (free && leaving) navigation.dispatch(leaving);
  }, [free, leaving, navigation]);

  async function save() {
    const dob = birthday(born);
    const wrong = {
      name: draft.name.trim() ? undefined : "Enter your name.",
      dob:
        dob === undefined
          ? "Enter the date as day/month/year, like 25/08/1998."
          : undefined,
    };
    point(wrong);
    if (wrong.name || wrong.dob) {
      fail("Check the fields marked in red.");
      return;
    }
    mark("saving");
    fail("");
    const next = { ...draft, dob: dob! };
    try {
      await saveProfile(next);
      keep(next);
      edit(next);
      type(shown(next.dob));
      mark("saved");
    } catch (e) {
      mark("");
      fail(message(e));
    }
  }
  return (
    <>
      <Title
        label="Players"
        title={profile ? "Edit profile" : "Create player profile"}
        detail={profile?.name || "Only your name is required."}
      />
      {profile && (
        <LinkRow
          icon={Camera}
          title="Player photo"
          detail={
            !profile.photoUrl
              ? "Add a photo"
              : profile.visible && profile.photoPublic
                ? "Public"
                : "Private"
          }
          onPress={() => router.navigate("/photo")}
        />
      )}
      <View style={{ height: 18 }} />
      <Field
        label="Full name"
        autoComplete="name"
        value={draft.name}
        error={problem.name}
        onChangeText={(name) => {
          change({ name });
          point((p) => ({ ...p, name: undefined }));
        }}
      />
      <Field
        label="Nickname"
        value={draft.nickname}
        onChangeText={(nickname) => change({ nickname })}
      />
      <Field
        label="Location"
        value={draft.location}
        onChangeText={(location) => change({ location })}
      />
      <Jersey value={draft.jersey} change={(jersey) => change({ jersey })} />
      <Field
        label="Date of birth (private)"
        placeholder="DD/MM/YYYY"
        inputMode="numeric"
        maxLength={10}
        value={born}
        error={problem.dob}
        onChangeText={(text) => {
          // Removing a slash should not put it straight back.
          type(text.length < born.length ? text : slashes(text));
          point((p) => ({ ...p, dob: undefined }));
          mark("");
        }}
      />
      <Section title="Cricket">
        {styles.map(([key, label, options]) => (
          <View key={key} style={{ gap: 10, marginBottom: 20 }}>
            <Txt kind="nav">{label}</Txt>
            <Chips
              form
              label={label}
              options={[
                ["", "Not specified"] as const,
                ...Array.from(new Set<string>([...options, saved[key]]))
                  .filter(Boolean)
                  .map((o) => [o, o] as const),
              ]}
              value={draft[key]}
              change={(value) => change({ [key]: value })}
            />
          </View>
        ))}
      </Section>
      <Section title="Privacy">
        <Sharing draft={draft} change={change} />
      </Section>
      <View style={{ gap: 14, marginTop: 24 }}>
        {!!error && <Notice>{error}</Notice>}
        <Button
          tone="primary"
          busy={state === "saving"}
          onPress={() => void save()}
        >
          {state === "saving"
            ? "Saving…"
            : profile
              ? "Save changes"
              : "Create profile"}
        </Button>
        {state === "saved" && (
          <Txt tone="good" accessibilityLiveRegion="polite">
            Player profile saved.
          </Txt>
        )}
      </View>
      {leaving && !free && (
        <Ask
          title="Discard profile changes?"
          detail="Your edits have not been saved."
          no="Keep editing"
          yes="Discard changes"
          onNo={() => leave(undefined)}
          onYes={() => release(true)}
        />
      )}
    </>
  );
}

export function Sharing({
  draft,
  change,
}: {
  draft: { visible: boolean; photoPublic: boolean };
  change: (part: { visible?: boolean; photoPublic?: boolean }) => void;
}) {
  return (
    <>
      <Toggle
        label="Show my public player profile"
        value={draft.visible}
        change={(visible) => change({ visible })}
      />
      <Toggle
        label="Show my photo on my profile, and in tournaments I join"
        disabled={!draft.visible}
        value={draft.visible && draft.photoPublic}
        change={(photoPublic) => change({ photoPublic })}
      />
      <Txt kind="note" tone="dim" style={{ marginTop: 12 }}>
        Organizers can find a public profile and add it to their tournament. You
        are told, and you can leave.
      </Txt>
    </>
  );
}

function Jersey({
  value,
  change,
}: {
  value: string;
  change: (value: string) => void;
}) {
  const { colors } = useTheme();
  const n = parseInt(value) || 0;
  const step = (by: number) =>
    change(String(Math.min(999, Math.max(0, n + by))));
  const button = (
    label: string,
    Icon: typeof Plus,
    by: number,
    off: boolean,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={() => step(by)}
      style={{
        width: 48,
        height: 48,
        borderRadius: 11,
        borderWidth: 1,
        borderColor: colors.edge,
        alignItems: "center",
        justifyContent: "center",
        opacity: off ? 0.5 : 1,
      }}
    >
      <Icon size={17} color={colors.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Field
          label="Jersey number"
          inputMode="numeric"
          maxLength={3}
          value={value}
          onChangeText={(text) => change(text.replace(/\D/g, ""))}
        />
      </View>
      <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
        {button("Decrease jersey number", Minus, -1, n <= 0)}
        {button("Increase jersey number", Plus, 1, n >= 999)}
      </View>
    </View>
  );
}
