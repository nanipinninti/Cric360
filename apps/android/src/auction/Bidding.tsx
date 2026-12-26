import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import {
  canFinish,
  correctedNote,
  correctionError,
  display,
  floorError,
  nextUp,
  ownerError,
  pts,
  reviewOf,
  teamFor,
  type AuctionCommand,
  type Decision,
  type Franchise,
  type Room,
} from "../shared";
import { useTheme } from "../theme";
import { Card, Fold, Notice, TextLink, Txt } from "../ui";
import {
  Act,
  Amount,
  calm,
  Crest,
  Pair,
  Problem,
  Select,
  settle,
  Popup,
} from "./parts";
import type { Desk } from "./room";

const row = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
} as const;
const half = { flexGrow: 1, flexBasis: 130 } as const;

// Below the stage: what this person can do about the lot.
export function Bidding({ room, locked, send }: Desk) {
  const { colors } = useTheme();
  const { live, conductor, version } = room;
  const owner = teamFor(room, room.ownerTeamId);
  const [decision, decide] = useState<Decision>();
  // Keep the warning for the lot it interrupted, not the next one.
  const [interrupted, interrupt] = useState<{ lot: number; note: string }>();
  const { lot } = display(room);
  const changed = interrupted?.lot === lot ? interrupted.note : undefined;
  const moved = decision?.version !== version;
  const invalid =
    !!decision &&
    (locked ||
      moved ||
      (decision.action === "bid" ? decision.teamId !== owner?.id : !conductor));
  useEffect(() => {
    if (!invalid) return;
    decide(undefined);
    interrupt({
      lot,
      note: moved
        ? "Room changed. Check the latest bid."
        : "Not sent. Review it again.",
    });
  }, [invalid, lot, moved]);
  const review = (choice: Decision) => {
    interrupt(undefined);
    decide(choice);
  };
  const corrected = correctedNote(room);
  if (room.finished) return null;
  return (
    <View style={{ gap: 12, marginTop: 12 }}>
      {live ? (
        <>
          {owner && (
            <Bid
              key={"owner" + live.playerId + owner.id}
              room={room}
              owner={owner}
              locked={locked}
              changed={changed}
              review={review}
            />
          )}
          {conductor && room.settings!.mode !== "online" && (
            <Floor
              key={"floor" + live.playerId}
              room={room}
              locked={locked}
              send={send}
            />
          )}
          {/* Below the team buttons, so those never shift. */}
          {corrected && (
            <Txt kind="note" tone="accent" accessibilityLiveRegion="polite">
              {corrected}
            </Txt>
          )}
          {conductor && (
            <View
              style={[
                row,
                {
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                },
              ]}
            >
              <View style={{ flexShrink: 1 }}>
                {changed ? (
                  <Problem>{changed}</Problem>
                ) : (
                  <Txt kind="helper" tone="dim">
                    {live.teamId ? "Sell to the leading team" : "No bids yet"}
                  </Txt>
                )}
              </View>
              <Act
                disabled={locked}
                onPress={() =>
                  review({ action: "close", version, playerId: live.playerId })
                }
              >
                Close lot
              </Act>
            </View>
          )}
        </>
      ) : (
        <>
          {changed && (owner || conductor) && <Notice>{changed}</Notice>}
          {conductor ? (
            <>
              <Present room={room} locked={locked} send={send} />
              {canFinish(room) && (
                <View style={row}>
                  <Txt kind="helper" tone="dim">
                    All lots resolved
                  </Txt>
                  <Act
                    tone="danger"
                    disabled={locked}
                    onPress={() => review({ action: "finish", version })}
                  >
                    End auction
                  </Act>
                </View>
              )}
            </>
          ) : (
            <Txt kind="helper" tone="dim">
              {room.manager
                ? "Assign an auctioneer and team owners in Manage access. Each person claims their role with a private code."
                : "The auctioneer will present the next player here."}
            </Txt>
          )}
        </>
      )}
      {decision && !invalid && (
        <Review
          room={room}
          decision={decision}
          cancel={() => decide(undefined)}
          confirm={() => {
            decide(undefined);
            void send(decision);
          }}
        />
      )}
    </View>
  );
}

function Present({ room, locked, send }: Omit<Desk, "pending">) {
  const [category, narrow] = useState("");
  const [selection, select] = useState("");
  const { pool, eligible, pick } = nextUp(room, category, selection);
  if (!pool.length) return <Notice>All players have been assigned.</Notice>;
  const unsold = pick?.status === "unsold";
  return (
    <View>
      <View style={[row, { marginBottom: 12, justifyContent: "flex-start" }]}>
        <Txt kind="section">Next player</Txt>
        <Txt kind="helper" tone="dim">
          {eligible.length} eligible
        </Txt>
      </View>
      <Select
        label="Category"
        empty="All categories"
        options={[
          { value: "", label: "All categories" },
          ...[...new Set(pool.map((p) => p.category))].map((name) => ({
            value: name,
            label: name,
          })),
        ]}
        value={category}
        change={(name) => {
          narrow(name);
          select("");
        }}
      />
      <Select
        label="Player"
        empty="No players left"
        options={eligible.map((p) => ({
          value: p.id,
          label: p.name + (p.status === "unsold" ? " · Unsold" : ""),
        }))}
        value={pick?.id ?? ""}
        change={select}
      />
      <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
        {pick
          ? pick.name + " · " + pick.category + (unsold ? " · Unsold" : "")
          : "Select another category."}
      </Txt>
      <View style={[row, { marginTop: 10 }]}>
        <Act
          style={half}
          disabled={locked || eligible.length < 2}
          onPress={() =>
            select(eligible[Math.floor(Math.random() * eligible.length)].id)
          }
        >
          Draw random
        </Act>
        <Act
          tone="primary"
          style={half}
          disabled={locked || !pick}
          onPress={() =>
            void send({
              action: "present",
              version: room.version,
              playerId: pick.id,
            })
          }
        >
          {unsold ? "Re-auction player" : "Present player"}
        </Act>
      </View>
    </View>
  );
}

function Bands({ room }: { room: Room }) {
  const { bands } = room.settings!;
  if (bands.length < 2) return null;
  return (
    <Fold label="Bid increments" head={<Txt kind="nav">Bid increments</Txt>}>
      {bands.map((band) => (
        <Pair
          key={band.from}
          name={"From " + pts(band.from)}
          value={"+" + pts(band.step)}
        />
      ))}
    </Fold>
  );
}

function Bid({
  room,
  owner,
  locked,
  changed,
  review,
}: {
  room: Room;
  owner: Franchise;
  locked: boolean;
  changed?: string;
  review: (choice: Decision) => void;
}) {
  const live = room.live!;
  const [custom, type] = useState<string>();
  const [editing, edit] = useState(false);
  const typing = useRef(false);
  const amount = custom === undefined ? live.next : Number(custom);
  // Drop an amount once the bidding has reached or passed it. Leave the field
  // alone during typing, or the next digits would extend the new amount.
  useEffect(() => {
    if (typing.current) return;
    type((value) =>
      value !== undefined && Number(value) < live.next ? undefined : value,
    );
  }, [live.next]);
  // Leading takes the field away while it may still have the focus, and then
  // nothing says that typing has ended.
  const leading = live.teamId === owner.id;
  useEffect(() => {
    if (!leading) return;
    typing.current = false;
    edit(false);
    type(undefined);
  }, [leading]);
  const error = ownerError(room, owner, amount);
  if (room.settings!.mode === "physical")
    return (
      <Notice>Only the auctioneer can enter floor bids in this room.</Notice>
    );
  if (leading)
    return (
      <Notice>
        Your team is leading. After sale · {pts(owner.remaining - live.amount)}
      </Notice>
    );
  return (
    <View style={{ gap: 6 }}>
      <View style={row}>
        <View style={{ flexShrink: 1 }}>
          {changed ? (
            <Problem>{changed}</Problem>
          ) : (
            <Txt kind="helper" tone="dim">
              {editing
                ? "Minimum · " + pts(live.next)
                : "Increment · +" + pts(display(room).step)}
            </Txt>
          )}
        </View>
        <TextLink
          onPress={() => {
            typing.current = false;
            edit(!editing);
            type(undefined);
          }}
        >
          {editing ? "Use next bid" : "Custom bid"}
        </TextLink>
      </View>
      {editing && (
        <>
          <Amount
            label="Bid amount"
            value={custom ?? String(live.next)}
            change={type}
            onFocus={() => {
              typing.current = true;
              type((value) => value ?? String(live.next));
            }}
            onBlur={() => {
              typing.current = false;
              if (amount < live.next) type(undefined);
            }}
          />
          <Bands room={room} />
        </>
      )}
      {error ? (
        <Problem>{error}</Problem>
      ) : (
        <Txt kind="helper" tone="dim">
          {"Purse after sale · " + pts(owner.remaining - amount)}
        </Txt>
      )}
      <Act
        tone="gold"
        disabled={locked || !!error}
        onPress={() =>
          review({
            action: "bid",
            playerId: live.playerId,
            teamId: owner.id,
            amount,
            version: room.version,
            floor: false,
          })
        }
      >
        {error ? "Bid" : "Bid " + pts(amount)}
      </Act>
    </View>
  );
}

// One tap on a team records its bid, to keep pace with a room. Nothing asks for
// confirmation, because the last bid can be taken back or corrected.
function Floor({ room, locked, send }: Omit<Desk, "pending">) {
  const { colors } = useTheme();
  const live = room.live!;
  const [custom, type] = useState<string>();
  const [fixing, fix] = useState<number>();
  const [sending, wait] = useState(false);
  const field = useRef<{ blur(): void }>(null);
  const amount = custom === undefined ? live.next : Number(custom);
  const problem = floorError(room, amount);
  const leader = teamFor(room, live.teamId);
  const target = { version: room.version, playerId: live.playerId };
  // An amount typed for one bid says nothing about the next. Someone still
  // typing starts over, so half an amount never joins the new one.
  useEffect(() => {
    type(undefined);
    field.current?.blur();
    // Without a bid there is nothing to correct, also not after the next one.
    if (!live.teamId) fix(undefined);
  }, [live.next, live.teamId]);
  const record = async (command: AuctionCommand) => {
    wait(true);
    await send(command);
    wait(false);
  };
  if (fixing !== undefined && leader)
    return (
      <Correct
        key={fixing}
        room={room}
        moved={fixing !== room.version}
        again={() => fix(room.version)}
        locked={locked}
        close={() => {
          settle();
          fix(undefined);
        }}
        send={send}
      />
    );
  return (
    <View style={{ gap: 10 }}>
      <View style={[row, { flexWrap: "nowrap", alignItems: "flex-end" }]}>
        <View style={{ flex: 1, paddingBottom: 16 }}>
          <Txt kind="card" accessibilityRole="header">
            Tap a team to bid
          </Txt>
          <Txt kind="section" tone="accent" accessibilityRole="text">
            {problem ? " " : pts(amount)}
          </Txt>
        </View>
        <View style={{ width: 130 }}>
          <Amount
            ref={field}
            label="Bid amount"
            value={custom ?? String(live.next)}
            change={type}
            onBlur={() => custom === "" && type(undefined)}
          />
        </View>
      </View>
      {problem && !sending ? (
        <Problem>{problem}</Problem>
      ) : (
        <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
          {sending
            ? "Recording…"
            : "Change the amount only when a team jumps ahead."}
        </Txt>
      )}
      <View
        role="group"
        accessibilityLabel="Floor bids"
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}
      >
        {room.teams.map((team) => {
          const leads = team.id === live.teamId;
          const short = team.remaining < amount;
          const off = locked || leads || short || !!problem;
          const note = leads
            ? "Leading"
            : (short ? "Only " : "") + pts(team.remaining);
          return (
            <Pressable
              key={team.id}
              accessibilityRole="button"
              accessibilityLabel={team.name + ", " + note}
              accessibilityState={{ disabled: off }}
              disabled={off}
              onPress={() =>
                calm(
                  () =>
                    void record({
                      action: "bid",
                      ...target,
                      teamId: team.id,
                      amount,
                      floor: true,
                    }),
                )
              }
              style={({ pressed }) => ({
                flexGrow: 1,
                flexBasis: "45%",
                minHeight: 68,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: leads ? colors.accent : colors.edge,
                backgroundColor:
                  leads || pressed ? colors.soft : colors.surface,
                opacity: off && !leads ? 0.55 : 1,
              })}
            >
              <Crest room={room} id={team.id} size={28} />
              <View style={{ flex: 1 }}>
                <Txt kind="button">{team.name}</Txt>
                <Txt kind="helper" tone="dim">
                  {note}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={row}>
        <Act
          style={half}
          disabled={locked || !leader}
          onPress={() => {
            // One bid at a time, however often it is tapped.
            settle();
            void record({ action: "undo", ...target });
          }}
        >
          Undo last bid
        </Act>
        <Act
          style={half}
          disabled={locked || !leader}
          onPress={() => {
            settle();
            fix(room.version);
          }}
        >
          Correct bid
        </Act>
      </View>
      <Bands room={room} />
    </View>
  );
}

// On the page and not in a window, so the keyboard never covers the amount.
function Correct({
  room,
  moved,
  again,
  locked,
  close,
  send,
}: Omit<Desk, "pending"> & {
  moved: boolean;
  again: () => void;
  close: () => void;
}) {
  const live = room.live!;
  const [teamId, choose] = useState(live.teamId!);
  const [value, type] = useState(String(live.amount));
  const [wrong] = useState(
    teamFor(room, live.teamId)!.name + ", " + pts(live.amount),
  );
  const amount = Number(value);
  const error = correctionError(room, teamFor(room, teamId)!, amount);
  const same = teamId === live.teamId && amount === live.amount;
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Txt kind="section">Correct bid</Txt>
      <Txt kind="nav">
        {room.players.find((p) => p.id === live.playerId)?.name}
      </Txt>
      <Txt kind="helper" tone="dim">
        Recorded now: {wrong}. The amount can be lower. Bids at or above it are
        taken back.
      </Txt>
      <Select
        label="Right team"
        empty=""
        options={room.teams.map((t) => ({ value: t.id, label: t.name }))}
        value={teamId}
        change={choose}
      />
      <Amount
        label="Right amount · pts"
        value={value}
        change={type}
        error={error}
      />
      {moved ? (
        <>
          <Notice>The bidding moved on. Check it again.</Notice>
          <View style={row}>
            <Act style={half} onPress={close}>
              Cancel
            </Act>
            <Act style={half} onPress={again}>
              Show the latest bid
            </Act>
          </View>
        </>
      ) : (
        <View style={row}>
          <Act style={half} onPress={close}>
            Cancel
          </Act>
          <Act
            tone="primary"
            style={half}
            disabled={locked || !!error || same}
            onPress={() => {
              close();
              void send({
                action: "correct",
                version: room.version,
                playerId: live.playerId,
                teamId,
                amount,
              });
            }}
          >
            Save correction
          </Act>
        </View>
      )}
    </Card>
  );
}

function Review({
  room,
  decision,
  cancel,
  confirm,
}: {
  room: Room;
  decision: Decision;
  cancel: () => void;
  confirm: () => void;
}) {
  const { title, eyebrow, player, team, lines, note, action } = reviewOf(
    room,
    decision,
  );
  const finish = decision.action === "finish";
  return (
    <Popup title={title} eyebrow={eyebrow} onClose={cancel}>
      {!finish && <Txt kind="card">{player?.name}</Txt>}
      {team && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Crest room={room} id={team.id} />
          <Txt kind="nav" style={{ flex: 1 }}>
            {team.name}
          </Txt>
        </View>
      )}
      {lines.map(([name, value]) => (
        <Pair key={name} name={name} value={value} />
      ))}
      <Txt kind="note" tone="dim">
        {note}
      </Txt>
      <Act onPress={cancel}>Cancel</Act>
      <Act tone={finish ? "danger" : "primary"} onPress={confirm}>
        {action}
      </Act>
    </Popup>
  );
}
