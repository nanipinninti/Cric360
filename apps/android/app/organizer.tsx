import { router, type Href } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { refresh, useAccount } from "../src/account";
import { useSave } from "../src/deskParts";
import { Field, Mine } from "../src/forms";
import type { Me } from "../src/shared";
import {
  Button,
  Crumbs,
  LinkRow,
  Notice,
  Screen,
  Section,
  Title,
  Txt,
} from "../src/ui";

export default function OrganizerPage() {
  const { owner } = useAccount();
  const [refreshing, spin] = useState(false);
  const reload = async () => {
    spin(true);
    await refresh();
    spin(false);
  };
  return (
    <Screen remote={owner ? { reload, refreshing } : undefined}>
      <Crumbs to="/settings" label="Back" />
      <Mine>{(me) => <Access key={owner!.id} me={me} />}</Mine>
    </Screen>
  );
}

function Access({ me }: { me: Me }) {
  const { error } = useAccount();
  const app = me.application;
  const approved = me.roles.some((r) => r.role === "organizer");
  return (
    <>
      <Title
        label="Organizer"
        title={
          approved
            ? "Organizer access"
            : app?.status === "pending"
              ? "Under review"
              : "Organizer request"
        }
        detail="Verified Cric360 organizers"
      />
      <View style={{ gap: 14 }}>
        {!!error && <Notice>Showing the last update. {error}</Notice>}
        {app && (
          <Notice>
            {"Your request · " + app.status + "\n" + app.reason}
            {!!app.note && "\nReview note · " + app.note}
          </Notice>
        )}
        {!approved && (!app || app.status === "rejected") && <Request />}
        {approved && (
          <>
            <Button
              tone="primary"
              onPress={() => router.navigate("/tournaments")}
            >
              Tournaments
            </Button>
            <LinkRow
              title="Manage guests"
              onPress={() => router.navigate("/guests" as Href)}
            />
          </>
        )}
        {app?.status === "pending" && (
          <Button onPress={() => router.navigate("/")}>Back to matchday</Button>
        )}
      </View>
    </>
  );
}

const about = ["Organizer", "Community", "City"] as const;
function Request() {
  const { submit, busy, error, fail } = useSave();
  const [parts, edit] = useState({ Organizer: "", Community: "", City: "" });
  const [details, type] = useState("");
  const [wrong, point] = useState(false);
  // The account is read again before the form can be used a second time.
  const [sent, mark] = useState(false);
  return (
    <Section title="About the event">
      {about.map((label) => (
        <Field
          key={label}
          label={label}
          editable={!busy}
          value={parts[label]}
          onChangeText={(text) => {
            edit((old) => ({ ...old, [label]: text }));
            fail("");
          }}
        />
      ))}
      <Field
        label="Event details"
        placeholder="Tell us about your competition"
        multiline
        numberOfLines={3}
        maxLength={500}
        editable={!busy}
        value={details}
        error={wrong ? "Tell us about the event." : undefined}
        onChangeText={(text) => {
          type(text);
          point(false);
          fail("");
        }}
      />
      <View style={{ gap: 12 }}>
        <Notice>
          Only you and Cric360 administrators can view this request.
        </Notice>
        {!!error && <Notice>{error}</Notice>}
        <Button
          tone="primary"
          busy={busy || sent}
          onPress={() => {
            if (!details.trim()) return point(true);
            void submit(
              "/applications",
              {
                reason: [...about.map((k) => parts[k]), details]
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .join(" · "),
              },
              () => {
                mark(true);
                void refresh().then(() => mark(false));
              },
              refresh,
            );
          }}
        >
          {busy || sent ? "Sending…" : "Request verification"}
        </Button>
      </View>
      <Txt kind="helper" tone="dim" style={{ marginTop: 12 }}>
        You get an update when it has been reviewed.
      </Txt>
    </Section>
  );
}
