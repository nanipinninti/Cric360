import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import type {
  Entry,
  Person,
  Tournament,
} from "../../../packages/contracts/src/tournament";
import { placesOf } from "../../../packages/contracts/src/tournament";
import { PlayerEditor, type PlayerEditorHandle } from "./PlayerEditor";
import { Mark } from "./identity";
import { Avatar } from "./photo";
import { api, ApiError } from "./model";
import { message, useSubmit } from "./submit";
import {
  removable,
  usualCategories,
} from "../../../packages/contracts/src/desk";
import { pts, teamFor } from "../../../packages/contracts/src/auctionDisplay";
import { LineupNotice, SquadDialog, SquadList, useSquads } from "./Squads";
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
  place,
  kept = false,
}: DeskProps & {
  entry: Entry;
  // After an auction: the team this player is in, and how to change it.
  place?: { text: string; change?: () => void; team: boolean };
  // Part of the auction's record, so it cannot be removed.
  kept?: boolean;
}) {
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
            <small>
              {entry.kind === "team"
                ? "Team"
                : (t.categories.find((c) => c.id === entry.categoryId)?.name ??
                  "Player")}
            </small>
            <strong>{entry.name}</strong>
          </span>
        </div>
        {place && <p className="cup-place">{place.text}</p>}
        {entry.email && <p>{entry.email}</p>}
        {entry.players.length > 0 && (
          <details className="cup-order" open={status === "pending"}>
            <summary>
              Squad · {entry.players.length}{" "}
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
          {place?.change && (
            <Button tone="quiet" onClick={place.change}>
              {place.team ? "Change team" : "Put in a team"}
              <span className="sr"> · {entry.name}</span>
            </Button>
          )}
          {entry.kind === "team" && status !== "rejected" && !t.auction && (
            <Button tone="quiet" onClick={() => edit(true)}>
              {entry.players.length ? "Edit players" : "Add players"}
              <span className="sr"> of {entry.name}</span>
            </Button>
          )}
          {status !== "rejected" && !t.auctionRuns && (
            <Button tone="quiet" onClick={() => rename(true)}>
              Rename<span className="sr"> {entry.name}</span>
            </Button>
          )}
          {!kept && removable(t, { ...entry, status }) && (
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
              refresh,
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

export function TeamPlayers({
  entry,
  t,
  csrf,
  refresh,
  close,
}: DeskProps & { entry: Entry; close: () => void }) {
  const { submit, error, busy, fail, clash } = useSubmit(csrf);
  const [seen] = useState(entry.players);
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
            { players, seen },
            () => {
              close();
              refresh();
            },
            refresh,
          );
        }}
      >
        <p>
          A match needs two players on each side. Matches already scheduled keep
          their players until you update their lineups.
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
            {busy ? "Saving…" : clash ? "Replace with mine" : "Save players"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

export function Rename({
  entry,
  t,
  csrf,
  refresh,
  close,
}: DeskProps & {
  entry: Pick<Entry, "id" | "kind" | "name">;
  close: () => void;
}) {
  const { submit, error, busy, clash } = useSubmit(csrf);
  const [seen] = useState(entry.name);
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
            { name, seen },
            () => {
              close();
              refresh();
            },
            refresh,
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
            {busy ? "Saving…" : clash ? "Replace with mine" : "Save name"}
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

type Category = Tournament["categories"][number];
function Categories({ t, csrf, refresh }: DeskProps) {
  const { submit, busy, error, fail } = useSubmit(csrf);
  const [name, type] = useState("");
  const [open, choose] = useState<{
    category: Category;
    task: "players" | "name" | "delete";
  }>();
  const base = "/tournaments/" + t.id + "/categories";
  const players = t.entries.filter(
    (e) => e.kind === "player" && e.status === "approved",
  );
  const loose = players.filter((p) => !p.categoryId).length;
  const has = (label: string) =>
    t.categories.some((c) => c.name.toLowerCase() === label.toLowerCase());
  const [said, say] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const move = useRef(false);
  // The button that was used disappears, so the focus needs a new place.
  const settle = (text: string) => {
    say(text);
    refresh();
    move.current = true;
  };
  useEffect(() => {
    // An open dialog would refuse to give the focus away.
    if (!move.current || open) return;
    move.current = false;
    input.current?.focus();
  }, [said, open]);
  const add = (label: string) =>
    void submit(base, { name: label }, () => {
      type("");
      settle(label + " is added.");
    });
  if (t.auction)
    return (
      <section className="people-list">
        <Notice>
          The auction is already set up, so its categories are fixed.
        </Notice>
        <ul className="cats">
          {t.categories.map((c) => (
            <li key={c.id}>
              <strong>{c.name}</strong>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (has(name.trim())) return fail("This category already exists.");
          add(name.trim());
        }}
      >
        <Field label="New category">
          <input
            ref={input}
            value={name}
            readOnly={busy}
            maxLength={50}
            required
            pattern=".*\S.*"
            onChange={(e) => {
              type(e.target.value);
              fail("");
            }}
          />
        </Field>
        <div className="cats-usual">
          {usualCategories
            .filter((label) => !has(label))
            .map((label) => (
              <Button
                key={label}
                type="button"
                disabled={busy}
                onClick={() => add(label)}
              >
                <Plus size={16} />
                {label}
              </Button>
            ))}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <span role="status" className={said ? "finder-note" : "sr"}>
          {said}
        </span>
        <Button tone="primary" disabled={busy}>
          {busy ? "Adding…" : "Add category"}
        </Button>
      </form>
      <section className="people-list">
        <h2>Categories in this tournament</h2>
        {!t.categories.length && (
          <p>No categories yet. Without one, a player is listed as Open.</p>
        )}
        <ul className="cats">
          {t.categories.map((category) => {
            const members = players.filter((p) => p.categoryId === category.id);
            return (
              <li key={category.id}>
                <strong>{category.name}</strong>
                <p>
                  {members.length
                    ? members.map((p) => p.name).join(", ")
                    : "No players yet"}
                </p>
                <div className="cup-tools">
                  <Button
                    tone="quiet"
                    onClick={() => choose({ category, task: "players" })}
                  >
                    Choose players
                    <span className="sr"> for {category.name}</span>
                  </Button>
                  <Button
                    tone="quiet"
                    onClick={() => choose({ category, task: "name" })}
                  >
                    Rename<span className="sr"> {category.name}</span>
                  </Button>
                  <Button
                    tone="quiet"
                    onClick={() => choose({ category, task: "delete" })}
                  >
                    Delete<span className="sr"> {category.name}</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        {t.categories.length > 0 && loose > 0 && (
          <p>
            {loose === 1 ? "1 player has" : loose + " players have"} no category
            and will be listed as Open.
          </p>
        )}
      </section>
      {open && (
        <CategoryDialog
          key={open.category.id + open.task}
          {...{ t, csrf, refresh, players }}
          {...open}
          close={() => choose(undefined)}
          gone={() => settle(open.category.name + " is deleted.")}
        />
      )}
    </>
  );
}

function CategoryDialog({
  t,
  csrf,
  refresh,
  players,
  category,
  task,
  close,
  gone,
}: DeskProps & {
  players: Entry[];
  category: Category;
  task: "players" | "name" | "delete";
  close: () => void;
  gone: () => void;
}) {
  const { submit, busy, error, clash } = useSubmit(csrf);
  // What was ticked when this opened. Only differences from it are saved.
  const [before] = useState(
    () =>
      new Set(
        players.filter((p) => p.categoryId === category.id).map((p) => p.id),
      ),
  );
  const [seen] = useState(() => ({
    name: category.name,
    places: Object.fromEntries(players.map((p) => [p.id, p.categoryId])),
  }));
  const [picked, pick] = useState(before);
  const [q, search] = useState("");
  const base = "/tournaments/" + t.id + "/categories/" + category.id;
  const done = () => {
    close();
    if (task === "delete") gone();
    else refresh();
  };
  const listed = players
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const all = listed.length > 0 && listed.every((p) => picked.has(p.id));
  return (
    <Dialog
      title={
        task === "players"
          ? "Choose players"
          : task === "name"
            ? "Rename category"
            : "Delete category?"
      }
      eyebrow={category.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (task === "delete")
            return void submit(base, {}, done, refresh, "DELETE");
          if (task === "name")
            return void submit(
              base + "/name",
              {
                name: String(new FormData(e.currentTarget).get("name")).trim(),
                seen: seen.name,
              },
              done,
              refresh,
            );
          // Someone removed meanwhile is no longer listed here.
          const here = new Set(players.map((p) => p.id));
          const add = [...picked].filter(
            (id) => !before.has(id) && here.has(id),
          );
          void submit(
            base + "/players",
            {
              add,
              remove: [...before].filter((id) => !picked.has(id)),
              seen: placesOf(add, seen.places),
            },
            done,
            refresh,
          );
        }}
      >
        {task === "delete" && (
          <p>Its players stay in the tournament, without a category.</p>
        )}
        {task === "name" && (
          <Field label="Name">
            <input
              name="name"
              defaultValue={category.name}
              readOnly={busy}
              maxLength={50}
              required
              pattern=".*\S.*"
            />
          </Field>
        )}
        {task === "players" &&
          (players.length ? (
            <>
              <Field label="Search players">
                <input
                  type="search"
                  autoComplete="off"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={(e) => {
                    // Searching must not save.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                />
              </Field>
              <div className="cats-bar">
                <span role="status">
                  {players.filter((p) => picked.has(p.id)).length} chosen
                </span>
                <Button
                  type="button"
                  tone="quiet"
                  disabled={busy || !listed.length}
                  onClick={() => {
                    const next = new Set(picked);
                    for (const p of listed)
                      if (all) next.delete(p.id);
                      else next.add(p.id);
                    pick(next);
                  }}
                >
                  {all ? "Clear these" : "Choose all"}
                </Button>
              </div>
              <div className="cats-people">
                {listed.map((p) => {
                  const now = t.categories.find((c) => c.id === p.categoryId);
                  return (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={picked.has(p.id)}
                        onChange={() => {
                          const next = new Set(picked);
                          if (!next.delete(p.id)) next.add(p.id);
                          pick(next);
                        }}
                      />
                      <Avatar photo={p} />
                      <span>
                        {p.name}
                        {now && now.id !== category.id && (
                          <small>Now in {now.name}</small>
                        )}
                      </span>
                    </label>
                  );
                })}
                {!listed.length && <p>Nobody has this name.</p>}
              </div>
            </>
          ) : (
            <p>Add players to the tournament first.</p>
          ))}
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            tone={task === "delete" ? "danger" : "primary"}
            disabled={busy || (task === "players" && !players.length)}
          >
            {busy
              ? "Saving…"
              : clash
                ? "Replace with mine"
                : task === "delete"
                  ? "Delete category"
                  : task === "name"
                    ? "Save name"
                    : "Save players"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

const tabs = ["players", "teams", "categories"] as const;
export function People({ start, ...props }: DeskProps & { start?: string }) {
  const { t, csrf, refresh } = props;
  const [tab, show] = useState<(typeof tabs)[number]>(
    tabs.find((name) => name === start) ?? "players",
  );
  const team = tab === "teams";
  const [q, search] = useState("");
  const [name, type] = useState("");
  const [added, note] = useState("");
  const teams = useSubmit(csrf);
  // A retry of the same pick has to carry the same key.
  const keys = useRef(new Map<string, string>());
  const endpoint = "/tournaments/" + t.id + "/entries";
  const of = (kind: Entry["kind"]) => t.entries.filter((e) => e.kind === kind);
  const squads = useSquads(t);
  const { room } = squads;
  const [where, narrow] = useState<"all" | "in" | "out">("all");
  const [placing, setPlacing] = useState<string>();
  const [renaming, setRenaming] = useState<string>();
  const renamed = t.entries.find((e) => e.id === renaming);
  const seat = (id: string) => squads.players.find((p) => p.id === id);
  const order = { pending: 0, approved: 1, rejected: 2 };
  const rows = of(team ? "team" : "player")
    .filter(
      (e) => team || e.name.toLowerCase().includes(q.trim().toLowerCase()),
    )
    // Teams in the auction are listed with their squads.
    .filter((e) => !team || !room?.teams.some((x) => x.id === e.id))
    .filter(
      (e) =>
        team ||
        !t.auctionFinished ||
        where === "all" ||
        (e.status === "approved" && !!seat(e.id)?.teamId === (where === "in")),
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
      {t.auctionRuns ? (
        <Notice>
          The auction is running, so players and teams are locked here. Add or
          correct players in the <a href={"/auction/" + t.id}>auction room</a>.
          Editing opens here when the auction has ended.
        </Notice>
      ) : t.auctionFinished ? (
        <Notice>
          The auction has ended. You can move, remove and add players here.
        </Notice>
      ) : (
        t.auction && (
          <Notice>
            The auction is already set up. Players added here join it once you
            add them in the <a href={"/auction/" + t.id}>auction room</a>. New
            teams cannot join it.
          </Notice>
        )
      )}
      {t.auctionFinished && <LineupNotice t={t} />}
      <div className="cup-choice thirds" role="group" aria-label="Show">
        {tabs.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === tab}
            onClick={() => {
              show(name);
              search("");
              note("");
            }}
          >
            {name === "categories"
              ? "Categories · " + t.categories.length
              : (name === "teams" ? "Teams · " : "Players · ") +
                of(name === "teams" ? "team" : "player").filter(
                  (e) => e.status !== "rejected",
                ).length}
          </button>
        ))}
      </div>
      {tab === "categories" && <Categories {...props} />}
      {tab === "categories" ||
      t.auctionRuns ||
      (team && t.auction) ? null : team ? (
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
      {team && t.auction && (
        <SquadList {...props} squads={squads} rename={setRenaming} />
      )}
      {tab !== "categories" &&
        !(team && t.auction && (!room || !rows.length)) && (
          <section className="people-list">
            <h2>
              {team && t.auction
                ? "Teams outside the auction"
                : (team ? "Teams" : "Players") + " in this tournament"}
            </h2>
            {!team && t.auctionFinished && room && (
              <div
                className="cup-choice thirds"
                role="group"
                aria-label="Filter"
              >
                {(["all", "in", "out"] as const).map((w) => {
                  const approved = of("player").filter(
                    (e) => e.status === "approved",
                  );
                  const seated = approved.filter((e) => seat(e.id)?.teamId);
                  return (
                    <button
                      key={w}
                      type="button"
                      aria-pressed={w === where}
                      onClick={() => narrow(w)}
                    >
                      {w === "all"
                        ? "All"
                        : w === "in"
                          ? "In a team · " + seated.length
                          : "No team · " + (approved.length - seated.length)}
                    </button>
                  );
                })}
              </div>
            )}
            {!team && t.auction && squads.error && (
              <Notice tone="error">{squads.error}</Notice>
            )}
            {!rows.length && (
              <p>
                {q.trim()
                  ? "Nobody here has this name."
                  : !team && where !== "all"
                    ? "Nobody here."
                    : team
                      ? "No teams yet."
                      : "No players yet."}
              </p>
            )}
            {rows.map((e) => {
              const p = seat(e.id);
              const own = room && teamFor(room, p?.teamId);
              return (
                <EntryRow
                  {...props}
                  entry={e}
                  key={e.id}
                  // Until the squads are known, nothing is offered that fails.
                  kept={
                    t.auction &&
                    (!room || room.players.some((x) => x.id === e.id))
                  }
                  place={
                    !team && room && p && e.status === "approved"
                      ? {
                          text: own
                            ? own.name + " · " + pts(p.price!)
                            : "No team",
                          team: !!own,
                          change:
                            room.finished && room.manager
                              ? () => setPlacing(e.id)
                              : undefined,
                        }
                      : undefined
                  }
                />
              );
            })}
          </section>
        )}
      {renamed && (
        <Rename
          {...props}
          entry={renamed}
          close={() => setRenaming(undefined)}
        />
      )}
      {placing && seat(placing) && (
        <SquadDialog
          {...props}
          squads={squads}
          task={{ kind: "place", player: seat(placing)! }}
          close={() => setPlacing(undefined)}
        />
      )}
      <Actions>
        {tab === "players" && (
          <Action to={"guests/" + t.id}>Change player photos</Action>
        )}
        {tab === "players" && !t.mine.some((e) => e.kind === "player") && (
          <Action to={"register/" + t.id}>Add myself</Action>
        )}
        <Action to={"tournaments/" + t.id}>View tournament</Action>
      </Actions>
    </div>
  );
}
