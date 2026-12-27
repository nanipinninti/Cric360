import { watchRoom } from "./liveRoom";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Monitor, Copy, Gavel } from "lucide-react";
import { EventCards } from "./EventCards";
import type {
  AuctionCommand,
  AuctionReceipt,
  Room,
} from "../../../packages/contracts/src/auction";
import type { Summary } from "../../../packages/contracts/src/tournament";
import { api, ApiError, type Session } from "./model";
import { Action, Button, Dialog, Field, Notice, Skeleton, Title } from "./ui";
import { AuctionRoom } from "./AuctionRoom";
import { AuctionRoster } from "./AuctionRoster";
import { Access, AuctionSetup, ResetAuction } from "./AuctionSetup";
import "./auctions.css";

function Directory() {
  const [items, set] = useState<Summary[]>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    api<{ items: Summary[] }>("/tournaments")
      .then((r) => set(r.items.filter((t) => t.auction || t.manager)))
      .catch(() => fail(true));
  }, []);
  return (
    <section className="auc-directory">
      <Title
        label="Tournament hub"
        title="Auctions"
        detail="Follow live bids, team purses and final squads."
      />
      {failed ? (
        <Notice tone="error">
          Couldn’t load auctions.{" "}
          <button onClick={() => location.reload()}>Reload</button>
        </Notice>
      ) : !items ? (
        <Skeleton label="Finding auctions" />
      ) : items.length ? (
        <EventCards
          items={[...items].sort(
            (a, b) => Number(b.auction) - Number(a.auction),
          )}
          noun="auctions"
          to="/auction/"
          filters={[
            { label: "All", test: () => true },
            { label: "Rooms", test: (t) => t.auction },
            { label: "Ready to set up", test: (t) => !t.auction },
          ]}
          describe={(t) =>
            t.overs + (t.overs === 1 ? " over" : " overs") + " per side"
          }
          state={(t) => ({
            text: t.auction ? "View auction" : "Set up auction",
            tone: "action",
          })}
        />
      ) : (
        <div className="blank">
          <Gavel size={28} />
          <h2>No auctions yet</h2>
          <p>Organizers can create one from their tournament.</p>
        </div>
      )}
      <Action to="tournaments">Browse tournaments</Action>
    </section>
  );
}

type RequestData = { cmd: AuctionCommand; key: string };
export default function Auctions({
  session,
  id,
  projector,
}: {
  session: Session;
  id?: string;
  projector: boolean;
}) {
  return id ? (
    <Venue
      key={id + projector + session.user?.id}
      session={session}
      id={id}
      projector={projector}
    />
  ) : (
    <Directory />
  );
}
function Venue({
  session,
  id,
  projector,
}: {
  session: Session;
  id: string;
  projector: boolean;
}) {
  const path = "/auctions/" + id;
  const [room, set] = useState<Room>(),
    [fresh, mark] = useState(false),
    [problem, error] = useState(""),
    [failure, fail] = useState(""),
    [pending, wait] = useState(false),
    [unknown, hold] = useState<RequestData>(),
    [code, show] = useState(""),
    [copied, copy] = useState(false);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (unknown || problem) alert.current?.scrollIntoView({ block: "nearest" });
  }, [unknown, problem]);
  const reading = useRef<AbortController | null>(null),
    writing = useRef(false),
    mounted = useRef(false),
    missed = useRef(false),
    checked = useRef(0),
    confirmed = useRef(0);
  const refresh = useCallback(async () => {
    if (!mounted.current || !navigator.onLine) return;
    if (reading.current) {
      // This answer may be older than the news that asked for another.
      missed.current = true;
      return;
    }
    missed.current = false;
    const controller = new AbortController();
    reading.current = controller;
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const data = await api<Room>(
        path,
        "GET",
        undefined,
        "",
        undefined,
        controller.signal,
        projector ? "omit" : "same-origin",
      );
      if (reading.current !== controller) return;
      if (!data.manager) show("");
      set((prev) =>
        prev && JSON.stringify(prev) === JSON.stringify(data) ? prev : data,
      );
      checked.current = confirmed.current = Date.now();
      mark(true);
      fail("");
    } catch (e) {
      if (reading.current !== controller) return;
      checked.current = 0;
      mark(false);
      if (e instanceof ApiError && e.status < 500) {
        set(undefined);
        show("");
        fail(e.message);
      } else fail("Connection interrupted. Showing only confirmed data.");
    } finally {
      clearTimeout(timer);
      if (reading.current === controller) {
        reading.current = null;
        if (missed.current) void refresh();
      }
    }
  }, [path, projector]);
  function cancel() {
    reading.current?.abort();
    reading.current = null;
  }
  useEffect(() => {
    mounted.current = true;
    function offline() {
      cancel();
      mark(false);
      fail("Offline. Reconnect to check the latest state.");
    }
    function check() {
      if (document.hidden) return;
      if (!navigator.onLine) offline();
      else if (!writing.current) void refresh();
    }
    function resume() {
      mark(false);
      check();
    }
    check();
    // A change is heard at once. Asking continues slowly in case one is lost,
    // and quickly while the connection for live changes is down.
    const link = watchRoom(
      id,
      () => {
        // Our own action reads the room when it ends. News that arrives during
        // that read asks for one more.
        if (writing.current) missed.current = true;
        else void refresh();
      },
      resume,
    );
    const timer = setInterval(() => {
      // A slow answer is not hurried by asking again.
      if (reading.current) return;
      if (!link.live() || Date.now() - checked.current >= 10_000) check();
    }, 1500);
    window.addEventListener("offline", offline);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      mounted.current = false;
      cancel();
      clearInterval(timer);
      link.stop();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh, id]);
  async function send(
    cmd: AuctionCommand,
    key = crypto.randomUUID() as string,
  ) {
    if (
      projector ||
      writing.current ||
      !fresh ||
      !navigator.onLine ||
      (unknown && unknown.key !== key)
    )
      return false;
    writing.current = true;
    cancel();
    wait(true);
    error("");
    try {
      const receipt = await api<AuctionReceipt>(
        path,
        "POST",
        cmd,
        session.csrf,
        key,
        AbortSignal.timeout(10000),
      );
      hold(undefined);
      if (receipt.code) {
        copy(false);
        show(receipt.code);
      }
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) {
        hold(undefined);
        error(e.message);
      } else hold({ cmd, key });
      return false;
    } finally {
      mark(false);
      await refresh();
      writing.current = false;
      wait(false);
    }
  }
  const connection = fresh
    ? "Connected"
    : navigator.onLine
      ? "Reconnecting…"
      : "Offline";
  const locked = !fresh || pending || !!unknown;
  const warning = failure && (
    <Notice tone="error">
      {failure}{" "}
      <Button tone="quiet" onClick={() => void refresh()}>
        Refresh room
      </Button>
    </Notice>
  );
  if (!room) return warning || <Skeleton label="Opening auction…" />;
  const props = { room, locked, pending, send, projector, connection };
  if (projector && room.settings)
    return (
      <div className="auc-venue">
        <AuctionRoom {...props} confirmed={confirmed.current} />
      </div>
    );
  return (
    <section className="auc-page">
      <header className="auc-head">
        <a
          className="auc-back"
          href={"/tournaments/" + id}
          aria-label="Back to tournament"
          title="Back to tournament"
        >
          <ArrowLeft size={20} />
        </a>
        <div className="auc-event">
          <span className="kicker">
            {room.settings ? room.settings.mode + " auction" : "Auction setup"}
          </span>
          <h1 title={room.name}>{room.name}</h1>
        </div>
        <span role="status" className="auc-status" data-fresh={fresh}>
          {connection}
        </span>
        {room.settings && (
          <a
            aria-label="Projector"
            title="Open projector"
            className="btn secondary auc-screen"
            href={"/projector/" + id}
            target="_blank"
            rel="noopener"
          >
            <Monitor size={19} />
            <span>Projector</span>
          </a>
        )}
      </header>
      {warning}
      {(unknown || problem) && (
        <div ref={alert} className="auc-alert">
          <Notice tone="error">
            {unknown ? (
              <>
                Unconfirmed {unknown.cmd.action}. Check the room before
                retrying.{" "}
                <Button
                  disabled={!fresh || pending}
                  onClick={() => void send(unknown.cmd, unknown.key)}
                >
                  Retry same request
                </Button>{" "}
                <Button
                  disabled={pending}
                  tone="quiet"
                  onClick={() => hold(undefined)}
                >
                  Dismiss
                </Button>
              </>
            ) : (
              <>
                {problem}{" "}
                <Button tone="quiet" onClick={() => error("")}>
                  Dismiss
                </Button>
              </>
            )}
          </Notice>
        </div>
      )}
      {!room.settings ? (
        room.manager ? (
          <AuctionSetup {...props} />
        ) : (
          <Notice>This tournament has no auction yet.</Notice>
        )
      ) : (
        <>
          <AuctionRoom
            {...props}
            admin={session.user?.admin}
            tools={
              <>
                {!room.finished &&
                  (room.manager || (!room.conductor && !room.ownerTeamId)) && (
                    <Access {...props} signedIn={!!session.user} />
                  )}
                {room.manager && (
                  <>
                    <AuctionRoster
                      {...props}
                      csrf={session.csrf}
                      refresh={() => void refresh()}
                    />
                    <ResetAuction
                      room={room}
                      locked={locked}
                      csrf={session.csrf}
                      again={() => void refresh()}
                    />
                  </>
                )}
              </>
            }
          />
        </>
      )}
      {room.manager && code && (
        <Dialog title="Private invitation" onClose={() => show("")}>
          <p>
            Share this room’s address and this single-use code privately. It
            expires in 24 hours.
          </p>
          <Field label="Invitation code">
            <input readOnly value={code} onFocus={(e) => e.target.select()} />
          </Field>
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                copy(true);
              } catch {
                document
                  .querySelector<HTMLInputElement>("dialog input")
                  ?.select();
              }
            }}
          >
            <Copy size={16} />
            {copied ? "Copied" : "Copy code"}
          </Button>
        </Dialog>
      )}
    </section>
  );
}
