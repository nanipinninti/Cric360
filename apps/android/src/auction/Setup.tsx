import { useState } from "react";
import { Share, View } from "react-native";
import { send as post } from "../account";
import { ApiError, site } from "../api";
import { Toggle } from "../forms";
import { go } from "../go";
import {
  canReset,
  checklist,
  checkText,
  modes,
  pts,
  setupProblem,
  type Mode,
  type Room,
} from "../shared";
import { useTheme } from "../theme";
import { Avatar, Chips, LinkRow, Notice, Section, TextLink, Txt } from "../ui";
import { plural } from "../words";
import { Act, Amount, calm, Crest, pointsError, Popup } from "./parts";
import type { Desk } from "./room";

export function Setup({ room, locked, pending, send }: Desk) {
  const { colors } = useTheme();
  const [mode, choose] = useState<Mode>("hybrid");
  const [budget, setBudget] = useState("10000");
  const [base, setBase] = useState("500");
  const [bands, list] = useState([{ from: "0", step: "100" }]);
  const [retention, retain] = useState(false);
  // Nothing is marked in red before the first try.
  const [tried, check] = useState(false);
  const ready = room.teams.length >= 2 && room.players.length > 0;
  const empty = {
    budget: pointsError(budget),
    base: pointsError(base),
    bands: bands.map((b, i) => ({
      from: i ? pointsError(b.from) : "",
      step: pointsError(b.step),
    })),
  };
  const numbers = bands.map((b) => ({
    from: Number(b.from),
    step: Number(b.step),
  }));
  const problem = setupProblem(Number(budget), Number(base), numbers);
  const wrong =
    !!(empty.budget || empty.base || problem) ||
    empty.bands.some((b) => b.from || b.step);
  const shown = (error: string | undefined) => (tried && error) || undefined;
  const line = {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 52,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  } as const;
  return (
    <>
      <Section title="Rules & pricing">
        <Txt kind="nav" style={{ marginBottom: 8 }}>
          Bidding mode
        </Txt>
        <Chips
          form
          label="Bidding mode"
          options={[
            ["hybrid", "Hybrid"],
            ["physical", "Physical"],
            ["online", "Online"],
          ]}
          value={mode}
          change={choose}
        />
        <Txt kind="note" tone="dim" style={{ marginVertical: 12 }}>
          {modes[mode]} The auctioneer closes each lot manually.
        </Txt>
        <Amount
          label="Team purse · pts"
          value={budget}
          change={setBudget}
          error={shown(empty.budget)}
        />
        <Amount
          label="Opening price · pts"
          value={base}
          change={setBase}
          error={shown(
            empty.base ||
              (problem?.band === undefined ? problem?.text : undefined),
          )}
        />
        <Txt kind="card" accessibilityRole="header">
          Bid increments
        </Txt>
        <Txt kind="note" tone="dim" style={{ marginBottom: 12 }}>
          Each threshold sets the raise for bids at or above that price.
        </Txt>
        {bands.map((band, i) => {
          const change = (next: Partial<typeof band>) =>
            list(bands.map((b) => (b === band ? { ...b, ...next } : b)));
          const from = shown(
            empty.bands[i].from ||
              (problem?.band === i ? problem.text : undefined),
          );
          const step = shown(empty.bands[i].step);
          // The labels repeat, so a screen reader also hears which line it is.
          const spoken = (name: string, error?: string) =>
            [name + " " + (i + 1), error].filter(Boolean).join(". ");
          return (
            <View key={i}>
              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Amount
                    label="From · pts"
                    accessibilityLabel={spoken("From · pts", from)}
                    editable={i > 0}
                    value={band.from}
                    change={(from) => change({ from })}
                    error={from}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Amount
                    label="Raise by · pts"
                    accessibilityLabel={spoken("Raise by · pts", step)}
                    value={band.step}
                    change={(step) => change({ step })}
                    error={step}
                  />
                </View>
              </View>
              {i > 0 && i === bands.length - 1 && (
                <TextLink onPress={() => calm(() => list(bands.slice(0, i)))}>
                  Remove threshold
                </TextLink>
              )}
            </View>
          );
        })}
        {bands.length < 20 && (
          <TextLink onPress={() => list([...bands, { from: "", step: "" }])}>
            Add threshold
          </TextLink>
        )}
        <Toggle
          label="Allow retention before bidding starts"
          value={retention}
          change={retain}
        />
        <Txt kind="note" tone="dim" style={{ marginTop: 8 }}>
          Each retention immediately reduces that team’s purse by the agreed
          price.
        </Txt>
      </Section>
      <Section title="Approved pool">
        <Txt kind="note" tone="dim">
          {plural(room.teams.length, "team")} ·{" "}
          {plural(room.players.length, "individual player")}
        </Txt>
        <LinkRow
          title="Add team logos"
          onPress={() => go("tournaments/" + room.id)}
        />
        {room.teams.map((t) => (
          <View key={t.id} accessible style={line}>
            <Crest room={room} id={t.id} />
            <Txt kind="nav" style={{ flex: 1 }}>
              {t.name}
            </Txt>
            <Txt kind="nav" tone="accent">
              {empty.budget ? "" : pts(Number(budget))}
            </Txt>
          </View>
        ))}
        {room.players.length > 0 && (
          <View style={{ marginTop: 20 }}>
            <Txt kind="card" accessibilityRole="header">
              Auction sets
            </Txt>
            <LinkRow
              title="Manage sets"
              onPress={() => go("people/" + room.id + "?tab=categories")}
            />
          </View>
        )}
        {room.players.map((p) => (
          <View key={p.id} accessible style={line}>
            <Avatar name={p.name} photo={p.photoUrl} size={34} />
            <Txt kind="nav" style={{ flex: 1 }}>
              {p.name}
            </Txt>
            <Txt kind="helper" tone="dim">
              {p.category}
            </Txt>
          </View>
        ))}
        <View style={{ gap: 14, marginTop: 18 }}>
          {ready ? (
            <>
              {checklist(room).length > 0 && <Checklist room={room} />}
              <Txt kind="note" tone="dim">
                Creating the auction locks the rules. You can still add players
                and change sets later in the auction room.
              </Txt>
            </>
          ) : (
            <>
              <Notice>
                Approve at least two teams and one individual player.
              </Notice>
              <Act onPress={() => go("tournaments/" + room.id)}>
                Review entries
              </Act>
            </>
          )}
          {tried && wrong && <Notice>Check the fields marked in red.</Notice>}
          <Act
            tone="primary"
            busy={pending}
            disabled={locked || !ready}
            onPress={() => {
              check(true);
              if (wrong) return;
              void send({
                action: "setup",
                mode,
                budget: Number(budget),
                base: Number(base),
                retention,
                bands: numbers,
                // The server copies the sets saved in the tournament.
                categories: [],
              });
            }}
          >
            {pending ? "Creating…" : "Create auction"}
          </Act>
        </View>
      </Section>
    </>
  );
}

// For the organizer, until the first player is presented.
export function Checklist({ room }: { room: Room }) {
  const notes = checklist(room);
  return (
    <Section title="Before the auction starts">
      {notes.map((note) => (
        <View key={note} accessible style={{ flexDirection: "row", gap: 8 }}>
          <Txt aria-hidden importantForAccessibility="no">
            •
          </Txt>
          <Txt style={{ flex: 1, marginBottom: 6 }}>{note}</Txt>
        </View>
      ))}
      <Txt kind="note" tone="dim">
        {checkText(notes)}
      </Txt>
    </Section>
  );
}

export function Reset({
  room,
  locked,
  refresh,
}: Pick<Desk, "room" | "locked"> & { refresh: () => Promise<void> }) {
  const [asking, ask] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (!canReset(room)) return null;
  const placed = room.players.filter((p) => p.teamId).length;
  async function reset() {
    wait(true);
    fail("");
    try {
      await post("/auctions/" + room.id, "DELETE", { version: room.version });
    } catch (e) {
      fail(
        e instanceof ApiError
          ? e.message
          : "Connection lost. Check the room before you try again.",
      );
    }
    // Once it is reset, the room is without an auction and this is gone.
    await refresh();
    wait(false);
  }
  return (
    <Section title="Auction setup">
      <Txt kind="note" tone="dim" style={{ marginBottom: 12 }}>
        {pts(room.settings!.budget)} per team, opening at{" "}
        {pts(room.settings!.base)}. You can start over until the first player is
        presented.
      </Txt>
      <Act disabled={locked} onPress={() => ask(true)}>
        Reset setup
      </Act>
      {asking && (
        <Popup
          title="Reset auction setup?"
          eyebrow={room.name}
          onClose={() => !busy && ask(false)}
        >
          <Txt kind="note" tone="dim">
            You choose purses, prices and teams again. The tournament keeps its
            teams, players and the sets it had before the setup.
          </Txt>
          <Txt kind="note" tone="dim">
            Invitations and roles in the room end
            {placed > 0 &&
              `, and ${plural(placed, "player leaves", "players leave")} their team`}
            .
          </Txt>
          {!!error && <Notice>{error}</Notice>}
          <Act disabled={busy} onPress={() => ask(false)}>
            Cancel
          </Act>
          <Act
            tone="danger"
            busy={busy}
            disabled={locked}
            onPress={() => void reset()}
          >
            {busy ? "Resetting…" : "Reset setup"}
          </Act>
        </Popup>
      )}
    </Section>
  );
}

// The code is shown once. It is never kept on the phone.
export function Invitation({
  room,
  code,
  close,
}: {
  room: Room;
  code: string;
  close: () => void;
}) {
  const { colors } = useTheme();
  const [failed, fail] = useState(false);
  return (
    <Popup title="Private invitation" onClose={close}>
      <Txt kind="note" tone="dim">
        Share this room’s address and this single-use code privately. It expires
        in 24 hours.
      </Txt>
      <Txt kind="nav">Invitation code</Txt>
      <Txt
        selectable
        accessibilityLabel={"Invitation code, " + Array.from(code).join(" ")}
        style={{
          padding: 14,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: colors.dim,
        }}
      >
        {code}
      </Txt>
      {failed && <Notice>Hold the code to select and copy it.</Notice>}
      <Act
        tone="primary"
        onPress={() =>
          void Share.share({
            message: `${room.name}\n${site}/auction/${room.id}\nInvitation code: ${code}`,
          }).catch(() => fail(true))
        }
      >
        Share code
      </Act>
      <Act onPress={close}>Close</Act>
    </Popup>
  );
}
