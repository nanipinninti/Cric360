import { router, useLocalSearchParams } from "expo-router";
import { ChevronDown, ChevronUp } from "../../src/icons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useRemote } from "../../src/remote";
import type { Tournament } from "../../src/shared";
import { useTheme } from "../../src/theme";
import {
  Button,
  Card,
  Empty,
  LinkRow,
  Loaded,
  Mark,
  Screen,
  Segments,
  Table,
  Txt,
} from "../../src/ui";
import { formatOf, plural, when } from "../../src/words";

const views = [
  ["matches", "Matches"],
  ["table", "Table"],
  ["teams", "Teams"],
] as const;

export default function TournamentPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cup = useRemote<Tournament>(
    "/tournaments/" + encodeURIComponent(id),
    15_000,
  );
  const [view, show] = useState<(typeof views)[number][0]>("matches");
  return (
    <Screen title="Tournament" back remote={cup}>
      <Loaded remote={cup} what="tournament">
        {(t) => (
          <>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
            >
              <Mark name={t.name} logo={t.logoUrl} size={64} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt kind="title">{t.name}</Txt>
                <Txt tone="dim">
                  {formatOf(t)}, {plural(t.teams.length, "team")}
                </Txt>
              </View>
            </View>
            {t.auction && (
              <Button primary onPress={() => router.push(`/auction/${t.id}`)}>
                {t.auctionRuns
                  ? "Watch the auction"
                  : t.auctionFinished
                    ? "Auction results"
                    : "Player auction"}
              </Button>
            )}
            <Segments
              label="Tournament details"
              options={views}
              value={view}
              change={show}
            />
            {view === "matches" ? (
              <Fixtures t={t} />
            ) : view === "table" ? (
              <Standings t={t} />
            ) : (
              <Teams t={t} />
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

const nameOf = (t: Tournament, id: string) =>
  t.teams.find((x) => x.id === id)?.name ?? "Team";

function Fixtures({ t }: { t: Tournament }) {
  const { colors } = useTheme();
  if (!t.fixtures.length) return <Empty title="No matches scheduled yet." />;
  return (
    <Card>
      {t.fixtures.map((f, i) => {
        const state =
          f.result || (f.started ? "In progress" : when(f.startsAt));
        const teams = [f.home, f.away];
        return (
          <View
            key={f.quickId}
            style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}
          >
            <LinkRow
              onPress={() => router.push(`/card/${f.quickId}`)}
              label={[
                f.stage,
                teams.map((x) => nameOf(t, x)).join(" versus "),
                state,
              ].join(". ")}
            >
              <Txt kind="small" tone="dim">
                {f.stage}
              </Txt>
              {teams.map((team) => (
                <View
                  key={team}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingVertical: 3,
                  }}
                >
                  <Mark
                    name={nameOf(t, team)}
                    index={t.teams.findIndex((x) => x.id === team)}
                    logo={t.teams.find((x) => x.id === team)?.logoUrl}
                    size={28}
                  />
                  <Txt
                    kind="strong"
                    weight={f.winner && f.winner !== team ? "regular" : "bold"}
                    style={{ flex: 1 }}
                  >
                    {nameOf(t, team)}
                  </Txt>
                </View>
              ))}
              <Txt
                kind="small"
                weight="medium"
                tone={f.started ? "accent" : "good"}
              >
                {state}
              </Txt>
            </LinkRow>
          </View>
        );
      })}
    </Card>
  );
}

function Standings({ t }: { t: Tournament }) {
  const stages = [...new Set(t.standings.map((s) => s.stage))];
  if (!stages.length)
    return <Empty title="The table appears after matches are scheduled." />;
  return stages.map((stage) => (
    <View key={stage} style={{ gap: 10 }}>
      <Txt kind="heading">{stage}</Txt>
      <Table
        caption="Team"
        columns={[
          ["P", 24],
          ["W", 24],
          ["L", 24],
          ["T", 24],
          ["NRR", 52],
          ["Pts", 36],
        ]}
        strong={5}
        rows={t.standings
          .filter((s) => s.stage === stage)
          .map((s) => ({
            key: s.teamId,
            name: nameOf(t, s.teamId),
            title: <Txt kind="label">{nameOf(t, s.teamId)}</Txt>,
            cells: [
              s.played,
              s.won,
              s.lost,
              s.tied,
              s.nrr === null ? "–" : (s.nrr > 0 ? "+" : "") + s.nrr.toFixed(2),
              s.points,
            ].map(String),
          }))}
      />
    </View>
  ));
}

function Teams({ t }: { t: Tournament }) {
  const free = t.auction ? t.players.filter((p) => !p.teamId) : t.players;
  return (
    <>
      {!t.teams.length && <Empty title="No approved teams yet." />}
      <View style={{ gap: 12 }}>
        {t.teams.map((team, i) => {
          const signed = t.players.filter((p) => p.teamId === team.id);
          return (
            <Squad
              key={team.id}
              team={team}
              index={i}
              players={
                signed.length
                  ? signed
                  : team.players.map((name) => ({
                      id: name,
                      name,
                      photoUrl: null,
                    }))
              }
              unfolded={t.teams.length <= 2}
            />
          );
        })}
      </View>
      {free.length > 0 && (
        <View style={{ gap: 10 }}>
          <Txt kind="heading">
            {t.auction ? "Players without a team" : "Players"}
          </Txt>
          <Card style={{ paddingVertical: 6 }}>
            <People list={free} />
          </Card>
        </View>
      )}
    </>
  );
}
type Face = { id: string; name: string; photoUrl: string | null };
function People({ list }: { list: Face[] }) {
  return list.map((p) => (
    <View
      key={p.id}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 7,
      }}
    >
      <Mark name={p.name} logo={p.photoUrl} size={38} round />
      <Txt style={{ flex: 1 }}>{p.name}</Txt>
    </View>
  ));
}
function Squad({
  team,
  index,
  players,
  unfolded,
}: {
  team: { name: string; logoUrl: string | null };
  index: number;
  players: Face[];
  unfolded: boolean;
}) {
  const { colors } = useTheme();
  const [open, toggle] = useState(unfolded);
  const Icon = open ? ChevronUp : ChevronDown;
  const count = plural(players.length, "player");
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={team.name + ", " + count}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => toggle(!open)}
        android_ripple={{ color: colors.soft }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 14,
        }}
      >
        <Mark name={team.name} logo={team.logoUrl} index={index} size={40} />
        <View style={{ flex: 1 }}>
          <Txt kind="strong">{team.name}</Txt>
          <Txt kind="small" tone="dim">
            {count}
          </Txt>
        </View>
        <Icon size={20} color={colors.dim} />
      </Pressable>
      {open && (
        <View style={{ paddingBottom: 8 }}>
          {players.length ? (
            <People list={players} />
          ) : (
            <Txt tone="dim" style={{ paddingHorizontal: 14, paddingBottom: 6 }}>
              No players yet.
            </Txt>
          )}
        </View>
      )}
    </Card>
  );
}
