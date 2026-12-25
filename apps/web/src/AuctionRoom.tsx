import { isValidBid } from "../../../packages/contracts/src/auction.ts";
import { useEffect, useState } from "react";
import { ArrowLeft, Gavel, Shuffle } from "lucide-react";
import type {
  AuctionCommand,
  Room,
  LotPlayer,
} from "../../../packages/contracts/src/auction.ts";
import { Actions, Brand, Button, Dialog, Field, Notice } from "./ui";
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
const number = new Intl.NumberFormat("en-US");
const pts = (value: number) => number.format(value) + " pts";
const teamFor = (room: Room, id?: string | null) =>
  room.teams.find((team) => team.id === id);
function increment(room: Room) {
  const bands = room.settings!.bands;
  return (
    [...bands]
      .reverse()
      .find((band) => band.from <= (room.live?.next ?? room.settings!.base))
      ?.step ?? bands[0].step
  );
}

function Portrait({ player }: { player: LotPlayer }) {
  const [failed, setFailed] = useState("");
  return (
    <div className="lotPortrait" aria-hidden>
      {player.photoUrl && failed !== player.photoUrl ? (
        <img
          src={player.photoUrl}
          alt=""
          onError={() => setFailed(player.photoUrl!)}
        />
      ) : (
        player.name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => Array.from(part)[0])
          .join("")
          .toUpperCase()
      )}
    </div>
  );
}

function Spotlight({ room, stale = false }: { room: Room; stale?: boolean }) {
  const { live, players, settings, finished } = room;
  const result = room.history.find(
    (entry) => entry.action === "sold" || entry.action === "unsold",
  );
  const player = players.find(
    (p) => p.id === (live?.playerId ?? result?.playerId),
  );
  if (!player || finished)
    return (
      <div className="lotWaiting" role="status">
        <Gavel size={36} aria-hidden />
        <h2>{finished ? "Auction complete" : "Ready for the first player"}</h2>
        <p>
          {finished
            ? players.filter((p) => p.teamId).length + " players assigned"
            : players.filter((p) => p.status === "available").length +
              " available"}{" "}
          · {room.teams.length} teams
        </p>
      </div>
    );
  const leader = teamFor(room, live ? live.teamId : player.teamId);
  const price = live ? (leader ? live.amount : live.next) : player.price;
  return (
    <div className="lotSpot" aria-live="polite" aria-atomic="true">
      <div className="lotBio">
        <Portrait player={player} />
        <div>
          <span className="lotLabel">{player.category}</span>
          <h2>{player.name}</h2>
          <p>Base {pts(settings!.base)}</p>
        </div>
      </div>
      <div className="lotQuote" data-state={player.status}>
        <div className="lotQuoteMain">
          <span className="lotLabel">
            {stale
              ? "Last confirmed"
              : live
                ? leader
                  ? "Leading bid"
                  : "Opening bid"
                : leader
                  ? "Sold to"
                  : "Lot closed"}
          </span>
          {leader && <strong>{leader.name}</strong>}
          <div
            className="lotValue"
            key={price}
            data-short={price != null && price < 100000}
            data-large={(price ?? 0) >= 10000000}
          >
            {price == null || player.status === "unsold" ? (
              "Unsold"
            ) : (
              <>
                {number.format(price)} <small>pts</small>
              </>
            )}
          </div>
        </div>
        <div className="lotStrip">
          {live ? (
            <>
              <span>
                Next <b>{pts(live.next)}</b>
              </span>
              <span>
                Then +<b>{pts(increment(room))}</b>
              </span>
            </>
          ) : leader ? (
            "Sale confirmed"
          ) : (
            "No bids received"
          )}
        </div>
      </div>
    </div>
  );
}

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
      <h2>Next player</h2>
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
          disabled={eligible.length < 2}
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
    </section>
  );
}

function Bid({
  room,
  owner,
  disabled,
  review,
}: {
  room: Room;
  owner?: Team;
  disabled: boolean;
  review: (choice: Decision) => void;
}) {
  const live = room.live!;
  const [floorId, setFloorId] = useState("");
  const [custom, setCustom] = useState<string>();
  const team = owner ?? teamFor(room, floorId);
  const amount = custom === undefined ? live.next : Number(custom);
  const step = increment(room);
  const error = !team
    ? ""
    : live.teamId === team.id
      ? "Already leading this lot."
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
        Your team is leading. The purse changes when the lot closes.
      </Notice>
    );
  return (
    <section className="lotControls">
      {!owner && <h2>Floor bid</h2>}
      <div className="lotFields">
        {!owner && (
          <Field label="Floor team">
            <select
              value={floorId}
              onChange={(e) => setFloorId(e.target.value)}
            >
              <option value="">Select team</option>
              {room.teams.map((t) => (
                <option key={t.id} value={t.id} disabled={live.teamId === t.id}>
                  {t.name} · {pts(t.remaining)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Bid amount">
          <input
            type="number"
            inputMode="numeric"
            min={live.next}
            step={room.settings!.bands.length === 1 ? step : "any"}
            max={team?.remaining}
            value={custom ?? live.next}
            aria-invalid={!!error}
            aria-describedby={owner ? "ownerHelp" : "floorHelp"}
            onChange={(e) => setCustom(e.target.value)}
          />
        </Field>
      </div>
      {room.settings!.bands.length > 1 && (
        <details className="lotBands">
          <summary>Bid increments</summary>
          {room.settings!.bands.map((band) => (
            <div className="lotLine" key={band.from}>
              <span>From {pts(band.from)}</span>
              <b>+{pts(band.step)}</b>
            </div>
          ))}
        </details>
      )}
      <p
        id={owner ? "ownerHelp" : "floorHelp"}
        className={error ? "lotError" : ""}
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
                <strong>{team.name}</strong>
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
  const bids = room.history.filter((entry) => entry.action === "bid");
  return (
    <div className="lotLedger">
      <section>
        <h2>Team purses</h2>
        {room.teams.map((team) => {
          const squad = room.players.filter((p) => p.teamId === team.id);
          return (
            <details key={team.id}>
              <summary>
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
          <div className="lotList">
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
      <section>
        <h2>Latest bids</h2>
        {bids.length ? (
          <div className="lotList">
            {bids.map((entry) => (
              <div className="lotLine" key={entry.version}>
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
        ) : (
          <p>Bids will appear here as they’re confirmed.</p>
        )}
      </section>
    </div>
  );
}

function Projector({ room, locked, connection }: Props) {
  return (
    <div className="lotVenue">
      <div className="lotVenueTop">
        <Brand />
        <h1>
          {room.name}
          {room.live &&
            " · Lot " +
              room.history.filter((e) => e.action === "present").length}
        </h1>
        <span role="status" className={locked ? "lotError" : ""}>
          {connection}
        </span>
        <a href={"/auction/" + room.id}>
          <ArrowLeft size={18} aria-hidden /> Room
        </a>
      </div>
      {locked && (
        <Notice tone="error">
          Updates paused. Showing the last confirmed room.
        </Notice>
      )}
      <Spotlight room={room} stale={locked} />
      <section>
        <h2 className="lotLabel">Remaining purses</h2>
        <div className="lotBalances">
          {room.teams.map((t) => (
            <div key={t.id}>
              {t.name}
              <b>{pts(t.remaining)}</b>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function AuctionRoom(props: Props) {
  const { room, projector, locked, pending, send } = props;
  const { live, conductor, finished, version } = room;
  const owner = teamFor(room, room.ownerTeamId);
  const disabled = locked || pending;
  const [decision, setDecision] = useState<Decision | null>(null);
  const [changed, setChanged] = useState(false);
  const invalid =
    decision &&
    (disabled ||
      decision.version !== version ||
      (decision.action === "bid" && !decision.floor
        ? decision.teamId !== owner?.id
        : !conductor));
  useEffect(() => {
    if (invalid) {
      setDecision(null);
      setChanged(true);
    }
  }, [invalid]);
  function review(choice: Decision) {
    setChanged(false);
    setDecision(choice);
  }
  if (projector) return <Projector {...props} />;
  const mode = room.settings!.mode;
  return (
    <div className="lotDesk">
      <div className="lotStage">
        <div className="lotRole">
          <span className="lotLabel">
            {room.history.some((e) => e.action === "present") && (
              <>
                Lot {room.history.filter((e) => e.action === "present").length}{" "}
                ·{" "}
              </>
            )}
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
          {owner && (
            <span>
              {owner.name} · Purse{" "}
              <b>
                {number.format(owner.remaining)} / {pts(room.settings!.budget)}
              </b>
            </span>
          )}
        </div>
        <Spotlight room={room} stale={locked && !pending} />
        {changed && (owner || conductor) && !finished && (
          <Notice tone="error">
            The room changed. Check the latest details before confirming again.
          </Notice>
        )}
        {!finished && live && (
          <>
            {owner && (
              <Bid
                key={"owner" + live.playerId + owner.id}
                room={room}
                owner={owner}
                disabled={disabled}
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
                <span>
                  {live.teamId ? "Sell to the leading team" : "No bids yet"}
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
            <p role="status">Waiting for the auctioneer to present a player.</p>
          ))}
      </div>
      <div className="lotRail">
        {props.tools}
        <Ledger room={room} />
      </div>
      {decision && !invalid && (
        <Review
          room={room}
          decision={decision}
          cancel={() => setDecision(null)}
          confirm={() => {
            setDecision(null);
            void send(decision);
          }}
        />
      )}
    </div>
  );
}
