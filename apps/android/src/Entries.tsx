import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { message, request } from "./api";
import { Select, Task, useSave, type DeskProps } from "./deskParts";
import { Choice, Field } from "./forms";
import { Names } from "./MatchTools";
import { Roster, rosterNames, type Row } from "./Roster";
import {
  addProblem,
  leaderNames,
  leadersOf,
  playingRoles,
  removable,
  rosterErrors,
  squadList,
  type Entry,
  type Leaders,
  type Person,
  type Tournament,
} from "./shared";
import { useTheme } from "./theme";
import { Avatar, Button, Fold, Mark, Notice, TextLink, Txt } from "./ui";
import { plural } from "./words";

type Job = "players" | "name" | "role" | "remove";
export function EntryRow({
  entry,
  t,
  refresh,
  place,
  kept = false,
}: DeskProps & {
  entry: Entry;
  // After an auction: the team this player is in, and how to change it.
  place?: { text: string; change?: () => void; team: boolean };
  // Part of the auction's record, so it cannot be removed.
  kept?: boolean;
}) {
  const { colors } = useTheme();
  const { busy, error, submit } = useSave();
  const [decision, decide] = useState<Entry["status"]>();
  const [job, open] = useState<Job>();
  const { id, kind, name, email, players } = entry;
  const status = decision ?? entry.status;
  const team = kind === "team";
  const close = () => open(undefined);
  const count = plural(players.length, "player");
  return (
    <View
      style={{
        paddingVertical: 12,
        gap: 4,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {team ? (
          <Mark
            name={name}
            logo={t.teams.find((x) => x.id === id)?.logoUrl}
            size={34}
          />
        ) : (
          <Avatar name={name} photo={entry.photoUrl} />
        )}
        <View style={{ flex: 1 }}>
          <Txt kind="caption" tone="dim">
            {team
              ? "Team"
              : [
                  t.categories.find((c) => c.id === entry.categoryId)?.name ??
                    "Player",
                  entry.playingRole,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </Txt>
          <Txt kind="card">{name}</Txt>
          {place && (
            <Txt kind="helper" tone="dim">
              {place.text}
            </Txt>
          )}
          {email && (
            <Txt kind="helper" tone="dim">
              {email}
            </Txt>
          )}
        </View>
        {status !== "pending" && (
          <Txt kind="caption" tone={status === "approved" ? "good" : "dim"}>
            {status === "approved" ? "Approved" : email ? "Rejected" : "Left"}
          </Txt>
        )}
      </View>
      {players.length > 0 && (
        <Fold
          label={`Squad of ${name}, ${count}`}
          open={status === "pending"}
          head={
            <Txt kind="helper" tone="dim">
              Squad · {count}
            </Txt>
          }
        >
          <Names list={players} />
        </Fold>
      )}
      {job === "name" ? (
        <Rename {...{ entry, t, refresh, close }} />
      ) : job === "role" ? (
        <PlayingRole {...{ entry, t, refresh, close }} />
      ) : job === "remove" ? (
        <RemoveEntry {...{ entry, t, refresh, close }} />
      ) : job === "players" ? (
        <TeamPlayers {...{ entry, t, refresh, close }} />
      ) : (
        <>
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 22 }}
          >
            {place?.change && (
              <TextLink
                label={
                  (place.team ? "Change team of " : "Put in a team, ") + name
                }
                onPress={place.change}
              >
                {place.team ? "Change team" : "Put in a team"}
              </TextLink>
            )}
            {team && status !== "rejected" && !t.auction && (
              <TextLink
                label={
                  (players.length ? "Edit" : "Add") + " players of " + name
                }
                onPress={() => open("players")}
              >
                {players.length ? "Edit players" : "Add players"}
              </TextLink>
            )}
            {status !== "rejected" && !t.auctionRuns && (
              <TextLink label={"Rename " + name} onPress={() => open("name")}>
                Rename
              </TextLink>
            )}
            {!team && status !== "rejected" && (
              <TextLink
                label={"Playing role of " + name}
                onPress={() => open("role")}
              >
                Playing role
              </TextLink>
            )}
            {!kept && removable(t, { status, email }) && (
              <TextLink label={"Remove " + name} onPress={() => open("remove")}>
                Remove
              </TextLink>
            )}
          </View>
          {status === "pending" && (
            <View style={{ flexDirection: "row", gap: 12 }}>
              {(["approved", "rejected"] as const).map((s) => (
                <Button
                  key={s}
                  tone={s === "approved" ? "primary" : "secondary"}
                  label={(s === "approved" ? "Approve " : "Reject ") + name}
                  style={{ flex: 1 }}
                  busy={busy}
                  onPress={() =>
                    void submit(
                      `/tournaments/${t.id}/entries/${id}/review`,
                      { status: s },
                      () => {
                        decide(s);
                        void refresh();
                      },
                      refresh,
                    )
                  }
                >
                  {s === "approved" ? "Approve" : "Reject"}
                </Button>
              ))}
            </View>
          )}
        </>
      )}
      {!!error && <Notice>{error}</Notice>}
    </View>
  );
}

// Everyone sees it on the auction stage. The set is something else.
function PlayingRole({
  entry,
  t,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy, clash } = useSave();
  const [seen] = useState(entry.playingRole ?? null);
  const [role, choose] = useState(seen ?? "");
  return (
    <Task
      title="Playing role"
      about={entry.name}
      error={error}
      yes={clash ? "Replace with mine" : "Save role"}
      busy={busy}
      close={close}
      onYes={() =>
        void submit(
          "/tournaments/" + t.id + "/entries/" + entry.id + "/role",
          { role: role || null, seen },
          () => {
            close();
            void refresh();
          },
          refresh,
        )
      }
    >
      <View>
        <Select
          label="How this player plays"
          options={[
            ["", "Not set"],
            ...playingRoles.map((r) => [r, r] as const),
          ]}
          value={role}
          busy={busy}
          change={choose}
        />
        <Txt kind="note" tone="dim">
          Shown on the auction stage. It does not change the auction set of the
          player.
        </Txt>
      </View>
    </Task>
  );
}

function RemoveEntry({
  entry: { id, kind, name },
  t,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy } = useSave();
  return (
    <Task
      title={"Remove " + kind + "?"}
      about={name}
      error={error}
      yes={"Remove " + kind}
      working="Removing…"
      danger
      busy={busy}
      close={close}
      onYes={() =>
        void submit(
          "/tournaments/" + t.id + "/entries/" + id,
          {},
          () => {
            close();
            void refresh();
          },
          refresh,
          "DELETE",
        )
      }
    >
      <Txt>
        {name} leaves this tournament, along with any{" "}
        {kind === "team" ? "player list and logo" : "photo"} added here. This
        cannot be undone.
      </Txt>
    </Task>
  );
}

export function Rename({
  entry,
  t,
  refresh,
  close,
}: DeskProps & {
  entry: Pick<Entry, "id" | "kind" | "name">;
  close: () => void;
}) {
  const { submit, error, busy, fail, clash } = useSave();
  const [seen] = useState(entry.name);
  const [name, type] = useState(entry.name.slice(0, 50));
  return (
    <Task
      title={"Rename " + entry.kind}
      about={entry.name}
      error={error}
      yes={clash ? "Replace with mine" : "Save name"}
      busy={busy}
      close={close}
      onYes={() =>
        name.trim()
          ? void submit(
              "/tournaments/" + t.id + "/entries/" + entry.id + "/name",
              { name: name.trim(), seen },
              () => {
                close();
                void refresh();
              },
              refresh,
            )
          : fail("Enter a name.")
      }
    >
      <View>
        <Field
          label="Name"
          maxLength={50}
          editable={!busy}
          value={name}
          onChangeText={(text) => {
            type(text);
            fail("");
          }}
        />
        <Txt kind="note" tone="dim">
          Matches already scheduled keep the old name.
        </Txt>
      </View>
    </Task>
  );
}

export function TeamPlayers({
  entry,
  t,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy, fail, clash } = useSave();
  const [seen] = useState(entry.players);
  const [rows, set] = useState<Row[]>(() =>
    [...entry.players, "", ""]
      .slice(0, Math.max(2, entry.players.length))
      .map((name, id) => ({ id, name })),
  );
  const change = (next: Row[]) => {
    fail("");
    set(next);
  };
  return (
    <Task
      title="Team players"
      about={entry.name}
      error={error}
      yes={clash ? "Replace with mine" : "Save players"}
      busy={busy}
      close={close}
      onYes={() =>
        rosterErrors(rows, true).some(Boolean)
          ? fail("Check the fields marked in red.")
          : void submit(
              "/tournaments/" + t.id + "/entries/" + entry.id + "/players",
              { players: rosterNames(rows), seen },
              () => {
                close();
                void refresh();
              },
              refresh,
            )
      }
    >
      <Txt kind="note" tone="dim">
        A match needs two players on each side. Matches already scheduled keep
        their players until you update their lineups.
      </Txt>
      <Finder
        t={t}
        create="Add"
        busy={busy}
        pick={async ({ name }) => {
          const problem = addProblem(rows, name);
          if (problem) return problem;
          const empty = rows.find((r) => !r.name.trim());
          change(
            empty
              ? rows.map((r) => (r === empty ? { ...r, name } : r))
              : [...rows, { id: Math.max(...rows.map((r) => r.id)) + 1, name }],
          );
          return "";
        }}
      />
      <Roster rows={rows} locked={busy} change={change} />
    </Task>
  );
}

const roles = Object.keys(leaderNames) as (keyof Leaders)[];
export function TeamLeaders({
  t,
  team,
  refresh,
  close,
}: DeskProps & { team: Tournament["teams"][number]; close: () => void }) {
  const { submit, error, busy, fail, clash } = useSave();
  const [seen] = useState(leadersOf(team));
  const [leaders, set] = useState(seen);
  const squad = squadList(t, team).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Task
      title="Captain and roles"
      about={team.name}
      error={error}
      yes={clash ? "Replace with mine" : "Save"}
      busy={busy}
      close={close}
      onYes={() =>
        void submit(
          "/tournaments/" + t.id + "/entries/" + team.id + "/leaders",
          { ...leaders, seen },
          () => {
            close();
            void refresh();
          },
          refresh,
        )
      }
    >
      <Txt kind="note" tone="dim">
        Everyone sees these next to the players of the team.
      </Txt>
      {roles.map((role) => (
        <Choice
          key={role}
          label={leaderNames[role]}
          value={leaders[role] ?? ""}
          change={(key) => {
            fail("");
            set({ ...leaders, [role]: key || null });
          }}
          options={[
            ["", "Not chosen"] as const,
            ...squad
              .filter(
                (p) =>
                  !(role === "captain" && leaders.viceCaptain === p.key) &&
                  !(role === "viceCaptain" && leaders.captain === p.key),
              )
              .map((p) => [p.key, p.name] as const),
          ]}
        />
      ))}
    </Task>
  );
}

// Lists people the organizer already knows, then public profiles once a name is
// typed. `pick` returns what went wrong, or nothing.
export function Finder({
  t,
  create,
  busy: disabled = false,
  hideAdded = false,
  pick,
  onQuery,
}: {
  t: Tournament;
  create: string;
  busy?: boolean;
  hideAdded?: boolean;
  pick: (person: Pick<Person, "id" | "name">) => Promise<string>;
  onQuery?: (q: string) => void;
}) {
  const { colors } = useTheme();
  const [q, type] = useState("");
  const [people, show] = useState<Person[]>();
  const [error, fail] = useState("");
  const [offline, lose] = useState("");
  const [note, say] = useState("");
  const [working, wait] = useState(false);
  const lock = useRef(false);
  const busy = working || disabled;
  const path = "/tournaments/" + t.id + "/people?q=";
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(
      () =>
        request<Person[]>(path + encodeURIComponent(q.trim()), {
          signal: stop.signal,
        }).then(
          (list) => {
            if (stop.signal.aborted) return;
            show(list);
            lose("");
          },
          // Creating by name still works without the list.
          (e) => !stop.signal.aborted && lose(message(e)),
        ),
      q ? 250 : 0,
    );
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [path, q, t.entries]);
  const name = q.trim().normalize();
  const same = (p: Person) => p.name.toLowerCase() === name.toLowerCase();
  const shown = (people ?? [])
    .filter((p) => !(hideAdded && p.added))
    // The last answer stays while the next one loads, without wrong names.
    .filter((p) => p.id || p.name.toLowerCase().includes(name.toLowerCase()));
  const twin = hideAdded && people?.find((p) => p.added && same(p));
  async function choose(person: Pick<Person, "id" | "name">) {
    if (lock.current || disabled) return;
    lock.current = true;
    wait(true);
    say("");
    const problem = await pick(person);
    lock.current = false;
    wait(false);
    fail(problem);
    if (problem) return;
    say(person.name + " is added.");
    type("");
    onQuery?.("");
  }
  return (
    <View style={{ gap: 10 }}>
      <Field
        label="Find or add a player"
        placeholder="Type a name"
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="words"
        maxLength={50}
        editable={!busy}
        value={q}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => name && void choose({ id: null, name })}
        onChangeText={(text) => {
          type(text);
          onQuery?.(text);
          say("");
          fail("");
        }}
      />
      {!!name && (
        <Button
          tone="primary"
          busy={busy}
          onPress={() => void choose({ id: null, name })}
        >
          {`${create} “${name}”`}
        </Button>
      )}
      {!!note && (
        <Txt kind="note" tone="good" accessibilityLiveRegion="polite">
          {note}
        </Txt>
      )}
      {twin && !error && (
        <Txt kind="note" tone="dim">
          {twin.name} is already here. Creating adds a second player with the
          same name.
        </Txt>
      )}
      {!!(error || offline) && <Notice>{error || offline}</Notice>}
      {shown.map((p) => (
        <View
          key={p.id ?? "name:" + p.name}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            minHeight: 62,
            borderBottomWidth: 1,
            borderBottomColor: colors.line,
          }}
        >
          <Avatar name={p.name} photo={p.photoUrl} />
          <View style={{ flex: 1 }}>
            <Txt kind="nav">{p.name}</Txt>
            <Txt kind="caption" tone="dim">
              {p.id
                ? "Cric360 profile" + (p.detail ? " · " + p.detail : "")
                : p.added
                  ? "In this tournament"
                  : "From your tournaments"}
            </Txt>
          </View>
          <Button
            label={"Add " + p.name}
            busy={busy}
            onPress={() => void choose(p)}
          >
            Add
          </Button>
        </View>
      ))}
      {people && !shown.length && !name && (
        <Txt kind="note" tone="dim">
          Type a name to create a guest player or find someone with a public
          profile.
        </Txt>
      )}
    </View>
  );
}
