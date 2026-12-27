import { router, useLocalSearchParams } from "expo-router";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  Pressable,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import Svg, {
  Defs,
  LinearGradient,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { useAccount } from "../../src/account";
import { image } from "../../src/api";
import { Access } from "../../src/auction/Access";
import { Bidding, SetTable } from "../../src/auction/Bidding";
import { Act, Crest } from "../../src/auction/parts";
import { useRoom, useRun, type Desk } from "../../src/auction/room";
import { Checklist, Invitation, Reset, Setup } from "../../src/auction/Setup";
import { Squads } from "../../src/auction/Squads";
import { ArrowLeft, Monitor, Trophy } from "../../src/icons";
import {
  canReset,
  currentSet,
  display,
  number,
  ownerLine,
  ownerStatus,
  pts,
  roleName,
  setText,
  slug,
  stage,
  teamFor,
  totals,
  type Room,
} from "../../src/shared";
import { ShareButton } from "../../src/ShareCard";
import { useTheme } from "../../src/theme";
import {
  Empty,
  Fold,
  Kicker,
  Loaded,
  Mark,
  Notice,
  openSite,
  Screen,
  Section,
  Txt,
  Picture,
} from "../../src/ui";

export default function Auction() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { owner } = useAccount();
  // Nothing typed or unconfirmed passes from one account to another.
  return <Venue key={id + owner?.id} id={id} />;
}
function Venue({ id }: { id: string }) {
  const { colors } = useTheme();
  const desk = useRoom(id);
  const { remote, unknown, problem, pending, locked, send, code } = desk;
  const room = remote.data;
  const mode = room?.settings?.mode;
  // The warning is at the top, and the button that caused it can be far below.
  const scroller = useRef<ScrollViewInstance>(null);
  const warned = !!unknown || !!problem;
  useEffect(() => {
    if (warned) scroller.current?.scrollTo({ y: 0 });
  }, [warned]);
  return (
    <Screen remote={remote} scroller={scroller}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          minHeight: 54,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() =>
            router.canGoBack()
              ? router.back()
              : router.replace(`/tournaments/${id}`)
          }
          style={{ width: 40, height: 48, justifyContent: "center" }}
        >
          <ArrowLeft size={18} color={colors.dim} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt
            weight="bold"
            size={12}
            tone="accent"
            style={{ textTransform: "uppercase", letterSpacing: 1.1 }}
          >
            {mode
              ? mode + " auction"
              : room?.manager
                ? "Auction setup"
                : "Auction"}
          </Txt>
          <Txt kind="card" accessibilityRole="header">
            {room?.name ?? " "}
          </Txt>
        </View>
        {room && (
          <View
            accessible
            style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: desk.fresh ? colors.accent : colors.danger,
              }}
            />
            <Txt kind="caption" tone="dim">
              {desk.fresh ? "Connected" : "Reconnecting"}
            </Txt>
          </View>
        )}
        {mode && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Projector"
            accessibilityHint="Opens the website"
            onPress={() => openSite("/projector/" + id)}
            style={{
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Monitor size={19} color={colors.ink} />
          </Pressable>
        )}
      </View>
      {warned && (
        <View style={{ gap: 10, marginTop: 14 }}>
          <Notice>
            {unknown
              ? `Unconfirmed ${unknown.command.action}. Check the room before retrying.`
              : problem}
          </Notice>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {unknown && (
              <Act
                style={{ flexGrow: 1 }}
                disabled={!desk.fresh || pending}
                onPress={desk.retry}
              >
                Retry same request
              </Act>
            )}
            <Act
              style={{ flexGrow: 1 }}
              disabled={pending}
              onPress={desk.dismiss}
            >
              Dismiss
            </Act>
          </View>
        </View>
      )}
      <Loaded remote={remote} what="auction">
        {(room) => {
          const props = { room, locked, pending, send };
          return room.settings ? (
            <Floor {...props} fresh={desk.fresh} refresh={desk.refresh} />
          ) : room.manager ? (
            <Setup {...props} />
          ) : (
            <Empty title="This tournament has no auction yet." />
          );
        }}
      </Loaded>
      {room?.manager && !!code && (
        <Invitation room={room} code={code} close={desk.closeCode} />
      )}
    </Screen>
  );
}

function Floor({
  fresh,
  refresh,
  ...desk
}: Desk & { fresh: boolean; refresh: () => Promise<void> }) {
  const { room, locked, pending } = desk;
  const { colors } = useTheme();
  const { session } = useAccount();
  const { lot } = display(room);
  const { conductor, manager, finished } = room;
  const owner = teamFor(room, room.ownerTeamId);
  const status = ownerStatus(room);
  const sets = useRun(room, fresh);
  const active = conductor && !finished && currentSet(room, sets.run);
  const ledger = <Ledger key="ledger" room={room} />;
  const tools = (
    <Fragment key="tools">
      {!finished && (manager || (!conductor && !owner)) && <Access {...desk} />}
      {manager && (
        <>
          {/* The saved copy lacks the roles, so it cannot tell what is missing. */}
          {canReset(room) && !!room.access && <Checklist room={room} />}
          <Squads {...desk} refresh={refresh} />
          <Reset room={room} locked={locked} refresh={refresh} />
        </>
      )}
    </Fragment>
  );
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 10,
          marginVertical: 12,
        }}
      >
        <Txt
          kind="caption"
          weight="strong"
          tone="accent"
          style={{ textTransform: "uppercase", letterSpacing: 0.95 }}
        >
          {lot > 0 && !room.finished && `Lot ${lot} · `}
          {roleName(room, session?.user?.admin)}
        </Txt>
        {status && (
          <Txt
            kind="helper"
            weight="bold"
            color={status === "Outbid" ? colors.danger : colors.accent}
            accessibilityLiveRegion="polite"
          >
            {status}
          </Txt>
        )}
      </View>
      {owner && (
        <View
          accessible
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            marginBottom: 12,
          }}
        >
          <Crest room={room} id={owner.id} />
          <View style={{ flex: 1 }}>
            <Txt kind="card">{owner.name}</Txt>
            <Txt kind="caption" tone="dim">
              {ownerLine(room, owner)}
            </Txt>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Txt kind="caption" tone="dim">
              Available
            </Txt>
            <Txt kind="card">{pts(owner.remaining)}</Txt>
          </View>
        </View>
      )}
      {active && (
        <View
          accessible
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "baseline",
            columnGap: 12,
            marginBottom: 10,
          }}
        >
          {/* Blank until the phone knows what was chosen. */}
          <Txt kind="card" numberOfLines={1}>
            {sets.ready ? active.name : " "}
          </Txt>
          <Txt kind="helper" tone="dim">
            {sets.ready ? setText(active) : " "}
          </Txt>
        </View>
      )}
      {finished ? (
        <Recap room={room} />
      ) : (
        // The owner reads the next price on the button.
        <Lot
          room={room}
          stale={locked && !pending}
          brief={!!owner && !conductor}
        />
      )}
      <Bidding {...desk} sets={sets} />
      {active && <SetTable room={room} sets={sets} />}
      {/* Keys keep what is open when a claimed role changes the order. */}
      {conductor || owner ? [ledger, tools] : [tools, ledger]}
    </>
  );
}

const drawings = {
  batter: require("../../assets/art/batter.webp"),
  bowler: require("../../assets/art/bowler.webp"),
  keeper: require("../../assets/art/keeper.webp"),
};
const drawing = (category = "") =>
  /keep/i.test(category)
    ? drawings.keeper
    : /bowl|spin|seam/i.test(category)
      ? drawings.bowler
      : drawings.batter;

function Lot({
  room,
  stale,
  brief,
}: {
  room: Room;
  stale: boolean;
  brief: boolean;
}) {
  const { dark } = useTheme();
  const id = useId();
  const [box, measure] = useState({ width: 0, height: 0 });
  const [bad, fail] = useState<string>();
  const now = stage(room, stale);
  // A price that may be old must not pass for the current one. A short gap is
  // normal, so it waits a moment.
  const [old, fade] = useState(false);
  useEffect(() => {
    if (!stale) return fade(false);
    const timer = setTimeout(() => fade(true), 700);
    return () => clearTimeout(timer);
  }, [stale]);
  const { player, team, state, price } = now;
  const sold = state === "sold" || state === "retained";
  const c = sold
    ? {
        ink: "#ffffff",
        dim: "#ceeee5",
        accent: "#ffe082",
        base: "#042d2d",
        end: "#0e5a4a",
      }
    : {
        ...(dark
          ? {
              ink: "#f6fbff",
              dim: "#bdcfe9",
              accent: "#71d7ff",
              base: "#081730",
              end: "#16365a",
            }
          : {
              ink: "#10213c",
              dim: "#435875",
              accent: "#0756b5",
              base: "#f4f8ff",
              end: "#dcecff",
            }),
        ...(state === "unsold" && { accent: dark ? "#ffab96" : "#ae3b2b" }),
      };
  if (old && state !== "waiting") c.accent = c.dim;
  const { colors } = useTheme();
  // Before the first measurement, about as wide as the page.
  const screen = useWindowDimensions().width;
  const width = box.width || Math.min(screen, 780) - 32;
  const { height } = box;
  const split = width * 0.45;
  const uri = image(player?.photoUrl);
  const own = uri && bad !== uri;
  const figure =
    state === "waiting"
      ? room.teams.length + " teams"
      : price == null
        ? "Unsold"
        : pts(price).replace(" pts", "");
  // A long price gets smaller letters, so it always fits.
  const size = Math.min(47, (width * 0.5) / (figure.length * 0.52 + 0.8));
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={[
        now.eyebrow,
        // Not repeated aloud with every bid.
        player &&
          player.name + ", " + (state === "bid" ? player.category : now.set),
        now.role,
        price != null && price + " points",
        now.leader,
        now.sub + " " + now.next,
      ]
        .filter(Boolean)
        .join(". ")}
      onLayout={(e) => measure(e.nativeEvent.layout)}
      style={{
        minHeight: 158,
        flexDirection: "row",
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.line,
        overflow: "hidden",
        backgroundColor: c.base,
      }}
    >
      <Svg
        width={split}
        height={height}
        style={{ position: "absolute" }}
        aria-hidden
      >
        <Defs>
          <LinearGradient id={id + "p"} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#08275b" />
            <Stop offset="0.6" stopColor="#1662b4" />
            <Stop offset="1" stopColor="#0f3156" />
          </LinearGradient>
        </Defs>
        <Rect width={split} height={height} fill={`url(#${id}p)`} />
      </Svg>
      <Picture
        source={
          own ? { uri } : drawing(player?.playingRole ?? player?.category)
        }

        contentFit={own ? "cover" : "contain"}
        contentPosition={own ? { left: "50%", top: "28%" } : "bottom"}
        onError={() => uri && fail(uri)}
        style={{
          position: "absolute",
          width: split,
          height,
          opacity: old && state !== "waiting" ? 0.35 : 1,
        }}
      />
      <View style={{ width: "45%", justifyContent: "flex-end" }}>
        <Svg
          width={split}
          height={76}
          style={{ position: "absolute", bottom: 0 }}
          aria-hidden
        >
          <Defs>
            <LinearGradient id={id + "s"} x1="0" y1="1" x2="0" y2="0">
              <Stop offset="0" stopColor="#03132c" stopOpacity="0.96" />
              <Stop offset="0.6" stopColor="#02132a" stopOpacity="0.82" />
              <Stop offset="1" stopColor="#02132a" stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect width={split} height={76} fill={`url(#${id}s)`} />
        </Svg>
        <View
          style={{ paddingLeft: 12, paddingRight: "12%", paddingBottom: 6 }}
        >
          <Txt
            weight="bold"
            size={12.5}
            color="#a1ecff"
            style={{ textTransform: "uppercase" }}
          >
            {now.set}
          </Txt>
          <Txt
            weight="bold"
            size={17}
            color="#ffffff"
            style={{ letterSpacing: -0.5 }}
          >
            {player?.name ?? "Up next"}
          </Txt>
          {!!now.role && (
            <Txt weight="strong" size={12.5} color="#dcecff">
              {now.role}
            </Txt>
          )}
        </View>
      </View>
      {/* The slanted edge belongs to this side, over the picture. */}
      <Svg
        width={width}
        height={height}
        style={{ position: "absolute" }}
        aria-hidden
      >
        <Defs>
          <RadialGradient id={id + "q"} cx="95%" cy="45%" rx="70%" ry="75%">
            <Stop offset="0" stopColor={c.end} />
            <Stop offset="1" stopColor={c.base} />
          </RadialGradient>
        </Defs>
        <Polygon
          points={`${split},0 ${width},0 ${width},${height} ${split * 0.9},${height}`}
          fill={`url(#${id}q)`}
        />
      </Svg>
      <View
        style={{
          width: "55%",
          justifyContent: "center",
          paddingLeft: 4,
          paddingRight: 14,
          paddingVertical: 12,
        }}
      >
        <Kicker color={c.accent} spacing={0.25}>
          {now.eyebrow}
        </Kicker>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            marginTop: 6,
          }}
        >
          {team && (
            <Mark
              name={team.name}
              logo={team.logoUrl}
              index={room.teams.indexOf(team)}
              size={24}
            />
          )}
          <Txt
            weight="bold"
            color={c.ink}
            size={16}
            style={{ flex: 1, letterSpacing: -0.5 }}
          >
            {now.leader}
          </Txt>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            gap: 4,
            marginTop: 4,
          }}
        >
          <Txt
            weight="figure"
            size={size}
            color={c.accent}
            allowFontScaling={false}
          >
            {figure}
          </Txt>
          {state !== "waiting" && price != null && (
            <Txt weight="strong" size={13} color={c.ink}>
              pts
            </Txt>
          )}
        </View>
        {!brief && (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              columnGap: 6,
              marginTop: 3,
              paddingTop: 5,
              borderTopWidth: 1,
              borderTopColor: c.accent,
            }}
          >
            <Txt size={12.5} color={c.dim}>
              {now.sub}
            </Txt>
            <Txt size={12.5} weight="bold" color={c.ink}>
              {now.next}
            </Txt>
          </View>
        )}
      </View>
    </View>
  );
}

function Recap({ room }: { room: Room }) {
  const { colors } = useTheme();
  const { sales, kept, unsold, spend } = totals(room);
  const ranks = sales.length
    ? sales
    : [...kept].sort((a, b) => b.price! - a.price!);
  return (
    <View
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.line,
        overflow: "hidden",
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ padding: 18, backgroundColor: "#0a479b", gap: 8 }}>
        <Kicker color="#96eaff" spacing={0.25}>
          Auction complete
        </Kicker>
        <Txt weight="bold" size={12.5} color="#ffffff">
          TOTAL SPEND
        </Txt>
        <Txt weight="figure" size={46} color="#ffffff">
          {pts(spend).replace(" pts", "")}{" "}
          <Txt weight="strong" size={14} color="#ffffff">
            pts
          </Txt>
        </Txt>
        <View style={{ flexDirection: "row", gap: 28 }}>
          {[
            [sales.length, "Sold"],
            [kept.length, "Retained"],
            [unsold, "Unsold"],
          ].map(([n, label]) => (
            <View key={label} accessible>
              <Txt weight="figure" size={24} color="#ffffff">
                {n}
              </Txt>
              <Txt size={12.5} color="#d5e8ff">
                {label}
              </Txt>
            </View>
          ))}
        </View>
      </View>
      <View style={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Trophy size={18} color={colors.accent} />
          <Txt kind="card" accessibilityRole="header">
            {!sales.length && ranks.length
              ? "Retained players"
              : "Top purchases"}
          </Txt>
        </View>
        {!ranks.length && <Txt tone="dim">All purses intact</Txt>}
        {ranks.slice(0, 3).map((p, i) => {
          const team = teamFor(room, p.teamId)!;
          return (
            <View
              key={p.id}
              accessible
              style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
            >
              <Txt weight="figure" size={18} tone="dim">
                {"0" + (i + 1)}
              </Txt>
              <Mark
                name={team.name}
                logo={team.logoUrl}
                index={room.teams.indexOf(team)}
              />
              <View style={{ flex: 1 }}>
                <Txt kind="card">{p.name}</Txt>
                <Txt kind="helper" tone="dim">
                  {p.status === "retained" ? "Retained · " : ""}
                  {team.name}
                </Txt>
              </View>
              <Txt kind="card" tone="accent">
                {pts(p.price!)}
              </Txt>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1);
function Line({
  title,
  detail,
  value,
  mark,
}: {
  title: string;
  detail?: string;
  value: string;
  mark?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      {mark}
      <View style={{ flex: 1 }}>
        <Txt kind="nav">{title}</Txt>
        {!!detail && (
          <Txt kind="helper" tone="dim">
            {detail}
          </Txt>
        )}
      </View>
      <Txt kind="card" tone="accent">
        {value}
      </Txt>
    </View>
  );
}
function Ledger({ room }: { room: Room }) {
  const { colors } = useTheme();
  const current = room.finished ? [] : display(room).bids;
  const previous = room.history
    .filter((e) => e.action === "bid")
    .slice(current.length);
  const crest = (id: string | null) => {
    const team = teamFor(room, id);
    return (
      team && (
        <Mark
          name={team.name}
          logo={team.logoUrl}
          index={room.teams.indexOf(team)}
          size={28}
        />
      )
    );
  };
  const bids = (entries: typeof current) =>
    entries.map((b) => (
      <Line
        key={b.version}
        mark={crest(b.teamId)}
        title={teamFor(room, b.teamId)?.name ?? ""}
        detail={room.players.find((p) => p.id === b.playerId)?.name}
        value={pts(b.amount!)}
      />
    ));
  const inPool = (status: string) =>
    room.players.filter((p) => p.status === status).length;
  const pool = `${inPool("available")} available · ${inPool("unsold")} unsold`;
  const earlier =
    (room.finished ? "Bid history" : "Earlier bids") + " · " + previous.length;
  return (
    <>
      {!room.finished && (
        <Section title="Latest bids">
          <View style={{ borderTopWidth: 1, borderTopColor: colors.line }}>
            {current.length ? (
              bids(current)
            ) : (
              <Txt kind="helper" tone="dim" style={{ paddingVertical: 12 }}>
                Confirmed bids for this lot will appear here.
              </Txt>
            )}
          </View>
        </Section>
      )}
      <Section title="Team purses">
        {room.teams.map((team) => {
          const squad = room.players.filter((p) => p.teamId === team.id);
          return (
            <Fold
              key={team.id}
              label={`${team.name}, ${squad.length} in squad, ${pts(team.remaining)}`}
              head={
                <>
                  {crest(team.id)}
                  <View style={{ flex: 1 }}>
                    <Txt kind="card">{team.name}</Txt>
                    <Txt kind="helper" tone="dim">
                      {squad.length} in squad
                    </Txt>
                  </View>
                  <Txt kind="card" tone="accent">
                    {pts(team.remaining)}
                  </Txt>
                </>
              }
            >
              {squad.map((p) => (
                <View
                  key={p.id}
                  style={{ flexDirection: "row", alignItems: "center" }}
                >
                  <View style={{ flex: 1 }}>
                    <Line
                      title={p.name}
                      detail={capital(p.status)}
                      value={pts(p.price!)}
                    />
                  </View>
                  <ShareButton
                    compact
                    about={p.name}
                    path={"/auction/" + room.id}
                    card={() => ({
                      kind: "sale",
                      file: slug(p.name, "auction"),
                      label: "Auction",
                      context: room.name,
                      name: p.name,
                      team: team.name,
                      price: number.format(p.price!),
                      note: p.status === "retained" ? "Retained by" : "Sold to",
                    })}
                  />
                </View>
              ))}
              {!squad.length && (
                <Txt kind="helper" tone="dim">
                  No players assigned yet.
                </Txt>
              )}
            </Fold>
          );
        })}
      </Section>
      <Section title="Player pool">
        <Fold label={pool} head={<Txt kind="card">{pool}</Txt>}>
          {room.players.map((p) => (
            <Line
              key={p.id}
              title={p.name}
              detail={p.category}
              value={capital(p.status)}
            />
          ))}
        </Fold>
        {previous.length > 0 && (
          <Fold label={earlier} head={<Txt kind="card">{earlier}</Txt>}>
            {bids(previous)}
          </Fold>
        )}
      </Section>
    </>
  );
}
