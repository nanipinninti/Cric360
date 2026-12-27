import { router, useLocalSearchParams, type Href } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { send, useAccount } from "../../src/account";
import { ApiError } from "../../src/api";
import { AuctionSets } from "../../src/Categories";
import { useDesk, useSave, type DeskProps } from "../../src/deskParts";
import { EntryRow, Finder } from "../../src/Entries";
import { Field, Mine } from "../../src/forms";
import { RefreshCw } from "../../src/icons";
import { useRemote, type Remote } from "../../src/remote";
import {
  outdated,
  pts,
  seats,
  teamFor,
  tournamentSets,
  type Entry,
  type Person,
  type Room,
  type Tournament,
} from "../../src/shared";
import { Place, SquadList } from "../../src/Squads";
import { uuid } from "../../src/submit";
import {
  Button,
  Chips,
  Crumbs,
  Empty,
  Loaded,
  Notice,
  Screen,
  TextLink,
  Title,
  Txt,
} from "../../src/ui";

export default function PeoplePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner } = useAccount();
  const cup = useRemote<Tournament>(
    "/tournaments/" + encodeURIComponent(id),
    15_000,
  );
  const props = { refresh: cup.reload };
  const desk = useDesk(cup);
  return (
    <Screen remote={cup}>
      <Crumbs to={`/tournaments/${id}`} label="Back">
        <TextLink icon={RefreshCw} onPress={() => void cup.reload()}>
          Refresh
        </TextLink>
      </Crumbs>
      {!owner ? (
        <Mine>{() => null}</Mine>
      ) : (
        <Loaded remote={cup} what="players and teams">
          {(t) =>
            !t.manager ? (
              <Empty title="Only an organizer of this tournament can manage its players and teams.">
                <Button onPress={() => router.replace(`/tournaments/${t.id}`)}>
                  View tournament
                </Button>
              </Empty>
            ) : // The list is never kept on the phone.
            !desk ? (
              <Empty
                title={
                  cup.error
                    ? "Players and teams need a connection."
                    : "Loading players and teams…"
                }
              />
            ) : t.auction ? (
              <Auctioned key={owner.id} t={t} {...props} />
            ) : (
              <People key={owner.id} t={t} {...props} />
            )
          }
        </Loaded>
      )}
    </Screen>
  );
}
function Auctioned(props: DeskProps) {
  const room = useRemote<Room>("/auctions/" + props.t.id, 15_000);
  // Names and new players also show in the squads.
  const refresh = async () =>
    void (await Promise.all([props.refresh(), room.reload()]));
  return <People {...props} refresh={refresh} squads={room} />;
}

const tabs = ["players", "teams", "categories"] as const;
function People({ squads, ...props }: DeskProps & { squads?: Remote<Room> }) {
  const { t, refresh } = props;
  const { tab: asked } = useLocalSearchParams<{ tab?: string }>();
  const [tab, show] = useState(
    tabs.find((name) => name === asked) ?? "players",
  );
  const team = tab === "teams";
  const [q, search] = useState("");
  const [name, type] = useState("");
  const [added, note] = useState("");
  const [where, narrow] = useState<"all" | "in" | "out">("all");
  const [placing, place] = useState("");
  const teams = useSave();
  // A retry of the same pick has to carry the same key.
  const keys = useRef(new Map<string, string>());
  const endpoint = "/tournaments/" + t.id + "/entries";
  const of = (kind: Entry["kind"]) => t.entries.filter((e) => e.kind === kind);
  const room = squads?.data;
  const seated = room ? seats(room, t) : [];
  const seat = (id: string) => seated.find((p) => p.id === id);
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
    const key = keys.current.get(same) ?? uuid();
    keys.current.set(same, key);
    try {
      await send(endpoint, "POST", body, key);
      keys.current.delete(same);
      void refresh();
      return "";
    } catch (e) {
      // Refused, so there is nothing to repeat.
      const refused = e instanceof ApiError && e.status < 500;
      if (refused) keys.current.delete(same);
      void refresh();
      return refused
        ? e.message
        : `Connection lost. It is not known whether ${person.name} was added. You can safely try again.`;
    }
  }
  const old = t.auctionFinished ? outdated(t).length : 0;
  const approved = of("player").filter((e) => e.status === "approved");
  const inTeam = approved.filter((e) => seat(e.id)?.teamId).length;
  const listed = (kind: Entry["kind"]) =>
    of(kind).filter((e) => e.status !== "rejected").length;
  const toRoom = (
    <Button onPress={() => router.push(`/auction/${t.id}`)}>
      Auction room
    </Button>
  );
  return (
    <>
      <Title
        label={t.name}
        title="Players and teams"
        detail="Everyone you add joins at once. Names can appear publicly."
      />
      <View style={{ gap: 14 }}>
        {t.auctionRuns ? (
          <>
            <Notice>
              The auction is running, so players and teams are locked here. Add
              or correct players in the auction room. Only playing roles can
              change here until the auction has ended.
            </Notice>
            {toRoom}
          </>
        ) : t.auctionFinished ? (
          <Notice>
            The auction has ended. You can move, remove and add players here.
          </Notice>
        ) : (
          t.auction && (
            <>
              <Notice>
                The auction is already set up. Players added here join it once
                you add them in the auction room. New teams cannot join it.
              </Notice>
              {toRoom}
            </>
          )
        )}
        {old > 0 && (
          <>
            <Notice>
              {old === 1
                ? "1 scheduled match still has"
                : old + " scheduled matches still have"}{" "}
              a player who left the team.
            </Notice>
            <Button onPress={() => router.navigate(`/tournaments/${t.id}`)}>
              Change lineups
            </Button>
          </>
        )}
        <Chips
          label="Show"
          options={[
            ["players", "Players · " + listed("player")],
            ["teams", "Teams · " + listed("team")],
            ["categories", "Sets · " + t.categories.length],
          ]}
          value={tab}
          change={(next) => {
            show(next);
            search("");
            note("");
          }}
        />
        {tab === "categories" ? (
          !t.auction ? (
            <AuctionSets desk={tournamentSets(t)} refresh={refresh} />
          ) : t.auctionFinished ? (
            <Txt>The auction has ended, so its sets stay as they are.</Txt>
          ) : (
            <Button onPress={() => router.push(`/auction/${t.id}`)}>
              Change the sets in the auction room
            </Button>
          )
        ) : t.auctionRuns || (team && t.auction) ? null : team ? (
          <View>
            <Field
              label="New team name"
              maxLength={50}
              editable={!teams.busy}
              value={name}
              onChangeText={(text) => {
                type(text);
                note("");
                teams.fail("");
              }}
            />
            <View style={{ gap: 12 }}>
              {!!teams.error && <Notice>{teams.error}</Notice>}
              {!!added && (
                <Notice>{added} is added. Choose its players below.</Notice>
              )}
              <Button
                tone="primary"
                busy={teams.busy}
                onPress={() => {
                  const chosen = name.trim();
                  if (!chosen) return teams.fail("Enter a team name.");
                  void teams.submit(
                    endpoint,
                    { kind: "team", name: chosen, players: [] },
                    () => {
                      note(chosen);
                      type("");
                      void refresh();
                    },
                    refresh,
                  );
                }}
              >
                {teams.busy ? "Adding…" : "Add team"}
              </Button>
            </View>
          </View>
        ) : (
          <Finder
            t={t}
            create="Create guest player"
            hideAdded
            pick={pick}
            onQuery={search}
          />
        )}
        {team && squads && <SquadList {...props} squads={squads} />}
        {tab !== "categories" &&
          !(team && t.auction && (!room || !rows.length)) && (
            <View style={{ marginTop: 14 }}>
              <Txt kind="section" style={{ marginBottom: 8 }}>
                {team && t.auction
                  ? "Teams outside the auction"
                  : (team ? "Teams" : "Players") + " in this tournament"}
              </Txt>
              {!team && t.auctionFinished && room && (
                <Chips
                  label="Filter"
                  options={[
                    ["all", "All"],
                    ["in", "In a team · " + inTeam],
                    ["out", "No team · " + (approved.length - inTeam)],
                  ]}
                  value={where}
                  change={narrow}
                />
              )}
              {!team && !!squads?.error && <Notice>{squads.error}</Notice>}
              {!rows.length && (
                <Txt kind="note" tone="dim">
                  {q.trim()
                    ? "Nobody here has this name."
                    : !team && where !== "all"
                      ? "Nobody here."
                      : team
                        ? "No teams yet."
                        : "No players yet."}
                </Txt>
              )}
              {rows.map((e) => {
                const p = seat(e.id);
                const own = room && teamFor(room, p?.teamId);
                return (
                  <View key={e.id}>
                    <EntryRow
                      {...props}
                      entry={e}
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
                                  ? () => place(e.id)
                                  : undefined,
                            }
                          : undefined
                      }
                    />
                    {placing === e.id && room && p && (
                      <Place
                        {...props}
                        room={room}
                        reload={squads!.reload}
                        player={p}
                        close={() => place("")}
                      />
                    )}
                  </View>
                );
              })}
            </View>
          )}
        <View style={{ gap: 12, marginTop: 14 }}>
          {tab === "players" && (
            <Button onPress={() => router.push(`/guests/${t.id}` as Href)}>
              Change player photos
            </Button>
          )}
          {tab === "players" && !t.mine.some((e) => e.kind === "player") && (
            <Button onPress={() => router.push(`/register/${t.id}`)}>
              Add myself
            </Button>
          )}
          <Button onPress={() => router.navigate(`/tournaments/${t.id}`)}>
            View tournament
          </Button>
        </View>
      </View>
    </>
  );
}
