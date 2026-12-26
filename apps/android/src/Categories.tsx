import { useState } from "react";
import { Pressable, View } from "react-native";
import { Amount, pointsError } from "./auction/parts";
import { Task, useSave } from "./deskParts";
import { Field } from "./forms";
import { ArrowDown, ArrowUp, Check } from "./icons";
import {
  allLoose,
  finds,
  joined,
  looseText,
  memberText,
  openSet,
  placesOf,
  placeText,
  pts,
  step,
  usualCategories,
  type DeskSet,
  type SetDesk,
} from "./shared";
import { useTheme } from "./theme";
import { Avatar, Button, Card, Notice, SearchBox, TextLink, Txt } from "./ui";

type Props = { desk: SetDesk; refresh: () => Promise<void> };
type Job = "players" | "edit" | "delete";
// The sets of a tournament before its auction, or of the auction itself.
export function AuctionSets({ desk, refresh }: Props) {
  const { submit, busy, error, fail } = useSave();
  const [name, type] = useState("");
  const [open, choose] = useState<{ key: string; job: Job }>();
  const [ordering, order] = useState(false);
  const [said, say] = useState("");
  const { sets, loose } = desk;
  const priced = desk.base !== null;
  const has = (label: string) =>
    sets.some((s) => s.name.toLowerCase() === label.toLowerCase());
  const add = (label: string) => {
    if (!label) return fail("Enter a name.");
    if (has(label)) return fail("This set already exists.");
    const { path, body } = desk.add(label);
    void submit(
      path,
      body,
      () => {
        type("");
        say(label + " is added.");
        void refresh();
      },
      refresh,
    );
  };
  const addLoose = (set: DeskSet) => {
    const ids = loose.map((p) => p.id);
    const { path, body } = desk.fill(set.key, ids, [], placesOf(ids, {}));
    say("");
    void submit(
      path,
      body,
      () => {
        say(joined(ids.length, set.name));
        void refresh();
      },
      refresh,
    );
  };
  return (
    <View style={{ gap: 14 }}>
      <View>
        <Field
          label="New set"
          maxLength={50}
          editable={!busy}
          value={name}
          onChangeText={(text) => {
            type(text);
            fail("");
            say("");
          }}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {usualCategories
            .filter((label) => !has(label))
            .map((label) => (
              <Button
                key={label}
                label={"Add " + label}
                busy={busy}
                onPress={() => add(label)}
              >
                {"+ " + label}
              </Button>
            ))}
        </View>
      </View>
      {!!error && <Notice>{error}</Notice>}
      {!!said && (
        <Txt kind="note" tone="good" accessibilityLiveRegion="polite">
          {said}
        </Txt>
      )}
      <Button tone="primary" busy={busy} onPress={() => add(name.trim())}>
        {busy ? "Saving…" : "Add set"}
      </Button>
      <Txt kind="section" style={{ marginTop: 18 }}>
        Sets in order
      </Txt>
      <Txt kind="note" tone="dim">
        {sets.length
          ? "The auction goes through the sets from top to bottom. A set says when a player comes up, not how the player plays."
          : `No sets yet. Without one, a player is listed as ${openSet}.`}
      </Txt>
      {ordering ? (
        <Order
          {...{ desk, refresh }}
          close={(text) => {
            order(false);
            if (text) say(text);
          }}
        />
      ) : (
        desk.order.length > 1 && (
          <Button onPress={() => order(true)}>Change order</Button>
        )
      )}
      {sets.map((set) => (
        <Card key={set.key} style={{ padding: 14, gap: 4 }}>
          <Txt kind="card">{set.name}</Txt>
          <Txt kind="note" tone="dim">
            {set.members.length
              ? set.members.map((p) => p.name).join(", ")
              : "No players yet"}
          </Txt>
          {set.base !== null && (
            <Txt kind="note" tone="dim">
              Opens at {pts(set.base)}
            </Txt>
          )}
          {set.started && (
            <Txt kind="note" tone="dim">
              Its players are coming up, so its name and price stay.
            </Txt>
          )}
          {open?.key === set.key ? (
            <SetTask
              {...{ desk, refresh, set }}
              job={open.job}
              close={() => choose(undefined)}
              gone={() => say(set.name + " is deleted.")}
            />
          ) : (
            <View
              style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 22 }}
            >
              <TextLink
                label={"Choose players for " + set.name}
                onPress={() => choose({ key: set.key, job: "players" })}
              >
                Choose players
              </TextLink>
              {loose.length > 0 && (
                <TextLink
                  label={allLoose(desk) + " to " + set.name}
                  onPress={() => addLoose(set)}
                >
                  {allLoose(desk)}
                </TextLink>
              )}
              {!set.started && (
                <>
                  <TextLink
                    label={
                      (priced ? "Name and price · " : "Rename ") + set.name
                    }
                    onPress={() => choose({ key: set.key, job: "edit" })}
                  >
                    {priced ? "Name and price" : "Rename"}
                  </TextLink>
                  <TextLink
                    label={"Delete " + set.name}
                    onPress={() => choose({ key: set.key, job: "delete" })}
                  >
                    Delete
                  </TextLink>
                </>
              )}
            </View>
          )}
        </Card>
      ))}
      {open && !sets.some((s) => s.key === open.key) && (
        <Notice>
          The set you had open was renamed or deleted by another organizer.
        </Notice>
      )}
      {sets.length > 0 && loose.length > 0 && (
        <Txt kind="note" tone="dim">
          {looseText(desk)}
        </Txt>
      )}
    </View>
  );
}

// Nothing is sent before Save, so the list never waits for the connection.
function Order({
  desk,
  refresh,
  close,
}: Props & { close: (text?: string) => void }) {
  const { colors } = useTheme();
  const { submit, busy, error, clash } = useSave();
  const [seen] = useState(() => desk.order.map((s) => s.key));
  const [order, arrange] = useState(seen);
  const [said, say] = useState("");
  const here = order.filter((key) => desk.order.some((s) => s.key === key));
  return (
    <Task
      title="Change order"
      about="Auction sets"
      error={error}
      yes={clash ? "Replace with mine" : "Save order"}
      busy={busy}
      close={() => close()}
      onYes={() => {
        const { path, body } = desk.arrange(here, seen);
        void submit(
          path,
          body,
          () => {
            close("The new order is saved.");
            void refresh();
          },
          refresh,
        );
      }}
    >
      <View>
        {here.map((key, i) => {
          const { name } = desk.order.find((s) => s.key === key)!;
          return (
            <View
              key={key}
              style={{
                flexDirection: "row",
                alignItems: "center",
                minHeight: 54,
                borderTopWidth: 1,
                borderTopColor: colors.line,
              }}
            >
              <Txt kind="nav" style={{ flex: 1 }}>
                {name}
              </Txt>
              {([-1, 1] as const).map((by) => {
                const end = by < 0 ? i === 0 : i === here.length - 1;
                const Icon = by < 0 ? ArrowUp : ArrowDown;
                return (
                  <Pressable
                    key={by}
                    accessibilityRole="button"
                    accessibilityLabel={`Move ${name} ${by < 0 ? "up" : "down"}`}
                    // Stays reachable, so a screen reader keeps its place.
                    accessibilityState={{ disabled: busy || end }}
                    aria-disabled={busy || end}
                    onPress={() => {
                      if (busy || end) return;
                      arrange(step(here, i, by));
                      say(placeText(name, i + by, here.length));
                    }}
                    style={{
                      width: 48,
                      height: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: end ? 0.35 : 1,
                    }}
                  >
                    <Icon size={20} color={colors.ink} />
                  </Pressable>
                );
              })}
            </View>
          );
        })}
      </View>
      {!!said && (
        <Txt kind="note" tone="good" accessibilityLiveRegion="polite">
          {said}
        </Txt>
      )}
    </Task>
  );
}

function SetTask({
  desk,
  refresh,
  set,
  job,
  close,
  gone,
}: Props & {
  set: DeskSet;
  job: Job;
  close: () => void;
  gone: () => void;
}) {
  const { colors } = useTheme();
  const { submit, busy, error, fail, clash } = useSave();
  // What was ticked when this opened. Only differences from it are saved.
  const { players } = desk;
  const priced = desk.base !== null;
  const [before] = useState(() => new Set(set.members.map((p) => p.id)));
  const [places] = useState(() =>
    Object.fromEntries(players.map((p) => [p.id, p.set])),
  );
  const [seen] = useState({ name: set.name, base: set.base });
  const [picked, pick] = useState(before);
  const [name, type] = useState(set.name);
  const [price, value] = useState(String(set.base ?? ""));
  const [q, search] = useState("");
  const listed = players
    .filter((p) => finds(p, q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const free = listed.filter((p) => !p.presented);
  const all = free.length > 0 && free.every((p) => picked.has(p.id));
  const save = () => {
    let ask = desk.drop(set.key, before.size);
    if (job === "edit") {
      const label = name.trim();
      if (!label) return fail("Enter a name.");
      const wrong = price && pointsError(price);
      if (wrong) return fail(wrong);
      const base = price ? Number(price) : null;
      // Only what changes is sent, so the other part stays as it is.
      const change = {
        ...(label !== seen.name && { name: label }),
        ...(priced && base !== seen.base && { base }),
      };
      if (!Object.keys(change).length) return close();
      ask = desk.edit(set.key, change, seen);
    } else if (job === "players") {
      // Someone removed meanwhile is no longer listed here.
      const here = new Set(players.map((p) => p.id));
      const add = [...picked].filter((id) => !before.has(id) && here.has(id));
      const remove = [...before].filter((id) => !picked.has(id));
      if (!add.length && !remove.length) return close();
      ask = desk.fill(set.key, add, remove, placesOf(add, places));
    }
    void submit(
      ask.path,
      ask.body,
      () => {
        if (job === "delete") gone();
        close();
        void refresh();
      },
      refresh,
      ask.method,
    );
  };
  return (
    <Task
      title={
        job === "players"
          ? "Choose players"
          : job === "delete"
            ? "Delete set?"
            : priced
              ? "Name and price"
              : "Rename set"
      }
      about={set.name}
      error={error}
      yes={
        job === "delete"
          ? clash
            ? "Delete anyway"
            : "Delete set"
          : clash
            ? "Replace with mine"
            : job === "edit"
              ? priced
                ? "Save set"
                : "Save name"
              : players.length
                ? "Save players"
                : undefined
      }
      danger={job === "delete"}
      busy={busy}
      onYes={save}
      close={close}
    >
      {job === "delete" && (
        <Txt>Its players stay in the tournament, without a set.</Txt>
      )}
      {job === "edit" && (
        <View>
          <Field
            label="Name"
            maxLength={50}
            editable={!busy}
            value={name}
            onChangeText={(text) => {
              type(text);
              fail("");
            }}
          />
          {priced && (
            <>
              <Amount
                label="Opening price · pts"
                placeholder={String(desk.base)}
                editable={!busy}
                value={price}
                change={(text) => {
                  value(text);
                  fail("");
                }}
              />
              <Txt kind="note" tone="dim">
                Leave the price empty to open at {pts(desk.base!)}, like the
                rest of the auction. The bid increments stay the same.
              </Txt>
            </>
          )}
        </View>
      )}
      {job === "players" &&
        (players.length ? (
          <View>
            <SearchBox
              label="Search by name or playing role"
              value={q}
              change={search}
            />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Txt kind="helper" accessibilityLiveRegion="polite">
                {players.filter((p) => picked.has(p.id)).length} chosen
              </Txt>
              {free.length > 0 && (
                <TextLink
                  onPress={() => {
                    const next = new Set(picked);
                    for (const p of free)
                      if (all) next.delete(p.id);
                      else next.add(p.id);
                    pick(next);
                  }}
                >
                  {all ? "Clear these" : "Choose all"}
                </TextLink>
              )}
            </View>
            {listed.map((p) => {
              const on = picked.has(p.id);
              const note = memberText(p, set.key, desk.sets);
              const fixed = busy || p.presented;
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={[p.name, note].filter(Boolean).join(", ")}
                  accessibilityState={{ checked: on, disabled: fixed }}
                  aria-checked={on}
                  disabled={fixed}
                  onPress={() => {
                    const next = new Set(picked);
                    if (!next.delete(p.id)) next.add(p.id);
                    pick(next);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 54,
                    opacity: p.presented ? 0.6 : 1,
                  }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      borderWidth: 1.5,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: on ? colors.accent : colors.dim,
                      backgroundColor: on ? colors.accent : colors.surface,
                    }}
                  >
                    {on && <Check size={16} color={colors.onAccent} />}
                  </View>
                  <Avatar name={p.name} photo={p.photoUrl} size={34} />
                  <View style={{ flex: 1 }}>
                    <Txt kind="nav">{p.name}</Txt>
                    {!!note && (
                      <Txt kind="caption" tone="dim">
                        {note}
                      </Txt>
                    )}
                  </View>
                </Pressable>
              );
            })}
            {!listed.length && (
              <Txt kind="note" tone="dim">
                Nobody found.
              </Txt>
            )}
          </View>
        ) : (
          <Txt>Add players to the tournament first.</Txt>
        ))}
    </Task>
  );
}
