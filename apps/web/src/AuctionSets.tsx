import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import type { Room } from "../../../packages/contracts/src/auction";
import { pts } from "../../../packages/contracts/src/auctionDisplay";
import { usualCategories } from "../../../packages/contracts/src/desk";
import {
  allLoose,
  checklist,
  checkText,
  finds,
  joined,
  looseText,
  memberText,
  openSet,
  placeText,
  step,
  type DeskSet,
  type SetDesk,
} from "../../../packages/contracts/src/sets";
import { placesOf } from "../../../packages/contracts/src/tournament";
import { Avatar } from "./photo";
import { useSubmit } from "./submit";
import { Actions, Button, Dialog, Field, Notice } from "./ui";
import "./people.css";

type Props = { desk: SetDesk; csrf: string; refresh: () => void };
type Task = "players" | "edit" | "delete";

// The sets of a tournament before its auction, or of the auction itself.
export function AuctionSets({ desk, csrf, refresh }: Props) {
  const { submit, busy, error, fail } = useSubmit(csrf);
  const [name, type] = useState("");
  const [open, choose] = useState<{ set: DeskSet; task: Task }>();
  const [ordering, order] = useState(false);
  const { sets, loose } = desk;
  const priced = desk.base !== null;
  const has = (label: string) =>
    sets.some((s) => s.name.toLowerCase() === label.toLowerCase());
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
  // Emptied after adding, the field would otherwise look like a mistake.
  useEffect(() => {
    if (!name) input.current?.form?.reset();
  }, [name]);
  const add = (label: string) => {
    const { path, body } = desk.add(label);
    void submit(path, body, () => {
      type("");
      settle(label + " is added.");
    });
  };
  const addLoose = (set: DeskSet) => {
    const ids = loose.map((p) => p.id);
    const { path, body } = desk.fill(set.key, ids, [], placesOf(ids, {}));
    say("");
    void submit(
      path,
      body,
      () => settle(joined(ids.length, set.name)),
      refresh,
    );
  };
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (has(name.trim())) return fail("This set already exists.");
          add(name.trim());
        }}
      >
        <Field label="New set">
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
          {busy ? "Saving…" : "Add set"}
        </Button>
      </form>
      <section className="people-list">
        <h2>Sets in order</h2>
        {sets.length ? (
          <p>
            The auction goes through the sets from top to bottom. A set says
            when a player comes up, not how the player plays.
          </p>
        ) : (
          <p>No sets yet. Without one, a player is listed as {openSet}.</p>
        )}
        {desk.order.length > 1 && (
          <Button onClick={() => order(true)}>Change order</Button>
        )}
        <ol className="cats">
          {sets.map((set) => (
            <li key={set.key}>
              <strong>{set.name}</strong>
              <p>
                {set.members.length
                  ? set.members.map((p) => p.name).join(", ")
                  : "No players yet"}
              </p>
              {set.base !== null && <p>Opens at {pts(set.base)}</p>}
              {set.started && (
                <p>Its players are coming up, so its name and price stay.</p>
              )}
              <div className="cup-tools">
                <Button
                  tone="quiet"
                  onClick={() => choose({ set, task: "players" })}
                >
                  Choose players
                  <span className="sr"> for {set.name}</span>
                </Button>
                {loose.length > 0 && (
                  <Button
                    tone="quiet"
                    disabled={busy}
                    onClick={() => addLoose(set)}
                  >
                    {allLoose(desk)}
                    <span className="sr"> to {set.name}</span>
                  </Button>
                )}
                {!set.started && (
                  <>
                    <Button
                      tone="quiet"
                      onClick={() => choose({ set, task: "edit" })}
                    >
                      {priced ? "Name and price" : "Rename"}
                      <span className="sr">
                        {(priced ? " · " : " ") + set.name}
                      </span>
                    </Button>
                    <Button
                      tone="quiet"
                      onClick={() => choose({ set, task: "delete" })}
                    >
                      Delete<span className="sr"> {set.name}</span>
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
        {sets.length > 0 && loose.length > 0 && <p>{looseText(desk)}</p>}
      </section>
      {ordering && (
        <Order
          {...{ desk, csrf, refresh }}
          close={(text) => {
            order(false);
            if (text) say(text);
          }}
        />
      )}
      {open && (
        <SetDialog
          key={open.set.key + open.task}
          {...{ desk, csrf, refresh }}
          {...open}
          close={() => choose(undefined)}
          gone={() => settle(open.set.name + " is deleted.")}
        />
      )}
    </>
  );
}

// Buttons work the same by touch, mouse and keyboard. Nothing is sent before
// Save, so the list never waits for the connection.
function Order({
  desk,
  csrf,
  refresh,
  close,
}: Props & { close: (text?: string) => void }) {
  const { submit, busy, error, clash } = useSubmit(csrf);
  const [seen] = useState(() => desk.order.map((s) => s.key));
  const [order, arrange] = useState(seen);
  const [said, say] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const used = useRef("");
  // The row moved in the page, and the focus goes with it.
  useLayoutEffect(() => {
    if (used.current)
      list.current
        ?.querySelector<HTMLElement>(
          `[data-move="${CSS.escape(used.current)}"]`,
        )
        ?.focus();
  }, [order]);
  const here = order.filter((key) => desk.order.some((s) => s.key === key));
  return (
    <Dialog
      title="Change order"
      eyebrow="Auction sets"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const { path, body } = desk.arrange(here, seen);
          void submit(
            path,
            body,
            () => {
              close("The new order is saved.");
              refresh();
            },
            refresh,
          );
        }}
      >
        <ol className="cats-order" ref={list}>
          {here.map((key, i) => {
            const { name } = desk.order.find((s) => s.key === key)!;
            return (
              <li key={key}>
                <span>{name}</span>
                {([-1, 1] as const).map((by) => {
                  const end = by < 0 ? i === 0 : i === here.length - 1;
                  return (
                    <button
                      key={by}
                      type="button"
                      className="icon"
                      data-move={by + key}
                      aria-label={`Move ${name} ${by < 0 ? "up" : "down"}`}
                      // Stays reachable, so the focus is not lost at the end.
                      aria-disabled={busy || end}
                      onClick={() => {
                        if (busy || end) return;
                        used.current = by + key;
                        arrange(step(here, i, by));
                        say(placeText(name, i + by, here.length));
                      }}
                    >
                      {by < 0 ? <ArrowUp size={20} /> : <ArrowDown size={20} />}
                    </button>
                  );
                })}
              </li>
            );
          })}
        </ol>
        <span role="status" className={said ? "finder-note" : "sr"}>
          {said}
        </span>
        {error && <Notice tone="error">{error}</Notice>}
        <Actions>
          <Button type="button" disabled={busy} onClick={() => close()}>
            Cancel
          </Button>
          <Button tone="primary" disabled={busy}>
            {busy ? "Saving…" : clash ? "Replace with mine" : "Save order"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

function SetDialog({
  desk,
  csrf,
  refresh,
  set,
  task,
  close,
  gone,
}: Props & {
  set: DeskSet;
  task: Task;
  close: () => void;
  gone: () => void;
}) {
  const { submit, busy, error, clash } = useSubmit(csrf);
  const { players } = desk;
  const priced = desk.base !== null;
  // What was ticked when this opened. Only differences from it are saved.
  const [before] = useState(() => new Set(set.members.map((p) => p.id)));
  const [places] = useState(() =>
    Object.fromEntries(players.map((p) => [p.id, p.set])),
  );
  const [picked, pick] = useState(before);
  const [q, search] = useState("");
  const done = () => {
    close();
    if (task === "delete") gone();
    else refresh();
  };
  const listed = players
    .filter((p) => finds(p, q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const free = listed.filter((p) => !p.presented);
  const all = free.length > 0 && free.every((p) => picked.has(p.id));
  return (
    <Dialog
      title={
        task === "players"
          ? "Choose players"
          : task === "delete"
            ? "Delete set?"
            : priced
              ? "Name and price"
              : "Rename set"
      }
      eyebrow={set.name}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          let ask = desk.drop(set.key, before.size);
          if (task === "edit") {
            const data = new FormData(e.currentTarget);
            const name = String(data.get("name")).trim();
            const price = data.get("base");
            const base = price ? Number(price) : null;
            // Only what changes is sent, so the other part stays as it is.
            const change = {
              ...(name !== set.name && { name }),
              ...(priced && base !== set.base && { base }),
            };
            if (!Object.keys(change).length) return close();
            ask = desk.edit(set.key, change, set);
          } else if (task === "players") {
            // Someone removed meanwhile is no longer listed here.
            const here = new Set(players.map((p) => p.id));
            const add = [...picked].filter(
              (id) => !before.has(id) && here.has(id),
            );
            const remove = [...before].filter((id) => !picked.has(id));
            if (!add.length && !remove.length) return close();
            ask = desk.fill(set.key, add, remove, placesOf(add, places));
          }
          void submit(ask.path, ask.body, done, refresh, ask.method);
        }}
      >
        {task === "delete" && (
          <p>Its players stay in the tournament, without a set.</p>
        )}
        {task === "edit" && (
          <>
            <Field label="Name">
              <input
                name="name"
                defaultValue={set.name}
                readOnly={busy}
                maxLength={50}
                required
                pattern=".*\S.*"
              />
            </Field>
            {priced && (
              <>
                <Field label="Opening price · pts">
                  <input
                    name="base"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100000000}
                    readOnly={busy}
                    defaultValue={set.base ?? ""}
                    placeholder={String(desk.base)}
                  />
                </Field>
                <p>
                  Leave the price empty to open at {pts(desk.base!)}, like the
                  rest of the auction. The bid increments stay the same.
                </p>
              </>
            )}
          </>
        )}
        {task === "players" &&
          (players.length ? (
            <>
              <Field label="Search name or role">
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
                  disabled={busy || !free.length}
                  onClick={() => {
                    const next = new Set(picked);
                    for (const p of free)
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
                  const note = memberText(p, set.key, desk.sets);
                  return (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        disabled={busy || p.presented}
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
                        {note && <small>{note}</small>}
                      </span>
                    </label>
                  );
                })}
                {!listed.length && <p>Nobody found.</p>}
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
              : task === "delete"
                ? clash
                  ? "Delete anyway"
                  : "Delete set"
                : clash
                  ? "Replace with mine"
                  : task === "edit"
                    ? priced
                      ? "Save set"
                      : "Save name"
                    : "Save players"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

// For the organizer, until the first player is presented.
export function Checklist({ room }: { room: Room }) {
  const notes = checklist(room);
  return (
    <section className="auc-check">
      <h2>Before the auction starts</h2>
      {notes.length > 0 && (
        <ul>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <p>{checkText(notes)}</p>
    </section>
  );
}
