import { router, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Share, View } from "react-native";
import { refresh as refreshAccount, send } from "./account";
import { site } from "./api";
import {
  Part,
  Overs,
  oversOf,
  oversProblem,
  Select,
  Task,
  useSave,
  type DeskProps,
} from "./deskParts";
import { EntryRow } from "./Entries";
import { Field } from "./forms";
import { ChevronRight, Images, Plus, Settings as Gear } from "./icons";
import { PhotoPicker } from "./PhotoPicker";
import { Schedule } from "./Schedule";
import {
  formats,
  labels,
  plainName,
  type Summary,
  type Tournament,
} from "./shared";
import { useSubmit } from "./submit";
import { useTheme } from "./theme";
import { Button, Card, Mark, Notice, Section, Txt } from "./ui";
import { plural } from "./words";

const formatOptions = formats.map((f) => [f, labels[f]] as const);
type Format = Summary["format"];

export function NewTournament() {
  const { submit, busy, error, fail } = useSubmit(
    "Connection lost. Your entries are still here. Try again.",
  );
  const [name, type] = useState("");
  const [format, choose] = useState<Format>("league");
  const [overs, count] = useState("5");
  const [checked, check] = useState(false);
  const create = () => {
    check(true);
    if (!name.trim() || !oversOf(overs))
      return fail("Check the fields marked in red.");
    void submit(
      "/tournaments",
      { name: name.trim(), overs: oversOf(overs), format },
      ({ id }) => {
        type("");
        check(false);
        // The new role is part of the account.
        void refreshAccount();
        router.navigate(`/tournaments/${id}`);
      },
    );
  };
  return (
    <Part icon={Plus} title="New tournament">
      <Field
        label="Tournament name"
        placeholder="e.g. Marina Cup"
        editable={!busy}
        value={name}
        error={checked && !name.trim() ? "Enter a name." : undefined}
        onChangeText={(text) => {
          type(text);
          fail("");
        }}
      />
      <Select
        label="Format"
        busy={busy}
        value={format}
        options={formatOptions}
        change={(f) => choose(f as Format)}
      />
      <Overs
        label="Overs"
        value={overs}
        busy={busy}
        error={checked && !oversOf(overs) ? oversProblem : undefined}
        change={(text) => {
          count(text);
          fail("");
        }}
      />
      <View style={{ gap: 12 }}>
        <Txt kind="note" tone="dim">
          Schedule fixtures manually and share a registration link with players
          and teams.
        </Txt>
        {!!error && <Notice>{error}</Notice>}
        <Button tone="primary" busy={busy} onPress={create}>
          {busy ? "Creating…" : "Create tournament"}
        </Button>
      </View>
    </Part>
  );
}

export function Desk(props: DeskProps) {
  const { t, refresh } = props;
  const { submit, busy, error } = useSave();
  const pending = t.entries.filter((e) => e.status === "pending").length;
  const entries = [...t.entries].sort(
    (a, b) => Number(b.status === "pending") - Number(a.status === "pending"),
  );
  // Leave the last decision visible for confirmation until the next visit.
  const had = useRef(false);
  had.current ||= pending > 0;
  return (
    <Section title="Organizer desk">
      <Card style={{ padding: 16 }}>
        <View style={{ gap: 12, marginBottom: 16 }}>
          <Button
            tone="primary"
            onPress={() => router.push(`/people/${t.id}` as Href)}
          >
            Players and teams
          </Button>
          <ShareLink id={t.id} />
          <Button
            busy={busy}
            onPress={() =>
              void submit(
                "/tournaments/" + t.id + "/open",
                { open: !t.open },
                () => void refresh(),
                refresh,
              )
            }
          >
            {busy
              ? "Updating…"
              : t.open
                ? "Close registration"
                : "Reopen registration"}
          </Button>
          <Button onPress={() => router.push(`/guests/${t.id}` as Href)}>
            Manage guest photos
          </Button>
          {!!error && <Notice>{error}</Notice>}
        </View>
        <Schedule {...props} />
        <Logos {...props} />
        <Settings {...props} />
        <Part
          key={String(had.current)}
          open={had.current}
          title={`Review entries · ${pending} pending`}
        >
          {entries.length ? (
            entries.map((e) => <EntryRow {...props} entry={e} key={e.id} />)
          ) : (
            <Txt kind="note" tone="dim">
              Add them under Players and teams, or share the registration link.
            </Txt>
          )}
        </Part>
      </Card>
    </Section>
  );
}

function ShareLink({ id }: { id: string }) {
  const link = site + "/register/" + id;
  const [shown, show] = useState(false);
  return (
    <>
      <Button
        onPress={() =>
          void Share.share({ message: link }).catch(() => show(true))
        }
      >
        Share registration link
      </Button>
      {shown && (
        <Txt kind="note" selectable>
          {link}
        </Txt>
      )}
    </>
  );
}

type Values = { name: string; format: Format; overs: string };
function Settings({ t, refresh }: DeskProps) {
  const { submit, busy, error, fail } = useSave();
  const [saved, mark] = useState(false);
  const [deleting, ask] = useState(false);
  const [checked, check] = useState(false);
  const now: Values = { name: t.name, format: t.format, overs: "" + t.overs };
  // Only what was typed here. Another organizer's change shows in the rest.
  const [typed, edit] = useState<Partial<Values>>({});
  const shown = { ...now, ...typed };
  useEffect(() => {
    edit((old) => {
      const left = Object.entries(old).filter(
        ([key, v]) => v !== now[key as keyof Values],
      );
      return left.length === Object.keys(old).length
        ? old
        : Object.fromEntries(left);
    });
  }, [t.name, t.format, t.overs]);
  const set = (change: Partial<Values>) => {
    mark(false);
    fail("");
    edit((old) => ({ ...old, ...change }));
  };
  const save = () => {
    check(true);
    const name = shown.name.trim();
    const overs = oversOf(shown.overs);
    if (!name || !overs) return fail("Check the fields marked in red.");
    const changed = {
      ...(name !== now.name && { name }),
      ...(shown.format !== now.format && { format: shown.format }),
      ...(overs !== t.overs && { overs }),
    };
    if (!Object.keys(changed).length) return mark(true);
    void submit(
      "/tournaments/" + t.id,
      changed,
      () => {
        edit((old) => ({ ...old, ...(old.name && { name }) }));
        mark(true);
        void refresh();
      },
      refresh,
    );
  };
  return (
    <Part icon={Gear} title="Tournament settings">
      <Field
        label="Tournament name"
        editable={!busy}
        value={shown.name}
        error={checked && !shown.name.trim() ? "Enter a name." : undefined}
        onChangeText={(name) => set({ name })}
      />
      <Select
        label="Format"
        busy={busy}
        value={shown.format}
        options={formatOptions}
        change={(f) => set({ format: f as Format })}
      />
      <Overs
        label="Default overs"
        value={shown.overs}
        busy={busy}
        error={checked && !oversOf(shown.overs) ? oversProblem : undefined}
        change={(overs) => set({ overs })}
      />
      <View style={{ gap: 12 }}>
        <Txt kind="helper" tone="dim">
          New matches use this number. Matches already scheduled keep theirs.
        </Txt>
        {!!error && <Notice>{error}</Notice>}
        {saved && <Notice>Settings saved</Notice>}
        <Button tone="primary" busy={busy} onPress={save}>
          {busy ? "Saving…" : "Save settings"}
        </Button>
        {t.canDelete &&
          (deleting ? (
            <DeleteTournament
              t={t}
              refresh={refresh}
              close={() => ask(false)}
            />
          ) : (
            <Button tone="danger" onPress={() => ask(true)}>
              Delete tournament
            </Button>
          ))}
      </View>
    </Part>
  );
}

function DeleteTournament({
  t,
  refresh,
  close,
}: DeskProps & { close: () => void }) {
  const { colors } = useTheme();
  const { submit, busy, error, fail } = useSave();
  const [name, type] = useState("");
  const played = t.fixtures.filter((f) => f.started).length;
  return (
    <Task
      title="Delete tournament?"
      about={t.name}
      error={error}
      yes="Delete tournament"
      working="Deleting…"
      no="Keep tournament"
      danger
      busy={busy}
      close={close}
      onYes={() =>
        plainName(name) === plainName(t.name)
          ? void submit(
              "/tournaments/" + t.id,
              { name },
              () => {
                void refreshAccount();
                router.dismissTo("/tournaments");
              },
              refresh,
              "DELETE",
            )
          : fail("Type the current name of the tournament to delete it.")
      }
    >
      <Txt color={colors.danger}>
        This removes {plural(t.teams.length, "team")},{" "}
        {plural(t.players.length, "player")} and{" "}
        {plural(t.fixtures.length, "match", "matches")}
        {played > 0 && ", " + played + " with a score"}
        {t.auction && ", and the auction"}. Players lose these matches from
        their statistics. It cannot be undone.
      </Txt>
      <Field
        label={"Type “" + t.name + "” to confirm"}
        autoComplete="off"
        autoCorrect={false}
        editable={!busy}
        value={name}
        onChangeText={(text) => {
          type(text);
          fail("");
        }}
      />
    </Task>
  );
}

// The tournament first, then each approved team. Franchises in an auction are
// these same teams, so their logos follow them into the room.
function Logos({ t, refresh }: DeskProps) {
  const { colors } = useTheme();
  const [open, toggle] = useState("");
  const path = "/tournaments/" + t.id;
  const owners: (Pick<Tournament, "id" | "name" | "logoUrl"> & {
    path: string;
    what: string;
  })[] = [
    { ...t, path, what: "Tournament" },
    ...t.teams.map((team) => ({
      ...team,
      path: path + "/teams/" + team.id,
      what: "Team",
    })),
  ];
  return (
    <Part icon={Images} title="Logos">
      <Txt kind="note" tone="dim">
        Everyone can see these logos. Use only logos you may share.
      </Txt>
      {owners.map((o, i) => (
        <View
          key={o.id}
          style={{ borderBottomWidth: 1, borderBottomColor: colors.line }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              o.name + ", " + (o.logoUrl ? "Change logo" : "Add logo")
            }
            accessibilityState={{ expanded: open === o.id }}
            aria-expanded={open === o.id}
            onPress={() => toggle(open === o.id ? "" : o.id)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 58,
              paddingVertical: 8,
            }}
          >
            <Mark
              name={o.name}
              index={i ? i - 1 : undefined}
              logo={o.logoUrl}
              size={30}
            />
            <View style={{ flex: 1 }}>
              <Txt kind="nav">{o.name}</Txt>
              <Txt kind="caption" tone="dim">
                {o.what} · {o.logoUrl ? "Change logo" : "Add logo"}
              </Txt>
            </View>
            <ChevronRight size={16} color={colors.dim} />
          </Pressable>
          {open === o.id && (
            <View style={{ paddingVertical: 14 }}>
              <PhotoPicker
                noun="logo"
                size={110}
                photo={{ name: o.name, photoUrl: o.logoUrl }}
                save={(picture) =>
                  send(
                    o.path + "/logo",
                    picture ? "POST" : "DELETE",
                    picture ?? {},
                  ).finally(refresh)
                }
              >
                <Txt kind="helper" tone="dim">
                  Shown publicly
                </Txt>
              </PhotoPicker>
            </View>
          )}
        </View>
      ))}
    </Part>
  );
}
