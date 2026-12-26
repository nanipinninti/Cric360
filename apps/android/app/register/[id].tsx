import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useAccount } from "../../src/account";
import { Field, Toggle } from "../../src/forms";
import { useRemote } from "../../src/remote";
import { emptyRoster, Roster, rosterNames, type Row } from "../../src/Roster";
import { description, rosterErrors, type Tournament } from "../../src/shared";
import { useSubmit } from "../../src/submit";
import {
  Button,
  Chips,
  Crumbs,
  LinkRow,
  Loaded,
  Notice,
  Screen,
  TextLink,
  Title,
  Txt,
} from "../../src/ui";

export default function Register() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner } = useAccount();
  const cup = useRemote<Tournament>(
    "/tournaments/" + encodeURIComponent(id),
    15_000,
  );
  return (
    <Screen>
      <Crumbs to={`/tournaments/${id}`} label="Back" />
      <Loaded remote={cup} what="tournament">
        {(t) => (
          <Signup key={owner?.id ?? ""} t={t} reload={() => cup.reload()} />
        )}
      </Loaded>
    </Screen>
  );
}

export const registered = (entry: Tournament["mine"][number]) =>
  (entry.kind === "team"
    ? `Your team ${entry.name} is registered. `
    : `You are registered as ${entry.name}. `) +
  (entry.status === "approved"
    ? "The organizer has approved it."
    : "It is waiting for the organizer's approval.");

function Signup({ t, reload }: { t: Tournament; reload: () => void }) {
  const { owner, session, me } = useAccount();
  const { submit, busy, error, fail, uncertain } = useSubmit();
  // An organizer adds one after another, and needs nobody's approval.
  const { manager } = t;
  const [kind, choose] = useState<"player" | "team">("player");
  const team = kind === "team";
  const [name, type] = useState(
    manager ? "" : (owner?.name ?? "").slice(0, 50),
  );
  const [teamName, typeTeam] = useState("");
  const [rows, list] = useState<Row[]>(emptyRoster);
  const [email, typeEmail] = useState("");
  const [link, count] = useState(false);
  const [wrong, point] = useState<{ name?: string; email?: string }>({});
  const [sent, confirm] = useState<"player" | "team">();
  const [added, note] = useState("");
  const blocked = !t.open && !manager;
  const mine = manager ? undefined : t.mine.find((e) => e.kind === kind);
  const endpoint = "/tournaments/" + t.id + "/entries";
  const touch = () => {
    fail("");
    note("");
    point({});
  };
  const back = (
    <Button
      onPress={() =>
        router.canGoBack()
          ? router.back()
          : router.replace(`/tournaments/${t.id}`)
      }
    >
      View tournament
    </Button>
  );
  const finish = (kind: "player" | "team", what: string) => {
    void reload();
    if (!manager) return confirm(kind);
    note(what);
    type("");
    typeTeam("");
    list(emptyRoster);
    count(false);
  };
  function send() {
    const chosen = (team ? teamName : name).trim();
    const address = email.trim();
    const problems = {
      name: chosen ? undefined : team ? "Enter a team name." : "Enter a name.",
      email:
        owner || manager || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)
          ? undefined
          : "Enter an email address, like name@example.com.",
    };
    point(problems);
    note("");
    if (
      problems.name ||
      problems.email ||
      (team && rosterErrors(rows, true).some(Boolean))
    ) {
      fail("Check the fields marked in red.");
      return;
    }
    void submit(
      endpoint,
      {
        kind,
        name: chosen,
        ...(owner ? {} : { email: address }),
        players: team ? rosterNames(rows) : [],
        ...(!team && link ? { link: true } : {}),
      },
      () => finish(kind, chosen),
    );
  }

  if (sent)
    return (
      <>
        <Title label="Competition" title="Entry submitted" detail={t.name} />
        <View style={{ gap: 16 }}>
          <Notice>Your {sent} entry is awaiting organizer review.</Notice>
          {back}
        </View>
        {sent === "player" && link && !me?.profile?.photoUrl && (
          <LinkRow
            title="Add your player photo"
            detail="The organizer and the auction can show it"
            onPress={() => router.navigate("/photo")}
          />
        )}
      </>
    );
  return (
    <>
      <Title
        label="Competition"
        title={manager ? "Add players and teams" : "Tournament registration"}
        detail={t.name + " · " + description(t)}
      />
      {blocked && (
        <View style={{ gap: 14 }}>
          <Notice>Registration closed</Notice>
          {t.mine.map((e) => (
            <Notice key={e.id}>{registered(e)}</Notice>
          ))}
          {uncertain && (
            <>
              <Txt>
                Your last submission was not confirmed. Check whether it arrived
                before registration closed.
              </Txt>
              {!!error && <Notice>{error}</Notice>}
              <Button
                tone="primary"
                busy={busy}
                onPress={() =>
                  void submit(endpoint, uncertain, () => finish(kind, ""))
                }
              >
                {busy ? "Checking…" : "Check submission"}
              </Button>
            </>
          )}
          {back}
        </View>
      )}
      {!blocked && (
        <View style={{ gap: 16 }}>
          {manager && t.auction && (
            <Notice>
              The auction is already set up. Players and teams added now will
              not be part of it.
            </Notice>
          )}
          <Chips
            form
            label="Registration type"
            options={[
              ["player", "Player entry"],
              ["team", "Team entry"],
            ]}
            value={kind}
            change={(next) => {
              if (busy) return;
              choose(next);
              touch();
            }}
          />
          {mine ? (
            <>
              <Notice>
                {registered(mine)} If something is wrong, contact the organizer.
              </Notice>
              {back}
            </>
          ) : (
            <View>
              <Txt kind="note" tone="dim" style={{ marginBottom: 16 }}>
                {manager
                  ? "They join the tournament at once, without an email or approval. Names can appear publicly."
                  : (owner ? "" : "No account required. ") +
                    "Use display names only. Approved team and player names can appear publicly."}
              </Txt>
              {team ? (
                <>
                  <Field
                    label="Team name"
                    maxLength={50}
                    editable={!busy}
                    value={teamName}
                    error={wrong.name}
                    onChangeText={(text) => {
                      typeTeam(text);
                      touch();
                    }}
                  />
                  <Roster
                    rows={rows}
                    locked={busy}
                    change={(next) => {
                      list(next);
                      touch();
                    }}
                  />
                </>
              ) : (
                <>
                  <Field
                    label="Display name"
                    maxLength={50}
                    editable={!busy}
                    value={name}
                    error={wrong.name}
                    onChangeText={(text) => {
                      type(text);
                      touch();
                    }}
                  />
                  {owner && (
                    <>
                      <Toggle
                        label={
                          (manager ? "This is me. " : "") +
                          "Count these matches in my player statistics"
                        }
                        value={link && !!me?.profile}
                        disabled={busy || !me?.profile}
                        change={(on) => {
                          count(on);
                          touch();
                        }}
                      />
                      {me && !me.profile && (
                        <TextLink onPress={() => router.navigate("/profile")}>
                          Create a player profile first
                        </TextLink>
                      )}
                    </>
                  )}
                </>
              )}
              <View style={{ gap: 14, marginTop: 20 }}>
                {!manager &&
                  (owner ? (
                    <Txt kind="note" tone="dim">
                      Registering with{" "}
                      {session?.demo ? "a demo account" : session?.user?.email}.
                      Only the organizer sees it.
                    </Txt>
                  ) : (
                    <View>
                      <Field
                        label="Email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={254}
                        editable={!busy}
                        value={email}
                        error={wrong.email}
                        onChangeText={(text) => {
                          typeEmail(text);
                          touch();
                        }}
                      />
                      <Txt kind="note" tone="dim">
                        The organizer uses this address to review your entry. It
                        stays private. If you sign in first, you do not need to
                        type it.
                      </Txt>
                      <TextLink onPress={() => router.navigate("/signin")}>
                        Sign in
                      </TextLink>
                    </View>
                  ))}
                {!!error && <Notice>{error}</Notice>}
                {!!added && <Notice>{added} is added.</Notice>}
                <Button tone="primary" busy={busy} onPress={send}>
                  {busy
                    ? manager
                      ? "Adding…"
                      : "Submitting…"
                    : (manager ? "Add " : "Register ") + kind}
                </Button>
              </View>
            </View>
          )}
        </View>
      )}
    </>
  );
}
