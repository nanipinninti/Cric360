import { useState } from "react";
import { Pressable, View } from "react-native";
import { Task, useSave, type DeskProps } from "./deskParts";
import { Field } from "./forms";
import { Check } from "./icons";
import {
  placesOf,
  usualCategories,
  type Entry,
  type Tournament,
} from "./shared";
import { useTheme } from "./theme";
import { Avatar, Button, Card, Notice, SearchBox, TextLink, Txt } from "./ui";

type Category = Tournament["categories"][number];
type Job = "players" | "name" | "delete";
export function Categories({ t, refresh }: DeskProps) {
  const { submit, busy, error, fail } = useSave();
  const [name, type] = useState("");
  const [open, choose] = useState<{ id: string; job: Job }>();
  const [said, say] = useState("");
  const players = t.entries.filter(
    (e) => e.kind === "player" && e.status === "approved",
  );
  const loose = players.filter((p) => !p.categoryId).length;
  const has = (label: string) =>
    t.categories.some((c) => c.name.toLowerCase() === label.toLowerCase());
  const add = (label: string) => {
    if (!label) return fail("Enter a name.");
    if (has(label)) return fail("This category already exists.");
    void submit(
      "/tournaments/" + t.id + "/categories",
      { name: label },
      () => {
        type("");
        say(label + " is added.");
        void refresh();
      },
      refresh,
    );
  };
  if (t.auction)
    return (
      <View style={{ gap: 12 }}>
        <Notice>
          The auction is already set up, so its categories are fixed.
        </Notice>
        {t.categories.map((c) => (
          <Txt key={c.id} kind="card">
            {c.name}
          </Txt>
        ))}
      </View>
    );
  return (
    <View style={{ gap: 14 }}>
      <View>
        <Field
          label="New category"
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
        {busy ? "Adding…" : "Add category"}
      </Button>
      <Txt kind="section" style={{ marginTop: 18 }}>
        Categories in this tournament
      </Txt>
      {!t.categories.length && (
        <Txt kind="note" tone="dim">
          No categories yet. Without one, a player is listed as Open.
        </Txt>
      )}
      {t.categories.map((c) => {
        const members = players.filter((p) => p.categoryId === c.id);
        return (
          <Card key={c.id} style={{ padding: 14, gap: 4 }}>
            <Txt kind="card">{c.name}</Txt>
            <Txt kind="note" tone="dim">
              {members.length
                ? members.map((p) => p.name).join(", ")
                : "No players yet"}
            </Txt>
            {open?.id === c.id ? (
              <CategoryTask
                {...{ t, refresh, players }}
                category={c}
                job={open.job}
                close={() => choose(undefined)}
                gone={() => say(c.name + " is deleted.")}
              />
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  columnGap: 22,
                }}
              >
                <TextLink
                  label={"Choose players for " + c.name}
                  onPress={() => choose({ id: c.id, job: "players" })}
                >
                  Choose players
                </TextLink>
                <TextLink
                  label={"Rename " + c.name}
                  onPress={() => choose({ id: c.id, job: "name" })}
                >
                  Rename
                </TextLink>
                <TextLink
                  label={"Delete " + c.name}
                  onPress={() => choose({ id: c.id, job: "delete" })}
                >
                  Delete
                </TextLink>
              </View>
            )}
          </Card>
        );
      })}
      {t.categories.length > 0 && loose > 0 && (
        <Txt kind="note" tone="dim">
          {loose === 1 ? "1 player has" : loose + " players have"} no category
          and will be listed as Open.
        </Txt>
      )}
    </View>
  );
}

function CategoryTask({
  t,
  refresh,
  players,
  category,
  job,
  close,
  gone,
}: DeskProps & {
  players: Entry[];
  category: Category;
  job: Job;
  close: () => void;
  gone: () => void;
}) {
  const { colors } = useTheme();
  const { submit, busy, error, fail, clash } = useSave();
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
  const [name, type] = useState(category.name);
  const [q, search] = useState("");
  const base = "/tournaments/" + t.id + "/categories/" + category.id;
  const listed = players
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const all = listed.length > 0 && listed.every((p) => picked.has(p.id));
  const done = () => {
    close();
    void refresh();
  };
  const save = () => {
    if (job === "delete")
      return void submit(
        base,
        {},
        () => {
          gone();
          done();
        },
        refresh,
        "DELETE",
      );
    if (job === "name")
      return name.trim()
        ? void submit(
            base + "/name",
            { name: name.trim(), seen: seen.name },
            done,
            refresh,
          )
        : fail("Enter a name.");
    // Someone removed meanwhile is no longer listed here.
    const here = new Set(players.map((p) => p.id));
    const add = [...picked].filter((id) => !before.has(id) && here.has(id));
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
  };
  return (
    <Task
      title={
        job === "players"
          ? "Choose players"
          : job === "name"
            ? "Rename category"
            : "Delete category?"
      }
      about={category.name}
      error={error}
      yes={
        clash
          ? "Replace with mine"
          : job === "delete"
            ? "Delete category"
            : job === "name"
              ? "Save name"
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
        <Txt>Its players stay in the tournament, without a category.</Txt>
      )}
      {job === "name" && (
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
      )}
      {job === "players" &&
        (players.length ? (
          <View>
            <SearchBox label="Search players" value={q} change={search} />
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
              {listed.length > 0 && (
                <TextLink
                  onPress={() => {
                    const next = new Set(picked);
                    for (const p of listed)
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
              const now = t.categories.find((c) => c.id === p.categoryId);
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={p.name}
                  accessibilityState={{ checked: on, disabled: busy }}
                  aria-checked={on}
                  disabled={busy}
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
                    {now && now.id !== category.id && (
                      <Txt kind="caption" tone="dim">
                        Now in {now.name}
                      </Txt>
                    )}
                  </View>
                </Pressable>
              );
            })}
            {!listed.length && (
              <Txt kind="note" tone="dim">
                Nobody has this name.
              </Txt>
            )}
          </View>
        ) : (
          <Txt>Add players to the tournament first.</Txt>
        ))}
    </Task>
  );
}
