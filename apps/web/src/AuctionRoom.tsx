import { isValidBid } from "../../../packages/contracts/src/auction.ts";
import { useEffect, useRef, useState } from "react";
import { Gavel, Shuffle } from "lucide-react";
import type {
  AuctionCommand,
  Room,
} from "../../../packages/contracts/src/auction.ts";
import { Actions, Button, Dialog, Field, Notice } from "./ui";
import { Stage, Recap, Crest, Projector } from "./AuctionCast";
import { display, number, pts, teamFor } from "./auctionDisplay";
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
};
type Decision = Extract<AuctionCommand, { action: "bid" | "close" | "finish" }>;
type Team = Room["teams"][number];

function Present({
  room,
  disabled,
  send,
}: {
  room: Room;
  disabled: boolean;
  send: Props["send"];
}) {
  const [category, setCategory] = useState("");
  const [selection, setSelection] = useState("");
  const pool = room.players.filter(
    (p) => p.status === "available" || p.status === "unsold",
  );
  const eligible = pool.filter((p) => !category || category === p.category);
  const pick =
    eligible.find((p) => p.id === selection) ??
    eligible.find((p) => p.status === "available") ??
    eligible[0];
  if (!pool.length) return <Notice>All players have been assigned.</Notice>;
  return (
    <section className="lotControls">
      <h2>
        Next player <small>{eligible.length} eligible</small>
      </h2>
      <div className="lotFields">
        <Field label="Category">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setSelection("");
            }}
          >
            <option value="">All categories</option>
            {[...new Set(pool.map((p) => p.category))].map((name) => (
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
                {p.status === "unsold" ? " · Unsold" : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="lotDraw">
        <span className="lotPick" role="status">
          {pick
            ? pick.name +
              " · " +
              pick.category +
              (pick.status === "unsold" ? " · Unsold" : "")
            : "Select another category."}
        </span>
        <Actions>
          <Button
            disabled={disabled || eligible.length < 2}
            onClick={() =>
              setSelection(
                eligible[Math.floor(Math.random() * eligible.length)].id,
              )
            }
          >
            <Shuffle size={16} aria-hidden />
            Draw random
          </Button>
          <Button
            tone="primary"
            disabled={disabled || !pick}
            onClick={() =>
              send({
                action: "present",
                version: room.version,
                playerId: pick.id,
              })
            }
          >
            {pick?.status === "unsold" ? "Re-auction player" : "Present player"}
          </Button>
        </Actions>
      </div>
    </section>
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
  owner?: Team;
  disabled: boolean;
  changed?: string;
  review: (choice: Decision) => void;
}) {
  const live = room.live!;
  const [floorId, setFloorId] = useState("");
  const [custom, setCustom] = useState<string>();
  const team = owner ?? teamFor(room, floorId);
  const amount = custom === undefined ? live.next : Number(custom);
  const step = display(room).step;
  const [editing, edit] = useState(false);
  const leads = !!team && live.teamId === team.id;
  const amountField = useRef<HTMLInputElement>(null);
  // Drop an amount once the bidding has reached or passed it. Leave the field
  // alone during typing, or the next digits would extend the new amount.
  useEffect(() => {
    if (document.activeElement === amountField.current) return;
    setCustom((value) =>
      value !== undefined && Number(value) < live.next ? undefined : value,
    );
  }, [live.next]);
  const error = !team
    ? ""
    : leads
      ? "Already leading. Choose another team to raise."
      : team.remaining < live.next
        ? "Insufficient purse for the next bid."
        : !Number.isSafeInteger(amount) ||
            amount < live.next ||
            !isValidBid(room.settings!, live.next, amount)
          ? "Use " +
            pts(live.next) +
            " or a higher bid following the increments."
          : amount > team.remaining
            ? "Bid exceeds the remaining purse."
            : "";
  if (owner && room.settings!.mode === "physical")
    return (
      <Notice>Only the auctioneer can enter floor bids in this room.</Notice>
    );
  if (owner && live.teamId === owner.id)
    return (
      <Notice tone="success">
        Your team is leading. After sale · {pts(owner.remaining - live.amount!)}
      </Notice>
    );
  return (
    <section className="lotControls" data-bidding={owner ? "owner" : "floor"}>
      {owner && (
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
      )}
      {(!owner || editing) && (
        <>
          <div className="lotFields">
            {!owner && (
              <Field label="Floor team">
                <select
                  value={floorId}
                  onChange={(e) => setFloorId(e.target.value)}
                >
                  <option value="">Select team</option>
                  {room.teams.map((t) => (
                    <option
                      key={t.id}
                      value={t.id}
                      disabled={live.teamId === t.id}
                    >
                      {t.name} · {pts(t.remaining)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Bid amount">
              <input
                ref={amountField}
                type="number"
                inputMode="numeric"
                min={live.next}
                step={room.settings!.bands.length === 1 ? step : "any"}
                max={team?.remaining}
                value={custom ?? live.next}
                aria-invalid={!!error && !leads}
                aria-describedby={owner ? "ownerHelp" : "floorHelp"}
                onFocus={() => setCustom((value) => value ?? String(live.next))}
                onBlur={() => amount < live.next && setCustom(undefined)}
                onChange={(e) => setCustom(e.target.value)}
              />
            </Field>
          </div>
          {room.settings!.bands.length > 1 && (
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
          )}
        </>
      )}
      <p
        id={owner ? "ownerHelp" : "floorHelp"}
        className={error && !leads ? "lotError" : ""}
        aria-live="polite"
      >
        {error ||
          (team
            ? "Purse after sale · " + pts(team.remaining - amount)
            : "Choose the team bidding in the room.")}
      </p>
      <Button
        tone="primary"
        disabled={disabled || !team || !!error}
        onClick={() =>
          team &&
          review({
            action: "bid",
            playerId: live.playerId,
            teamId: team.id,
            amount,
            version: room.version,
            floor: !owner,
          })
        }
      >
        <Gavel size={18} aria-hidden />
        {!owner ? "Call floor bid" : error ? "Bid" : "Bid " + pts(amount)}
      </Button>
    </section>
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
  const bid = decision.action === "bid";
  const finish = decision.action === "finish";
  const player = room.players.find((p) => p.id === room.live?.playerId);
  const team = teamFor(room, bid ? decision.teamId : room.live?.teamId);
  const amount = bid ? decision.amount : (room.live?.amount ?? 0);
  const action = finish
    ? "Confirm finish"
    : bid
      ? "Confirm bid"
      : team
        ? "Confirm sale"
        : "Mark unsold";
  return (
    <Dialog
      title={finish ? "End auction?" : bid ? "Confirm bid" : "Close lot?"}
      eyebrow={
        (bid ? (decision.floor ? "Floor bid" : "Owner bid") : room.name) +
        " · Lot " +
        room.history.filter((e) => e.action === "present").length
      }
      onClose={cancel}
    >
      <div className="lotReview">
        {finish ? (
          <p>
            End bidding for {room.name}? Unsold players cannot be recalled after
            this step.
          </p>
        ) : (
          <>
            <h2>{player?.name}</h2>
            {team ? (
              <>
                <strong className="auc-lineup">
                  <Crest room={room} team={team} />
                  {team.name}
                </strong>
                <div className="lotLine">
                  <span>{bid ? "Bid" : "Sale price"}</span>
                  <b>{pts(amount)}</b>
                </div>
                <div className="lotLine">
                  <span>Current purse</span>
                  <b>{pts(team.remaining)}</b>
                </div>
                <div className="lotLine">
                  <span>After sale</span>
                  <b>{pts(team.remaining - amount)}</b>
                </div>
                <p>
                  {bid
                    ? "Points are deducted only if this team wins."
                    : "This assigns the player and deducts the sale price."}
                </p>
              </>
            ) : (
              <p>
                No bids received. No points will be deducted. You can present
                this player again before the auction ends.
              </p>
            )}
          </>
        )}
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
  const { bids, lot } = display(room);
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
  const status =
    live && owner
      ? live.teamId === owner.id
        ? "Leading"
        : bids.some((b) => b.teamId === owner.id)
          ? "Outbid"
          : mode === "physical"
            ? "Floor bidding"
            : owner.remaining < live.next
              ? "Purse too low"
              : "Ready"
      : null;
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
            {lot > 0 && <>Lot {lot} · </>}
            {conductor
              ? props.admin
                ? "Admin · Auctioneer"
                : "Auctioneer"
              : owner
                ? "Team owner"
                : room.manager
                  ? "Organizer"
                  : "Watch only"}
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
            <strong>{owner.name}</strong>
            <span>
              Available<b>{pts(owner.remaining)}</b>
            </span>
          </div>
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
              <Bid
                key={"floor" + live.playerId}
                room={room}
                disabled={disabled}
                review={review}
              />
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
              <Present room={room} disabled={disabled} send={send} />
              {!room.players.some((p) => p.status === "available") && (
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
