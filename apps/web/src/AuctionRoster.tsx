import { useRef, useState } from "react";
import type {
  AuctionCommand,
  Room,
} from "../../../packages/contracts/src/auction";
import { pts, teamFor } from "../../../packages/contracts/src/auctionDisplay";
import { api } from "./model";
import { ignoreRepeatTap } from "./repeatTap";
import { message } from "./submit";
import { Action, Actions, Button, Dialog, Field, Notice } from "./ui";

type Props = {
  room: Room;
  locked: boolean;
  csrf: string;
  send: (cmd: AuctionCommand) => Promise<boolean>;
};
type Assignment = Extract<AuctionCommand, { action: "assign" }>;

// For the organizer, while the auction runs. After it, everything about squads
// is on the players and teams page.
export function AuctionRoster(props: Props) {
  return (
    <div className="auc-access">
      <h2>Players and squads</h2>
      {props.room.finished ? (
        <Action to={"people/" + props.room.id + "/teams"}>
          Edit squads and players
        </Action>
      ) : (
        <>
          <AddPlayers {...props} />
          <Assign {...props} />
        </>
      )}
    </div>
  );
}

function AddPlayers({ room, locked, csrf, send }: Props) {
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
    const key = keys.current.get(player) ?? crypto.randomUUID();
    keys.current.set(player, key);
    wait(true);
    fail("");
    note("");
    try {
      const { id } = await api<{ id: string }>(
        "/tournaments/" + room.id + "/entries",
        "POST",
        { kind: "player", name: player, players: [] },
        csrf,
        key,
        AbortSignal.timeout(15000),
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
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  const categories = [...new Set(room.players.map((p) => p.category))].sort();
  return (
    <details>
      <summary>
        Add players
        {room.waiting.length > 0 && " · " + room.waiting.length + " waiting"}
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !locked) void create();
        }}
      >
        <Field label="New player name">
          <input
            value={name}
            maxLength={50}
            required
            readOnly={busy}
            pattern=".*\S.*"
            autoComplete="off"
            onChange={(e) => {
              type(e.target.value);
              note("");
            }}
          />
        </Field>
        <Field label="Category">
          <select value={category} onChange={(e) => choose(e.target.value)}>
            <option value="">Saved category, or Open</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        {added && <Notice tone="success">{added}</Notice>}
        <Button tone="primary" disabled={busy || locked}>
          {busy ? "Adding…" : "Create and add"}
        </Button>
      </form>
      {room.waiting.length > 0 && (
        <>
          <p>In the tournament, but not in this auction:</p>
          {room.waiting.map((p) => (
            <div className="auc-row" key={p.id}>
              <strong>{p.name}</strong>
              <Button
                disabled={busy || locked}
                onClick={() => {
                  ignoreRepeatTap();
                  void add([p.id], p.name);
                }}
              >
                Add<span className="sr"> {p.name}</span>
              </Button>
            </div>
          ))}
          {room.waiting.length > 1 && (
            <Button
              disabled={busy || locked}
              onClick={() =>
                void add(
                  room.waiting.map((p) => p.id),
                  room.waiting.length + " players",
                )
              }
            >
              Add all {room.waiting.length}
            </Button>
          )}
        </>
      )}
    </details>
  );
}

function Assign({ room, locked, send }: Props) {
  const [playerId, pick] = useState("");
  const [team, choose] = useState("");
  const [price, type] = useState("0");
  const [draft, review] = useState<Assignment>();
  const listed = [
    ...room.players.filter((p) => p.status !== "live"),
    ...room.waiting.map((p) => ({ ...p, teamId: null, price: null })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const player = listed.find((p) => p.id === playerId);
  const from = teamFor(room, player?.teamId);
  const to = teamFor(room, team);
  // Staying in the same team, the earlier price comes back first.
  const purse = to
    ? to.remaining + (from?.id === to.id ? (player?.price ?? 0) : 0)
    : 0;
  const back = team === "pool";
  const amount = Number(price);
  const error =
    !player || (!to && !back)
      ? ""
      : back
        ? ""
        : price === "" || !Number.isSafeInteger(amount) || amount < 0
          ? "Enter a price of 0 or more."
          : amount > purse
            ? to!.name + " has only " + pts(purse) + "."
            : "";
  const same = !!from && from.id === to?.id && amount === player?.price;
  const draftPlayer = listed.find((p) => p.id === draft?.playerId);
  const draftFrom = teamFor(room, draftPlayer?.teamId);
  const draftTo = teamFor(room, draft?.teamId);
  return (
    <details>
      <summary>Put a player in a team</summary>
      {room.live ? (
        <p>Close the current player first.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!player || (!to && !back) || error || same) return;
            ignoreRepeatTap();
            review({
              action: "assign",
              version: room.version,
              playerId: player.id,
              teamId: to?.id ?? null,
              amount: back ? 0 : amount,
            });
          }}
        >
          <Field label="Player to place">
            <select
              required
              value={player ? playerId : ""}
              onChange={(e) => {
                const next = listed.find((p) => p.id === e.target.value);
                pick(e.target.value);
                choose(next?.teamId ?? "");
                type(String(next?.price ?? 0));
              }}
            >
              <option value="">Select player</option>
              {listed.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.teamId
                    ? " · " +
                      teamFor(room, p.teamId)?.name +
                      ", " +
                      pts(p.price!)
                    : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Team">
            <select
              required
              value={back && !from ? "" : team}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Select team</option>
              {room.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {pts(t.remaining)}
                </option>
              ))}
              {from && <option value="pool">No team, give points back</option>}
            </select>
          </Field>
          {!back && (
            <Field label="Price · pts">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                required
                value={price}
                onChange={(e) => type(e.target.value)}
              />
            </Field>
          )}
          {error ? (
            <Notice tone="error">{error}</Notice>
          ) : (
            <p>
              Use this to complete a squad or to put a wrong sale right. Matches
              already scheduled keep their lineups.
            </p>
          )}
          <Button
            disabled={
              locked || !player || (!to && !(back && from)) || !!error || same
            }
          >
            Review change
          </Button>
        </form>
      )}
      {draft && (
        <Dialog title="Confirm change" onClose={() => review(undefined)}>
          <p>
            {draftTo
              ? `${draftPlayer?.name} joins ${draftTo.name} for ${pts(draft.amount)}.`
              : `${draftPlayer?.name} leaves ${draftFrom?.name}.`}
            {draftFrom &&
              ` ${draftFrom.name} gets ${pts(draftPlayer?.price ?? 0)} back.`}
          </p>
          {room.version !== draft.version ? (
            <Notice>The auction changed. Close and review again.</Notice>
          ) : (
            <Actions>
              <Button onClick={() => review(undefined)}>Cancel</Button>
              <Button
                tone="primary"
                disabled={locked}
                onClick={() => {
                  ignoreRepeatTap();
                  review(undefined);
                  void send(draft).then((done) => {
                    if (!done) return;
                    pick("");
                    choose("");
                    type("0");
                  });
                }}
              >
                Confirm change
              </Button>
            </Actions>
          )}
        </Dialog>
      )}
    </details>
  );
}
