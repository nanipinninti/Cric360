import { useRef, useState } from "react";
import { View } from "react-native";
import { send as post } from "../account";
import { ApiError } from "../api";
import { AuctionSets } from "../Categories";
import { Field } from "../forms";
import { go } from "../go";
import {
  auctionSets,
  placeable,
  placement,
  placementText,
  pts,
  setNames,
  teamFor,
  type Assignment,
} from "../shared";
import { uuid } from "../submit";
import { useTheme } from "../theme";
import { Fold, LinkRow, Notice, Section, Txt } from "../ui";
import { Act, Amount, Problem, Select, Popup } from "./parts";
import type { Desk } from "./room";

// For the organizer, while the auction runs. After it, everything about squads
// is on the players and teams page.
export function Squads({
  refresh,
  ...props
}: Desk & { refresh: () => Promise<void> }) {
  return (
    <Section title="Players and squads">
      {props.room.finished ? (
        <LinkRow
          title="Edit squads and players"
          onPress={() => go("people/" + props.room.id + "?tab=teams")}
        />
      ) : (
        <>
          <Fold label="Auction sets" head={<Txt kind="card">Auction sets</Txt>}>
            <AuctionSets desk={auctionSets(props.room)} refresh={refresh} />
          </Fold>
          <AddPlayers {...props} />
          <Assign {...props} />
        </>
      )}
    </Section>
  );
}

function AddPlayers({ room, locked, send }: Desk) {
  const { colors } = useTheme();
  const [name, type] = useState("");
  const [category, choose] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [added, note] = useState("");
  // A name whose reply was lost is sent again as the same request.
  const keys = useRef(new Map<string, string>());
  const add = async (players: string[], label: string) => {
    fail("");
    note("");
    const sent = await send({
      action: "add",
      players,
      ...(category ? { category } : {}),
    });
    if (sent) note(label + " can now be presented.");
    return sent;
  };
  async function create() {
    const player = name.trim();
    if (!player) return fail("Enter a name.");
    const key = keys.current.get(player) ?? uuid();
    keys.current.set(player, key);
    wait(true);
    fail("");
    note("");
    try {
      const { id } = await post<{ id: string }>(
        "/tournaments/" + room.id + "/entries",
        "POST",
        { kind: "player", name: player, players: [] },
        key,
      );
      keys.current.delete(player);
      type("");
      // If this part fails, the player is offered below.
      if (!(await add([id], player)))
        fail(
          player +
            " was created, but is not in the auction yet. Add them below.",
        );
    } catch (e) {
      fail(
        e instanceof ApiError
          ? e.message
          : "Connection lost. Your entry is still here. Try again.",
      );
    } finally {
      wait(false);
    }
  }
  const { waiting } = room;
  const title =
    "Add players" + (waiting.length ? ` · ${waiting.length} waiting` : "");
  return (
    <Fold label={title} head={<Txt kind="card">{title}</Txt>}>
      <Field
        label="New player name"
        value={name}
        maxLength={50}
        editable={!busy}
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="words"
        onChangeText={(text) => {
          type(text);
          note("");
          fail("");
        }}
      />
      <Select
        label="Auction set"
        empty="Saved set, or Open"
        options={[
          { value: "", label: "Saved set, or Open" },
          ...setNames(room).map((c) => ({ value: c, label: c })),
        ]}
        value={category}
        change={choose}
      />
      <View style={{ gap: 12 }}>
        {!!error && <Notice>{error}</Notice>}
        {!!added && <Notice>{added}</Notice>}
        <Act
          tone="primary"
          busy={busy}
          disabled={locked && !busy}
          onPress={() => void create()}
        >
          {busy ? "Adding…" : "Create and add"}
        </Act>
      </View>
      {waiting.length > 0 && (
        <View style={{ marginTop: 18 }}>
          <Txt kind="note" tone="dim">
            In the tournament, but not in this auction:
          </Txt>
          {waiting.map((p) => (
            <View
              key={p.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <Txt kind="nav" style={{ flex: 1 }}>
                {p.name}
              </Txt>
              <Act
                label={"Add " + p.name}
                disabled={busy || locked}
                onPress={() => void add([p.id], p.name)}
              >
                Add
              </Act>
            </View>
          ))}
          {waiting.length > 1 && (
            <Act
              style={{ marginTop: 12 }}
              disabled={busy || locked}
              onPress={() =>
                void add(
                  waiting.map((p) => p.id),
                  waiting.length + " players",
                )
              }
            >
              {"Add all " + waiting.length}
            </Act>
          )}
        </View>
      )}
    </Fold>
  );
}

function Assign({ room, locked, send }: Desk) {
  const [playerId, pick] = useState("");
  const [team, choose] = useState("");
  const [price, type] = useState("0");
  const [draft, review] = useState<Assignment>();
  const listed = placeable(room);
  const { player, from, back, error, command } = placement(
    room,
    playerId,
    team,
    price,
  );
  const reset = () => {
    pick("");
    choose("");
    type("0");
  };
  return (
    <Fold
      label="Put a player in a team"
      head={<Txt kind="card">Put a player in a team</Txt>}
    >
      {room.live ? (
        <Txt kind="note" tone="dim">
          Close the current player first.
        </Txt>
      ) : (
        <>
          <Select
            label="Player to place"
            empty="Select player"
            options={listed.map((p) => ({
              value: p.id,
              label:
                p.name +
                (p.teamId
                  ? " · " + teamFor(room, p.teamId)?.name + ", " + pts(p.price!)
                  : ""),
            }))}
            value={player ? playerId : ""}
            change={(id) => {
              const next = listed.find((p) => p.id === id);
              pick(id);
              choose(next?.teamId ?? "");
              type(String(next?.price ?? 0));
            }}
          />
          <Select
            label="Team"
            empty="Select team"
            options={[
              ...room.teams.map((t) => ({
                value: t.id,
                label: t.name + " · " + pts(t.remaining),
              })),
              ...(from
                ? [{ value: "pool", label: "No team, give points back" }]
                : []),
            ]}
            value={team}
            change={choose}
          />
          {!back && <Amount label="Price · pts" value={price} change={type} />}
          <View style={{ marginBottom: 12 }}>
            {error ? (
              <Problem>{error}</Problem>
            ) : (
              <Txt kind="note" tone="dim">
                Use this to complete a squad or to put a wrong sale right.
                Matches already scheduled keep their lineups.
              </Txt>
            )}
          </View>
          <Act disabled={locked || !command} onPress={() => review(command)}>
            Review change
          </Act>
        </>
      )}
      {draft && (
        <Popup title="Confirm change" onClose={() => review(undefined)}>
          <Txt kind="note">{placementText(room, draft)}</Txt>
          {room.version !== draft.version && (
            <Notice>The auction changed. Close and review again.</Notice>
          )}
          <Act onPress={() => review(undefined)}>Cancel</Act>
          {room.version === draft.version && (
            <Act
              tone="primary"
              disabled={locked}
              onPress={() => {
                review(undefined);
                void send(draft).then((done) => done && reset());
              }}
            >
              Confirm change
            </Act>
          )}
        </Popup>
      )}
    </Fold>
  );
}
