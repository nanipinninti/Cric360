import { router, useLocalSearchParams, type Href } from "expo-router";
import { useRef, useState } from "react";
import { View, type ScrollViewInstance } from "react-native";
import { Desk } from "../../src/Desk";
import { useDesk, type DeskProps } from "../../src/deskParts";
import { Rename, TeamLeaders, TeamPlayers } from "../../src/Entries";
import { Follow } from "../../src/Follow";
import { Ask } from "../../src/forms";
import { RefreshCw } from "../../src/icons";
import { MatchTools } from "../../src/MatchTools";
import { useRemote } from "../../src/remote";
import {
  decidedFinal,
  stageOf,
  description,
  leadersOf,
  length,
  outdated,
  pts,
  squadList,
  type SquadPlayer,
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
  Notice,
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
  const desk = useDesk(cup);
  const page = useRef<ScrollViewInstance>(null);
  const squads = useRef(0);
  return (
    <Screen remote={cup} scroller={page}>
      <Crumbs to="/tournaments" label="Tournaments">
        <TextLink icon={RefreshCw} onPress={() => void cup.reload()}>
          Refresh
        </TextLink>
      </Crumbs>
      <Loaded remote={cup} what="tournament">
        {(t) => {
          const props = { t, desk, refresh: cup.reload };
          return (
            <>
              <Heading
                t={t}
                reload={() => void cup.reload()}
                showTeams={() =>
                  page.current?.scrollTo({ y: squads.current + 20 })
                }
              />
              {desk ? (
                <Desk t={t} refresh={cup.reload} />
              ) : (
                t.manager && (
                  <Section title="Organizer desk">
                    <Txt tone="dim">
                      {cup.error
                        ? "Managing needs a connection. Names and emails of entrants are not kept on this phone."
                        : "Loading the desk…"}
                    </Txt>
                  </Section>
                )
              )}
              <Champions t={t} />
              <Fixtures {...props} />
              <View onLayout={(e) => (squads.current = e.nativeEvent.layout.y)}>
                <Teams {...props} />
              </View>
              {t.format !== "knockout" && <Standings t={t} />}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function Heading({
  t,
  reload,
  showTeams,
}: {
  t: Tournament;
  reload: () => void;
  showTeams: () => void;
}) {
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
        {t.teams.length > 0 && (
          <Button tone="board" style={half} onPress={showTeams}>
            Teams and players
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
  // An organizer has "Players and teams" in the desk.
  const added = t.mine.find((e) => e.added);
  if (t.manager && !added) return null;
  if (!t.mine.length) return t.open ? register("Register", "gold") : null;
  return (
    <>
      {t.open &&
        !t.manager &&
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

type Managed = DeskProps & { desk: boolean };
function Fixtures({ t, desk, refresh }: Managed) {
  const [deleted, told] = useState(false);
  const old = desk ? outdated(t).map((f) => f.quickId) : [];
  return (
    <Section title="Fixtures">
      {deleted && (
        <View style={{ marginBottom: 12 }}>
          <Notice>Match deleted</Notice>
        </View>
      )}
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
              {stageOf(f)} ·{" "}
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
            {old.includes(f.quickId) && (
              <Notice>
                A player in this lineup left the team. Change the lineups before
                the match.
              </Notice>
            )}
            {desk && (
              <MatchTools
                t={t}
                f={f}
                refresh={refresh}
                gone={() => told(true)}
              />
            )}
          </Card>
        );
      })}
    </Section>
  );
}

function Standings({ t }: { t: Tournament }) {
  const stages = [...new Set(t.standings.map((s) => s.stage))];
  // Its own column only where a match was abandoned.
  const off = (stage: string) =>
    t.standings.some((s) => s.stage === stage && s.noResult);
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
              ...(off(stage) ? [["NR", 24] as [string, number]] : []),
              ["NRR", 56],
              ["Pts", 34],
            ]}
            strong={off(stage) ? 6 : 5}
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
                    ...(off(stage) ? [s.noResult ?? 0] : []),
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
            Win 2 points, tie or no result 1, loss 0. A match without a result
            does not change the net run rate. Equal points are sorted by net run
            rate, then wins. Knockout matches and the final do not award points.
          </Txt>
        </Fold>
      )}
    </Section>
  );
}

function People({ list, desk }: { list: SquadPlayer[]; desk?: DeskProps }) {
  const [open, edit] = useState("");
  return list.map((p) =>
    desk && p.id && open === p.id ? (
      <Rename
        key={p.key}
        {...desk}
        entry={{ id: p.id, name: p.name, kind: "player" }}
        close={() => edit("")}
      />
    ) : (
      <View
        key={p.key}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 48,
        }}
      >
        <Avatar name={p.name} photo={p.photoUrl} />
        <View style={{ flex: 1 }}>
          <Txt>{p.name}</Txt>
          {p.roles.length > 0 && (
            <Txt kind="helper" weight="bold" tone="accent">
              {p.roles.join(" · ")}
            </Txt>
          )}
        </View>
        {p.price !== null && (
          <Txt kind="helper" tone="dim">
            {pts(p.price)}
          </Txt>
        )}
        {desk && p.id && (
          <TextLink label={"Rename " + p.name} onPress={() => edit(p.id!)}>
            Rename
          </TextLink>
        )}
      </View>
    ),
  );
}
// An organizer's changes to one team, under its players.
function TeamTools({
  team,
  ...props
}: DeskProps & { team: Tournament["teams"][number] }) {
  const { t } = props;
  const [job, open] = useState<"name" | "players" | "leaders">();
  const led = squadList(t, team).length > 0;
  const entry = t.entries.find((e) => e.id === team.id);
  const close = () => open(undefined);
  if (job === "name")
    return (
      <Rename {...props} entry={{ ...team, kind: "team" }} close={close} />
    );
  if (job === "leaders")
    return <TeamLeaders {...props} team={team} close={close} />;
  if (job === "players" && entry)
    return <TeamPlayers {...props} entry={entry} close={close} />;
  const edit = team.players.length ? "Edit players" : "Add players";
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 22 }}>
      {led && (
        <TextLink
          label={
            (leadersOf(team).captain
              ? "Change captain of "
              : "Set captain of ") + team.name
          }
          onPress={() => open("leaders")}
        >
          {leadersOf(team).captain ? "Change captain" : "Set captain"}
        </TextLink>
      )}
      {/* Everyone sees the names while the auction runs, so they wait. */}
      {!t.auctionRuns && (
        <TextLink
          label={"Rename team " + team.name}
          onPress={() => open("name")}
        >
          Rename team
        </TextLink>
      )}
      {t.auctionFinished ? (
        <TextLink
          label={"Add or move players of " + team.name}
          onPress={() => router.push(`/people/${t.id}` as Href)}
        >
          Add or move players
        </TextLink>
      ) : (
        !t.auction &&
        entry && (
          <TextLink
            label={edit + " of " + team.name}
            onPress={() => open("players")}
          >
            {edit}
          </TextLink>
        )
      )}
    </View>
  );
}
function Teams({ t, desk, refresh }: Managed) {
  // Everyone sees the names while the auction runs, so they wait.
  const tools = desk && !t.auctionRuns ? { t, refresh } : undefined;
  const free = (t.auction ? t.players.filter((p) => !p.teamId) : t.players).map(
    (p) => ({ ...p, key: p.id, price: null, roles: [] }),
  );
  return (
    <>
      <Section title="Teams">
        {desk && t.auctionRuns && (
          <Txt kind="note" tone="dim">
            Names can change here when the auction has ended.
          </Txt>
        )}
        {!t.teams.length && (
          <Txt kind="note" tone="dim">
            No approved teams yet.
          </Txt>
        )}
        {t.teams.map((team, index) => {
          const list = squadList(t, team);
          const spent = list.reduce((sum, p) => sum + (p.price ?? 0), 0);
          const count =
            plural(list.length, "player") +
            (spent ? " · " + pts(spent) + " spent" : "");
          const captain = list.find((p) => p.key === leadersOf(team).captain);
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
                    {captain && t.teams.length > 4 && (
                      <Txt kind="helper" tone="dim">
                        Captain {captain.name}
                      </Txt>
                    )}
                  </View>
                </>
              }
            >
              {list.length ? (
                <People list={list} desk={tools} />
              ) : (
                <Txt kind="note" tone="dim">
                  No players yet.
                </Txt>
              )}
              <Follow
                kind="team"
                id={team.id}
                name={team.name}
                style={{ alignSelf: "flex-start", marginTop: 10 }}
              />
              {desk && <TeamTools {...{ t, refresh }} team={team} />}
            </Fold>
          );
        })}
      </Section>
      {(!t.auction || free.length > 0) && (
        <Section title={t.auction ? "Players without a team" : "Players"}>
          {free.length ? (
            <People list={free} desk={tools} />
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
