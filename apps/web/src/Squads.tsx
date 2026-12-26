import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { LotPlayer, Room } from "../../../packages/contracts/src/auction";
import type { Tournament } from "../../../packages/contracts/src/tournament";
import { pts, teamFor } from "../../../packages/contracts/src/auctionDisplay";
import { Mark } from "./identity";
import { api } from "./model";
import { Avatar } from "./photo";
import { message, useSubmit } from "./submit";
import { Action, Actions, Button, Dialog, Field, Notice } from "./ui";

type DeskProps = { t: Tournament; csrf: string; refresh: () => void };
type Player = Pick<LotPlayer, "id" | "name" | "photoUrl" | "teamId" | "price">;
export type Squads = {
  room?: Room;
  error: string;
  reload: () => Promise<void>;
  // Everyone who can be in a team, also players added after the auction.
  players: Player[];
};

// Squads live in the auction, so its room is the one source for them.
export function useSquads(t: Tournament): Squads {
  const [room, show] = useState<Room>();
  const [error, fail] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await api<Room>("/auctions/" + t.id);
      if (turn !== latest.current) return;
      show(next);
      fail("");
    } catch (e) {
      if (turn === latest.current) fail(message(e));
    }
  }, [t.id]);
  // The page's own refresh also brings the squads up to date.
  useEffect(() => {
    if (t.auction) void reload();
    return () => {
      latest.current++;
    };
  }, [t, reload]);
  const players = room
    ? [
        ...room.players,
        ...room.waiting.map((p) => ({
          ...p,
          photoUrl: t.entries.find((e) => e.id === p.id)?.photoUrl ?? null,
          teamId: null,
          price: null,
        })),
      ]
    : [];
  return { room, error, reload, players };
}

// Scheduled matches that still name someone who left the team.
export const outdated = (t: Tournament) =>
  t.fixtures.filter(
    (f) =>
      !f.started &&
      f.lineups &&
      (["home", "away"] as const).some((side) =>
        f.lineups![side].some(
          (id) =>
            !t.auctionSquads.some((p) => p.id === id && p.teamId === f[side]),
        ),
      ),
  );

const purseFor = (room: Room, player: Player | undefined, teamId: string) => {
  const team = teamFor(room, teamId);
  if (!team) return 0;
  // Staying in the same team, the earlier price comes back first.
  return team.remaining + (player?.teamId === team.id ? player.price! : 0);
};

type Task =
  | { kind: "place" | "remove"; player: Player }
  | { kind: "add"; teamId: string };

export function SquadList({
  t,
  csrf,
  refresh,
  squads,
  rename,
}: DeskProps & { squads: Squads; rename: (teamId: string) => void }) {
  const { room, error, players } = squads;
  const [task, open] = useState<Task>();
  if (!room)
    return error ? (
      <Notice tone="error">
        {error}{" "}
        <button className="text" onClick={() => void squads.reload()}>
          Retry
        </button>
      </Notice>
    ) : (
      <p>Loading squads…</p>
    );
  const editable = room.finished && room.manager;
  return (
    <section className="people-list squads">
      <h2>Squads</h2>
      {!editable && (
        <p>Squads open for editing here when the auction has ended.</p>
      )}
      {room.teams.map((team) => {
        const squad = players
          .filter((p) => p.teamId === team.id)
          .sort((a, b) => a.name.localeCompare(b.name));
        return (
          <section key={team.id} className="squad" aria-label={team.name}>
            <header>
              <Mark name={team.name} logo={team.logoUrl} />
              <span>
                <strong>{team.name}</strong>
                <small>
                  {squad.length} {squad.length === 1 ? "player" : "players"} ·{" "}
                  {pts(team.remaining)} left
                </small>
              </span>
              {!t.auctionRuns && (
                <Button tone="quiet" onClick={() => rename(team.id)}>
                  Rename<span className="sr"> {team.name}</span>
                </Button>
              )}
              {editable && (
                <Button onClick={() => open({ kind: "add", teamId: team.id })}>
                  <Plus size={16} aria-hidden />
                  Add<span className="sr"> players to {team.name}</span>
                </Button>
              )}
            </header>
            {!squad.length && <p>No players yet.</p>}
            <ul>
              {squad.map((p) => (
                <li key={p.id}>
                  <Avatar photo={p} />
                  <span>
                    <strong>{p.name}</strong>
                    <small>{pts(p.price!)}</small>
                  </span>
                  {editable && (
                    <>
                      <Button
                        tone="quiet"
                        onClick={() => open({ kind: "place", player: p })}
                      >
                        Change<span className="sr"> {p.name}</span>
                      </Button>
                      <Button
                        tone="quiet"
                        onClick={() => open({ kind: "remove", player: p })}
                      >
                        Remove<span className="sr"> {p.name}</span>
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {task && (
        <SquadDialog
          {...{ t, csrf, refresh, squads }}
          task={task}
          close={() => open(undefined)}
        />
      )}
    </section>
  );
}

export function SquadDialog({
  task,
  ...props
}: DeskProps & { squads: Squads; task: Task; close: () => void }) {
  if (!props.squads.room) return null;
  return task.kind === "add" ? (
    <AddToTeam {...props} teamId={task.teamId} />
  ) : (
    <Place {...props} player={task.player} remove={task.kind === "remove"} />
  );
}

function Place({
  t,
  csrf,
  refresh,
  squads,
  player: opened,
  remove,
  close,
}: DeskProps & {
  squads: Squads;
  player: Player;
  remove: boolean;
  close: () => void;
}) {
  const { submit, busy, error, fail } = useSubmit(csrf);
  const room = squads.room!;
  const player = squads.players.find((p) => p.id === opened.id) ?? opened;
  const from = teamFor(room, player.teamId);
  const [teamId, choose] = useState(player.teamId ?? "");
  const [price, type] = useState(String(player.price ?? 0));
  const amount = Number(price);
  const purse = purseFor(room, player, teamId);
  const problem =
    remove || !teamId
      ? ""
      : price === "" || !Number.isSafeInteger(amount) || amount < 0
        ? "Enter a price of 0 or more."
        : amount > purse
          ? teamFor(room, teamId)!.name + " has only " + pts(purse) + "."
          : "";
  const same = !remove && teamId === player.teamId && amount === player.price;
  return (
    <Dialog
      title={
        remove
          ? "Remove from team?"
          : from
            ? "Change team or price"
            : "Put in a team"
      }
      eyebrow={player.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (problem || same || (!remove && !teamId)) return;
          void submit(
            "/auctions/" + t.id,
            {
              action: "assign",
              version: room.version,
              playerId: player.id,
              teamId: remove ? null : teamId,
              amount: remove ? 0 : amount,
            },
            () => {
              close();
              refresh();
            },
            () => void squads.reload(),
          );
        }}
      >
        {remove ? (
          <p>
            {player.name} leaves {from?.name}, which gets{" "}
            {pts(player.price ?? 0)} back. The player stays in the tournament
            without a team.
          </p>
        ) : (
          <>
            <Field label="Team">
              <select
                required
                value={teamId}
                disabled={busy}
                onChange={(e) => {
                  choose(e.target.value);
                  fail("");
                }}
              >
                <option value="" disabled>
                  Choose team
                </option>
                {room.teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name} · {pts(purseFor(room, player, team.id))} left
                  </option>
                ))}
              </select>
            </Field>
            <Price value={price} change={type} busy={busy} />
          </>
        )}
        {(problem || error) && <Notice tone="error">{problem || error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            tone={remove ? "danger" : "primary"}
            disabled={busy || !!problem || same || (!remove && !teamId)}
          >
            {busy ? "Saving…" : remove ? "Remove from team" : "Save"}
          </Button>
        </Actions>
      </form>
    </Dialog>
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
  <Field label="Price · pts">
    <input
      type="number"
      inputMode="numeric"
      min={0}
      required
      value={value}
      readOnly={busy}
      onChange={(e) => change(e.target.value)}
    />
  </Field>
);

function AddToTeam({
  t,
  csrf,
  refresh,
  squads,
  teamId,
  close,
}: DeskProps & { squads: Squads; teamId: string; close: () => void }) {
  const room = squads.room!;
  const team = teamFor(room, teamId)!;
  const [q, search] = useState("");
  const [price, type] = useState("0");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [said, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  // A lost reply is repeated as the same request, never as a second one.
  const keys = useRef(new Map<string, string>());
  const amount = Number(price);
  const problem =
    price === "" || !Number.isSafeInteger(amount) || amount < 0
      ? "Enter a price of 0 or more."
      : amount > team.remaining
        ? team.name + " has only " + pts(team.remaining) + "."
        : "";
  const name = q.trim().normalize();
  const free = squads.players
    .filter((p) => !p.teamId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const listed = free.filter((p) =>
    p.name.toLowerCase().includes(name.toLowerCase()),
  );
  const taken = squads.players.find(
    (p) => p.name.toLowerCase() === name.toLowerCase(),
  );
  const post = async (path: string, body: object) => {
    const same = JSON.stringify([path, body]);
    const key = keys.current.get(same) ?? crypto.randomUUID();
    keys.current.set(same, key);
    const reply = await api<{ id: string }>(
      path,
      "POST",
      body,
      csrf,
      key,
      AbortSignal.timeout(15000),
    );
    keys.current.delete(same);
    return reply;
  };
  async function add(player: { id: string | null; name: string }) {
    if (working.current || problem) return;
    working.current = true;
    wait(true);
    fail("");
    say("");
    let made = false;
    try {
      let { id } = player;
      if (!id) {
        id = (
          await post("/tournaments/" + t.id + "/entries", {
            kind: "player",
            name: player.name,
            players: [],
          })
        ).id;
        made = true;
      }
      await post("/auctions/" + t.id, {
        action: "assign",
        version: room.version,
        playerId: id,
        teamId,
        amount,
      });
      say(player.name + " is in " + team.name + ".");
      search("");
    } catch (e) {
      fail(
        made
          ? player.name +
              " was created, but is not in the team yet. Choose the name below. " +
              message(e)
          : message(e),
      );
    }
    // Wait for the new purse and version before the next player.
    await squads.reload();
    refresh();
    working.current = false;
    wait(false);
    input.current?.focus();
  }
  return (
    <Dialog
      title="Add players"
      eyebrow={team.name + " · " + pts(team.remaining) + " left"}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="finder">
        <Price value={price} change={type} busy={busy} />
        <Field label="Find or create a player">
          <input
            ref={input}
            type="search"
            autoComplete="off"
            maxLength={50}
            placeholder="Type a name"
            value={q}
            readOnly={busy}
            onChange={(e) => {
              search(e.target.value);
              say("");
              fail("");
            }}
          />
        </Field>
        {name && !taken && (
          <Button
            tone="primary"
            disabled={busy || !!problem}
            onClick={() => void add({ id: null, name })}
          >
            <Plus size={16} aria-hidden />
            Create and add “{name}”
          </Button>
        )}
        {taken?.teamId && (
          <p>
            {taken.name} is in {teamFor(room, taken.teamId)?.name}. Use Change
            there to move this player.
          </p>
        )}
        <span role="status" className={said ? "finder-note" : "sr"}>
          {said}
        </span>
        {(problem || error) && <Notice tone="error">{problem || error}</Notice>}
        <ul aria-label="Players without a team">
          {listed.map((p) => (
            <li key={p.id}>
              <Avatar photo={p} />
              <span>
                <strong>{p.name}</strong>
                <small>No team</small>
              </span>
              <Button disabled={busy || !!problem} onClick={() => void add(p)}>
                Add<span className="sr"> {p.name}</span>
              </Button>
            </li>
          ))}
        </ul>
        {!free.length && !name && (
          <p>Everyone is in a team. Type a name to create a new player.</p>
        )}
        <Actions>
          <Button disabled={busy} onClick={close}>
            Done
          </Button>
        </Actions>
      </div>
    </Dialog>
  );
}

export function LineupNotice({ t }: { t: Tournament }) {
  const old = outdated(t).length;
  if (!old) return null;
  return (
    <Notice>
      {old === 1
        ? "1 scheduled match still has"
        : old + " scheduled matches still have"}{" "}
      a player who left the team.{" "}
      <Action to={"tournaments/" + t.id}>Change lineups</Action>
    </Notice>
  );
}
