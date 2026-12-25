import { useState, useEffect } from "react";
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Trophy,
  UsersRound,
} from "lucide-react";
import type { Room, LotPlayer } from "../../../packages/contracts/src/auction";
import { display, number, pts, totals, teamFor } from "./auctionDisplay";
import { Brand, Dialog } from "./ui";
import batter from "./batter.svg";
import bowler from "./bowler.svg";
import keeper from "./keeper.svg";
import "./auctionCast.css";

const colors = [
  "#72dbff",
  "#ffbd63",
  "#9ce5b6",
  "#b8abff",
  "#ffaea4",
  "#8bb9ff",
  "#f5db72",
  "#ffade2",
  "#77e2d7",
  "#ccd5ff",
  "#f4ba95",
  "#c6e07a",
];
export function Crest({ team, room }: { team: { name: string }; room: Room }) {
  const initials = team.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.match(/^\d{1,2}/)?.[0] ?? Array.from(p)[0])
    .join("")
    .toUpperCase();
  const index = room.teams.findIndex((t) => t.name === team.name);
  return (
    <span
      className="castMark"
      style={{ backgroundColor: colors[index % colors.length] }}
      aria-hidden
    >
      {initials}
    </span>
  );
}
function art(category = "") {
  if (/keep/i.test(category)) return keeper;
  return /bowl|spin|seam/i.test(category) ? bowler : batter;
}
function Portrait({ player }: { player?: LotPlayer }) {
  const [bad, fail] = useState("");
  const photo = player?.photoUrl;
  // Keep the illustration until a failed portrait can load.
  useEffect(() => {
    if (!photo || bad !== photo) return;
    const timer = setInterval(() => {
      const probe = new Image();
      probe.onload = () => fail("");
      probe.src = photo;
    }, 8000);
    return () => clearInterval(timer);
  }, [bad, photo]);
  return (
    <div className="castPortrait">
      {photo && bad !== photo ? (
        <img key={photo} alt="" src={photo} onError={() => fail(photo)} />
      ) : (
        <img className="castArt" src={art(player?.category)} alt="" />
      )}
      <div className="castCaption">
        <span>{player?.category ?? "Player auction"}</span>
        <h2 data-long={(player?.name.length ?? 0) > 22}>
          {player?.name ?? "Up next"}
        </h2>
      </div>
    </div>
  );
}
export function Stage({
  room,
  stale = false,
}: {
  room: Room;
  stale?: boolean;
}) {
  const { team, price, state, bids, player, recalled, key, step } =
    display(room);
  const label = {
    opening: "Opening bid",
    bid: "Leading bid",
    retained: "Retained by",
    sold: "Sold to",
    unsold: "Lot closed",
    waiting: "Auction ready",
    live: "Live",
    available: "Available",
    finished: "Auction complete",
  }[state];
  const sold = state === "sold" || state === "retained";
  const waiting = state === "waiting";
  const capped =
    room.live &&
    !room.teams.some(
      (t) => t.id !== team?.id && t.remaining >= room.live!.next,
    );
  const sub = capped
    ? team
      ? "No higher bid possible"
      : "No team can afford the opening bid"
    : state === "bid"
      ? "Next bid"
      : state === "opening"
        ? "Bid increment"
        : sold
          ? "Remaining purse"
          : state === "unsold"
            ? "Back in the pool"
            : "Players in the pool";
  return (
    <section
      className="lotSpot"
      data-state={state}
      aria-live="polite"
      aria-atomic="true"
    >
      <Portrait player={player} />
      <div className="lotQuote">
        <div className="castEyebrow">
          {stale ? "Last confirmed · " : ""}
          {recalled ? "Re-auction · " : ""}
          {label}
        </div>
        <div className="castLeader" data-long={(team?.name.length ?? 0) > 22}>
          {team ? (
            <>
              <Crest room={room} team={team} />
              <strong>{team.name}</strong>
            </>
          ) : waiting ? (
            "Waiting for the auctioneer"
          ) : state === "unsold" ? (
            "No bids received"
          ) : (
            "Awaiting first bid"
          )}
        </div>
        <div
          className="lotValue"
          key={key}
          data-size={
            waiting || price == null
              ? "text"
              : price >= 10000000
                ? "xl"
                : price >= 100000
                  ? "lg"
                  : price >= 10000
                    ? "md"
                    : "sm"
          }
        >
          {waiting ? (
            room.teams.length + " teams"
          ) : price == null ? (
            "Unsold"
          ) : (
            <>
              {number.format(price)}
              <small>pts</small>
            </>
          )}
        </div>
        <div className="castNext">
          <span>{sub}</span>
          <b>
            {capped
              ? null
              : room.live
                ? state === "opening"
                  ? "+" + pts(step)
                  : pts(room.live.next)
                : team
                  ? pts(team.remaining)
                  : waiting
                    ? room.players.length
                    : ""}
          </b>
          {state === "bid" && (
            <em>
              {bids.length} {bids.length === 1 ? "bid" : "bids"}
            </em>
          )}
          {sold && <em>{state === "sold" ? "Sold" : "Retained"}</em>}
        </div>
      </div>
    </section>
  );
}

export function Recap({ room }: { room: Room }) {
  const { sales, kept, unsold, spend } = totals(room);
  const ranks = sales.length
    ? sales
    : kept.slice().sort((a, b) => b.price! - a.price!);
  const top = ranks[0];
  return (
    <div className="castRecap">
      <div className="castResult">
        <span className="castEyebrow">Auction complete</span>
        <h2>Total spend</h2>
        <div className="castTotal" data-long={spend >= 10000000}>
          {number.format(spend)} <small>pts</small>
        </div>
        <div className="castStats">
          {[
            [sales.length, "Sold"],
            [kept.length, "Retained"],
            [unsold, "Unsold"],
          ].map(([v, k]) => (
            <div key={k}>
              <strong>{v}</strong>
              <span>{k}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="castRanking">
        <h2>
          <Trophy size="1em" />
          {!sales.length && top ? "Retained players" : "Top purchases"}
        </h2>
        {!sales.length && (
          <p>
            No purchases{top ? " · Retentions only" : " · No players assigned"}
          </p>
        )}
        {ranks.slice(0, 3).map((p, i) => {
          const team = teamFor(room, p.teamId)!;
          return (
            <div key={p.id} className="castRank">
              <span>{String(i + 1).padStart(2, "0")}</span>
              <Crest room={room} team={team} />
              <div>
                <strong title={p.name}>{p.name}</strong>
                <small title={team.name}>
                  {p.status === "retained" ? "Retained · " : ""}
                  {team.name}
                </small>
              </div>
              <b>{pts(p.price!)}</b>
            </div>
          );
        })}
        {!top && (
          <div className="castNoSale">
            <UsersRound size="2em" />
            All purses intact
          </div>
        )}
      </div>
    </div>
  );
}
function Balances({ room }: { room: Room }) {
  const { counts, team, state } = display(room);
  const [open, choose] = useState<string>();
  const selected = counts.find((c) => c.team.id === open);
  const dense = counts.length > 8;
  return (
    <footer
      className="castRail"
      data-density={dense ? "dense" : counts.length > 4 ? "double" : "single"}
    >
      <div className="castRailTitle">
        Team purses <span>Players acquired · Remaining pts</span>
      </div>
      <div
        className="lotBalances"
        style={{ "--cols": Math.min(counts.length, 4) } as React.CSSProperties}
      >
        {counts.map((c) => {
          const leads = !room.finished && c.team.id === team?.id;
          return (
            <button
              key={c.team.id}
              className="castTeam"
              data-leader={leads}
              onClick={() => choose(c.team.id)}
              title={c.team.name + " · View squad"}
            >
              <Crest room={room} team={c.team} />
              <span className="castName">{c.team.name}</span>
              <span className="castSize">
                {c.squad.length +
                  (c.squad.length === 1 ? " player" : " players")}
              </span>
              <b className="castFunds">{number.format(c.team.remaining)}</b>
              {room.finished && (
                <span className="castPicks">
                  {c.squad
                    .map(
                      (p) =>
                        p.name + (p.status === "retained" ? " (kept)" : ""),
                    )
                    .join(" · ") || "No players acquired"}
                </span>
              )}
              {leads && (
                <span className="castFlag">
                  {room.live ? "Leads" : state === "sold" ? "Sold" : "Kept"}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {selected && (
        <Dialog
          title={selected.team.name}
          eyebrow="Auction squad"
          onClose={() => choose(undefined)}
        >
          <p>{pts(selected.team.remaining)} remaining</p>
          {!selected.squad.length && <p>No players acquired yet.</p>}
          {selected.squad.map((p) => (
            <div key={p.id} className="lotLine">
              <span>
                {p.name} · {p.status}
              </span>
              <b>{pts(p.price!)}</b>
            </div>
          ))}
        </Dialog>
      )}
    </footer>
  );
}

export function Projector({
  room,
  locked,
  connection,
}: {
  room: Room;
  locked: boolean;
  connection: string;
}) {
  const [full, set] = useState(!!document.fullscreenElement),
    [error, fail] = useState(false);
  useEffect(() => {
    const update = () => set(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const { lot, assigned, state } = display(room);
  const label = full ? "Exit full screen" : "Full screen";
  return (
    <div className="lotVenue" data-stale={locked} data-state={state}>
      <header className="castMast">
        <Brand />
        <h1 title={room.name}>{room.name}</h1>
        <div className="castProgress">
          {lot > 0 && !room.finished && (
            <b>Lot {String(lot).padStart(2, "0")}</b>
          )}
          <span>
            {assigned} / {room.players.length} assigned
          </span>
        </div>
        <span className="castSignal" role="status">
          {error ? "Fullscreen unavailable" : connection}
        </span>
        <nav aria-label="Projector controls">
          <a
            aria-label="Back to room"
            title="Back to room"
            href={"/auction/" + room.id}
          >
            <ArrowLeft size={20} />
          </a>
          {document.fullscreenEnabled && (
            <button
              title={label}
              aria-label={label}
              onClick={async () => {
                try {
                  fail(false);
                  if (document.fullscreenElement)
                    await document.exitFullscreen();
                  else await document.documentElement.requestFullscreen();
                } catch {
                  fail(true);
                }
              }}
            >
              {full ? <Minimize size={19} /> : <Maximize size={19} />}
            </button>
          )}
        </nav>
      </header>
      {room.finished ? (
        <Recap room={room} />
      ) : (
        <Stage room={room} stale={locked} />
      )}
      <Balances room={room} />
    </div>
  );
}
