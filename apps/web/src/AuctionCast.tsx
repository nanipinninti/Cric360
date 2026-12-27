import { useState, useEffect } from "react";
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Trophy,
  UsersRound,
} from "lucide-react";
import type { Room, LotPlayer } from "../../../packages/contracts/src/auction";
import {
  display,
  number,
  pts,
  stage,
  totals,
  teamFor,
} from "../../../packages/contracts/src/auctionDisplay";
import {
  closedSet,
  type ClosedSet,
} from "../../../packages/contracts/src/auctionDesk";
import { Brand, Dialog } from "./ui";
import { Mark } from "./identity";
import batter from "./batter.svg";
import bowler from "./bowler.svg";
import keeper from "./keeper.svg";
import "./auctionCast.css";

export function Crest({ team, room }: { team: { name: string }; room: Room }) {
  const index = room.teams.findIndex((t) => t.name === team.name);
  return (
    <Mark name={team.name} index={index} logo={room.teams[index]?.logoUrl} />
  );
}
function art(category = "") {
  if (/keep/i.test(category)) return keeper;
  return /bowl|spin|seam/i.test(category) ? bowler : batter;
}
function Portrait({
  player,
  set,
  role,
}: {
  player?: LotPlayer;
  set: string;
  role: string;
}) {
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
        <img
          className="castArt"
          src={art(player?.playingRole ?? player?.category)}
          alt=""
        />
      )}
      <div className="castCaption">
        <span>{set}</span>
        <h2 data-long={(player?.name.length ?? 0) > 22}>
          {player?.name ?? "Up next"}
        </h2>
        {role && <small>{role}</small>}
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
  const now = stage(room, stale);
  const { team, player, state, price, key, eyebrow, leader, sub, next, note } =
    now;
  return (
    <section
      className="lotSpot"
      data-state={state}
      data-old={stale || undefined}
      aria-live="polite"
      aria-atomic="true"
    >
      <Portrait player={player} set={now.set} role={now.role} />
      <div className="lotQuote">
        <div className="castEyebrow">{eyebrow}</div>
        <div className="castLeader" data-long={(team?.name.length ?? 0) > 22}>
          {team ? (
            <>
              <Crest room={room} team={team} />
              <strong>{team.name}</strong>
            </>
          ) : (
            leader
          )}
        </div>
        <div
          className="lotValue"
          key={key}
          data-size={
            state === "waiting" || price == null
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
          {state === "waiting" ? (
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
          <b>{next}</b>
          {note && <em>{note}</em>}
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
// How long the room sees the last sale, and then the finished set.
const showSale = 8000,
  showSet = 20000;
function useSetScreen(set: ClosedSet | null) {
  const version = set?.version ?? 0;
  // A projector opened in between starts with the finished set.
  const [shown, show] = useState({ version, step: 1 });
  const step = shown.version === version ? shown.step : 0;
  const more = !!set?.next;
  useEffect(() => {
    if (!version || step === 2 || (step === 1 && !more)) return;
    const timer = setTimeout(
      () => show({ version, step: step + 1 }),
      step ? showSet : showSale,
    );
    return () => clearTimeout(timer);
  }, [version, step, more]);
  return !set || !step ? null : step === 2 && more ? "break" : "set";
}
function SetScreen({
  room,
  set,
  screen,
  stale,
}: {
  room: Room;
  set: ClosedSet;
  screen: "set" | "break";
  stale: boolean;
}) {
  const { name, sales, spend, average, unsold, next } = set;
  const stats = [
    [sales.length, "Sold"],
    [unsold, "Unsold"],
    ...(sales.length ? [[average, "Average price"] as const] : []),
  ] as const;
  return (
    <section
      key={screen}
      className="castSet"
      data-screen={screen}
      data-old={stale || undefined}
      aria-live="polite"
      aria-atomic="true"
    >
      {screen === "break" && next ? (
        <>
          <div className="castPause">
            <h2>Short break</h2>
            <p>The auction continues with the auctioneer.</p>
          </div>
          <div className="castUpNext">
            <p>Next set</p>
            <h3 data-long={next.name.length > 18}>{next.name}</h3>
            <p>{next.text}</p>
          </div>
        </>
      ) : (
        <>
          <div className="castSetSum">
            <h2>{name} complete</h2>
            <div className="castTotal" data-long={spend >= 1000000}>
              {number.format(spend)}
            </div>
            <p>points spent in this set</p>
            <div className="castStats">
              {stats.map(([value, label]) => (
                <div key={label}>
                  <strong>{number.format(value)}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="castSetSales">
            {sales.slice(0, 4).map((p, i) => {
              const team = teamFor(room, p.teamId)!;
              return (
                <div key={p.id} className="castRank">
                  <span>{i + 1}</span>
                  <Crest room={room} team={team} />
                  <div>
                    <strong title={p.name}>{p.name}</strong>
                    <small title={team.name}>{team.name}</small>
                  </div>
                  <b>{number.format(p.price!)}</b>
                </div>
              );
            })}
            {!sales.length && <p>Nobody was sold in this set.</p>}
          </div>
        </>
      )}
    </section>
  );
}
function Balances({ room, between }: { room: Room; between: boolean }) {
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
          const leads = !room.finished && !between && c.team.id === team?.id;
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
  confirmed,
}: {
  room: Room;
  locked: boolean;
  connection: string;
  confirmed?: number;
}) {
  const [full, set] = useState(!!document.fullscreenElement),
    [error, fail] = useState(false);
  useEffect(() => {
    const update = () => set(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const { lot, assigned, state } = display(room);
  const closed = closedSet(room);
  const screen = useSetScreen(closed);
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
      {/* The signal above says it to screen readers. A finished auction stays
          true without a connection. */}
      {locked && !room.finished && (
        <p className="castLost" aria-hidden>
          <strong>Connection lost. This may be out of date.</strong>
          {!!confirmed && (
            <span>
              Last confirmed at {new Date(confirmed).toLocaleTimeString()}.
              Trying again.
            </span>
          )}
        </p>
      )}
      {room.finished ? (
        <Recap room={room} />
      ) : closed && screen ? (
        <SetScreen room={room} set={closed} screen={screen} stale={locked} />
      ) : (
        <Stage room={room} stale={locked} />
      )}
      <Balances room={room} between={!!screen} />
    </div>
  );
}
