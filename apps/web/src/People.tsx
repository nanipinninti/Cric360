import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type {
  Entry,
  Person,
  Tournament,
} from "../../../packages/contracts/src/tournament";
import { PlayerEditor, type PlayerEditorHandle } from "./PlayerEditor";
import { Mark } from "./identity";
import { Avatar } from "./photo";
import { api, ApiError } from "./model";
import { message, useSubmit } from "./submit";
import {
  Action,
  Actions,
  Button,
  Dialog,
  Field,
  Notice,
  Status,
  Title,
} from "./ui";
import "./people.css";

export type DeskProps = { t: Tournament; csrf: string; refresh: () => void };
export function EntryRow({
  entry,
  t,
  csrf,
  refresh,
}: DeskProps & { entry: Entry }) {
  const { busy, error, submit } = useSubmit(csrf);
  const [decision, setDecision] = useState<Entry["status"]>();
  const [editing, edit] = useState(false);
  const [removing, remove] = useState(false);
  const [renaming, rename] = useState(false);
  const status = decision ?? entry.status;
  return (
    <article className="cup-entry">
      <div>
        <div className="cup-who">
          {entry.kind === "team" ? (
            <Mark
              name={entry.name}
              logo={t.teams.find((team) => team.id === entry.id)?.logoUrl}
            />
          ) : (
            <Avatar photo={entry} />
          )}
          <span>
            <small>{entry.kind === "team" ? "Team" : "Player"}</small>
            <strong>{entry.name}</strong>
          </span>
        </div>
        {entry.email && <p>{entry.email}</p>}
        {entry.players.length > 0 && (
          <details className="cup-order" open={status === "pending"}>
            <summary>
              Batting order · {entry.players.length}{" "}
              {entry.players.length === 1 ? "player" : "players"}
            </summary>
            <ol>
              {entry.players.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ol>
          </details>
        )}
        <div className="cup-tools">
          {entry.kind === "team" && status !== "rejected" && (
            <Button tone="quiet" onClick={() => edit(true)}>
              {entry.players.length ? "Edit players" : "Add players"}
              <span className="sr"> of {entry.name}</span>
            </Button>
          )}
          {status !== "rejected" && (
            <Button tone="quiet" onClick={() => rename(true)}>
              Rename<span className="sr"> {entry.name}</span>
            </Button>
          )}
          {/* A waiting entry has Reject instead. */}
          {status !== "pending" && !(status === "rejected" && !entry.email) && (
            <Button tone="quiet" onClick={() => remove(true)}>
              Remove<span className="sr"> {entry.name}</span>
            </Button>
          )}
        </div>
        {renaming && (
          <Rename
            {...{ entry, t, csrf, refresh }}
            close={() => rename(false)}
          />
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
          {status === "approved"
            ? "Approved"
            : entry.email
              ? "Rejected"
              : "Left"}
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
        <Finder
          t={t}
          label="Find or add a player"
          disabled={busy}
          create="Add"
          pick={(person) => {
            fail("");
            return Promise.resolve(editor.current?.add(person.name) ?? "");
          }}
        />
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

function Rename({
  entry,
  t,
  csrf,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy } = useSubmit(csrf);
  return (
    <Dialog
      title={"Rename " + entry.kind}
      eyebrow={entry.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = String(new FormData(e.currentTarget).get("name")).trim();
          void submit(
            "/tournaments/" + t.id + "/entries/" + entry.id + "/name",
            { name },
            () => {
              close();
              refresh();
            },
          );
        }}
      >
        <Field label="Name">
          <input
            name="name"
            defaultValue={entry.name.slice(0, 50)}
            readOnly={busy}
            maxLength={50}
            required
            pattern=".*\S.*"
          />
        </Field>
        <p>Matches already scheduled keep the old name.</p>
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy}>
            {busy ? "Saving…" : "Save name"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

// Lists people the organizer already knows, then public profiles once a name is
// typed. `pick` returns what went wrong, or nothing.
function Finder({
  t,
  label,
  create,
  disabled = false,
  hideAdded = false,
  pick,
  onQuery,
}: {
  t: Tournament;
  label: string;
  create: string;
  disabled?: boolean;
  hideAdded?: boolean;
  pick: (person: Pick<Person, "id" | "name">) => Promise<string>;
  onQuery?: (q: string) => void;
}) {
  const [q, type] = useState("");
  const [people, show] = useState<Person[]>();
  const [error, fail] = useState("");
  const [offline, lose] = useState("");
  const [note, say] = useState("");
  const [busy, wait] = useState(false);
  const working = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const path = "/tournaments/" + t.id + "/people?q=";
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        api<Person[]>(path + encodeURIComponent(q.trim()))
          .then((list) => {
            if (!current) return;
            show(list);
            lose("");
          })
          .catch((e) => {
            // Creating by name still works without the list.
            if (current) lose(message(e));
          }),
      q ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [path, q, t.entries]);
  const name = q.trim().normalize();
  const shown = (people ?? [])
    .filter((p) => !(hideAdded && p.added))
    // The last answer stays while the next one loads, without wrong names.
    .filter((p) => p.id || p.name.toLowerCase().includes(name.toLowerCase()));
  const twin =
    hideAdded &&
    people?.find((p) => p.added && p.name.toLowerCase() === name.toLowerCase());
  async function choose(person: Pick<Person, "id" | "name">) {
    if (working.current || disabled) return;
    working.current = true;
    wait(true);
    say("");
    const problem = await pick(person);
    working.current = false;
    wait(false);
    fail(problem);
    if (problem) return;
    say(person.name + " is added.");
    type("");
    onQuery?.("");
    input.current?.focus();
  }
  return (
    <div className="finder">
      <Field label={label}>
        <input
          ref={input}
          type="search"
          autoComplete="off"
          spellCheck={false}
          maxLength={50}
          placeholder="Type a name"
          value={q}
          readOnly={busy}
          disabled={disabled}
          aria-controls={id}
          onChange={(e) => {
            type(e.target.value);
            onQuery?.(e.target.value);
            say("");
            fail("");
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // Never submit a form around it.
            e.preventDefault();
            if (
              !e.repeat &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229 &&
              name
            )
              void choose({ id: null, name });
          }}
        />
      </Field>
      {name && (
        <Button
          type="button"
          tone="primary"
          disabled={busy || disabled}
          onClick={() => void choose({ id: null, name })}
        >
          <Plus size={16} />
          {create} “{name}”
        </Button>
      )}
      <span role="status" className={note ? "finder-note" : "sr"}>
        {note}
      </span>
      {twin && !error && (
        <p>
          {twin.name} is already here. Creating adds a second player with the
          same name.
        </p>
      )}
      {(error || offline) && <Notice tone="error">{error || offline}</Notice>}
      <span role="status" className="sr">
        {name && people
          ? shown.length
            ? shown.length + " existing players found"
            : "No existing players found"
          : ""}
      </span>
      <ul id={id} aria-label="Existing players">
        {shown.map((p) => (
          <li key={p.id ?? "name:" + p.name}>
            <Avatar photo={p} />
            <span>
              <strong>{p.name}</strong>
              <small>
                {p.id
                  ? "Cric360 profile" + (p.detail ? " · " + p.detail : "")
                  : p.added
                    ? "In this tournament"
                    : "From your tournaments"}
              </small>
            </span>
            <Button
              type="button"
              disabled={busy || disabled}
              onClick={() => void choose(p)}
            >
              Add<span className="sr"> {p.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      {people && !shown.length && !name && (
        <p>
          Type a name to create a guest player or find someone with a public
          profile.
        </p>
      )}
    </div>
  );
}

export function People(props: DeskProps) {
  const { t, csrf, refresh } = props;
  const [team, showTeams] = useState(false);
  const [q, search] = useState("");
  const [name, type] = useState("");
  const [added, note] = useState("");
  const teams = useSubmit(csrf);
  // A retry of the same pick has to carry the same key.
  const keys = useRef(new Map<string, string>());
  const endpoint = "/tournaments/" + t.id + "/entries";
  const of = (kind: Entry["kind"]) => t.entries.filter((e) => e.kind === kind);
  const order = { pending: 0, approved: 1, rejected: 2 };
  const rows = of(team ? "team" : "player")
    .filter(
      (e) => team || e.name.toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] || a.name.localeCompare(b.name),
    );
  async function pick(person: Pick<Person, "id" | "name">) {
    const body = {
      kind: "player",
      name: person.name,
      players: [],
      ...(person.id ? { person: person.id } : {}),
    };
    const same = JSON.stringify(body);
    const key = keys.current.get(same) ?? crypto.randomUUID();
    keys.current.set(same, key);
    try {
      await api(endpoint, "POST", body, csrf, key, AbortSignal.timeout(15000));
      keys.current.delete(same);
      refresh();
      return "";
    } catch (e) {
      // Refused, so there is nothing to repeat.
      if (e instanceof ApiError && e.status < 500) keys.current.delete(same);
      return message(e);
    }
  }
  return (
    <div className="cup-signup people">
      <Title
        label={t.name}
        title="Players and teams"
        detail="Everyone you add joins at once. Names can appear publicly."
      />
      {t.auction && (
        <Notice>
          The auction is already set up. Players and teams added now will not be
          part of it.
        </Notice>
      )}
      <div className="cup-choice" role="group" aria-label="Show">
        {[false, true].map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={v === team}
            onClick={() => {
              showTeams(v);
              search("");
              note("");
            }}
          >
            {(v ? "Teams · " : "Players · ") +
              of(v ? "team" : "player").filter((e) => e.status !== "rejected")
                .length}
          </button>
        ))}
      </div>
      {team ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void teams.submit(
              endpoint,
              { kind: "team", name: name.trim(), players: [] },
              () => {
                note(name.trim());
                type("");
                refresh();
              },
            );
          }}
        >
          <Field label="New team name">
            <input
              value={name}
              readOnly={teams.busy}
              maxLength={50}
              required
              pattern=".*\S.*"
              onChange={(e) => {
                type(e.target.value);
                note("");
                teams.fail("");
              }}
            />
          </Field>
          {teams.error && <Notice tone="error">{teams.error}</Notice>}
          {added && (
            <Notice tone="success">
              {added} is added. Choose its players below.
            </Notice>
          )}
          <Button tone="primary" disabled={teams.busy}>
            {teams.busy ? "Adding…" : "Add team"}
          </Button>
        </form>
      ) : (
        <Finder
          t={t}
          label="Find or add a player"
          create="Create guest player"
          hideAdded
          pick={pick}
          onQuery={search}
        />
      )}
      <section className="people-list">
        <h2>{team ? "Teams" : "Players"} in this tournament</h2>
        {!rows.length && (
          <p>
            {q.trim()
              ? "Nobody here has this name."
              : team
                ? "No teams yet."
                : "No players yet."}
          </p>
        )}
        {rows.map((e) => (
          <EntryRow {...props} entry={e} key={e.id} />
        ))}
      </section>
      <Actions>
        {!team && <Action to={"guests/" + t.id}>Change player photos</Action>}
        {!team && !t.mine.some((e) => e.kind === "player") && (
          <Action to={"register/" + t.id}>Add myself</Action>
        )}
        <Action to={"tournaments/" + t.id}>View tournament</Action>
      </Actions>
    </div>
  );
}
