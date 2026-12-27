import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, Share, useWindowDimensions, View } from "react-native";
import { useAccount } from "./account";
import { Dialog } from "./Dialog";
import { Field } from "./forms";
import { go } from "./go";
import { Award, UserRoundCheck } from "./icons";
import { useRemote } from "./remote";
import { prefix } from "./saved";
import { Options, Select, type Group } from "./Select";
import { ShareButton } from "./ShareCard";
import {
  awardNames,
  awardWeights,
  boardCells,
  boardColumns,
  boardMain,
  boards,
  careerFigures,
  leaders,
  matchFigures,
  matchLines,
  noLeaders,
  playerFigures,
  slug,
  type AwardKind,
  type Board,
  type Career as CareerData,
  type Match,
  type MatchAward,
  type MatchPlayer,
  type PlayerTotal,
  type Score,
  type TournamentStats,
} from "./shared";
import { board as dark, useTheme } from "./theme";
import {
  Button,
  Chips,
  Fold,
  Loaded,
  Notice,
  Section,
  TextLink,
  Txt,
} from "./ui";
import { useLatest, useSave } from "./useSave";
import { plural } from "./words";

function Choose({
  title,
  groups,
  current,
  opened,
  recommended,
  busy,
  error,
  submit,
  close,
}: {
  title: string;
  groups: Group[];
  current: string;
  // The choice this decision replaces.
  opened: string;
  recommended: string | null;
  busy: boolean;
  error: string;
  submit: (key: string | null) => void;
  close: () => void;
}) {
  const [value, set] = useState(current);
  // After a lost answer the next reading can show that it was saved.
  const latest = useRef(current);
  useEffect(() => {
    if (latest.current === current) return;
    latest.current = current;
    if (error && value === current) close();
  });
  return (
    <Dialog title={title} eyebrow="Organizer decision" close={close}>
      <Txt tone="dim">
        Your choice replaces the recommendation and stays after score
        corrections.
      </Txt>
      <Options
        label="Player"
        value={value}
        change={set}
        groups={[
          {
            options: [
              {
                key: "",
                name: recommended
                  ? "Use recommendation: " + recommended
                  : "Use recommendation",
              },
            ],
          },
          ...groups,
        ]}
      />
      {!!error && <Notice>{error}</Notice>}
      <Button
        tone="primary"
        busy={busy}
        disabled={value === opened}
        onPress={() => submit(value || null)}
      >
        {busy ? "Saving…" : "Save award"}
      </Button>
      <Button onPress={close}>Cancel</Button>
    </Dialog>
  );
}

// The award as it was when somebody began to change it. Reading it again in the
// background must not hide that another organizer decided meanwhile. Only the
// server's refusal, which says so, moves on to the newest.
function useOpened(award?: { version: number; chosen: unknown }) {
  const [seen, set] = useState<{ version: number; chosen: unknown }>();
  const refused = useRef(false);
  useEffect(() => {
    if (!refused.current || !award || award.version === seen?.version) return;
    refused.current = false;
    set(award);
  });
  return {
    seen,
    begin: (from: { version: number; chosen: unknown }) => {
      refused.current = false;
      set(from);
    },
    refuse: () => {
      refused.current = true;
    },
  };
}

// Player of the match, once there is a result. The server decides from its own
// score, so `live` says that it has this same one.
export function MatchAwardCard({
  match,
  score,
  live = true,
}: {
  match: Match;
  score: Score;
  live?: boolean;
}) {
  return score.result && !score.abandoned ? (
    <MatchBest match={match} live={live} />
  ) : null;
}
const placeKey = (p?: { side: number; slot: number } | null) =>
  p ? p.side + ":" + p.slot : "";
function MatchBest({ match, live }: { match: Match; live: boolean }) {
  const { colors } = useTheme();
  const url = "/quick/" + match.id + "/award";
  const remote = useRemote<MatchAward>(url, 60_000);
  const { reload } = remote;
  const [award, put] = useLatest(remote);
  const [open, show] = useState(false);
  const { busy, error, fail, save } = useSave();
  // A corrected score can change the award.
  const revision = match.changes.length;
  // The score the shown award belongs to. The server knows it once it is live.
  const [known, know] = useState(live ? revision : -1);
  useEffect(() => {
    if (!live || known === revision) return;
    let on = true;
    void reload().then(() => on && know(revision));
    return () => {
      on = false;
    };
  }, [live, known, revision, reload]);
  const { seen, begin, refuse } = useOpened(award);
  // An open choice stays open through a lost connection.
  if ((!live || known !== revision) && !open) return null;
  if (remote.error && !open)
    return (
      <View style={{ marginTop: 16, alignItems: "flex-start" }}>
        <Txt kind="note" tone="dim">
          Player of the match could not load.
        </Txt>
        <TextLink onPress={() => void reload()}>Retry</TextLink>
      </View>
    );
  // A saved copy can belong to an earlier score.
  if ((remote.stale && !open) || !award?.finished) return null;
  const { teams } = match.setup;
  const place = award.chosen ?? award.recommended;
  if (!place && !award.manager) return null;
  const named = (p: { side: number; slot: number }) =>
    teams[p.side].players[p.slot];
  return (
    <View
      style={{
        gap: 12,
        marginTop: 16,
        paddingVertical: 12,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: colors.line,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Award size={26} color={colors.gold} />
        <View accessible style={{ flex: 1 }}>
          <Txt kind="helper" tone="dim">
            Player of the match
          </Txt>
          <Txt weight="bold" size={20.8}>
            {place ? named(place) : "Not chosen"}
          </Txt>
          {place && (
            <Txt kind="helper" tone="dim">
              {teams[place.side].name},{" "}
              {award.chosen
                ? "chosen by the organizer"
                : "recommended with " +
                  plural(award.recommended!.points, "award point")}
            </Txt>
          )}
        </View>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {place && (
          <ShareButton
            about="player of the match"
            path={"/card/" + match.id}
            card={() => {
              const name = named(place);
              const line = matchLines(match.setup, match.changes).lines[
                place.side
              ][place.slot];
              return {
                kind: "player",
                file: slug(name, "player of the match"),
                label: "Player of the match",
                context: teams.map((t) => t.name).join(" v "),
                name,
                team: teams[place.side].name,
                figures: playerFigures(line),
              };
            }}
          />
        )}
        {award.manager && (
          <Button
            label="Change player of the match"
            onPress={() => {
              fail("");
              begin(award);
              show(true);
            }}
          >
            Change
          </Button>
        )}
      </View>
      {open && (
        <Choose
          title="Player of the match"
          busy={busy}
          error={error}
          close={() => show(false)}
          current={placeKey(award.chosen)}
          opened={placeKey(seen!.chosen as typeof award.chosen)}
          recommended={award.recommended && named(award.recommended)}
          groups={teams.map((t, side) => ({
            title: t.name,
            options: t.players.map((name, slot) => ({
              name,
              key: side + ":" + slot,
            })),
          }))}
          submit={(key) => {
            const [side, slot] = (key ?? "").split(":").map(Number);
            void save<MatchAward>(
              url,
              "POST",
              { version: seen!.version, player: key ? { side, slot } : null },
              (next) => {
                put(next);
                show(false);
              },
              () => {
                refuse();
                void reload();
              },
            );
          }}
        />
      )}
    </View>
  );
}

// For who runs the match: which lineup places belong to registered players.
export function LinkPlayers({ match, live }: { match: Match; live: boolean }) {
  const { owner, session } = useAccount();
  return owner && (match.owner || session?.user?.admin) ? (
    <Links key={owner.id} match={match} live={live} />
  ) : null;
}
function Links({ match, live }: { match: Match; live: boolean }) {
  const { setup } = match;
  const url = "/quick/" + match.id + "/players";
  const remote = useRemote<MatchPlayer[]>(url, 60_000);
  const [list, put] = useLatest(remote);
  const [open, show] = useState(false);
  const { busy, error, fail, save } = useSave();
  const [place, pick] = useState("");
  const [code, type] = useState("");
  const [sure, ask] = useState("");
  const started = match.changes.length > 0;
  if (!list || (!open && (!live || remote.stale || (started && !list.length))))
    return null;
  const key = (p: { side: number; slot: number }) => p.side + ":" + p.slot;
  const remove = (p: MatchPlayer, name: string) =>
    void save<MatchPlayer[]>(
      url,
      "POST",
      { side: p.side, slot: p.slot, code: null, name },
      (next) => {
        ask("");
        put(next);
      },
    );
  return (
    <>
      <TextLink
        icon={UserRoundCheck}
        onPress={() => {
          fail("");
          show(true);
        }}
      >
        Link players
      </TextLink>
      {open && (
        <Dialog
          title="Link player accounts"
          eyebrow="Statistics"
          close={() => {
            ask("");
            show(false);
          }}
        >
          <Txt tone="dim">
            {started
              ? "Accounts can only be added before the first ball. You can still remove one."
              : "Ask a registered player for the player code on their statistics page. This match will count in their totals."}
          </Txt>
          {!started && (
            <>
              <Select
                label="Player in this match"
                empty="Choose player"
                value={place}
                change={pick}
                groups={setup.teams.map((t, side) => ({
                  title: t.name,
                  options: t.players.map((name, slot) => ({
                    name,
                    key: key({ side, slot }),
                    disabled: list.some((p) => key(p) === key({ side, slot })),
                  })),
                }))}
              />
              <Field
                label="Player code"
                value={code}
                onChangeText={type}
                maxLength={20}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect={false}
              />
              <Button
                tone="primary"
                busy={busy}
                onPress={() => {
                  if (!place || !code.trim())
                    return fail(
                      place ? "Enter the player code." : "Choose a player.",
                    );
                  const [side, slot] = place.split(":").map(Number);
                  void save<MatchPlayer[]>(
                    url,
                    "POST",
                    {
                      side,
                      slot,
                      code: code.trim(),
                      name: setup.teams[side].players[slot],
                    },
                    (next) => {
                      put(next);
                      pick("");
                      type("");
                    },
                  );
                }}
              >
                {busy ? "Saving…" : "Link player"}
              </Button>
            </>
          )}
          {!!error && <Notice>{error}</Notice>}
          {!list.length && <Txt>No accounts linked yet.</Txt>}
          {list.map((p) => {
            const name = setup.teams[p.side].players[p.slot];
            if (sure === key(p))
              return (
                <View key={key(p)} style={{ gap: 10 }}>
                  <Txt>
                    Remove {name}'s account? This match leaves their statistics
                    and cannot be linked again.
                  </Txt>
                  <Button onPress={() => ask("")}>Keep</Button>
                  <Button
                    tone="danger"
                    busy={busy}
                    onPress={() => remove(p, name)}
                  >
                    Remove account
                  </Button>
                </View>
              );
            return (
              <Row
                key={key(p)}
                title={name + ", " + setup.teams[p.side].name}
                side={
                  <Button
                    busy={busy}
                    label={"Remove " + name}
                    onPress={() => (started ? ask(key(p)) : remove(p, name))}
                  >
                    Remove
                  </Button>
                }
              />
            );
          })}
        </Dialog>
      )}
    </>
  );
}

function Row({
  title,
  detail,
  side,
}: {
  title: string;
  detail?: string;
  side: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: colors.line,
      }}
    >
      <View accessible style={{ flex: 1 }}>
        <Txt weight="bold" size={detail ? 19 : 16}>
          {title}
        </Txt>
        {!!detail && (
          <Txt kind="helper" tone="dim">
            {detail}
          </Txt>
        )}
      </View>
      {side}
    </View>
  );
}

// Too many numbers for a phone, so they move sideways behind the names.
function WideTable({
  board,
  players,
}: {
  board: Board;
  players: PlayerTotal[];
}) {
  const { colors } = useTheme();
  const most = 1.15;
  const scale = Math.min(useWindowDimensions().fontScale, most);
  const columns = boardColumns[board];
  const first = 124;
  const line = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  };
  const width = (name: string) => (16 + Math.max(2.4, name.length) * 8) * scale;
  const cell = (i: number, value: string | number, head = false) => (
    <Txt
      key={i}
      kind="caption"
      weight={head ? "strong" : i === boardMain[board] ? "bold" : "regular"}
      tone={head ? "dim" : "ink"}
      maxFontSizeMultiplier={most}
      numberOfLines={1}
      style={{
        // Wide enough for its heading and for figures such as 100.0.
        width: Math.max(
          width(columns[i]),
          /^(Avg|SR|Econ|Best)$/.test(columns[i]) ? 56 * scale : 0,
        ),
        textAlign: "right",
        fontVariant: ["tabular-nums"],
      }}
    >
      {value}
    </Txt>
  );
  const head = (
    <Txt
      kind="caption"
      weight="strong"
      tone="dim"
      maxFontSizeMultiplier={most}
      numberOfLines={1}
      style={{ width: first }}
    >
      Player
    </Txt>
  );
  const who = (p: PlayerTotal) => (
    <View style={{ width: first, paddingRight: 8 }}>
      <Txt kind="caption" weight="strong">
        {p.name}
      </Txt>
      <Txt size={12.2} tone="dim">
        {p.team}
      </Txt>
    </View>
  );
  return (
    <View>
      <ScrollView horizontal persistentScrollbar>
        <View>
          <View
            importantForAccessibility="no-hide-descendants"
            aria-hidden
            style={line}
          >
            {head}
            {columns.map((name, i) => cell(i, name, true))}
          </View>
          {players.map((p) => {
            const cells = boardCells(p.line, board);
            return (
              <View
                key={p.key}
                accessible
                accessibilityLabel={
                  p.name +
                  ", " +
                  p.team +
                  ", " +
                  cells.map((v, i) => columns[i] + " " + v).join(", ")
                }
                style={line}
              >
                {who(p)}
                {cells.map((v, i) => cell(i, v))}
              </View>
            );
          })}
        </View>
      </ScrollView>
      {/* The same names again. They stay in place over the moving ones. */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        style={{ position: "absolute", backgroundColor: colors.page }}
      >
        <View style={line}>{head}</View>
        {players.map((p) => (
          <View key={p.key} style={line}>
            {who(p)}
          </View>
        ))}
      </View>
    </View>
  );
}
function Leaders({ players }: { players: PlayerTotal[] }) {
  const [board, pick] = useState<Board>("batting");
  const [all, more] = useState(false);
  const list = leaders(players, board);
  return (
    <Section title="Leaders">
      <Chips
        label="Statistics"
        value={board}
        options={boards}
        change={(b) => {
          pick(b);
          more(false);
        }}
      />
      <View style={{ height: 14 }} />
      {list.length ? (
        <WideTable board={board} players={all ? list : list.slice(0, 10)} />
      ) : (
        <Txt tone="dim">{noLeaders(board)}</Txt>
      )}
      {!all && list.length > 10 && (
        <Button
          style={{ alignSelf: "flex-start", marginTop: 14 }}
          onPress={() => more(true)}
        >
          {`Show all ${list.length} players`}
        </Button>
      )}
    </Section>
  );
}

function Awards({
  stats,
  update,
  reload,
}: {
  stats: TournamentStats;
  update: (stats: TournamentStats) => void;
  reload: () => void;
}) {
  const [open, show] = useState<AwardKind>();
  const { busy, error, fail, save } = useSave();
  const find = (key?: string | null) =>
    stats.players.find((p) => p.key === key);
  const editing = stats.awards.find((a) => a.kind === open);
  const teams = [...new Set(stats.players.map((p) => p.team))];
  const { seen, begin, refuse } = useOpened(editing);
  return (
    <Section title="Awards">
      <Txt tone="dim" style={{ marginBottom: 12 }}>
        {stats.finished
          ? "Based on every completed match."
          : "Leaders so far. Recommendations change as matches are scored."}
      </Txt>
      {stats.awards.map((a) => {
        const player = find(a.chosen ?? a.recommended?.key);
        const name = player?.name ?? "Not decided";
        const detail = player
          ? player.team +
            ", " +
            (a.chosen
              ? "chosen by the organizer"
              : plural(a.recommended!.points, "award point"))
          : a.kind === "allRound"
            ? "Needs runs and wickets"
            : "Needs recorded play";
        const lead = a.kind === "player";
        const change = stats.manager && stats.players.length > 0 && (
          <Button
            label={"Change " + awardNames[a.kind]}
            onPress={() => {
              fail("");
              begin(a);
              show(a.kind);
            }}
          >
            Change
          </Button>
        );
        return lead ? (
          <View
            key={a.kind}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              marginBottom: 10,
              paddingVertical: 20,
              paddingHorizontal: 22,
              borderRadius: 6,
              borderTopRightRadius: 28,
              borderBottomLeftRadius: 28,
              backgroundColor: "#071a36",
            }}
          >
            <View accessible style={{ flex: 1 }}>
              <Txt kind="nav" color={dark.gold}>
                {awardNames[a.kind]}
              </Txt>
              <Txt weight="figure" size={29} color={dark.ink}>
                {name}
              </Txt>
              <Txt kind="helper" color={dark.dim}>
                {detail}
              </Txt>
            </View>
            {change}
          </View>
        ) : (
          <AwardRow
            key={a.kind}
            {...{ name, detail, side: change }}
            title={awardNames[a.kind]}
          />
        );
      })}
      <Fold
        label="How recommendations work"
        head={
          <Txt kind="button" tone="accent">
            How recommendations work
          </Txt>
        }
      >
        <Txt kind="note" tone="dim">
          {awardWeights(stats.rules)}
        </Txt>
      </Fold>
      {editing && (
        <Choose
          key={editing.kind}
          title={awardNames[editing.kind]}
          busy={busy}
          error={error}
          close={() => show(undefined)}
          current={editing.chosen ?? ""}
          opened={(seen!.chosen as string | null) ?? ""}
          recommended={find(editing.recommended?.key)?.name ?? null}
          groups={teams.map((title) => ({
            title,
            options: stats.players.filter((p) => p.team === title),
          }))}
          submit={(player) =>
            void save<TournamentStats>(
              "/tournaments/" + stats.id + "/awards",
              "POST",
              { kind: editing.kind, version: seen!.version, player },
              (next) => {
                update(next);
                show(undefined);
              },
              () => {
                refuse();
                reload();
              },
            )
          }
        />
      )}
    </Section>
  );
}
function AwardRow({
  title,
  name,
  detail,
  side,
}: {
  title: string;
  name: string;
  detail: string;
  side: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: colors.line,
      }}
    >
      <View accessible style={{ flex: 1 }}>
        <Txt>{title}</Txt>
        <Txt weight="bold" size={20.8}>
          {name}
        </Txt>
        <Txt kind="helper" tone="dim">
          {detail}
        </Txt>
      </View>
      {side}
    </View>
  );
}

// Everything on a tournament's statistics page below its name.
export function TournamentFigures({
  stats,
  update,
  reload,
}: {
  stats: TournamentStats;
  update: (stats: TournamentStats) => void;
  reload: () => void;
}) {
  const { colors } = useTheme();
  if (!stats.players.length)
    return (
      <View style={{ paddingVertical: 36, gap: 8, alignItems: "center" }}>
        <Award size={28} color={colors.dim} />
        <Txt kind="section">No statistics yet</Txt>
        <Txt tone="dim" style={{ textAlign: "center" }}>
          Player figures and awards appear once a match is scored.
        </Txt>
      </View>
    );
  return (
    <>
      <Awards {...{ stats, update, reload }} />
      <Leaders players={stats.players} />
      {stats.matches.length > 0 && (
        <Section title="Players of the match">
          {stats.matches.map((m) => (
            <Row
              key={m.quickId}
              title={m.player ?? "Not decided"}
              detail={`${m.teams[0]} v ${m.teams[1]}, ${m.stage}`}
              side={
                <Button
                  label={`Scorecard for ${m.teams[0]} v ${m.teams[1]}`}
                  onPress={() => go("card/" + m.quickId)}
                >
                  Scorecard
                </Button>
              }
            />
          ))}
        </Section>
      )}
      <Txt kind="helper" tone="dim" style={{ marginTop: 24 }}>
        Figures come from recorded deliveries, including matches in progress,
        and update after every correction. Super Overs are left out.
        {stats.uncredited > 0 &&
          " " +
            plural(stats.uncredited, "dismissal") +
            (stats.uncredited === 1 ? " has" : " have") +
            " no fielder recorded."}
      </Txt>
    </>
  );
}

function Code() {
  const { busy, error, fail, save } = useSave();
  // Shown only while this page is open, never kept on the phone.
  const [code, set] = useState("");
  const [sure, ask] = useState(false);
  const load = (replace: boolean) =>
    void save<{ code: string }>("/me/code", "POST", { replace }, (r) => {
      set(r.code);
      ask(false);
    });
  return (
    <Section title="Your player code">
      <Txt tone="dim">
        Give this code to the person setting up a match before the first ball.
        That match then counts in your statistics.
      </Txt>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 12,
          marginTop: 12,
        }}
      >
        {code ? (
          <>
            <Txt
              selectable
              weight="figure"
              size={30.4}
              style={{ letterSpacing: 2.4 }}
            >
              {code}
            </Txt>
            <Button
              onPress={() =>
                void Share.share({ message: code }).catch(() => {})
              }
            >
              Send code
            </Button>
            <Button
              onPress={() => {
                fail("");
                ask(true);
              }}
            >
              Replace code
            </Button>
          </>
        ) : (
          <Button busy={busy} onPress={() => load(false)}>
            {busy ? "Loading…" : "Show my code"}
          </Button>
        )}
      </View>
      {!!error && !sure && (
        <View style={{ marginTop: 12 }}>
          <Notice>{error}</Notice>
        </View>
      )}
      {sure && (
        <Dialog title="Replace your player code?" close={() => ask(false)}>
          <Txt tone="dim">
            The old code stops working. Matches already linked to you stay in
            your statistics.
          </Txt>
          {!!error && <Notice>{error}</Notice>}
          <Button onPress={() => ask(false)}>Keep code</Button>
          <Button tone="primary" busy={busy} onPress={() => load(true)}>
            Replace code
          </Button>
        </Dialog>
      )}
    </Section>
  );
}

function Figures({
  caption,
  items,
}: {
  caption: string;
  items: [string, string | number][];
}) {
  return (
    <Section title={caption}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 20 }}>
        {items.map(([label, value]) => (
          <View
            key={label}
            accessible
            accessibilityLabel={caption + ", " + label + " " + value}
            style={{ width: "33.3%", paddingRight: 8 }}
          >
            <Txt kind="helper" tone="dim">
              {label}
            </Txt>
            <Txt weight="figure" size={27.2}>
              {value}
            </Txt>
          </View>
        ))}
      </View>
    </Section>
  );
}

type Played = CareerData["matches"][number];
const everything = { event: "", season: "", overs: "" };
// The statistics of one player. Give it a new key for another player.
export function Career({ id }: { id: string }) {
  const { owner } = useAccount();
  const [filter, choose] = useState(everything);
  const query = Object.entries(filter)
    .filter(([, v]) => v)
    .map(([k, v]) => k + "=" + encodeURIComponent(v))
    .join("&");
  const path = "/players/" + encodeURIComponent(id) + "/career";
  const remote = useRemote<CareerData>(path + (query && "?" + query), 60_000);
  const { data, reload } = remote;
  // The filters stay while the figures behind another one load.
  const [known, know] = useState<CareerData>();
  useEffect(() => {
    if (!data) return;
    know(data);
    // Removing a match can take its filter option away.
    choose((f) => {
      const next = {
        event:
          (f.event === "quick" && data.quick) ||
          data.events.some((e) => e.id === f.event)
            ? f.event
            : "",
        season: data.seasons.some((s) => String(s) === f.season)
          ? f.season
          : "",
        overs: data.overs.some((o) => String(o) === f.overs) ? f.overs : "",
      };
      return JSON.stringify(next) === JSON.stringify(f) ? f : next;
    });
  }, [data]);
  const [leaving, leave] = useState<Played>();
  const { busy, error, fail, save } = useSave();
  const shown = data ?? (remote.gone ? undefined : known);
  if (!shown)
    return (
      <Loaded remote={remote} what="statistics">
        {() => null}
      </Loaded>
    );
  const option = (key: string | number, name: string) => ({
    key: String(key),
    name,
  });
  return (
    <>
      {shown.own && <Code />}
      <Section title="Statistics">
        {!shown.seasons.length ? (
          <Txt tone="dim">
            {shown.own
              ? "No linked matches yet. Figures appear here once a match with your player code is scored."
              : "No linked matches yet."}
          </Txt>
        ) : (
          <View style={{ gap: 14 }}>
            <Select
              label="Competition"
              value={filter.event}
              change={(event) => choose({ ...filter, event })}
              groups={[
                {
                  options: [
                    option("", "All matches"),
                    ...(shown.quick ? [option("quick", "Quick matches")] : []),
                    ...shown.events.map((e) => option(e.id, e.name)),
                  ],
                },
              ]}
            />
            <Select
              label="Season"
              value={filter.season}
              change={(season) => choose({ ...filter, season })}
              groups={[
                {
                  options: [
                    option("", "All seasons"),
                    ...shown.seasons.map((s) => option(s, String(s))),
                  ],
                },
              ]}
            />
            <Select
              label="Format"
              value={filter.overs}
              change={(overs) => choose({ ...filter, overs })}
              groups={[
                {
                  options: [
                    option("", "All formats"),
                    ...shown.overs.map((o) => option(o, plural(o, "over"))),
                  ],
                },
              ]}
            />
          </View>
        )}
      </Section>
      {/* Never one filter's figures under another filter's name. */}
      <Loaded remote={remote} what="statistics">
        {({ line, matches, own, seasons }) =>
          seasons.length > 0 && (
            <>
              <Txt
                tone="dim"
                accessibilityLiveRegion="polite"
                style={{ marginTop: 14 }}
              >
                {matches.length
                  ? plural(line.matches, "match", "matches")
                  : "No matches fit these filters."}
              </Txt>
              {matches.length > 0 &&
                careerFigures(line).map(([caption, items]) => (
                  <Figures key={caption} caption={caption} items={items} />
                ))}
              {matches.length > 0 && (
                <Section title="Matches">
                  {matches.map((m) => {
                    const names = m.team + " v " + m.opponent;
                    return (
                      <Row
                        key={m.id}
                        title={matchFigures(m.line)}
                        detail={
                          names +
                          ", " +
                          new Date(m.played).toLocaleDateString(undefined, {
                            dateStyle: "medium",
                          })
                        }
                        side={
                          <View style={{ gap: 8 }}>
                            <Button
                              label={"Scorecard for " + names}
                              onPress={() => go("card/" + m.id)}
                            >
                              Scorecard
                            </Button>
                            {own && (
                              <Button
                                label={"Remove " + names}
                                onPress={() => {
                                  fail("");
                                  leave(m);
                                }}
                              >
                                Remove
                              </Button>
                            )}
                          </View>
                        }
                      />
                    );
                  })}
                </Section>
              )}
            </>
          )
        }
      </Loaded>
      {leaving && (
        <Dialog title="Remove this match?" close={() => leave(undefined)}>
          <Txt tone="dim">
            {leaving.team} v {leaving.opponent} will no longer count in your
            statistics. The scorecard stays public. You cannot link it again.
          </Txt>
          {!!error && <Notice>{error}</Notice>}
          <Button onPress={() => leave(undefined)}>Keep match</Button>
          <Button
            tone="danger"
            busy={busy}
            onPress={() =>
              void save("/me/matches/" + leaving.id, "DELETE", {}, () => {
                leave(undefined);
                void forget((owner?.id ?? "") + path).then(reload);
              })
            }
          >
            Remove match
          </Button>
        </Dialog>
      )}
    </>
  );
}
// Every copy of a page on this phone, also behind its filters.
export async function forget(path: string) {
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  await AsyncStorage.multiRemove(
    keys.filter((k) => k.startsWith(prefix + path)),
  ).catch(() => {});
}
