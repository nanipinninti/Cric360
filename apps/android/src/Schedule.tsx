import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import {
  Part,
  Overs,
  oversOf,
  oversProblem,
  Select,
  Start,
  startOf,
  startProblem,
  Task,
  useSave,
  type DeskProps,
  type Moment,
} from "./deskParts";
import { Field, Toggle } from "./forms";
import { CalendarDays } from "./icons";
import { Lineup } from "./Lineup";
import { Names } from "./MatchTools";
import {
  finalBlock,
  finalLabel,
  firstLineup,
  labels,
  length,
  lineupNames,
  playable,
  sides,
  squadOf,
  stillIn,
  unevenNote,
  type Lineups,
} from "./shared";
import { Button, Notice, Txt } from "./ui";
import { day } from "./words";

const none = {
  home: "",
  away: "",
  lineups: { home: [], away: [] } as Lineups,
  start: { date: "", time: "" } as Moment,
  knockout: false,
  final: false,
};
type Fixture = {
  home: string;
  away: string;
  stage: string;
  startsAt: string;
  knockout: boolean;
  final: boolean;
  overs: number;
  lineups?: Lineups;
  reviewedNames?: Lineups;
};

export function Schedule({ t, refresh }: DeskProps) {
  const { submit, busy, error, fail } = useSave();
  const usual = t.format === "groups" ? "Group A" : labels[t.format];
  const [form, edit] = useState<typeof none>(none);
  // The tournament's own values, until something else is typed.
  const [typed, type] = useState<{ stage?: string; overs?: string }>({});
  const stage = typed.stage ?? usual;
  const overs = typed.overs ?? String(t.overs);
  const [checked, check] = useState(false);
  const [added, mark] = useState(false);
  const [review, confirm] = useState<Fixture>();
  const touch = () => {
    fail("");
    mark(false);
  };
  const set = (next: Partial<typeof none>) => {
    touch();
    edit((old) => ({ ...old, ...next }));
  };
  // Whoever left a squad since then is dropped.
  const lineups: Lineups = {
    home: stillIn(t, form.home, form.lineups.home),
    away: stillIn(t, form.away, form.lineups.away),
  };
  const name = (id: string) => t.teams.find((team) => team.id === id)?.name;
  const names = (side: keyof Lineups) =>
    lineupNames(t, form[side], lineups[side]);
  const flexible = t.format === "groups" || t.format === "custom";
  // Another match may have been marked meanwhile.
  const final = form.final && !finalBlock(t);
  const knockout =
    t.format === "knockout" || final || (flexible && form.knockout);
  const save = (fixture: Fixture) =>
    void submit(
      "/tournaments/" + t.id + "/fixtures",
      fixture,
      () => {
        confirm(undefined);
        edit(none);
        type({});
        check(false);
        mark(true);
        void refresh();
      },
      refresh,
    );
  const next = () => {
    check(true);
    mark(false);
    const at = startOf(form.start);
    const { home, away } = form;
    if (!home || !away) return fail("Choose both teams.");
    if (home === away) return fail("Choose two different teams.");
    if (!at) return fail(startProblem);
    if (!stage.trim() || !oversOf(overs))
      return fail("Check the fields marked in red.");
    const fixture = {
      home,
      away,
      stage: stage.trim(),
      startsAt: at.toISOString(),
      knockout,
      final,
      overs: oversOf(overs)!,
    };
    if (!t.auction) return save(fixture);
    if (
      sides.some(
        (side) =>
          names(side).length !== lineups[side].length || !playable(names(side)),
      )
    )
      return fail("Choose 2–15 different players per team.");
    confirm({
      ...fixture,
      lineups,
      reviewedNames: { home: names("home"), away: names("away") },
    });
  };
  return (
    <Part icon={CalendarDays} title="Schedule fixture">
      {t.auction && !t.auctionFinished ? (
        <View style={{ gap: 12 }}>
          <Txt kind="note" tone="dim">
            Finish the auction before scheduling a new fixture. Existing
            fixtures keep their lineups.
          </Txt>
          <Button onPress={() => router.push(`/auction/${t.id}`)}>
            Auction room
          </Button>
        </View>
      ) : t.teams.length < 2 ? (
        <Txt kind="note" tone="dim">
          Add or approve at least two teams to schedule a fixture.
        </Txt>
      ) : review ? (
        <Task
          title="Confirm lineups"
          about={review.stage}
          error={error}
          yes="Confirm fixture"
          working="Scheduling…"
          no="Edit lineups"
          busy={busy}
          onYes={() => save(review)}
          close={() => {
            fail("");
            confirm(undefined);
          }}
        >
          <Txt kind="note" tone="dim">
            {day(review.startsAt)} · {length(review.overs)} · The toss decides
            who bats first
          </Txt>
          {sides.map((side) => (
            <Names
              key={side}
              title={name(review[side])}
              list={review.reviewedNames![side]}
            />
          ))}
        </Task>
      ) : (
        <View>
          {sides.map((side, i) => (
            <Select
              key={side}
              label={i ? "Second team" : "First team"}
              empty="Choose team"
              busy={busy}
              value={form[side]}
              options={t.teams.map((x) => [x.id, x.name] as const)}
              change={(id) =>
                set({
                  [side]: id,
                  lineups: { ...form.lineups, [side]: firstLineup(t, id) },
                })
              }
            />
          ))}
          <Txt kind="helper" tone="dim" style={{ marginBottom: 14 }}>
            The toss decides who bats first. Times shown in{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.
          </Txt>
          {t.auction && (
            <View style={{ gap: 14, marginBottom: 16 }}>
              <View>
                <Txt kind="nav">Playing lineups</Txt>
                <Txt kind="helper" tone="dim">
                  Choose 2–15 from each auction squad. The first 15 are selected
                  in acquisition order. Use the checkmarks to bench players and
                  arrows to order the list. The scorer chooses who bats during
                  the match.
                </Txt>
              </View>
              {sides.map(
                (side) =>
                  !!form[side] && (
                    <Lineup
                      key={side + form[side]}
                      name={name(form[side]) ?? "?"}
                      squad={squadOf(t, form[side])}
                      order={lineups[side]}
                      busy={busy}
                      change={(list) =>
                        set({ lineups: { ...lineups, [side]: list } })
                      }
                    />
                  ),
              )}
            </View>
          )}
          <Start
            value={form.start}
            busy={busy}
            wrong={checked && !startOf(form.start)}
            change={(start) => set({ start })}
          />
          <Field
            label="Stage"
            maxLength={50}
            editable={!busy}
            value={stage}
            error={checked && !stage.trim() ? "Enter a stage." : undefined}
            onChangeText={(text) => {
              touch();
              type({ ...typed, stage: text });
            }}
          />
          {!finalBlock(t) && (
            <Toggle
              label={finalLabel}
              value={form.final}
              disabled={busy}
              change={(on) => set({ final: on })}
            />
          )}
          {flexible && !form.final && (
            <Toggle
              label="Knockout · exclude from standings"
              value={form.knockout}
              disabled={busy}
              change={(on) => set({ knockout: on })}
            />
          )}
          <View style={{ marginTop: 14 }}>
            <Overs
              value={overs}
              busy={busy}
              error={checked && !oversOf(overs) ? oversProblem : undefined}
              change={(text) => {
                touch();
                type({ ...typed, overs: text });
              }}
            />
          </View>
          <View style={{ gap: 12 }}>
            {!knockout && !!oversOf(overs) && oversOf(overs) !== t.overs && (
              <Notice>{unevenNote(t.overs)}</Notice>
            )}
            {!!error && <Notice>{error}</Notice>}
            {added && <Notice>Fixture scheduled</Notice>}
            <Button tone="primary" busy={busy} onPress={next}>
              {busy
                ? "Scheduling…"
                : t.auction
                  ? "Review lineups"
                  : "Add fixture"}
            </Button>
          </View>
        </View>
      )}
    </Part>
  );
}
