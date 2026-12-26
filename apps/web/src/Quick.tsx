import { goTo } from "./routes";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  Check,
  CloudRain,
  CloudOff,
  Link2,
  KeyRound,
  Play,
  RefreshCw,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import {
  lineupsOf,
  readScore,
  type Match,
  type Setup,
} from "../../../packages/contracts/src/quick";
import { heldBack, inShort } from "../../../packages/contracts/src/scorecard";
import { api, type Session } from "./model";
import {
  Actions,
  Action,
  Button,
  Dialog,
  Field,
  LinkRow,
  Notice,
  Skeleton,
} from "./ui";
import { MatchView, SetupView } from "./QuickView";
import { LinkPlayers, MatchAwardCard, useMatchPlayers } from "./Stats";
import { ShareButton } from "./Share";
import { resultCard } from "../../../packages/contracts/src/picture";
import { winningSide } from "../../../packages/contracts/src/stats";
import { forgetMatch, useQuickSync } from "./quickSync";
import { DeleteMatch, EndMatch } from "./MatchEdit";
import { useSubmit } from "./submit";
import "./quickPage.css";

function message(err: unknown) {
  return err instanceof TypeError
    ? "Connection interrupted. Check your connection and retry."
    : (err as Error).message;
}
export function QuickSetup({ session }: { session: Session }) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [list, update] = useState<Match[]>([]);
  const last = useRef({ fingerprint: "", key: "" });
  const sending = useRef(false);
  useEffect(() => {
    let live = true;
    api<Match[]>("/quick")
      .then((ms) => {
        if (live) update(ms);
      })
      .catch(() => {
        if (live) setLoadFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);
  async function submit(setup: Setup) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    fail("");
    const fingerprint = JSON.stringify(setup);
    if (fingerprint !== last.current.fingerprint)
      last.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const m = await api<Match>(
        "/quick",
        "POST",
        setup,
        session.csrf,
        last.current.key,
      );
      goTo("quick/" + m.id);
    } catch (err) {
      fail(message(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <SetupView
        csrf={session.csrf}
        submit={submit}
        busy={busy}
        serverError={error}
      />
      {loadFailed && (
        <Notice tone="error">
          Could not load your saved matches. Refresh to retry.
        </Notice>
      )}
      {list.length > 0 && (
        <details className="quickRecent">
          <summary>
            My matches · {list.length}
            <ChevronDown size={16} />
          </summary>
          {list.map((m) => (
            <LinkRow
              key={m.id}
              title={m.setup.teams.map((t) => t.name).join(" v ")}
              detail={inShort(m)}
              to={"quick/" + m.id}
            />
          ))}
        </details>
      )}
    </>
  );
}

function Access({
  match,
  session,
  close,
  refresh,
}: {
  match: Match;
  session: Session;
  close: () => void;
  refresh: () => void;
}) {
  const [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [revoking, confirm] = useState(false);
  const manager = match.owner || session.user?.admin;
  async function request(operation: "join" | "issue" | "revoke", input = "") {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      const data = await api<{ code?: string }>(
        "/quick/" + match.id + (operation === "join" ? "/join" : "/code"),
        operation === "revoke" ? "DELETE" : "POST",
        operation === "join" ? { code: input.trim().toUpperCase() } : {},
        session.csrf,
      );
      if (data.code) setCode(data.code);
      else {
        refresh();
        close();
      }
    } catch (err) {
      fail(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={manager ? "Scorer access" : "Join as scorer"}
      onClose={() => {
        if (!busy) close();
      }}
    >
      {error && <Notice tone="error">{error}</Notice>}
      {manager ? (
        <>
          {revoking ? (
            <>
              <p>
                Remove all assigned scorers and invalidate unused codes? Pending
                deliveries on their devices will not sync.
              </p>
              <Actions>
                <Button disabled={busy} onClick={() => confirm(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={busy}
                  tone="danger"
                  onClick={() => request("revoke")}
                >
                  Remove access
                </Button>
              </Actions>
            </>
          ) : (
            <>
              <p>
                Share the scorecard link and a single-use code privately with a
                signed-in scorer. Each code expires after 15 minutes. A new code
                replaces any unused one.
              </p>
              {code && <output className="quickCode">{code}</output>}
              <Actions>
                <Button
                  tone="primary"
                  disabled={busy}
                  onClick={() => request("issue")}
                >
                  {code ? "Replace code" : "Generate code"}
                </Button>
                <Button disabled={busy} onClick={() => confirm(true)}>
                  Revoke access
                </Button>
              </Actions>
            </>
          )}
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void request(
              "join",
              String(new FormData(e.currentTarget).get("code")),
            );
          }}
        >
          <Field label="Scoring code">
            <input name="code" required autoComplete="off" spellCheck={false} />
          </Field>
          <Button tone="primary" disabled={busy}>
            Join match
          </Button>
        </form>
      )}
    </Dialog>
  );
}

export function QuickMatch({
  id,
  session,
  actor,
  card,
  offline,
}: {
  id: string;
  session?: Session;
  actor: string | null;
  card: boolean;
  offline: boolean;
}) {
  const {
    journal,
    pending,
    record,
    toss,
    problem,
    stale,
    storageError,
    conflict,
    gone,
    discard,
    retry,
  } = useQuickSync(id, session, card ? null : actor);
  const [dialog, open] = useState(""),
    [copy, copied] = useState(false);
  const [pressed, press] = useState(false);
  const resume = useSubmit(session?.csrf ?? "");
  const link = location.origin + "/card/" + id;
  const [players, setPlayers] = useMatchPlayers(
    id,
    offline,
    journal ? JSON.stringify(lineupsOf(journal.match.setup)) : "",
  );
  useEffect(() => {
    if (copy) {
      const t = setTimeout(() => copied(false), 2200);
      return () => clearTimeout(t);
    }
  }, [copy]);
  if (!journal)
    return problem || offline ? (
      <Notice tone="error">
        {offline
          ? "Offline · This match is not saved on this device."
          : problem}{" "}
        <button className="text" onClick={retry}>
          Retry
        </button>
      </Notice>
    ) : (
      <Skeleton label="Opening match…" />
    );
  const { match } = journal;
  const computed = readScore(match.setup, match.changes);
  const editable =
    !card && match.canScore && !!actor && !conflict && !gone && !storageError;
  const status = gone
    ? "Match deleted"
    : conflict
      ? "Sync paused"
      : offline
        ? "Offline"
        : stale
          ? "Last known score"
          : pending
            ? "Syncing"
            : card
              ? computed.result
                ? "Final"
                : "Live updates"
              : "Synced";
  const when = new Date(journal.seen).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <>
      <div className="quickBar">
        <a
          className={stale || offline || pending ? "quickBack" : undefined}
          href={session?.user ? "/quick" : "/"}
        >
          <ArrowLeft size={16} />
          <span>{session?.user ? "My matches" : "Home"}</span>
        </a>
        <span
          role="status"
          className={offline || stale || pending ? "waiting" : "ready"}
        >
          {offline ? (
            <CloudOff size={15} />
          ) : pending || stale ? (
            <RefreshCw size={14} />
          ) : (
            <Check size={16} />
          )}
          {status}
          {pending ? " · " + pending + " pending" : ""}
          {stale || offline ? " · " + when : ""}
        </span>
        <div className="quickLinks" hidden={gone}>
          {!card && <a href={"/card/" + id}>Scorecard</a>}
          <button
            type="button"
            className="quickCopy"
            data-copied={copy}
            data-pressed={pressed}
            onPointerDown={(e) => {
              if (e.pointerType === "touch") {
                e.currentTarget.setPointerCapture(e.pointerId);
                press(true);
              }
            }}
            onLostPointerCapture={() => press(false)}
            title={copy ? "Copied" : "Copy link"}
            aria-label={copy ? "Copied" : "Copy link"}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                copied(true);
              } catch {
                open("copy");
              }
            }}
          >
            {copy ? <Check size={16} /> : <Link2 size={16} />}
            <span>{copy ? "Copied" : "Copy link"}</span>
          </button>
          {!card &&
            !offline &&
            session?.user &&
            (match.owner || session.user.admin) &&
            (match.changes.length === 0 || players.length > 0) && (
              <button type="button" onClick={() => open("players")}>
                <UserRoundCheck size={16} />
                Link players
              </button>
            )}
          {!card &&
            !offline &&
            // Also with deliveries waiting here, which need it to be sent.
            (conflict ? conflict.setup.noResult !== undefined : !pending) &&
            session?.user &&
            (match.owner || session.user.admin) &&
            (conflict || computed.abandoned ? (
              <button
                type="button"
                disabled={resume.busy}
                onClick={() =>
                  void resume.submit(
                    "/quick/" + id + "/no-result",
                    {
                      changes: (conflict ?? match).changes.length,
                      reason: null,
                    },
                    retry,
                    retry,
                  )
                }
              >
                <Play size={16} />
                Resume match
              </button>
            ) : (
              !computed.result && (
                <button type="button" onClick={() => open("end")}>
                  <CloudRain size={16} />
                  End without a result
                </button>
              )
            ))}
          {/* A tournament match is deleted on its tournament page. */}
          {!card &&
            !offline &&
            !pending &&
            !conflict &&
            !match.logos &&
            session?.user &&
            (match.owner || session.user.admin) && (
              <button type="button" onClick={() => open("delete")}>
                <Trash2 size={16} />
                Delete match
              </button>
            )}
          {card && match.canScore && session?.user ? (
            <a href={"/quick/" + id}>
              {computed.result ? "Correct score" : "Score match"}
            </a>
          ) : session?.user &&
            (match.owner || session.user.admin || !match.canScore) ? (
            <button type="button" onClick={() => open("access")}>
              <KeyRound className="quickKey" size={16} />
              {match.canScore ? "Scorer access" : "Join as scorer"}
            </button>
          ) : !session?.user && !offline ? (
            <a href={"/quick/" + id}>
              {computed.result ? "Sign in for corrections" : "Sign in to score"}
            </a>
          ) : null}
        </div>
      </div>
      <span role="status" className="sr">
        {copy && "Link copied"}
      </span>
      {resume.error && <Notice tone="error">{resume.error}</Notice>}
      {!conflict && computed.adjusted !== undefined && (
        <Notice>
          Delivery {computed.adjusted + 1} ended the match on a penalty.
          Additional runs are excluded from the score. The original entry is
          preserved.
        </Notice>
      )}
      {gone && (
        <Notice tone="error">
          This match was deleted.
          {pending > 0 &&
            " Its " +
              pending +
              (pending === 1 ? " ball" : " balls") +
              " not sent yet cannot be saved."}{" "}
          {!card && (
            <button
              className="text"
              onClick={() => {
                forgetMatch(actor, id);
                goTo("quick");
              }}
            >
              Remove from this device
            </button>
          )}
        </Notice>
      )}
      {storageError && (
        <Notice tone="error">
          Device storage unavailable. Free up space before recording another
          ball.{" "}
          <button className="text" onClick={retry}>
            Retry
          </button>
        </Notice>
      )}
      {problem && (
        <Notice tone="error">
          {problem}{" "}
          {!conflict && (
            <button className="text" onClick={retry}>
              Retry
            </button>
          )}
        </Notice>
      )}
      {conflict && (
        <div className="quickConflict">
          <b>
            Server · {inShort(conflict)} &nbsp; Your draft · {inShort(match)}
          </b>
          <ol>
            {match.changes.slice(journal.ack).map((c) => (
              <li key={c.id}>{heldBack(match, c)}</li>
            ))}
          </ol>
          <Actions>
            <Action to={"card/" + id}>Review scorecard</Action>
            <Button onClick={() => open("discard")}>Use server score</Button>
          </Actions>
        </div>
      )}
      <MatchView
        match={match}
        score={computed}
        record={editable ? record : undefined}
        saveToss={toss}
        offline={offline}
        profiles={
          new Map(
            players.flatMap((p) =>
              p.playerId ? [[p.side + ":" + p.slot, p.playerId] as const] : [],
            ),
          )
        }
        award={
          !offline &&
          !pending &&
          !gone &&
          !conflict && (
            <>
              <MatchAwardCard
                match={match}
                finished={!!computed.result && !computed.abandoned}
                csrf={session?.csrf ?? ""}
              />
              {computed.result && (
                <div className="en-share">
                  <ShareButton about="image" card={() => resultCard(match)}>
                    Share result
                  </ShareButton>
                </div>
              )}
            </>
          )
        }
      />
      {dialog === "players" && session && (
        <LinkPlayers
          id={id}
          setup={match.setup}
          started={match.changes.length > 0}
          list={players}
          update={setPlayers}
          csrf={session.csrf}
          close={() => open("")}
        />
      )}
      {dialog === "end" && session && (
        <EndMatch
          id={id}
          teams={match.setup.teams.map((t) => t.name).join(" v ")}
          changes={match.changes.length}
          csrf={session.csrf}
          refresh={retry}
          close={() => open("")}
          done={() => {
            open("");
            retry();
          }}
        />
      )}
      {dialog === "delete" && session && (
        <DeleteMatch
          path={"/quick/" + id}
          teams={match.setup.teams.map((t) => t.name).join(" v ")}
          changes={match.changes.length}
          tournament={false}
          csrf={session.csrf}
          refresh={retry}
          close={() => open("")}
          done={() => {
            forgetMatch(actor, id);
            goTo("quick");
          }}
        />
      )}
      {dialog === "discard" && (
        <Dialog title="Discard pending deliveries?" onClose={() => open("")}>
          <p>Your unsynced changes will be removed from this device.</p>
          <Actions>
            <Button onClick={() => open("")}>Keep draft</Button>
            <Button
              tone="danger"
              onClick={() => {
                discard();
                open("");
              }}
            >
              Discard draft
            </Button>
          </Actions>
        </Dialog>
      )}
      {dialog === "access" && session && (
        <Access
          match={match}
          session={session}
          close={() => open("")}
          refresh={() => {
            retry();
            goTo("quick/" + id);
          }}
        />
      )}
      {dialog === "copy" && (
        <Dialog title="Share scorecard" onClose={() => open("")}>
          <Field label="Public link">
            <input
              readOnly
              value={link}
              onFocus={(e) => e.currentTarget.select()}
            />
          </Field>
        </Dialog>
      )}
    </>
  );
}
