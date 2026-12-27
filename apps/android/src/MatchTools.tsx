import { useState } from "react";
import { View } from "react-native";
import {
  momentOf,
  Overs,
  oversOf,
  oversProblem,
  Select,
  Start,
  startOf,
  Task,
  useSave,
  type DeskProps,
} from "./deskParts";
import { Field, Toggle } from "./forms";
import { go } from "./go";
import { Lineup } from "./Lineup";
import {
  finalBlock,
  finalLabel,
  keptLineup,
  lineupNames,
  matchSeen,
  playable,
  sides,
  squadOf,
  stillIn,
  unevenNote,
  type Fixture,
  type Lineups,
} from "./shared";
import { useTheme } from "./theme";
import { Button, Notice, TextLink, Txt } from "./ui";

type Props = DeskProps & { f: Fixture };
const nameOf = (t: DeskProps["t"], id: string) =>
  t.teams.find((team) => team.id === id)?.name ?? "?";

// What an organizer can do with one match on the tournament page.
export function MatchTools({ gone, ...props }: Props & { gone: () => void }) {
  const { t, f } = props;
  const [task, open] = useState<"" | "edit" | "lineups" | "delete">("");
  const names = nameOf(t, f.home) + " v " + nameOf(t, f.away);
  const close = () => open("");
  if (task === "edit") return <MatchEdit {...props} close={close} />;
  if (task === "lineups")
    return <MatchLineups {...props} names={names} close={close} />;
  if (task === "delete")
    return <DeleteMatch {...props} names={names} close={close} gone={gone} />;
  return (
    <View style={{ gap: 4 }}>
      <Button
        tone="primary"
        hint={names}
        onPress={() => go("quick/" + f.quickId)}
      >
        {f.result ? "Correct score" : "Score match"}
      </Button>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 22 }}>
        <TextLink label={"Edit match, " + names} onPress={() => open("edit")}>
          Edit match
        </TextLink>
        {!f.started && (!t.auction || t.auctionFinished) && (
          <TextLink
            label={"Change lineups, " + names}
            onPress={() => open("lineups")}
          >
            Change lineups
          </TextLink>
        )}
        <TextLink
          label={"Delete match, " + names}
          onPress={() => open("delete")}
        >
          Delete match
        </TextLink>
      </View>
    </View>
  );
}

function MatchEdit({ t, f, refresh, close }: Props & { close: () => void }) {
  const { submit, busy, error, fail, clash } = useSave();
  const [seen] = useState(() => matchSeen(f));
  // Only what differs from the match as it was opened is sent, so a change
  // someone else made to another detail stays.
  const [opened] = useState(() => ({
    home: f.home,
    away: f.away,
    ...momentOf(f.startsAt),
    stage: f.stage,
    knockout: f.knockout,
    final: !!f.final,
    overs: String(f.overs),
  }));
  const [typed, type] = useState(opened);
  const [checked, check] = useState(false);
  // The first ball can fall while this is open. Only these can change then.
  const form = f.started
    ? {
        ...opened,
        date: typed.date,
        time: typed.time,
        stage: typed.stage,
        final: typed.final,
      }
    : typed;
  const set = (next: Partial<typeof form>) => {
    fail("");
    type((old) => ({ ...old, ...next }));
  };
  const [chosen, order] = useState<Lineups>({
    home: keptLineup(t, f, f.home),
    away: keptLineup(t, f, f.away),
  });
  const lineups: Lineups = {
    home: stillIn(t, form.home, chosen.home),
    away: stillIn(t, form.away, chosen.away),
  };
  const names = (side: keyof Lineups) =>
    lineupNames(t, form[side], lineups[side]);
  const flexible = t.format === "groups" || t.format === "custom";
  const teams = form.home !== opened.home || form.away !== opened.away;
  const waiting = t.auction && !t.auctionFinished;
  const short =
    teams && !t.auction
      ? sides
          .map((side) => t.entries.find((e) => e.id === form[side]))
          .find((e) => e && e.players.length < 2)
      : undefined;
  const problem =
    form.home === form.away
      ? "Choose two different teams."
      : teams && t.auction && sides.some((side) => !playable(names(side)))
        ? "Choose 2–15 different players per team."
        : short
          ? short.name +
            " needs at least two players. Add them under Players and teams."
          : "";
  const at = startOf(form);
  const moved = form.date !== opened.date || form.time !== opened.time;
  const overs = oversOf(form.overs);
  const save = () => {
    check(true);
    if (problem || (moved && !at) || !form.stage.trim() || !overs) return;
    const changes = {
      ...(moved && { startsAt: at!.toISOString() }),
      ...(form.stage !== opened.stage && { stage: form.stage.trim() }),
      ...(form.knockout !== opened.knockout && { knockout: form.knockout }),
      ...(form.final !== opened.final && { final: form.final }),
      ...(form.overs !== opened.overs && { overs }),
      ...(teams && {
        home: form.home,
        away: form.away,
        ...(t.auction && {
          lineups,
          reviewedNames: { home: names("home"), away: names("away") },
        }),
      }),
    };
    if (!Object.keys(changes).length) return close();
    void submit(
      "/tournaments/" + t.id + "/fixtures/" + f.quickId,
      { ...changes, seen },
      () => {
        close();
        void refresh();
      },
      refresh,
    );
  };
  return (
    <Task
      title="Edit match"
      about={f.stage}
      error={problem || error}
      yes={clash ? "Replace with mine" : "Save match"}
      busy={busy}
      onYes={save}
      close={close}
    >
      {f.started ? (
        <Txt kind="note" tone="dim">
          This match has started, so its teams and overs stay. To fix the score,
          use {f.result ? "Correct score" : "Score match"}.
        </Txt>
      ) : (
        waiting && (
          <Txt kind="note" tone="dim">
            Teams can change when the auction has ended.
          </Txt>
        )
      )}
      <View>
        <Start
          value={form}
          busy={busy}
          wrong={checked && moved && !at}
          change={({ date, time }) => set({ date, time })}
        />
        {!f.started && !!f.result && moved && (
          <Notice>
            This match ended without a result. A new time opens it again.
          </Notice>
        )}
        <Field
          label="Stage"
          maxLength={50}
          editable={!busy}
          value={form.stage}
          error={checked && !form.stage.trim() ? "Enter a stage." : undefined}
          onChangeText={(stage) => set({ stage })}
        />
        {!finalBlock(t, f) && (
          <View style={{ marginBottom: 14 }}>
            <Toggle
              label={finalLabel}
              value={form.final}
              disabled={busy}
              change={(final) => set({ final })}
            />
          </View>
        )}
        {!f.started && (
          <>
            {!waiting &&
              sides.map((side, i) => (
                <Select
                  key={side}
                  label={i ? "Second team" : "First team"}
                  busy={busy}
                  value={form[side]}
                  options={t.teams.map((x) => [x.id, x.name] as const)}
                  change={(id) => {
                    set({ [side]: id });
                    order((old) => ({ ...old, [side]: keptLineup(t, f, id) }));
                  }}
                />
              ))}
            {teams && (
              <Notice>
                {t.auction
                  ? "Check both lineups. "
                  : "Each side plays with its current team list. "}
                A toss already recorded is cleared.
              </Notice>
            )}
            {teams &&
              t.auction &&
              form.home !== form.away &&
              sides.map((side) => (
                <Lineup
                  key={side + form[side]}
                  name={nameOf(t, form[side])}
                  squad={squadOf(t, form[side])}
                  order={lineups[side]}
                  busy={busy}
                  change={(next) => {
                    fail("");
                    order((old) => ({ ...old, [side]: next }));
                  }}
                />
              ))}
            {flexible && !form.final && (
              <Toggle
                label="Knockout · exclude from standings"
                value={form.knockout}
                disabled={busy}
                change={(knockout) => set({ knockout })}
              />
            )}
            <View style={{ marginTop: 12 }}>
              <Overs
                value={form.overs}
                busy={busy}
                error={checked && !overs ? oversProblem : undefined}
                change={(next) => set({ overs: next })}
              />
            </View>
            {!form.knockout && !form.final && !!overs && overs !== t.overs && (
              <Notice>{unevenNote(t.overs)}</Notice>
            )}
          </>
        )}
      </View>
    </Task>
  );
}

function MatchLineups({
  t,
  f,
  names: about,
  refresh,
  close,
}: Props & { names: string; close: () => void }) {
  const { submit, busy, error, fail, clash } = useSave();
  const [seen] = useState(() => matchSeen(f));
  // Whoever left a team is dropped, everyone else keeps the place.
  const [chosen, order] = useState<Lineups>(() => ({
    home: f.lineups?.home ?? [],
    away: f.lineups?.away ?? [],
  }));
  const orders: Lineups = {
    home: stillIn(t, f.home, chosen.home),
    away: stillIn(t, f.away, chosen.away),
  };
  const names = (side: keyof Lineups) => lineupNames(t, f[side], orders[side]);
  return (
    <Task
      title="Change lineups"
      about={about}
      error={error}
      yes={
        f.started
          ? undefined
          : clash
            ? "Replace with mine"
            : t.auction
              ? "Save lineups"
              : "Use these lists"
      }
      busy={busy}
      close={close}
      onYes={() => {
        if (t.auction && sides.some((side) => !playable(names(side))))
          return fail("Choose 2–15 different players per team.");
        void submit(
          "/tournaments/" + t.id + "/fixtures/" + f.quickId + "/lineups",
          t.auction
            ? {
                lineups: orders,
                reviewedNames: { home: names("home"), away: names("away") },
                seen,
              }
            : {},
          () => {
            close();
            void refresh();
          },
          refresh,
        );
      }}
    >
      <Txt kind="note" tone="dim">
        Only this match changes. Lineups are fixed once the first ball is
        recorded.
      </Txt>
      {sides.map((side) =>
        t.auction ? (
          <Lineup
            key={side}
            name={nameOf(t, f[side])}
            squad={squadOf(t, f[side])}
            order={orders[side]}
            busy={busy}
            change={(next) => {
              fail("");
              order({ ...orders, [side]: next });
            }}
          />
        ) : (
          <Names
            key={side}
            title={nameOf(t, f[side])}
            list={t.entries.find((e) => e.id === f[side])?.players ?? []}
          />
        ),
      )}
      {!t.auction && (
        <Txt kind="note" tone="dim">
          These are the current team lists. Edit them under Players and teams.
        </Txt>
      )}
    </Task>
  );
}
export function Names({ title, list }: { title?: string; list: string[] }) {
  return (
    <View style={{ gap: 4 }}>
      {title && <Txt kind="card">{title}</Txt>}
      {list.map((name, i) => (
        <Txt key={name} kind="note">
          {i + 1}. {name}
        </Txt>
      ))}
    </View>
  );
}

function DeleteMatch({
  t,
  f,
  names,
  refresh,
  close,
  gone,
}: Props & { names: string; close: () => void; gone: () => void }) {
  const { colors } = useTheme();
  const { submit, busy, error, fail } = useSave();
  const { changes } = f;
  // A score that grew meanwhile has to be confirmed again.
  const [sure, agree] = useState(-1);
  const ready = !changes || sure === changes;
  return (
    <Task
      title="Delete match?"
      about={names}
      error={error}
      yes="Delete match"
      working="Deleting…"
      no="Keep match"
      danger
      busy={busy}
      close={close}
      onYes={() =>
        ready
          ? void submit(
              "/tournaments/" + t.id + "/fixtures/" + f.quickId,
              { changes },
              () => {
                gone();
                void refresh();
              },
              refresh,
              "DELETE",
            )
          : fail("Confirm first that the score is deleted too.")
      }
    >
      {changes ? (
        <>
          <Txt color={colors.danger}>
            This match has a recorded score. Deleting it removes every ball, the
            result and its award, and takes it out of the standings. Players
            lose it from their statistics.
          </Txt>
          <Toggle
            label="Delete the score too"
            value={ready}
            disabled={busy}
            change={(on) => {
              fail("");
              agree(on ? changes : -1);
            }}
          />
        </>
      ) : (
        <Txt>
          No ball has been recorded. Followers of the match are told it was
          cancelled.
        </Txt>
      )}
      <Txt>This cannot be undone.</Txt>
    </Task>
  );
}
