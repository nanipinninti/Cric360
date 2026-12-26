import { FixtureLineup } from "./FixtureLineup";
import { PlayerEditor, type PlayerEditorHandle } from "./PlayerEditor";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Trophy,
  UserRound,
  Users,
} from "lucide-react";
import {
  formats,
  type Entry,
  type Lineups,
  type Summary,
  type Tournament,
} from "../../../packages/contracts/src/tournament";
import {
  Action,
  Actions,
  Button,
  DataTable,
  Dialog,
  Field,
  Notice,
  Skeleton,
  Status,
  Switch,
  Title,
} from "./ui";
import { EventCards } from "./EventCards";
import { Mark } from "./identity";
import { FollowButton } from "./Follow";
import { ShareButton, slug } from "./Share";
import { PhotoPicker } from "./photo";
import { api, ApiError, type Mutate, type Session } from "./model";
import { goTo } from "./routes";
import "./tournaments.css";

const labels: Record<Summary["format"], string> = {
  league: "League",
  "round-robin": "Round robin",
  groups: "Groups",
  knockout: "Knockout",
  custom: "Custom",
};
const length = (overs: number) => overs + (overs === 1 ? " over" : " overs");
const description = (t: Summary) =>
  labels[t.format] + " · " + length(t.overs) + " per side";
const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();
const message = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : "Connection interrupted. Check your connection and retry.";

// Keep retry keys in this form only. Never put entry details in browser storage.
function useSubmit(csrf: string) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [uncertain, remember] = useState<object>();
  const lock = useRef(false),
    keys = useRef(new Map<string, string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function submit(
    path: string,
    body: object,
    done: (id: string) => void,
    conflict?: () => void,
    method = "POST",
  ) {
    if (lock.current) return;
    lock.current = true;
    fail("");
    wait(true);
    const signature = JSON.stringify([path, body]);
    const key = keys.current.get(signature) ?? crypto.randomUUID();
    keys.current.set(signature, key);
    try {
      const result = await api<{ id: string }>(
        path,
        method,
        body,
        csrf,
        key,
        AbortSignal.timeout(15000),
      );
      remember(undefined);
      keys.current.delete(signature);
      if (alive.current) done(result.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) conflict?.();
      remember(err instanceof ApiError && err.status < 500 ? undefined : body);
      fail(message(err));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { submit, busy, error, fail, uncertain };
}

function NewTournament({ csrf }: { csrf: string }) {
  const { submit, busy, error } = useSubmit(csrf);
  return (
    <details
      className="cup-fold"
      onToggle={(e) => {
        const fold = e.currentTarget;
        if (
          fold.open &&
          fold.getBoundingClientRect().top > window.innerHeight / 2
        )
          fold.scrollIntoView({ block: "start" });
      }}
    >
      <summary>
        <Plus size={18} />
        New tournament
        <ChevronDown size={16} />
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          void submit(
            "/tournaments",
            {
              name: value(data, "name"),
              overs: Number(data.get("overs")),
              format: data.get("format"),
            },
            (id) => goTo("tournaments/" + id),
          );
        }}
      >
        <Field label="Tournament name">
          <input
            name="name"
            maxLength={80}
            required
            pattern=".*\S.*"
            placeholder="e.g. Marina Cup"
          />
        </Field>
        <div className="cup-pair">
          <Field label="Format">
            <select name="format">
              {formats.map((f) => (
                <option value={f} key={f}>
                  {labels[f]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Overs">
            <input
              required
              name="overs"
              type="number"
              min="1"
              max="50"
              defaultValue="5"
            />
          </Field>
        </div>
        <p>
          Schedule fixtures manually and share a registration link with players
          and teams.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <Button tone="primary" disabled={busy}>
          {busy ? "Creating…" : "Create tournament"}
        </Button>
      </form>
    </details>
  );
}
type Directory = { canCreate: boolean; items: Summary[] };
function List({
  directory,
  session,
}: {
  directory: Directory;
  session: Session;
}) {
  return (
    <>
      <Title
        label="Competition"
        title="Tournaments"
        detail="Find a competition, register or follow the results."
      />
      <div className="cup-grid cup-directory">
        <section>
          {directory.items.length === 0 ? (
            <div className="blank">
              <Trophy size={28} />
              <h2>No tournaments yet</h2>
              <p>New competitions will appear here.</p>
            </div>
          ) : (
            <EventCards
              items={directory.items}
              noun="tournaments"
              to="/tournaments/"
              filters={[
                { label: "All", test: () => true },
                { label: "Open", test: (t) => t.open },
                { label: "With auction", test: (t) => t.auction },
                { label: "Managed by me", test: (t) => t.manager },
              ]}
              describe={(t) => description(t) + (t.manager ? " · Manage" : "")}
              state={(t) => ({
                text: t.open ? "Registration open" : "Registration closed",
                tone: t.open ? "on" : "off",
              })}
            />
          )}
        </section>
        <section className="cup-side cup-host">
          {directory.canCreate ? (
            <NewTournament csrf={session.csrf} />
          ) : (
            <>
              <h2>Host a tournament</h2>
              <p>
                Verified organizers can create tournaments, review entries and
                schedule matches.
              </p>
              <Actions>
                <Action to={session.user ? "organizer" : "signin"}>
                  {session.user ? "Organizer verification" : "Sign in"}
                </Action>
              </Actions>
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Registered({ entry }: { entry: Tournament["mine"][number] }) {
  return (
    <Notice tone="success">
      {entry.kind === "team" ? "Your team " : "You are registered as "}
      <strong>{entry.name}</strong>
      {entry.kind === "team" ? " is registered" : ""}.{" "}
      {entry.status === "approved"
        ? "The organizer has approved it."
        : "It is waiting for the organizer's approval."}{" "}
      If something is wrong, contact the organizer.
    </Notice>
  );
}

function Signup({
  t,
  csrf,
  user,
}: {
  t: Tournament;
  csrf: string;
  user: Session["user"];
}) {
  const { submit, busy, error, fail, uncertain } = useSubmit(csrf);
  const [team, switchTeam] = useState(false),
    [sent, confirm] = useState(false);
  // An organizer adds one after another, and needs nobody's approval.
  const { manager } = t;
  const [added, note] = useState("");
  const [round, next] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const editor = useRef<PlayerEditorHandle>(null);
  const closedFeedback = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const endpoint = "/tournaments/" + t.id + "/entries";
  useEffect(() => {
    if (error || (!t.open && uncertain))
      (t.open || manager ? feedback : closedFeedback).current?.scrollIntoView({
        block: "center",
      });
  }, [error, t.open, manager, uncertain]);
  const entry =
    !manager &&
    !sent &&
    t.mine.find((e) => e.kind === (team ? "team" : "player"));
  const blocked = !t.open && !manager;
  const back = <Action to={"tournaments/" + t.id}>View tournament</Action>;
  return (
    <div className="cup-signup">
      <Title
        label="Competition"
        title={
          manager
            ? "Add players and teams"
            : sent
              ? "Entry submitted"
              : "Tournament registration"
        }
        detail={t.name + " · " + description(t)}
      />
      {sent ? (
        <>
          <Notice tone="success">
            Your {team ? "team" : "player"} entry is awaiting organizer review.
          </Notice>
          {back}
        </>
      ) : blocked ? (
        <>
          <Notice>Registration closed</Notice>
          {t.mine.map((e) => (
            <Registered key={e.kind} entry={e} />
          ))}
          {uncertain ? (
            <div className="cup-feedback cup-check" ref={closedFeedback}>
              <p>
                Your last submission was not confirmed. Check whether it arrived
                before registration closed.
              </p>
              <Button
                tone="primary"
                disabled={busy}
                onClick={() =>
                  submit(endpoint, uncertain, () => {
                    switchTeam(
                      "kind" in uncertain && uncertain.kind === "team",
                    );
                    confirm(true);
                  })
                }
              >
                {busy ? "Checking…" : "Check submission"}
              </Button>
            </div>
          ) : (
            error && <Notice tone="error">{error}</Notice>
          )}
          {back}
        </>
      ) : null}
      {/* Keep drafts in memory during an organizer closure or reconnect. */}
      {!sent && (
        <div hidden={blocked}>
          {manager && t.auction && (
            <Notice>
              The auction is already set up. Players and teams added now will
              not be part of it.
            </Notice>
          )}
          <div
            className="cup-choice"
            role="group"
            aria-label="Registration type"
          >
            {[false, true].map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={v === team}
                disabled={busy}
                onClick={() => {
                  switchTeam(v);
                  note("");
                  fail("");
                }}
              >
                {v ? <Users size={17} /> : <UserRound size={17} />}
                {v ? "Team entry" : "Player entry"}
              </button>
            ))}
          </div>
          {entry && (
            <div className="cup-feedback">
              <Registered entry={entry} />
              {back}
            </div>
          )}
          <form
            ref={form}
            hidden={!!entry}
            onChange={() => {
              fail("");
              note("");
            }}
            onSubmit={(e) => {
              e.preventDefault();
              if ((!t.open && !manager) || busy) return;
              const fields = new FormData(e.currentTarget);
              const players = team ? editor.current?.read() : [];
              if (!players) {
                fail("");
                return;
              }
              const name = value(fields, team ? "team" : "player");
              void submit(
                endpoint,
                {
                  kind: team ? "team" : "player",
                  name,
                  ...(user ? {} : { email: value(fields, "email") }),
                  players,
                  ...(!team && fields.has("link") ? { link: true } : {}),
                },
                () => {
                  if (!manager) return confirm(true);
                  form.current?.reset();
                  next((n) => n + 1);
                  note(name);
                  const field = team ? "team" : "player";
                  // The field accepts typing again once this has ended.
                  setTimeout(() =>
                    form.current
                      ?.querySelector<HTMLInputElement>(`[name=${field}]`)
                      ?.focus(),
                  );
                },
              );
            }}
          >
            <p>
              {manager
                ? "They join the tournament at once, without an email or approval. Names can appear publicly."
                : (user ? "" : "No account required. ") +
                  "Use display names only. Approved team and player names can appear publicly."}
            </p>
            <div hidden={team}>
              <Field label="Display name">
                <input
                  name="player"
                  defaultValue={manager ? "" : user?.name.slice(0, 50)}
                  disabled={team}
                  readOnly={busy}
                  maxLength={50}
                  required={!team}
                  pattern=".*\S.*"
                />
              </Field>
            </div>
            {user && !team && (
              <div>
                <Switch name="link">
                  {manager && "This is me. "}Count these matches in my player
                  statistics
                </Switch>
                <p>
                  This needs a{" "}
                  <a href="/profile" target="_blank" rel="noreferrer">
                    saved player profile
                  </a>
                  .
                </p>
              </div>
            )}
            <div hidden={!team} className="cup-team">
              <Field label="Team name">
                <input
                  name="team"
                  maxLength={50}
                  disabled={!team}
                  readOnly={busy}
                  required={team}
                  pattern=".*\S.*"
                />
              </Field>
              <PlayerEditor
                key={round}
                ref={editor}
                optional
                disabled={!team || busy}
                onChange={() => fail("")}
              />
            </div>
            {manager ? null : user ? (
              <p>
                Registering with <strong>{user.email}</strong>. Only the
                organizer sees it.
              </p>
            ) : (
              <>
                <Field label="Email">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                  />
                </Field>
                <p>
                  The organizer uses this address to review your entry. It stays
                  private. If you <a href="/signin">sign in</a> first, you do
                  not need to type it.
                </p>
              </>
            )}
            <div className="cup-feedback" ref={feedback}>
              {error && <Notice tone="error">{error}</Notice>}
              {added && <Notice tone="success">{added} is added.</Notice>}
              <Button tone="primary" disabled={busy}>
                {(busy
                  ? manager
                    ? "Adding…"
                    : "Submitting…"
                  : manager
                    ? "Add "
                    : "Register ") + (busy ? "" : team ? "team" : "player")}
              </Button>
              {manager && back}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

type DeskProps = { t: Tournament; csrf: string; refresh: () => void };
function EntryRow({ entry, t, csrf, refresh }: DeskProps & { entry: Entry }) {
  const { busy, error, submit } = useSubmit(csrf);
  const [decision, setDecision] = useState<Entry["status"]>();
  const [editing, edit] = useState(false);
  const [removing, remove] = useState(false);
  const status = decision ?? entry.status;
  return (
    <article className="cup-entry">
      <div>
        <small>{entry.kind === "team" ? "Team" : "Player"}</small>
        <strong>{entry.name}</strong>
        {entry.email && <p>{entry.email}</p>}
        {entry.players.length > 0 && (
          <details className="cup-order" open={status === "pending"}>
            <summary>Batting order · {entry.players.length} players</summary>
            <ol>
              {entry.players.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ol>
          </details>
        )}
        {entry.kind === "team" && status !== "rejected" && (
          <Button tone="quiet" onClick={() => edit(true)}>
            {entry.players.length ? "Edit players" : "Add players"}
            <span className="sr"> of {entry.name}</span>
          </Button>
        )}
        {/* A waiting entry has Reject instead. */}
        {status !== "pending" && (
          <Button tone="quiet" onClick={() => remove(true)}>
            Remove<span className="sr"> {entry.name}</span>
          </Button>
        )}
        {removing && (
          <RemoveEntry
            {...{ entry, t, csrf, refresh }}
            close={() => remove(false)}
          />
        )}
        {editing && (
          <TeamPlayers
            {...{ entry, t, csrf, refresh }}
            close={() => edit(false)}
          />
        )}
      </div>
      {status === "pending" ? (
        <Actions>
          {(["approved", "rejected"] as const).map((s) => (
            <Button
              key={s}
              tone={s === "approved" ? "primary" : "secondary"}
              disabled={busy}
              onClick={() =>
                submit(
                  "/tournaments/" + t.id + "/entries/" + entry.id + "/review",
                  { status: s },
                  () => {
                    setDecision(s);
                    refresh();
                  },
                )
              }
            >
              {s === "approved" ? "Approve" : "Reject"}
            </Button>
          ))}
        </Actions>
      ) : (
        <Status tone={status === "approved" ? "positive" : "normal"}>
          {status === "approved" ? "Approved" : "Rejected"}
        </Status>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </article>
  );
}

function RemoveEntry({
  entry,
  t,
  csrf,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy } = useSubmit(csrf);
  return (
    <Dialog
      title={"Remove " + entry.kind + "?"}
      eyebrow={entry.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <p>
        {entry.name} leaves this tournament, along with any{" "}
        {entry.kind === "team" ? "player list and logo" : "photo"} added here.
        This cannot be undone.
      </p>
      {error && <Notice tone="error">{error}</Notice>}
      <Actions>
        <Button disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          tone="danger"
          disabled={busy}
          onClick={() =>
            void submit(
              "/tournaments/" + t.id + "/entries/" + entry.id,
              {},
              () => {
                close();
                refresh();
              },
              undefined,
              "DELETE",
            )
          }
        >
          {busy ? "Removing…" : "Remove " + entry.kind}
        </Button>
      </Actions>
    </Dialog>
  );
}

function TeamPlayers({
  entry,
  t,
  csrf,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy, fail } = useSubmit(csrf);
  const editor = useRef<PlayerEditorHandle>(null);
  const names = [...entry.players];
  while (names.length < 2) names.push("");
  return (
    <Dialog
      title="Team players"
      eyebrow={entry.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const players = editor.current?.read();
          if (!players) return;
          void submit(
            "/tournaments/" + t.id + "/entries/" + entry.id + "/players",
            { players },
            () => {
              close();
              refresh();
            },
          );
        }}
      >
        <p>
          {t.auction
            ? "Matches after an auction use the players each team bought, not this list."
            : "A match needs two players on each side. Matches already scheduled keep their players."}
        </p>
        <PlayerEditor
          ref={editor}
          optional
          initial={{ name: entry.name, players: names }}
          disabled={busy}
          onChange={() => fail("")}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy}>
            {busy ? "Saving…" : "Save players"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

function Share({ t }: { t: Tournament }) {
  const link = location.origin + "/register/" + t.id;
  const [copy, set] = useState<"ready" | "copied" | "manual">("ready");
  useEffect(() => {
    if (copy === "copied") {
      const timer = setTimeout(() => set("ready"), 2500);
      return () => clearTimeout(timer);
    }
  }, [copy]);
  return (
    <>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            set("copied");
          } catch {
            set("manual");
          }
        }}
      >
        {copy === "copied" ? <Check /> : <Copy />}
        <span aria-live="polite">
          {copy === "copied" ? "Link copied" : "Copy registration link"}
        </span>
      </Button>
      {copy === "manual" && (
        <Dialog title="Share registration" onClose={() => set("ready")}>
          <Field label="Registration link">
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

function Manager(props: DeskProps) {
  const { t, csrf, refresh } = props;
  const { busy, error, submit } = useSubmit(csrf);
  const entries = [...t.entries].sort(
    (a, b) => Number(b.status === "pending") - Number(a.status === "pending"),
  );
  // Leave the last decision visible for confirmation until the next visit.
  const initiallyPending = useRef(entries.some((e) => e.status === "pending"));
  return (
    <section className="cup-side">
      <h2>Organizer desk</h2>
      <div className="cup-controls">
        <Action primary to={"register/" + t.id}>
          Add players and teams
        </Action>
        <Share t={t} />
        <Button
          disabled={busy}
          onClick={() =>
            submit("/tournaments/" + t.id + "/open", { open: !t.open }, refresh)
          }
        >
          {busy
            ? "Updating…"
            : t.open
              ? "Close registration"
              : "Reopen registration"}
        </Button>
        <Action to={"guests/" + t.id}>Manage guest photos</Action>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <Schedule {...props} />
      <Logos {...props} />
      <details
        open={
          initiallyPending.current ||
          entries.some((e) => e.status === "pending")
        }
        className="cup-fold"
      >
        <summary>
          Review entries ·{" "}
          {entries.filter((e) => e.status === "pending").length} pending
          <ChevronDown size={16} />
        </summary>
        {entries.length === 0 ? (
          <p>Add players and teams yourself, or share the registration link.</p>
        ) : (
          entries.map((e) => <EntryRow {...props} entry={e} key={e.id} />)
        )}
      </details>
    </section>
  );
}

// The tournament first, then each approved team. Franchises in an auction are
// these same teams, so their logos follow them into the room.
function Logos({ t, csrf, refresh }: DeskProps) {
  const [open, toggle] = useState("");
  const [error, fail] = useState("");
  const busy = useRef(false);
  const save: Mutate = async (path, data, method = "POST") => {
    if (busy.current) return false;
    busy.current = true;
    fail("");
    try {
      await api(
        path,
        method,
        data,
        csrf,
        undefined,
        AbortSignal.timeout(60000),
      );
      refresh();
      return true;
    } catch (e) {
      fail(message(e));
      return false;
    } finally {
      busy.current = false;
    }
  };
  const path = "/tournaments/" + t.id;
  const owners = [
    { ...t, path, what: "Tournament" },
    ...t.teams.map((team) => ({
      ...team,
      path: path + "/teams/" + team.id,
      what: "Team",
    })),
  ];
  return (
    <details className="cup-fold">
      <summary>
        <ImageIcon size={17} />
        Logos
        <ChevronDown size={16} />
      </summary>
      <p>Everyone can see these logos. Use only logos you may share.</p>
      <ul className="cup-logos">
        {owners.map((o, i) => (
          <li key={o.id}>
            <button
              type="button"
              className="lineBtn"
              aria-expanded={open === o.id}
              onClick={() => {
                fail("");
                toggle(open === o.id ? "" : o.id);
              }}
            >
              <Mark
                name={o.name}
                index={i ? i - 1 : undefined}
                logo={o.logoUrl}
              />
              <span>
                {o.name}
                <small>
                  {o.what} · {o.logoUrl ? "Change logo" : "Add logo"}
                </small>
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
            {open === o.id && (
              <>
                {error && <Notice tone="error">{error}</Notice>}
                <PhotoPicker
                  noun="logo"
                  note="Shown publicly"
                  photo={{ name: o.name, photoUrl: o.logoUrl }}
                  path={o.path}
                  save={save}
                />
              </>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

// Net run rate compares runs per over, so it favours nobody only while the
// matches in one table are equally long.
function UnevenNote({ usual }: { usual: number }) {
  return (
    <Notice>
      This tournament normally plays {length(usual)}. Different lengths in one
      points table make net run rate less fair.
    </Notice>
  );
}
function OversField({ value }: { value: number }) {
  return (
    <Field label="Overs per side">
      <input
        name="overs"
        type="number"
        inputMode="numeric"
        min={1}
        max={50}
        required
        defaultValue={value}
      />
    </Field>
  );
}
function MatchOvers({
  t,
  f,
  csrf,
  refresh,
  close,
}: DeskProps & { f: Tournament["fixtures"][number]; close: () => void }) {
  const { submit, error, busy, fail } = useSubmit(csrf);
  const [overs, set] = useState(f.overs);
  return (
    <Dialog
      title="Change overs"
      eyebrow={f.stage}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onChange={(e) => {
          fail("");
          set(Number(new FormData(e.currentTarget).get("overs")));
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(
            "/tournaments/" + t.id + "/fixtures/" + f.quickId + "/overs",
            { overs },
            () => {
              close();
              refresh();
            },
            refresh,
          );
        }}
      >
        <p>
          Only this match changes. The number is fixed once the first ball is
          recorded.
        </p>
        <OversField value={f.overs} />
        {!f.knockout && overs > 0 && overs !== t.overs && (
          <UnevenNote usual={t.overs} />
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy || f.started}>
            {busy ? "Saving…" : "Save overs"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

function Schedule({ t, csrf, refresh }: DeskProps) {
  const { submit, error, busy, fail } = useSubmit(csrf);
  const [added, mark] = useState(false);
  const [uneven, warn] = useState(false);
  const [teams, pick] = useState({ home: "", away: "" });
  const [orders, order] = useState<Lineups>({ home: [], away: [] });
  const [review, setReview] = useState<{
    home: string;
    away: string;
    startsAt: string;
    stage: string;
    knockout: boolean;
    overs: number;
    lineups: Lineups;
    reviewedNames: Lineups;
  }>();
  const formRef = useRef<HTMLFormElement>(null);
  const sides = ["home", "away"] as const;
  const teamName = (id: string) => t.teams.find((team) => team.id === id)?.name;
  const members = (id: string) =>
    t.auctionSquads.filter((p) => p.teamId === id);
  const valid = sides.every((side) => {
    const names = orders[side].map((id) =>
      members(teams[side])
        .find((p) => p.id === id)
        ?.name.normalize()
        .toLowerCase(),
    );
    return (
      names.length >= 2 &&
      !names.includes(undefined) &&
      new Set(names).size === names.length
    );
  });
  function save(payload: object) {
    void submit(
      "/tournaments/" + t.id + "/fixtures",
      payload,
      () => {
        mark(true);
        formRef.current?.reset();
        warn(false);
        pick({ home: "", away: "" });
        order({ home: [], away: [] });
        refresh();
      },
      refresh,
    );
  }
  const flexible = t.format === "groups" || t.format === "custom";
  return (
    <details className="cup-fold">
      <summary>
        <CalendarDays size={17} />
        Schedule fixture
        <ChevronDown size={16} />
      </summary>
      {t.auction && !t.auctionFinished ? (
        <p>
          Finish the auction before scheduling a new fixture. Existing fixtures
          keep their lineups.{" "}
          <Action to={"auction/" + t.id}>Auction room</Action>
        </p>
      ) : t.teams.length < 2 ? (
        <p>Add or approve at least two teams to schedule a fixture.</p>
      ) : (
        <form
          ref={formRef}
          onChange={(e) => {
            mark(false);
            fail("");
            const data = new FormData(e.currentTarget);
            const overs = Number(data.get("overs"));
            warn(
              t.format !== "knockout" &&
                !data.has("knockout") &&
                overs > 0 &&
                overs !== t.overs,
            );
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            const home = value(data, "home"),
              away = value(data, "away");
            if (home === away) {
              fail("Choose two different teams.");
              return;
            }
            const date = new Date(value(data, "time"));
            if (!Number.isFinite(date.getTime())) {
              fail("Choose a valid local start time.");
              return;
            }
            const payload = {
              home,
              away,
              stage: value(data, "stage"),
              startsAt: date.toISOString(),
              knockout: t.format === "knockout" || data.has("knockout"),
              overs: Number(value(data, "overs")),
            };
            if (t.auction) {
              if (!valid)
                return fail("Choose 2–15 different players per team.");
              const names = (side: keyof Lineups) =>
                orders[side].map(
                  (id) => members(teams[side]).find((p) => p.id === id)!.name,
                );
              setReview({
                ...payload,
                lineups: orders,
                reviewedNames: { home: names("home"), away: names("away") },
              });
            } else save(payload);
          }}
        >
          {sides.map((name, i) => (
            <Field label={i ? "Second team" : "First team"} key={name}>
              <select
                name={name}
                value={teams[name]}
                required
                onChange={(e) => {
                  const id = e.target.value;
                  pick({ ...teams, [name]: id });
                  if (t.auction)
                    order({
                      ...orders,
                      [name]: members(id)
                        .slice(0, 15)
                        .map((p) => p.id),
                    });
                }}
              >
                <option disabled value="">
                  Choose team
                </option>
                {t.teams.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          <small>
            First team bats first. Times shown in{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.
          </small>
          {t.auction && (
            <>
              <div>
                <strong>Playing lineups</strong>
                <br />
                <small>
                  Choose 2–15 from each auction squad. The first 15 are selected
                  in acquisition order. Use the checkmarks to bench players and
                  arrows to set batting order.
                </small>
              </div>
              {sides.map(
                (side) =>
                  teams[side] && (
                    <FixtureLineup
                      key={side + teams[side]}
                      name={teamName(teams[side])!}
                      squad={members(teams[side])}
                      order={orders[side]}
                      change={(next) => {
                        fail("");
                        mark(false);
                        order({ ...orders, [side]: next });
                      }}
                    />
                  ),
              )}
              {teams.home && teams.home === teams.away && (
                <Notice tone="error">Choose two different teams.</Notice>
              )}
            </>
          )}
          <Field label="Start time">
            <input type="datetime-local" name="time" required />
          </Field>
          <Field label="Stage">
            <input
              required
              name="stage"
              maxLength={50}
              pattern=".*\S.*"
              defaultValue={
                t.format === "groups" ? "Group A" : labels[t.format]
              }
            />
          </Field>
          {flexible && (
            <label className="toggle">
              <input name="knockout" type="checkbox" />
              Knockout · exclude from standings
            </label>
          )}
          <OversField value={t.overs} />
          {uneven && <UnevenNote usual={t.overs} />}
          {error && <Notice tone="error">{error}</Notice>}
          {added && <Notice tone="success">Fixture scheduled</Notice>}
          <Button
            disabled={
              busy || (t.auction && (!valid || teams.home === teams.away))
            }
            tone="primary"
          >
            {busy
              ? "Scheduling…"
              : t.auction
                ? "Review lineups"
                : "Add fixture"}
          </Button>
        </form>
      )}
      {review && (
        <Dialog
          title="Confirm lineups"
          eyebrow={review.stage}
          onClose={() => setReview(undefined)}
        >
          <p>
            {new Date(review.startsAt).toLocaleString()} ·{" "}
            {length(review.overs)} · {teamName(review.home)} bats first
          </p>
          {sides.map((side) => (
            <section className="fixture-review" key={side}>
              <strong>{teamName(review[side])}</strong>
              <ol>
                {review.lineups[side].map((id, i) => (
                  <li key={id}>{review.reviewedNames[side][i]}</li>
                ))}
              </ol>
            </section>
          ))}
          <Actions>
            <Button onClick={() => setReview(undefined)}>Edit lineups</Button>
            <Button
              tone="primary"
              disabled={busy}
              onClick={() => {
                setReview(undefined);
                save(review);
              }}
            >
              Confirm fixture
            </Button>
          </Actions>
        </Dialog>
      )}
    </details>
  );
}

function Competition(props: DeskProps) {
  const { t } = props;
  const [editing, edit] = useState("");
  const edited = t.fixtures.find((f) => f.quickId === editing);
  const names = new Map(t.teams.map((team) => [team.id, team.name]));
  const stages = [...new Set(t.standings.map((s) => s.stage))];
  const mark = (id: string) => (
    <Mark
      name={names.get(id) ?? "?"}
      index={t.teams.findIndex((team) => team.id === id)}
      logo={t.teams.find((team) => team.id === id)?.logoUrl}
    />
  );
  // Only one decided match named Final makes a champion. A points table does
  // not, because the organizer may still plan a knockout stage.
  const finals = t.fixtures.filter(
    (f) => f.knockout && /^(the |grand )?finals?$/i.test(f.stage.trim()),
  );
  const final = finals.length === 1 && finals[0].winner ? finals[0] : undefined;
  const champion = final?.winner ? names.get(final.winner) : undefined;
  return (
    <div className="cup-stack">
      <div className="cup-column">
        {final && champion && (
          <section className="en-champion">
            <h2>Champions</h2>
            <strong>{champion}</strong>
            <p>{final.result}</p>
            <ShareButton
              about="champions"
              card={() => ({
                kind: "champion",
                file: slug(t.name, "champions"),
                label: "Final",
                context: t.name,
                name: champion,
                note: final.result,
              })}
            />
          </section>
        )}
        <section>
          <h2>Fixtures</h2>
          {!t.fixtures.length && (
            <p>The organizer hasn’t scheduled a match yet.</p>
          )}
          {t.fixtures.map((f) => (
            <article key={f.quickId} className="cup-fixture">
              <small>
                {f.stage} · {f.overs !== t.overs && <b>{length(f.overs)} · </b>}
                <time dateTime={f.startsAt}>
                  {new Date(f.startsAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
              </small>
              <strong>
                <b className="cup-side-name">
                  {mark(f.home)}
                  {names.get(f.home)}
                </b>{" "}
                <span>v</span>{" "}
                <b className="cup-side-name">
                  {mark(f.away)}
                  {names.get(f.away)}
                </b>
              </strong>
              {f.result && <p className="cup-result">{f.result}</p>}
              <Actions>
                <Action to={"card/" + f.quickId}>Scorecard</Action>
                {t.manager && (
                  <Action to={"quick/" + f.quickId} primary>
                    {f.result ? "Correct score" : "Score match"}
                  </Action>
                )}
                {t.manager && !f.started && (
                  <Button onClick={() => edit(f.quickId)}>Change overs</Button>
                )}
              </Actions>
            </article>
          ))}
          {t.manager && edited && (
            <MatchOvers
              key={editing}
              {...props}
              f={edited}
              close={() => edit("")}
            />
          )}
        </section>
        {t.format !== "knockout" && (
          <section>
            <h2>Standings</h2>
            {stages.length === 0 ? (
              <p>
                Points tables will appear here for league and group fixtures.
              </p>
            ) : (
              <>
                {stages.map((stage) => (
                  <div key={stage} className="cup-stage">
                    <h3>{stage}</h3>
                    <DataTable
                      caption={stage + " standings"}
                      columns={["Team", "P", "W", "L", "T", "NRR", "Pts"]}
                      rows={t.standings
                        .filter((s) => s.stage === stage)
                        .map((s) => [
                          <span className="cup-side-name">
                            {mark(s.teamId)}
                            {names.get(s.teamId)}
                          </span>,
                          s.played,
                          s.won,
                          s.lost,
                          s.tied,
                          s.nrr === null ? "—" : s.nrr.toFixed(3),
                          <strong>{s.points}</strong>,
                        ])}
                    />
                    <ShareButton
                      about={stage + " standings"}
                      card={() => ({
                        kind: "table",
                        file: slug(t.name, stage, "standings"),
                        label: "Standings",
                        context: t.name,
                        headline: stage,
                        rows: t.standings
                          .filter((s) => s.stage === stage)
                          .map((s) => ({
                            name: names.get(s.teamId) ?? "",
                            played: String(s.played),
                            points: String(s.points),
                            rate: s.nrr === null ? "–" : s.nrr.toFixed(3),
                          })),
                      })}
                    />
                  </div>
                ))}
                <details className="cup-fold">
                  <summary>
                    How standings work
                    <ChevronDown size={16} />
                  </summary>
                  <p>
                    Win 2 points, tie 1, loss 0. Equal points are sorted by net
                    run rate, then wins. Knockout fixtures do not award points.
                  </p>
                </details>
              </>
            )}
          </section>
        )}
      </div>
      <div className="cup-column">
        <section>
          <h2>Teams</h2>
          {t.teams.length ? (
            <div className="cup-people">
              {t.teams.map((team) => (
                <div key={team.id} className="cup-person">
                  {mark(team.id)}
                  <span>{team.name}</span>
                  <FollowButton
                    compact
                    kind="team"
                    id={team.id}
                    name={team.name}
                  />
                </div>
              ))}
            </div>
          ) : (
            <p>No approved teams yet.</p>
          )}
        </section>
        <section>
          <h2>Players</h2>
          {t.players.length ? (
            <div className="cup-people">
              {t.players.map((player, i) => (
                <div key={i} className="cup-person">
                  <span aria-hidden>
                    {player.photoUrl ? (
                      <img src={player.photoUrl} alt="" />
                    ) : (
                      player.name.slice(0, 1).toUpperCase()
                    )}
                  </span>
                  <span>{player.name}</span>
                </div>
              ))}
            </div>
          ) : (
            <p>No individual players approved yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
function EventView(props: DeskProps) {
  const { t } = props;
  return (
    <>
      <div className="cup-hero">
        <div className="cup-heading">
          <div className="cup-identity">
            {t.logoUrl && <Mark name={t.name} logo={t.logoUrl} />}
            <Title label="Competition" title={t.name} detail={description(t)} />
          </div>
          <div className="cup-links">
            <Status tone={t.open ? "positive" : "normal"}>
              {t.open ? "Registration open" : "Registration closed"}
            </Status>
            {t.fixtures.length > 0 && (
              <Action to={"stats/" + t.id}>Statistics and awards</Action>
            )}
            {(t.auction || t.manager) && (
              <Action to={"auction/" + t.id}>
                {t.auction ? "Auction room" : "Set up auction"}
              </Action>
            )}
            <FollowButton kind="event" id={t.id} name={t.name} />
            {/* An organizer has "Add players and teams" in the desk. */}
            {t.manager ? null : t.mine.length ? (
              <>
                <Status tone="positive">
                  {t.mine.some((e) => e.status === "pending")
                    ? "Your entry is waiting for approval"
                    : "You are registered"}
                </Status>
                {t.open && t.mine.length === 1 && (
                  <Action to={"register/" + t.id}>
                    {t.mine[0].kind === "team"
                      ? "Enter as a player too"
                      : "Enter a team too"}
                  </Action>
                )}
              </>
            ) : (
              t.open && (
                <Action to={"register/" + t.id} primary>
                  Register
                </Action>
              )
            )}
          </div>
        </div>
        <dl className="cup-totals">
          {[
            ["Teams", t.teams.length],
            ["Players", t.players.length],
            ["Fixtures", t.fixtures.length],
          ].map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="cup-grid">
        {t.manager && <Manager {...props} />}
        <Competition {...props} />
      </div>
    </>
  );
}

export function Tournaments({
  session,
  route,
}: {
  session: Session;
  route: string;
}) {
  return (
    <TournamentPage
      key={route + session.user?.id}
      route={route}
      session={session}
    />
  );
}
function TournamentPage({
  session,
  route,
}: {
  session: Session;
  route: string;
}) {
  const [kind, id] = route.split("/");
  const [data, set] = useState<Directory | Tournament>(),
    [error, fail] = useState(""),
    [pending, wait] = useState(false);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const n = ++latest.current;
    wait(true);
    api<Tournament | Directory>(
      id ? "/tournaments/" + id : "/tournaments",
      "GET",
      undefined,
      "",
      undefined,
      AbortSignal.timeout(12000),
    )
      .then((result) => {
        if (n === latest.current) {
          set(result);
          fail("");
        }
      })
      .catch((e) => {
        if (n === latest.current) {
          if (e instanceof ApiError && [401, 403, 404].includes(e.status))
            set(undefined);
          fail(message(e));
        }
      })
      .finally(() => {
        if (n === latest.current) wait(false);
      });
  }, [id]);
  useEffect(() => {
    refresh();
    function visible() {
      if (!document.hidden) refresh();
    }
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
    };
  }, [refresh]);
  return (
    <div className="cup">
      <div className="cup-bar">
        <a href={id ? "/tournaments" : "/"}>
          <ArrowLeft size={16} />
          {id ? "Tournaments" : "Home"}
        </a>
        <button disabled={pending} onClick={refresh}>
          <RefreshCw size={15} />
          {pending ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error && (
        <Notice tone="error">
          {data ? "Showing last known details. " : ""}
          {error}
        </Notice>
      )}
      {data ? (
        "items" in data ? (
          <List directory={data} session={session} />
        ) : kind === "register" ? (
          <Signup
            key={data.id}
            t={data}
            csrf={session.csrf}
            user={session.user}
          />
        ) : (
          <EventView t={data} csrf={session.csrf} refresh={refresh} />
        )
      ) : (
        !error && <Skeleton label="Opening tournament…" />
      )}
    </div>
  );
}
