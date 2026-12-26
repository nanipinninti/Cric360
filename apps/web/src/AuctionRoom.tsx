import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Gavel, Pencil, Shuffle, Undo2 } from "lucide-react";
import type {
  AuctionCommand,
  Room,
} from "../../../packages/contracts/src/auction.ts";
import { Actions, Button, Dialog, Field, Notice } from "./ui";
import { Stage, Recap, Crest, Projector } from "./AuctionCast";
import {
  display,
  number,
  pts,
  teamFor,
} from "../../../packages/contracts/src/auctionDisplay";
import {
  canFinish,
  correctedNote,
  correctionError,
  currentSet,
  draw,
  firstRun,
  floorError,
  followRun,
  nextUp,
  ownerError,
  ownerLine,
  ownerStatus,
  recallRun,
  reviewOf,
  roleName,
  runKey,
  setCounts,
  setText,
  type Decision,
  type Run,
} from "../../../packages/contracts/src/auctionDesk";
import { ShareButton, slug } from "./Share";
import { ignoreRepeatTap } from "./repeatTap";
import "./auctionRoom.css";

type Props = {
  tools?: React.ReactNode;
  admin?: boolean;
  room: Room;
  locked: boolean;
  pending: boolean;
  send: (cmd: AuctionCommand) => Promise<boolean>;
  projector: boolean;
  connection: string;
  // When the server last answered.
  confirmed?: number;
};
type Team = Room["teams"][number];

// Remembered on this device, so a closed lot or a reload changes nothing.
function useRun(room: Room) {
  const key = runKey(room.id);
  const [run, set] = useState(() => {
    try {
      return recallRun(room, localStorage.getItem(key));
    } catch {
      return firstRun;
    }
  });
  const keep = useCallback(
    (next: Run) => {
      set(next);
      try {
        if (next.set || next.again)
          localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        // Without storage the choice lasts until the page is closed.
      }
    },
    [key],
  );
  useEffect(() => {
    if (!room.conductor) return;
    const next = followRun(room, run);
    if (next !== run) keep(next);
  }, [room, run, keep]);
  return [run, keep] as const;
}

function Present({
  room,
  run,
  choose,
  disabled,
  send,
}: {
  room: Room;
  run: Run;
  choose: (run: Run) => void;
  disabled: boolean;
  send: Props["send"];
}) {
  const [selection, setSelection] = useState("");
  const sets = useRef<HTMLSelectElement>(null);
  const { left, unsold, again, eligible, pick, following, text, note } = nextUp(
    room,
    run,
    selection,
  );
  // A player who joins meanwhile does not replace the one on the screen.
  useEffect(() => {
    if (pick) setSelection(pick.id);
  }, [pick?.id]);
  if (!left) return <Notice>All players have been assigned.</Notice>;
  const { version } = room;
  return (
    <section className="lotControls">
      <h2>
        {again ? "Re-auction" : "Next player"}{" "}
        <small>{eligible.length} eligible</small>
      </h2>
      <div className="lotFields">
        <Field label="Set">
          <select
            ref={sets}
            value={run.set}
            onChange={(e) => choose({ set: e.target.value, again: 0, version })}
          >
            <option value="">All sets</option>
            {setCounts(room).map(({ name }) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </Field>
        <Field label="Player">
          <select
            value={pick?.id ?? ""}
            onChange={(e) => setSelection(e.target.value)}
          >
            {!pick && <option value="">No players left</option>}
            {eligible.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {again ? " · Unsold" : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="lotDraw">
        <span className="lotPick" role="status">
          {text}
        </span>
        <Actions>
          <Button
            disabled={disabled || eligible.length < 2}
            onClick={() => setSelection(draw(eligible))}
          >
            <Shuffle size={16} aria-hidden />
            Draw random
          </Button>
          <Button
            tone="primary"
            disabled={disabled || !pick}
            onClick={() =>
              send({ action: "present", version, playerId: pick.id })
            }
          >
            {again ? "Re-auction player" : "Present player"}
          </Button>
        </Actions>
      </div>
      {(following || unsold > 0) && (
        <div className="lotDraw lotTurn">
          <span role="status">{note}</span>
          <Actions>
            {following && (
              <Button
                tone="primary"
                onClick={() => {
                  ignoreRepeatTap();
                  choose({ set: following, again: 0, version });
                  // This button is gone now.
                  sets.current?.focus();
                }}
              >
                Go to {following}
              </Button>
            )}
            {unsold > 0 && (
              <Button
                onClick={() => {
                  ignoreRepeatTap();
                  choose({ ...run, again: again ? 0 : version, version });
                }}
              >
                {again ? "Stop re-auction" : `Re-auction unsold (${unsold})`}
              </Button>
            )}
          </Actions>
        </div>
      )}
    </section>
  );
}

function Sets({ room, run }: { room: Room; run: Run }) {
  const { set } = currentSet(room, run);
  return (
    <div
      className="lotSets"
      role="group"
      aria-label="Auction sets"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col">Waiting</th>
            <th scope="col">Sold</th>
            <th scope="col">Unsold</th>
          </tr>
        </thead>
        <tbody>
          {setCounts(room).map((s) => (
            <tr key={s.name} aria-current={s.name === set || undefined}>
              <th scope="row">
                {s.name}
                {s.retained > 0 && <small>{s.retained} retained</small>}
              </th>
              <td>{s.waiting}</td>
              <td>{s.sold}</td>
              <td>{s.unsold}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bands({ room }: { room: Room }) {
  if (room.settings!.bands.length < 2) return null;
  return (
    <details
      className="lotBands"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.currentTarget.open = false;
        e.currentTarget.querySelector("summary")?.focus();
      }}
      onBlur={(e) => {
        // Wide screens float the list. Inline, closing would move the
        // control being tapped.
        if (
          matchMedia("(min-width: 961px)").matches &&
          !e.currentTarget.contains(e.relatedTarget)
        )
          e.currentTarget.open = false;
      }}
    >
      <summary>Bid increments</summary>
      <div
        className="lotBandList"
        role="group"
        aria-label="Bid increments"
        tabIndex={0}
      >
        {room.settings!.bands.map((band) => (
          <div className="lotLine" key={band.from}>
            <span>From {pts(band.from)}</span>
            <b>+{pts(band.step)}</b>
          </div>
        ))}
      </div>
    </details>
  );
}

function Bid({
  room,
  owner,
  disabled,
  changed,
  review,
}: {
  room: Room;
  owner: Team;
  disabled: boolean;
  changed?: string;
  review: (choice: Decision) => void;
}) {
  const live = room.live!;
  const [custom, setCustom] = useState<string>();
  const amount = custom === undefined ? live.next : Number(custom);
  const step = display(room).step;
  const [editing, edit] = useState(false);
  const amountField = useRef<HTMLInputElement>(null);
  // Drop an amount once the bidding has reached or passed it. Leave the field
  // alone during typing, or the next digits would extend the new amount.
  useEffect(() => {
    if (document.activeElement === amountField.current) return;
    setCustom((value) =>
      value !== undefined && Number(value) < live.next ? undefined : value,
    );
  }, [live.next]);
  const error = ownerError(room, owner, amount);
  if (room.settings!.mode === "physical")
    return (
      <Notice>Only the auctioneer can enter floor bids in this room.</Notice>
    );
  if (live.teamId === owner.id)
    return (
      <Notice tone="success">
        Your team is leading. After sale · {pts(owner.remaining - live.amount!)}
      </Notice>
    );
  return (
    <section className="lotControls" data-bidding="owner">
      <div className="lotChoice">
        <span role="status" className={changed ? "lotError" : ""}>
          {changed
            ? changed
            : editing
              ? "Minimum · " + pts(live.next)
              : "Increment · +" + pts(step)}
        </span>
        <Button
          tone="quiet"
          aria-expanded={editing}
          onClick={() => {
            edit(!editing);
            setCustom(undefined);
          }}
        >
          {editing ? "Use next bid" : "Custom bid"}
        </Button>
      </div>
      {editing && (
        <>
          <div className="lotFields">
            <Field label="Bid amount">
              <input
                ref={amountField}
                type="number"
                inputMode="numeric"
                min={live.next}
                step={room.settings!.bands.length === 1 ? step : "any"}
                max={owner.remaining}
                value={custom ?? live.next}
                aria-invalid={!!error}
                aria-describedby="ownerHelp"
                onFocus={() => setCustom((value) => value ?? String(live.next))}
                onBlur={() => amount < live.next && setCustom(undefined)}
                onChange={(e) => setCustom(e.target.value)}
              />
            </Field>
          </div>
          <Bands room={room} />
        </>
      )}
      <p id="ownerHelp" className={error ? "lotError" : ""} aria-live="polite">
        {error || "Purse after sale · " + pts(owner.remaining - amount)}
      </p>
      <Button
        tone="primary"
        disabled={disabled || !!error}
        onClick={() =>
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
        <Gavel size={18} aria-hidden />
        {error ? "Bid" : "Bid " + pts(amount)}
      </Button>
    </section>
  );
}

// One tap on a team records its bid, to keep pace with a room. Nothing asks for
// confirmation, because the last bid can be taken back or corrected.
function Floor({
  room,
  disabled,
  send,
}: {
  room: Room;
  disabled: boolean;
  send: Props["send"];
}) {
  const live = room.live!;
  const [custom, setCustom] = useState<string>();
  const [fixing, fix] = useState<number>();
  const amount = custom === undefined ? live.next : Number(custom);
  const problem = floorError(room, amount);
  const valid = !problem;
  // An amount typed for one bid says nothing about the next.
  // Someone still typing starts over, so half an amount never joins the new one.
  const field = useRef<HTMLInputElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    setCustom(undefined);
    moved.current = true;
  }, [live.next, live.teamId]);
  // Only when the new price is in the field, or the next digits join it.
  useLayoutEffect(() => {
    if (!moved.current || custom !== undefined) return;
    moved.current = false;
    if (document.activeElement === field.current) field.current?.select();
  }, [custom, live.next, live.teamId]);
  const leader = teamFor(room, live.teamId);
  // Without a bid there is nothing to correct, also not after the next one.
  useEffect(() => {
    if (!live.teamId) fix(undefined);
  }, [live.teamId]);
  const [sending, wait] = useState(false);
  const record = async (cmd: AuctionCommand) => {
    wait(true);
    await send(cmd);
    wait(false);
  };
  const still = disabled || !leader;
  const target = { version: room.version, playerId: live.playerId };
  return (
    <section className="lotControls" data-bidding="floor">
      <div className="lotCall">
        <h2>
          Tap a team to bid <b>{valid ? pts(amount) : ""}</b>
        </h2>
        <Field label="Bid amount">
          <input
            ref={field}
            type="number"
            inputMode="numeric"
            min={live.next}
            value={custom ?? live.next}
            aria-invalid={!valid}
            aria-describedby="floorHelp"
            onFocus={(e) => e.target.select()}
            onBlur={() => custom === "" && setCustom(undefined)}
            onChange={(e) => setCustom(e.target.value)}
          />
        </Field>
      </div>
      <p id="floorHelp" className={valid ? "" : "lotError"} aria-live="polite">
        {sending
          ? "Recording…"
          : valid
            ? "Change the amount only when a team jumps ahead."
            : problem}
      </p>
      <div className="lotTeams" role="group" aria-label="Floor bids">
        {room.teams.map((team) => {
          const leads = team.id === live.teamId;
          const short = team.remaining < amount;
          return (
            <button
              key={team.id}
              type="button"
              data-leads={leads}
              // Keep the place of the focus while a bid is on its way.
              aria-disabled={disabled || leads || short || !valid}
              onClick={() => {
                if (disabled || leads || short || !valid) return;
                void record({
                  action: "bid",
                  ...target,
                  teamId: team.id,
                  amount,
                  floor: true,
                });
              }}
            >
              <Crest room={room} team={team} />
              <span>
                <strong>{team.name}</strong>
                <small>
                  {leads
                    ? "Leading"
                    : short
                      ? "Only " + pts(team.remaining)
                      : pts(team.remaining)}
                </small>
              </span>
            </button>
          );
        })}
      </div>
      <Actions>
        <Button
          aria-disabled={still}
          onClick={() => {
            if (still) return;
            // One bid at a time, however often it is tapped.
            ignoreRepeatTap();
            void record({ action: "undo", ...target });
          }}
        >
          <Undo2 size={16} aria-hidden />
          Undo last bid
        </Button>
        <Button
          aria-disabled={still}
          onClick={() => {
            if (!still) fix(room.version);
          }}
        >
          <Pencil size={16} aria-hidden />
          Correct bid
        </Button>
      </Actions>
      <Bands room={room} />
      {fixing !== undefined && leader && (
        <Correct
          key={fixing}
          room={room}
          moved={fixing !== room.version}
          again={() => fix(room.version)}
          disabled={disabled}
          close={() => fix(undefined)}
          send={send}
        />
      )}
    </section>
  );
}

function Correct({
  room,
  moved,
  again,
  disabled,
  close,
  send,
}: {
  room: Room;
  moved: boolean;
  again: () => void;
  disabled: boolean;
  close: () => void;
  send: Props["send"];
}) {
  const live = room.live!;
  const [teamId, choose] = useState(live.teamId!);
  const [value, type] = useState(String(live.amount));
  const [wrong] = useState({
    team: teamFor(room, live.teamId),
    at: live.amount,
  });
  const team = teamFor(room, teamId)!;
  const amount = Number(value);
  const error = correctionError(room, team, amount);
  const same = teamId === live.teamId && amount === live.amount;
  const player = room.players.find((p) => p.id === live.playerId);
  return (
    <Dialog title="Correct bid" eyebrow={player?.name} onClose={close}>
      <form
        className="lotReview"
        onSubmit={(e) => {
          e.preventDefault();
          if (disabled || moved || error || same) return;
          ignoreRepeatTap();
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
        <p>
          Recorded now: {wrong.team?.name}, {pts(wrong.at)}. The amount can be
          lower. Bids at or above it are taken back.
        </p>
        <Field label="Right team">
          <select value={teamId} onChange={(e) => choose(e.target.value)}>
            {room.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Right amount · pts">
          <input
            type="number"
            inputMode="numeric"
            required
            value={value}
            aria-invalid={!!error}
            aria-describedby="correctHelp"
            onChange={(e) => type(e.target.value)}
          />
        </Field>
        <p id="correctHelp" className="lotError" aria-live="polite">
          {error}
        </p>
        {moved ? (
          <>
            <Notice tone="error">The bidding moved on. Check it again.</Notice>
            <Button type="button" onClick={again}>
              Show the latest bid
            </Button>
          </>
        ) : (
          <Actions>
            <Button type="button" onClick={close}>
              Cancel
            </Button>
            <Button tone="primary" disabled={disabled || !!error || same}>
              Save correction
            </Button>
          </Actions>
        )}
      </form>
    </Dialog>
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
  const finish = decision.action === "finish";
  const { title, eyebrow, player, team, lines, note, action } = reviewOf(
    room,
    decision,
  );
  return (
    <Dialog title={title} eyebrow={eyebrow} onClose={cancel}>
      <div className="lotReview">
        {!finish && <h2>{player?.name}</h2>}
        {team && (
          <strong className="auc-lineup">
            <Crest room={room} team={team} />
            {team.name}
          </strong>
        )}
        {lines.map(([name, value]) => (
          <div className="lotLine" key={name}>
            <span>{name}</span>
            <b>{value}</b>
          </div>
        ))}
        <p>{note}</p>
        <Actions>
          <Button onClick={cancel}>Cancel</Button>
          <Button tone={finish ? "danger" : "primary"} onClick={confirm}>
            {action}
          </Button>
        </Actions>
      </div>
    </Dialog>
  );
}

function Ledger({ room }: { room: Room }) {
  const current = room.finished ? [] : display(room).bids;
  const previous = room.history
    .filter((e) => e.action === "bid")
    .slice(current.length);
  function bids(entries: typeof current) {
    return (
      <div className="lotList" role="group" aria-label="Bids" tabIndex={0}>
        {entries.map((entry) => (
          <div className="lotLine" key={entry.version}>
            {teamFor(room, entry.teamId) && (
              <Crest room={room} team={teamFor(room, entry.teamId)!} />
            )}
            <span>
              {teamFor(room, entry.teamId)?.name}
              <small>
                {room.players.find((p) => p.id === entry.playerId)?.name}
              </small>
            </span>
            <b>{pts(entry.amount!)}</b>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="lotLedger">
      {!room.finished && (
        <section>
          <h2>Latest bids</h2>
          {current.length ? (
            bids(current)
          ) : (
            <p>Confirmed bids for this lot will appear here.</p>
          )}
        </section>
      )}
      <section>
        <h2>Team purses</h2>
        {room.teams.map((team) => {
          const squad = room.players.filter((p) => p.teamId === team.id);
          return (
            <details key={team.id}>
              <summary>
                <Crest room={room} team={team} />
                <span>
                  {team.name}
                  <small>{squad.length} in squad</small>
                </span>
                <b>{pts(team.remaining)}</b>
              </summary>
              {squad.length ? (
                squad.map((p) => (
                  <div className="lotLine" key={p.id}>
                    <span>
                      {p.name}
                      <small>{p.status}</small>
                    </span>
                    <b>{pts(p.price!)}</b>
                    <ShareButton
                      compact
                      about={p.name}
                      card={() => ({
                        kind: "sale",
                        file: slug(p.name, "auction"),
                        label: "Auction",
                        context: room.name,
                        name: p.name,
                        team: team.name,
                        price: number.format(p.price!),
                        note:
                          p.status === "retained" ? "Retained by" : "Sold to",
                      })}
                    />
                  </div>
                ))
              ) : (
                <p>No players assigned yet.</p>
              )}
            </details>
          );
        })}
      </section>
      <section>
        <h2>Player pool</h2>
        <details>
          <summary>
            {room.players.filter((p) => p.status === "available").length}{" "}
            available ·{" "}
            {room.players.filter((p) => p.status === "unsold").length} unsold
          </summary>
          <div
            className="lotList"
            role="group"
            aria-label="Player pool"
            tabIndex={0}
          >
            {room.players.map((p) => (
              <div className="lotLine" key={p.id}>
                <span>
                  {p.name}
                  <small>{p.category}</small>
                </span>
                <b className="lotStatus">{p.status}</b>
              </div>
            ))}
          </div>
        </details>
      </section>
      {!!previous.length && (
        <details>
          <summary>
            {room.finished ? "Bid history" : "Earlier bids"} · {previous.length}
          </summary>
          {bids(previous)}
        </details>
      )}
    </div>
  );
}

export function AuctionRoom(props: Props) {
  const { room, projector, locked, pending, send } = props;
  const { live, conductor, finished, version } = room;
  const owner = teamFor(room, room.ownerTeamId);
  const disabled = locked || pending;
  const [run, choose] = useRun(room);
  const [decision, setDecision] = useState<Decision | null>(null);
  // Keep the warning for the lot it interrupted, not the next one.
  const [interrupted, setChanged] = useState<{ lot: number; note: string }>();
  const invalid =
    decision &&
    (disabled ||
      decision.version !== version ||
      (decision.action === "bid" && !decision.floor
        ? decision.teamId !== owner?.id
        : !conductor));
  const { lot } = display(room);
  const changed = interrupted?.lot === lot ? interrupted.note : undefined;
  const moved = decision?.version !== version;
  useEffect(() => {
    if (invalid) {
      setDecision(null);
      setChanged({
        lot,
        note: moved
          ? "Room changed. Check the latest bid."
          : "Not sent. Review it again.",
      });
    }
  }, [invalid, lot, moved]);
  function review(choice: Decision) {
    ignoreRepeatTap();
    setChanged(undefined);
    setDecision(choice);
  }
  if (projector) return <Projector {...props} />;
  const mode = room.settings!.mode;
  const status = ownerStatus(room);
  const corrected = correctedNote(room);
  const active = conductor && !finished && currentSet(room, run);
  return (
    <div
      className="lotDesk"
      data-role={
        conductor
          ? "desk"
          : owner
            ? "owner"
            : room.manager
              ? "manager"
              : "viewer"
      }
    >
      <div className="lotStage">
        <div className="lotRole">
          <span className="lotLabel">
            {lot > 0 && !room.finished && <>Lot {lot} · </>}
            {roleName(room, props.admin)}
          </span>
          {status && (
            <strong data-status={status} role="status">
              {status}
            </strong>
          )}
        </div>
        {owner && (
          <div className="lotOwner">
            <Crest room={room} team={owner} />
            <div>
              <strong>{owner.name}</strong>
              <small>{ownerLine(room, owner)}</small>
            </div>
            <span>
              Available<b>{pts(owner.remaining)}</b>
            </span>
          </div>
        )}
        {active && (
          <p className="lotNow">
            <strong title={active.name}>{active.name}</strong>
            <span>{setText(active)}</span>
          </p>
        )}
        {finished ? (
          <Recap room={room} />
        ) : (
          <Stage room={room} stale={locked && !pending} />
        )}
        {changed && !live && (owner || conductor) && !finished && (
          <Notice tone="error">{changed}</Notice>
        )}
        {!finished && live && (
          <>
            {owner && (
              <Bid
                key={"owner" + live.playerId + owner.id}
                room={room}
                owner={owner}
                disabled={disabled}
                changed={changed}
                review={review}
              />
            )}
            {conductor && mode !== "online" && (
              <Floor
                key={"floor" + live.playerId}
                room={room}
                disabled={disabled}
                send={send}
              />
            )}
            {/* Everyone sees that the price did not move by itself.
                Below the team buttons, so those never shift. */}
            {corrected && (
              <p role="status" className="lotFixed">
                {corrected}
              </p>
            )}
            {conductor && (
              <div className="lotClose">
                <span role="status" className={changed ? "lotError" : ""}>
                  {changed
                    ? changed
                    : live.teamId
                      ? "Sell to the leading team"
                      : "No bids yet"}
                </span>
                <Button
                  disabled={disabled}
                  onClick={() =>
                    review({
                      action: "close",
                      version,
                      playerId: live.playerId,
                    })
                  }
                >
                  Close lot
                </Button>
              </div>
            )}
          </>
        )}
        {!finished &&
          !live &&
          (conductor ? (
            <>
              <Present
                room={room}
                run={run}
                choose={choose}
                disabled={disabled}
                send={send}
              />
              {canFinish(room) && (
                <div className="lotClose">
                  <span>All lots resolved</span>
                  <Button
                    tone="danger"
                    disabled={disabled}
                    onClick={() => review({ action: "finish", version })}
                  >
                    End auction
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p role="status">
              {room.manager
                ? "Assign an auctioneer and team owners in Manage access. Each person claims their role with a private code."
                : "The auctioneer will present the next player here."}
            </p>
          ))}
      </div>
      <div className="lotRail">
        {active && <Sets room={room} run={run} />}
        {!conductor && !owner && props.tools}
        <Ledger room={room} />
        {(conductor || owner) && props.tools}
      </div>
      {decision && !invalid && (
        <Review
          room={room}
          decision={decision}
          cancel={() => {
            ignoreRepeatTap();
            setDecision(null);
          }}
          confirm={() => {
            ignoreRepeatTap();
            setDecision(null);
            void send(decision);
          }}
        />
      )}
    </div>
  );
}
