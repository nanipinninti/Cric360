import { useRef, useState } from "react";
import { View } from "react-native";
import { send } from "./account";
import { message } from "./api";
import { Select, Task, useSave, type DeskProps } from "./deskParts";
import { Rename } from "./Entries";
import { Field } from "./forms";
import type { Remote } from "./remote";
import {
  priceProblem,
  pts,
  purseFor,
  seats,
  teamFor,
  type Room,
  type Seat,
} from "./shared";
import { uuid } from "./submit";
import { useTheme } from "./theme";
import { Avatar, Button, Card, Mark, Notice, TextLink, Txt } from "./ui";
import { plural } from "./words";

type Props = DeskProps & { room: Room };
type Job =
  | { kind: "place" | "remove"; player: Seat }
  | { kind: "add" | "rename"; teamId: string };

// Squads live in the auction, so its room is the one source for them.
export function SquadList({
  squads,
  ...props
}: DeskProps & { squads: Remote<Room> }) {
  const { t } = props;
  const { colors } = useTheme();
  const [job, open] = useState<Job>();
  const { data: room, error } = squads;
  if (!room)
    return error ? (
      <View style={{ gap: 12 }}>
        <Notice>{error}</Notice>
        <Button onPress={() => void squads.reload()}>Try again</Button>
      </View>
    ) : (
      <Txt tone="dim">Loading squads…</Txt>
    );
  const editable = room.finished && room.manager;
  const players = seats(room, t);
  const close = () => open(undefined);
  return (
    <View style={{ gap: 14 }}>
      <Txt kind="section">Squads</Txt>
      {!editable && (
        <Txt kind="note" tone="dim">
          Squads open for editing here when the auction has ended.
        </Txt>
      )}
      {!!error && <Notice>{error}</Notice>}
      {room.teams.map((team) => {
        const squad = players
          .filter((p) => p.teamId === team.id)
          .sort((a, b) => a.name.localeCompare(b.name));
        return (
          <Card key={team.id} style={{ padding: 14 }}>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Mark name={team.name} logo={team.logoUrl} size={32} />
              <View style={{ flex: 1 }}>
                <Txt kind="card">{team.name}</Txt>
                <Txt kind="helper" tone="dim">
                  {plural(squad.length, "player")} · {pts(team.remaining)} left
                </Txt>
              </View>
            </View>
            {job && "teamId" in job && job.teamId === team.id ? (
              job.kind === "add" ? (
                <AddToTeam
                  {...props}
                  room={room}
                  reload={squads.reload}
                  teamId={team.id}
                  close={close}
                />
              ) : (
                <Rename
                  {...props}
                  entry={{ ...team, kind: "team" }}
                  close={close}
                />
              )
            ) : (
              <View style={{ flexDirection: "row", columnGap: 22 }}>
                {editable && (
                  <TextLink
                    label={"Add players to " + team.name}
                    onPress={() => open({ kind: "add", teamId: team.id })}
                  >
                    Add players
                  </TextLink>
                )}
                {!t.auctionRuns && (
                  <TextLink
                    label={"Rename " + team.name}
                    onPress={() => open({ kind: "rename", teamId: team.id })}
                  >
                    Rename
                  </TextLink>
                )}
              </View>
            )}
            {!squad.length && (
              <Txt kind="note" tone="dim">
                No players yet.
              </Txt>
            )}
            {squad.map((p) => (
              <View
                key={p.id}
                style={{
                  paddingVertical: 8,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <Avatar name={p.name} photo={p.photoUrl} />
                  <View style={{ flex: 1 }}>
                    <Txt kind="nav">{p.name}</Txt>
                    <Txt kind="helper" tone="dim">
                      {pts(p.price!)}
                    </Txt>
                  </View>
                </View>
                {job && "player" in job && job.player.id === p.id ? (
                  <Place
                    {...props}
                    room={room}
                    reload={squads.reload}
                    player={p}
                    remove={job.kind === "remove"}
                    close={close}
                  />
                ) : (
                  editable && (
                    <View style={{ flexDirection: "row", columnGap: 22 }}>
                      <TextLink
                        label={"Change " + p.name}
                        onPress={() => open({ kind: "place", player: p })}
                      >
                        Change
                      </TextLink>
                      <TextLink
                        label={"Remove " + p.name}
                        onPress={() => open({ kind: "remove", player: p })}
                      >
                        Remove
                      </TextLink>
                    </View>
                  )
                )}
              </View>
            ))}
          </Card>
        );
      })}
    </View>
  );
}

// Puts a player in a team for a price, moves them, or takes them out.
export function Place({
  t,
  refresh,
  room,
  reload,
  player,
  remove = false,
  close,
}: Props & {
  reload: () => Promise<void>;
  player: Seat;
  remove?: boolean;
  close: () => void;
}) {
  const { submit, busy, error, fail } = useSave();
  const from = teamFor(room, player.teamId);
  const [teamId, choose] = useState(player.teamId ?? "");
  const [price, type] = useState(String(player.price ?? 0));
  // Somebody else changed this player while the form was open. Start from that,
  // so saving never puts the older team or price back unseen.
  const [seen, see] = useState({ teamId: player.teamId, price: player.price });
  const [moved, note] = useState(false);
  if (!busy && (seen.teamId !== player.teamId || seen.price !== player.price)) {
    see({ teamId: player.teamId, price: player.price });
    choose(player.teamId ?? "");
    type(String(player.price ?? 0));
    note(true);
  }
  const problem =
    remove || !teamId ? "" : priceProblem(room, player, teamId, price);
  const again = () => Promise.all([reload(), refresh()]);
  const save = () => {
    if (!remove && !teamId) return fail("Choose a team.");
    if (problem) return;
    if (!remove && teamId === player.teamId && +price === player.price)
      return close();
    void submit(
      "/auctions/" + t.id,
      {
        action: "assign",
        version: room.version,
        playerId: player.id,
        teamId: remove ? null : teamId,
        amount: remove ? 0 : +price,
      },
      () => {
        close();
        void again();
      },
      again,
    );
  };
  return (
    <Task
      title={
        remove
          ? "Remove from team?"
          : from
            ? "Change team or price"
            : "Put in a team"
      }
      about={player.name}
      error={problem || error}
      yes={remove ? "Remove from team" : "Save"}
      danger={remove}
      busy={busy}
      onYes={save}
      close={close}
    >
      {moved && (
        <Notice>
          {player.name} changed while this was open. This is the newest team and
          price.
        </Notice>
      )}
      {remove ? (
        <Txt>
          {player.name} leaves {from?.name}, which gets {pts(player.price ?? 0)}{" "}
          back. The player stays in the tournament without a team.
        </Txt>
      ) : (
        <View>
          <Select
            label="Team"
            empty="Choose team"
            busy={busy}
            value={teamId}
            options={room.teams.map(
              (x) =>
                [
                  x.id,
                  `${x.name} · ${pts(purseFor(room, player, x.id))} left`,
                ] as const,
            )}
            change={(id) => {
              choose(id);
              fail("");
            }}
          />
          <Price value={price} change={type} busy={busy} />
        </View>
      )}
    </Task>
  );
}

const Price = ({
  value,
  change,
  busy,
}: {
  value: string;
  change: (v: string) => void;
  busy: boolean;
}) => (
  <Field
    label="Price · pts"
    inputMode="numeric"
    maxLength={12}
    editable={!busy}
    value={value}
    onChangeText={(text) => change(text.replace(/\D/g, ""))}
  />
);

function AddToTeam({
  t,
  refresh,
  room,
  reload,
  teamId,
  close,
}: Props & {
  reload: () => Promise<void>;
  teamId: string;
  close: () => void;
}) {
  const { colors } = useTheme();
  const team = teamFor(room, teamId)!;
  const [q, search] = useState("");
  const [price, type] = useState("0");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [said, say] = useState("");
  const lock = useRef(false);
  // A lost reply is repeated as the same request, never as a second one.
  const keys = useRef(new Map<string, string>());
  const problem = priceProblem(room, undefined, teamId, price);
  const name = q.trim().normalize();
  const players = seats(room, t);
  const free = players
    .filter((p) => !p.teamId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const listed = free.filter((p) =>
    p.name.toLowerCase().includes(name.toLowerCase()),
  );
  const taken = players.find(
    (p) => p.name.toLowerCase() === name.toLowerCase(),
  );
  const post = async (path: string, body: object) => {
    const same = JSON.stringify([path, body]);
    const key = keys.current.get(same) ?? uuid();
    keys.current.set(same, key);
    const reply = await send<{ id: string }>(path, "POST", body, key);
    keys.current.delete(same);
    return reply;
  };
  async function add(player: { id: string | null; name: string }) {
    if (lock.current || problem) return;
    lock.current = true;
    wait(true);
    fail("");
    say("");
    let made = false;
    try {
      let { id } = player;
      if (!id) {
        const entry = { kind: "player", name: player.name, players: [] };
        id = (await post("/tournaments/" + t.id + "/entries", entry)).id;
        made = true;
      }
      await post("/auctions/" + t.id, {
        action: "assign",
        version: room.version,
        playerId: id,
        teamId,
        amount: +price,
      });
      say(player.name + " is in " + team.name + ".");
      search("");
    } catch (e) {
      fail(
        (made
          ? player.name +
            " was created, but is not in the team yet. Choose the name below. "
          : "") + message(e),
      );
    }
    // Wait for the new purse and version before the next player.
    await Promise.all([reload(), refresh()]);
    lock.current = false;
    wait(false);
  }
  return (
    <Task
      title="Add players"
      about={team.name + " · " + pts(team.remaining) + " left"}
      error={problem || error}
      no="Done"
      busy={busy}
      close={close}
    >
      <View>
        <Price value={price} change={type} busy={busy} />
        <Field
          label="Find or create a player"
          placeholder="Type a name"
          autoComplete="off"
          autoCorrect={false}
          autoCapitalize="words"
          maxLength={50}
          editable={!busy}
          value={q}
          onChangeText={(text) => {
            search(text);
            say("");
            fail("");
          }}
        />
        {!!name && !taken && (
          <Button
            tone="primary"
            busy={busy}
            onPress={() => void add({ id: null, name })}
          >
            {`Create and add “${name}”`}
          </Button>
        )}
        {taken?.teamId && (
          <Txt kind="note" tone="dim">
            {taken.name} is in {teamFor(room, taken.teamId)?.name}. Use Change
            there to move this player.
          </Txt>
        )}
        {!!said && (
          <Txt kind="note" tone="good" accessibilityLiveRegion="polite">
            {said}
          </Txt>
        )}
        {listed.map((p) => (
          <View
            key={p.id}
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
                No team
              </Txt>
            </View>
            <Button
              label={"Add " + p.name}
              busy={busy}
              onPress={() => void add(p)}
            >
              Add
            </Button>
          </View>
        ))}
        {!free.length && !name && (
          <Txt kind="note" tone="dim">
            Everyone is in a team. Type a name to create a new player.
          </Txt>
        )}
      </View>
    </Task>
  );
}
