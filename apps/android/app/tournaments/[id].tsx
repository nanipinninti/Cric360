import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Follow } from "../../src/Follow";
import { Ask } from "../../src/forms";
import { RefreshCw } from "../../src/icons";
import { useRemote } from "../../src/remote";
import {
  decidedFinal,
  description,
  length,
  type Tournament,
} from "../../src/shared";
import { ShareChampions, ShareStandings } from "../../src/ShareCard";
import { useSubmit } from "../../src/submit";
import { board, useTheme } from "../../src/theme";
import {
  Avatar,
  Button,
  Card,
  Crumbs,
  Fold,
  Kicker,
  Loaded,
  Mark,
  Panel,
  Screen,
  Section,
  Table,
  TextLink,
  Txt,
} from "../../src/ui";
import { day, plural } from "../../src/words";

export default function TournamentPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const cup = useRemote<Tournament>(
    "/tournaments/" + encodeURIComponent(id),
    15_000,
  );
  return (
    <Screen remote={cup}>
      <Crumbs to="/tournaments" label="Tournaments">
        <TextLink icon={RefreshCw} onPress={() => void cup.reload()}>
          Refresh
        </TextLink>
      </Crumbs>
      <Loaded remote={cup} what="tournament">
        {(t) => (
          <>
            <Heading t={t} reload={() => void cup.reload()} />
            <Champions t={t} />
            <Fixtures t={t} />
            {t.format !== "knockout" && <Standings t={t} />}
            <Teams t={t} />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function Heading({ t, reload }: { t: Tournament; reload: () => void }) {
  const half = { flexGrow: 1, flexBasis: 140 };
  return (
    <Panel>
      <View style={{ flexDirection: "row", gap: 14 }}>
        {t.logoUrl && <Mark name={t.name} logo={t.logoUrl} size={50} />}
        <View style={{ flex: 1, gap: 7 }}>
          <Kicker color={board.kicker}>Competition</Kicker>
          <Txt
            kind="title"
            size={26.4}
            color={board.ink}
            style={{ letterSpacing: -1 }}
          >
            {t.name}
          </Txt>
          <Txt color={board.dim}>{description(t)}</Txt>
        </View>
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 8,
          marginVertical: 14,
          paddingVertical: 5,
          paddingHorizontal: 10,
          borderRadius: 14,
          backgroundColor: "#ffffff1f",
        }}
      >
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: board.ink,
          }}
        />
        <Txt kind="caption" color={board.ink}>
          {t.open ? "Registration open" : "Registration closed"}
        </Txt>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {t.fixtures.length > 0 && (
          <Button
            tone="board"
            style={half}
            onPress={() => router.push(`/stats/${t.id}`)}
          >
            Statistics and awards
          </Button>
        )}
        {(t.auction || t.manager) && (
          <Button
            tone="board"
            style={half}
            onPress={() => router.push(`/auction/${t.id}`)}
          >
            {t.auction ? "Auction room" : "Set up auction"}
          </Button>
        )}
        <Follow board kind="event" id={t.id} name={t.name} style={half} />
        <Entry t={t} style={half} reload={reload} />
      </View>
      <View
        style={{
          flexDirection: "row",
          gap: 35,
          marginTop: 20,
          paddingTop: 20,
          borderTopWidth: 1,
          borderTopColor: board.line,
        }}
      >
        {[
          ["Teams", t.teams.length],
          ["Players", t.players.length],
          ["Fixtures", t.fixtures.length],
        ].map(([label, n]) => (
          <View key={label} accessible accessibilityLabel={label + " " + n}>
            <Txt kind="helper" color={board.dim}>
              {label}
            </Txt>
            <Txt weight="figure" size={40} color={board.ink}>
              {n}
            </Txt>
          </View>
        ))}
      </View>
    </Panel>
  );
}

// Registering, or what became of the person's own entry.
function Entry({
  t,
  style,
  reload,
}: {
  t: Tournament;
  style: { flexGrow: number; flexBasis: number };
  reload: () => void;
}) {
  const { submit, busy, error, fail } = useSubmit();
  const [asking, ask] = useState(false);
  const register = (label: string, tone: "gold" | "board") => (
    <Button
      tone={tone}
      style={style}
      onPress={() => router.push(`/register/${t.id}`)}
    >
      {label}
    </Button>
  );
  if (t.manager) return register("Add players and teams", "board");
  if (!t.mine.length) return t.open ? register("Register", "gold") : null;
  const added = t.mine.find((e) => e.added);
  return (
    <>
      {t.open &&
        t.mine.length === 1 &&
        register(
          t.mine[0].kind === "team"
            ? "Enter as a player too"
            : "Enter a team too",
          "board",
        )}
      {added && (
        <Button
          tone="board"
          style={style}
          busy={busy}
          onPress={() => {
            fail("");
            ask(true);
          }}
        >
          {busy ? "Leaving…" : "Leave tournament"}
        </Button>
      )}
      <Txt
        weight="strong"
        color={board.ink}
        accessibilityLiveRegion="polite"
        style={{ width: "100%" }}
      >
        {error ||
          (t.mine.some((e) => e.status === "pending")
            ? "Your entry is waiting for approval"
            : "You are registered")}
      </Txt>
      {asking && added && (
        <Ask
          title="Leave tournament?"
          detail="The organizer added you. After you leave, they cannot add you again, but you can register yourself."
          no="Cancel"
          yes="Leave"
          onNo={() => ask(false)}
          onYes={() => {
            ask(false);
            void submit(
              `/tournaments/${t.id}/entries/${added.id}/leave`,
              {},
              reload,
            );
          }}
        />
      )}
    </>
  );
}

const side = (t: Tournament, id: string) => {
  const index = t.teams.findIndex((x) => x.id === id);
  return {
    index,
    name: t.teams[index]?.name ?? "?",
    logo: t.teams[index]?.logoUrl,
  };
};
function Side({ t, id }: { t: Tournament; id: string }) {
  const team = side(t, id);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
        flexShrink: 1,
      }}
    >
      <Mark {...team} size={24} />
      <Txt kind="card" style={{ flexShrink: 1 }}>
        {team.name}
      </Txt>
    </View>
  );
}

function Champions({ t }: { t: Tournament }) {
  const { colors } = useTheme();
  const final = decidedFinal(t);
  if (!final?.winner) return null;
  return (
    <Section title="Champions">
      <Txt weight="figure" size={34} color={colors.accent}>
        {side(t, final.winner).name}
      </Txt>
      <Txt kind="note" tone="dim">
        {final.result}
      </Txt>
      <ShareChampions t={t} />
    </Section>
  );
}

function Fixtures({ t }: { t: Tournament }) {
  return (
    <Section title="Fixtures">
      {!t.fixtures.length && (
        <Txt kind="note" tone="dim">
          The organizer hasn’t scheduled a match yet.
        </Txt>
      )}
      {t.fixtures.map((f) => {
        const names = side(t, f.home).name + " v " + side(t, f.away).name;
        return (
          <Card
            key={f.quickId}
            style={{ padding: 16, marginBottom: 12, gap: 8 }}
          >
            <Txt kind="helper" tone="dim">
              {f.stage} ·{" "}
              {f.overs !== t.overs && (
                <Txt kind="helper" tone="dim" weight="bold">
                  {length(f.overs)} ·{" "}
                </Txt>
              )}
              {day(f.startsAt)}
            </Txt>
            <View
              accessible
              accessibilityLabel={names}
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                columnGap: 12,
                rowGap: 6,
              }}
            >
              <Side t={t} id={f.home} />
              <Txt tone="dim">v</Txt>
              <Side t={t} id={f.away} />
            </View>
            {!!f.result && (
              <Txt kind="note" weight="strong" tone="good">
                {f.result}
              </Txt>
            )}
            <Button
              hint={names}
              onPress={() => router.push(`/card/${f.quickId}`)}
            >
              Scorecard
            </Button>
            {t.manager && (
              <Button
                tone="primary"
                hint={names}
                onPress={() => router.push(`/quick/${f.quickId}`)}
              >
                {f.result ? "Correct score" : "Score match"}
              </Button>
            )}
          </Card>
        );
      })}
    </Section>
  );
}

function Standings({ t }: { t: Tournament }) {
  const stages = [...new Set(t.standings.map((s) => s.stage))];
  return (
    <Section title="Standings">
      {!stages.length && (
        <Txt kind="note" tone="dim">
          Points tables will appear here for league and group fixtures.
        </Txt>
      )}
      {stages.map((stage) => (
        <Card
          key={stage}
          style={{ paddingHorizontal: 10, paddingBottom: 6, marginBottom: 14 }}
        >
          <Txt
            kind="nav"
            style={{ marginTop: 16, marginBottom: 4, marginLeft: 4 }}
          >
            {stage}
          </Txt>
          <Table
            caption="Team"
            columns={[
              ["P", 21],
              ["W", 21],
              ["L", 19],
              ["T", 19],
              ["NRR", 56],
              ["Pts", 34],
            ]}
            strong={5}
            rows={t.standings
              .filter((s) => s.stage === stage)
              .map((s) => {
                const { name } = side(t, s.teamId);
                return {
                  key: s.teamId,
                  name,
                  title: (
                    <Txt kind="caption" weight="bold">
                      {name}
                    </Txt>
                  ),
                  cells: [
                    s.played,
                    s.won,
                    s.lost,
                    s.tied,
                    s.nrr === null ? "—" : s.nrr.toFixed(3),
                    s.points,
                  ].map(String),
                };
              })}
          />
          <ShareStandings t={t} stage={stage} />
        </Card>
      ))}
      {stages.length > 0 && (
        <Fold
          label="How standings work"
          head={
            <Txt kind="button" tone="accent">
              How standings work
            </Txt>
          }
        >
          <Txt kind="note" tone="dim">
            Win 2 points, tie 1, loss 0. Equal points are sorted by net run
            rate, then wins. Knockout fixtures do not award points.
          </Txt>
        </Fold>
      )}
    </Section>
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
        gap: 10,
        minHeight: 48,
      }}
    >
      <Avatar name={p.name} photo={p.photoUrl} />
      <Txt style={{ flex: 1 }}>{p.name}</Txt>
    </View>
  ));
}
function Teams({ t }: { t: Tournament }) {
  const free = t.auction ? t.players.filter((p) => !p.teamId) : t.players;
  return (
    <>
      <Section title="Teams">
        {!t.teams.length && (
          <Txt kind="note" tone="dim">
            No approved teams yet.
          </Txt>
        )}
        {t.teams.map((team, index) => {
          const signed = t.players.filter((p) => p.teamId === team.id);
          const list: Face[] = signed.length
            ? signed
            : team.players.map((name) => ({ id: name, name, photoUrl: null }));
          const count = plural(list.length, "player");
          return (
            <Fold
              key={team.id}
              label={team.name + ", " + count}
              open={t.teams.length <= 4}
              head={
                <>
                  <Mark
                    name={team.name}
                    logo={team.logoUrl}
                    index={index}
                    size={28}
                  />
                  <View style={{ flex: 1 }}>
                    <Txt kind="nav">{team.name}</Txt>
                    <Txt kind="helper" tone="dim">
                      {count}
                    </Txt>
                  </View>
                </>
              }
            >
              {list.length ? (
                <People list={list} />
              ) : (
                <Txt kind="note" tone="dim">
                  No players yet.
                </Txt>
              )}
            </Fold>
          );
        })}
      </Section>
      {(!t.auction || free.length > 0) && (
        <Section title={t.auction ? "Players without a team" : "Players"}>
          {free.length ? (
            <People list={free} />
          ) : (
            <Txt kind="note" tone="dim">
              No approved players yet.
            </Txt>
          )}
        </Section>
      )}
    </>
  );
}
