import { useEffect, useState } from "react";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { Pencil, Undo2 } from "./icons";
import {
  batted,
  boundary,
  describe,
  inningsDetail,
  overs,
  rate,
  seated,
  token,
  type Ball,
  type Match,
  type MatchPlayer,
  type Score,
} from "./shared";
import { useRemote } from "./remote";
import { useTheme } from "./theme";
import { Card, Notice, Table, TextLink, Txt } from "./ui";
import { plural } from "./words";

type Props = { match: Match; score: Score };
// Who is batting now.
export function Batters({
  match,
  score,
  picks = [],
}: Props & { picks?: (number | undefined)[] }) {
  const { colors } = useTheme();
  const now = score.innings[score.innings.length - 1];
  const batting = match.setup.teams[now.side];
  const { striker, partner } = seated(now, picks);
  return (
    <View style={{ marginTop: 8 }}>
      {[striker, partner]
        .filter((i) => i >= 0)
        .map((i) => {
          const on = i === striker;
          return (
            <View
              key={i}
              accessible
              accessibilityLabel={`${batting.players[i]}${on ? ", on strike" : ""}, ${now.batters[i].runs} from ${now.batters[i].balls}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                minHeight: 40,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <Txt kind="nav" tone={on ? "accent" : "ink"} style={{ flex: 1 }}>
                {batting.players[i]}
                {on ? " *" : ""}
              </Txt>
              <Txt kind="nav" weight="bold" tone={on ? "accent" : "ink"}>
                {now.batters[i].runs}{" "}
                <Txt kind="helper" tone="dim">
                  ({now.batters[i].balls})
                </Txt>
              </Txt>
            </View>
          );
        })}
    </View>
  );
}

// Why the total differs from the runs that were entered.
export function Notes({ score }: { score: Score }) {
  const { adjusted, capped } = score;
  if (adjusted === undefined && capped === undefined) return null;
  return (
    <View style={{ gap: 8, marginTop: 10 }}>
      {adjusted !== undefined && (
        <Notice>
          Delivery {adjusted + 1} ended the match on a penalty. Additional runs
          are excluded from the score. The original entry is preserved.
        </Notice>
      )}
      {capped !== undefined && (
        <Txt kind="helper" tone="dim">
          Target reached · only {score.balls[capped].runs} completed{" "}
          {score.balls[capped].runs === 1 ? "run counts" : "runs count"} on
          delivery {capped + 1}.
        </Txt>
      )}
    </View>
  );
}

export function Innings({
  match,
  score,
  idx,
  edit,
}: Props & {
  idx: number;
  // Opens a delivery for a correction. Only a scorer has this.
  edit?: (index: number) => void;
}) {
  const { colors } = useTheme();
  const { setup } = match;
  const inn = score.innings[idx];
  const team = setup.teams[inn.side],
    field = setup.teams[1 - inn.side];
  const { end, groups, dismissal } = inningsDetail(match, score, idx);
  const versions = new Map<number, Ball[]>();
  for (const { index, ball } of match.changes)
    if (index >= inn.start && index < end)
      versions.set(index, [...(versions.get(index) ?? []), ball]);
  const corrected = [...versions].filter(([, list]) => list.length > 1);
  const links = useRemote<MatchPlayer[]>(
    "/quick/" + match.id + "/players",
    60_000,
  );
  // A place in a changed lineup can belong to somebody else.
  const lineups = JSON.stringify(setup.teams.map((t) => t.players));
  const [known, know] = useState(lineups);
  const { reload } = links;
  useEffect(() => {
    if (known === lineups) return;
    let on = true;
    void reload().then(() => on && know(lineups));
    return () => {
      on = false;
    };
  }, [known, lineups, reload]);
  const linked = links.stale || known !== lineups ? undefined : links.data;
  // A registered player's row opens their public page.
  const profile = (side: number, slot: number) => {
    const id = linked?.find(
      (p) => p.side === side && p.slot === slot,
    )?.playerId;
    return id ? () => router.push(`/player/${id}`) : undefined;
  };
  const person = (name: string, linked: boolean, note?: string) => (
    <>
      <Txt kind="caption" weight="strong" tone={linked ? "accent" : "ink"}>
        {name}
      </Txt>
      {!!note && (
        <Txt size={12.2} tone="dim">
          {note}
        </Txt>
      )}
    </>
  );
  return (
    <Card style={{ marginTop: 32, padding: 14, paddingTop: 16 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          marginBottom: 18,
        }}
      >
        <View style={{ flex: 1 }}>
          <Txt kind="helper" tone="dim">
            {idx >= 2
              ? "Super Over · innings " + (idx - 1)
              : "Innings " + (idx + 1)}
          </Txt>
          <Txt accessibilityRole="header" weight="bold" size={18}>
            {team.name}
          </Txt>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Txt weight="bold" size={20}>
            {inn.runs}/{inn.wickets}
          </Txt>
          <Txt kind="helper" tone="dim">
            {overs(inn.legal)} ov · {inn.extras} extras
          </Txt>
        </View>
      </View>
      <Table
        shaded
        caption="Batting"
        columns={[
          ["R", 29],
          ["B", 29],
          ["4s", 29],
          ["6s", 27],
          ["SR", 58],
        ]}
        rows={batted(inn).map((i) => {
          const bat = inn.batters[i];
          const name = team.players[i] + (team.captain === i ? " (c)" : "");
          const note = bat.retired
            ? "Retired"
            : bat.out !== "none"
              ? dismissal(i, bat.out)
              : i === inn.striker || i === inn.partner
                ? "Not out"
                : "Did not bat";
          return {
            key: String(i),
            name: name + ", " + note,
            open: profile(inn.side, i),
            title: person(name, !!profile(inn.side, i), note),
            cells: [
              bat.runs,
              bat.balls,
              bat.fours,
              bat.sixes,
              rate(bat.runs, bat.balls, 100),
            ].map(String),
          };
        })}
      />
      <View style={{ height: 20 }} />
      <Table
        shaded
        caption="Bowling"
        columns={[
          ["O", 38],
          ["R", 36],
          ["W", 34],
          ["Econ", 62],
        ]}
        rows={inn.bowlers.flatMap((b, i) =>
          groups.some((g) => g.bowler === i)
            ? [
                {
                  key: String(i),
                  name: field.players[i],
                  open: profile(1 - inn.side, i),
                  title: person(field.players[i], !!profile(1 - inn.side, i)),
                  cells: [
                    overs(b.balls),
                    b.runs,
                    b.wickets,
                    rate(b.runs, b.balls),
                  ].map(String),
                },
              ]
            : [],
        )}
      />
      <Txt kind="card" style={{ marginTop: 30, marginBottom: 4 }}>
        Over by over
      </Txt>
      <Txt kind="helper" tone="dim">
        {groups.length
          ? edit
            ? "Select a delivery to correct the score."
            : "Wd · Wide, Nb · No-ball, W · Wicket"
          : "Waiting for the first delivery."}
      </Txt>
      {groups
        .map(({ indexes, runs, bowler }, over) => {
          const power =
            idx < 2 &&
            over + 1 >= (setup.powerplayStart ?? 1) &&
            over < (setup.powerplay ?? 0);
          const title =
            "Over " +
            (over + 1) +
            " · " +
            field.players[bowler] +
            (power ? " · Powerplay" : "");
          const balls = indexes.map((i) => score.balls[i]);
          return (
            <View
              key={over}
              accessible={!edit}
              accessibilityLabel={
                edit
                  ? undefined
                  : title +
                    ", " +
                    plural(runs, "run") +
                    ". " +
                    balls
                      .map((b) => describe(b, setup, true, field.players))
                      .join(". ")
              }
              style={{
                paddingVertical: 12,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Txt kind="helper" style={{ flex: 1 }}>
                  {title}
                </Txt>
                <Txt kind="helper" weight="bold">
                  {plural(runs, "run")}
                </Txt>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 12,
                  marginTop: 11,
                  marginLeft: 5,
                }}
              >
                {indexes.map((i) => {
                  const b = score.balls[i];
                  const [back, ink] =
                    b.wicket !== "none"
                      ? [colors.danger + "1a", colors.danger]
                      : b.extra !== "none"
                        ? [colors.good + "1a", colors.good]
                        : boundary(b)
                          ? [colors.accent, colors.onAccent]
                          : [colors.soft, colors.ink];
                  return (
                    <Pressable
                      key={i}
                      accessibilityRole={edit ? "button" : undefined}
                      accessibilityLabel={
                        edit &&
                        `Edit delivery ${i + 1}. ${describe(b, setup, true, field.players)}`
                      }
                      disabled={!edit}
                      onPress={() => edit?.(i)}
                      style={{
                        minWidth: edit ? 48 : 34,
                        minHeight: edit ? 48 : 34,
                        paddingHorizontal: 5,
                        borderRadius: 9,
                        flexDirection: "row",
                        gap: 3,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: back,
                      }}
                    >
                      <Txt kind="button" color={ink}>
                        {token(b)}
                      </Txt>
                      {versions.get(i)!.length > 1 && (
                        <Pencil size={10} color={ink} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })
        .reverse()}
      {corrected.length > 0 && (
        <View style={{ marginTop: 22, gap: 10 }}>
          <Txt kind="card">Correction history</Txt>
          {corrected.map(([i, list]) => (
            <View key={i}>
              <Txt kind="helper" weight="strong">
                Delivery {i + 1}
              </Txt>
              {list.map((b, j) => (
                <Txt key={j} kind="helper" tone="dim">
                  {j === 0
                    ? "Original"
                    : j === list.length - 1
                      ? "Corrected"
                      : "Edit " + j}{" "}
                  ·{" "}
                  {b.removed
                    ? "Removed"
                    : describe(
                        b,
                        setup,
                        false,
                        field.players,
                        list.some(
                          (o) => o.batters?.join() !== b.batters?.join(),
                        )
                          ? team.players
                          : undefined,
                      )}
                </Txt>
              ))}
              {edit && score.balls[i].removed && (
                <TextLink icon={Undo2} onPress={() => edit(i)}>
                  {"Put back delivery " + (i + 1)}
                </TextLink>
              )}
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}
