import { useMemo, useState, type ReactNode } from "react";
import {
  useWindowDimensions,
  View,
  type GestureResponderEvent,
} from "react-native";
import Svg, {
  Circle,
  G,
  Line,
  Path,
  Polyline,
  Rect,
  Text as Letters,
} from "react-native-svg";
import {
  analyse,
  marks,
  ratePoints,
  scorePoints,
  shotNames,
  shots,
  ticks,
  type InningsAnalysis,
  type Match,
  type Setup,
} from "./shared";
import { useTheme } from "./theme";
import { Table, Txt } from "./ui";
import { plural } from "./words";

// Team colours keep one meaning in every chart: batting first, batting second.
const useSides = () =>
  useTheme().dark ? ["#3f8fe8", "#d9701f"] : ["#1f6fd1", "#c8590a"];
const box = { top: 14, right: 14, bottom: 34, left: 38 };
const small = "GoogleSansFlex_500Medium";

type Tip = {
  x: number;
  y: number;
  lines: { side?: number; name: string; value?: string }[];
};
// A drawing as wide as the page. A finger on it asks for the nearest value,
// which stays after the finger leaves.
function Plot({
  height,
  label,
  yTicks,
  xs,
  point,
  tip,
  children,
}: {
  height: number;
  label: string;
  yTicks: number[];
  xs: (width: number) => { at: number; label: number }[];
  point: (x: number, width: number) => void;
  tip: (width: number) => Tip | undefined;
  children: (width: number) => ReactNode;
}) {
  const { colors } = useTheme();
  const sides = useSides();
  const screen = Math.min(useWindowDimensions().width, 780) - 32;
  const [measured, measure] = useState(0);
  const width = Math.max(220, Math.round(measured || screen));
  const y = up(height, yTicks);
  const ask = (e: GestureResponderEvent) =>
    point(e.nativeEvent.locationX, width);
  const shown = tip(width);
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout.width)}
      style={{ marginTop: 8 }}
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        onStartShouldSetResponder={() => true}
        onResponderGrant={ask}
        onResponderMove={ask}
      >
        <Svg width={width} height={height} pointerEvents="none">
          {yTicks.map((t) => (
            <G key={t}>
              <Line
                x1={box.left}
                x2={width - box.right}
                y1={y(t)}
                y2={y(t)}
                stroke={t === 0 ? colors.dim : colors.line}
              />
              <Letters
                x={box.left - 8}
                y={y(t) + 4}
                textAnchor="end"
                fill={colors.dim}
                fontFamily={small}
                fontSize={12}
              >
                {String(t)}
              </Letters>
            </G>
          ))}
          {xs(width).map(({ at, label }) => (
            <Letters
              key={label}
              x={at}
              y={height - 14}
              textAnchor="middle"
              fill={colors.dim}
              fontFamily={small}
              fontSize={12}
            >
              {String(label)}
            </Letters>
          ))}
          {children(width)}
        </Svg>
      </View>
      {shown && (
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          style={{
            position: "absolute",
            left: Math.min(width - 168, Math.max(0, shown.x - 84)),
            bottom: height - shown.y + 12,
            width: 168,
            alignItems: "center",
          }}
        >
          <View
            style={{
              gap: 3,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 11,
              backgroundColor: colors.ink,
            }}
          >
            {shown.lines.map((l, i) => (
              <View
                key={i}
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  columnGap: 6,
                }}
              >
                {l.side !== undefined && <Swatch color={sides[l.side]} />}
                <Txt kind="caption" color={colors.page}>
                  {l.name}
                </Txt>
                {!!l.value && (
                  <Txt kind="caption" weight="bold" color={colors.page}>
                    {l.value}
                  </Txt>
                )}
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}
const up = (height: number, yTicks: number[]) => (v: number) =>
  height -
  box.bottom -
  (v / yTicks[yTicks.length - 1]) * (height - box.top - box.bottom);
const Swatch = ({ color }: { color: string }) => (
  <View
    style={{ width: 12, height: 4, borderRadius: 2, backgroundColor: color }}
  />
);

type Series = {
  side: number;
  name: string;
  points: { x: number; y: number; out?: boolean; note: string }[];
};
function Lines({
  series,
  last,
  label,
}: {
  series: Series[];
  last: number;
  label: string;
}) {
  const { colors } = useTheme();
  const sides = useSides();
  const [at, choose] = useState<number>();
  const height = 260;
  const yTicks = ticks(
    Math.max(1, ...series.flatMap((s) => s.points.map((p) => p.y))),
  );
  const y = up(height, yTicks);
  const across = (width: number) => (v: number) =>
    box.left + (v / last) * (width - box.left - box.right);
  const stops = [
    ...new Set(series.flatMap((s) => s.points.map((p) => p.x))),
  ].sort((a, b) => a - b);
  const found =
    at === undefined
      ? []
      : series.flatMap((s) => {
          const point = s.points.filter((p) => p.x === at).at(-1);
          return point ? [{ ...s, point }] : [];
        });
  return (
    <Plot
      {...{ height, label, yTicks }}
      xs={(width) =>
        marks(last, width).map((label) => ({
          label,
          at: across(width)(label),
        }))
      }
      point={(left, width) => {
        const value =
          ((left - box.left) / (width - box.left - box.right)) * last;
        choose(
          stops.reduce((a, b) =>
            Math.abs(b - value) < Math.abs(a - value) ? b : a,
          ),
        );
      }}
      tip={(width) =>
        found.length
          ? {
              x: across(width)(at!),
              y: Math.min(...found.map((s) => y(s.point.y))),
              lines: found.map((s) => ({
                side: s.side,
                name: s.name,
                value: s.point.note,
              })),
            }
          : undefined
      }
    >
      {(width) => {
        const x = across(width);
        return (
          <>
            {found.length > 0 && (
              <Line
                x1={x(at!)}
                x2={x(at!)}
                y1={box.top}
                y2={height - box.bottom}
                stroke={colors.dim}
                strokeDasharray="3 3"
              />
            )}
            {series.map((s) => (
              <G key={s.side}>
                <Polyline
                  points={s.points.map((p) => x(p.x) + "," + y(p.y)).join(" ")}
                  fill="none"
                  stroke={sides[s.side]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {s.points.map(
                  (p, i) =>
                    p.out && (
                      <Circle
                        key={i}
                        cx={x(p.x)}
                        cy={y(p.y)}
                        r={4.5}
                        fill={colors.surface}
                        stroke={sides[s.side]}
                        strokeWidth={2.5}
                      />
                    ),
                )}
              </G>
            ))}
            {found.map((s) => (
              <Circle
                key={s.side}
                cx={x(s.point.x)}
                cy={y(s.point.y)}
                r={5}
                fill={sides[s.side]}
                stroke={colors.surface}
                strokeWidth={2}
              />
            ))}
          </>
        );
      }}
    </Plot>
  );
}

function Manhattan({
  innings,
  name,
  field,
  last,
  top,
}: {
  innings: InningsAnalysis;
  name: string;
  field: string[];
  last: number;
  top: number;
}) {
  const { colors } = useTheme();
  const color = useSides()[innings.side];
  const [at, choose] = useState<number>();
  const height = 200;
  const yTicks = ticks(top);
  const y = up(height, yTicks);
  const band = (width: number) => (width - box.left - box.right) / last;
  const x = (over: number, width: number) =>
    box.left + band(width) * (over - 0.5);
  const active = innings.overs.find((o) => o.over === at);
  return (
    <Plot
      {...{ height, yTicks }}
      label={
        name + " runs per over: " + innings.overs.map((o) => o.runs).join(", ")
      }
      xs={(width) =>
        marks(last, width).map((label) => ({ label, at: x(label, width) }))
      }
      point={(left, width) =>
        choose(Math.ceil((left - box.left) / band(width)))
      }
      tip={(width) =>
        active && {
          x: x(active.over, width),
          y: y(active.runs) - 6,
          lines: [
            { name: "Over " + active.over, value: plural(active.runs, "run") },
            {
              name: field[active.bowler],
              value: active.wickets
                ? plural(active.wickets, "wicket")
                : undefined,
            },
          ],
        }
      }
    >
      {(width) => {
        const bar = Math.min(24, Math.max(2, band(width) - 2));
        return innings.overs.map((o) => {
          const h = y(0) - y(o.runs),
            r = Math.min(4, bar / 2, h);
          const left = x(o.over, width) - bar / 2;
          return (
            <G key={o.over}>
              <Path
                d={`M${left},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${h - r}z`}
                fill={color}
                fillOpacity={active && active !== o ? 0.75 : 1}
              />
              {Array.from({ length: Math.min(o.wickets, 3) }, (_, i) => (
                <Circle
                  key={i}
                  cx={x(o.over, width)}
                  cy={Math.max(6, y(o.runs) - 8 - i * 10)}
                  r={4}
                  fill={colors.surface}
                  stroke={color}
                  strokeWidth={2.5}
                />
              ))}
            </G>
          );
        });
      }}
    </Plot>
  );
}

// Seen from behind the bowler's arm, for a right-handed batter.
function Wagon({ innings }: { innings: InningsAnalysis }) {
  const { colors } = useTheme();
  const color = useSides()[innings.side];
  const { zones, recorded, possible } = innings.wagon;
  const max = Math.max(1, ...shots.map((s) => zones[s].runs));
  const at = (turn: number, r: number) => {
    const a = ((turn - 90) * Math.PI) / 180;
    return [160 + r * Math.cos(a), 160 + r * Math.sin(a)] as const;
  };
  return (
    <>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={
          "Runs by direction: " +
          shots
            .map(
              (s) =>
                shotNames[s] +
                " " +
                zones[s].runs +
                " from " +
                plural(zones[s].shots, "shot"),
            )
            .join(", ")
        }
        style={{
          width: "100%",
          maxWidth: 380,
          aspectRatio: 1,
          alignSelf: "center",
          marginVertical: 8,
        }}
      >
        <Svg width="100%" height="100%" viewBox="0 0 320 320">
          {shots.map((s, i) => {
            const a = at(i * 45, 150),
              b = at((i + 1) * 45, 150),
              c = at((i + 0.5) * 45, 104);
            return (
              <G key={s}>
                <Path
                  d={`M160,160L${a}A150,150 0 0 1 ${b}Z`}
                  fill={color}
                  fillOpacity={(0.55 * zones[s].runs) / max}
                  stroke={colors.dim}
                />
                <Letters
                  x={c[0]}
                  y={c[1] - 3}
                  textAnchor="middle"
                  fill={colors.ink}
                  fontFamily="GoogleSansFlexCondensed_700Bold"
                  fontSize={19}
                >
                  {String(zones[s].runs)}
                </Letters>
                <Letters
                  x={c[0]}
                  y={c[1] + 13}
                  textAnchor="middle"
                  fill={colors.ink}
                  fontFamily={small}
                  fontSize={11}
                >
                  {shotNames[s]}
                </Letters>
              </G>
            );
          })}
          <Rect
            x={154}
            y={142}
            width={12}
            height={36}
            rx={2}
            fill={colors.surface}
            stroke={colors.dim}
          />
        </Svg>
      </View>
      <Txt kind="helper" tone="dim">
        {recorded} of {plural(possible, "shot")} recorded. Drawn for a
        right-handed batter.
      </Txt>
    </>
  );
}

function Part({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <View style={{ marginTop: 32 }}>
      <Txt kind="card" accessibilityRole="header" style={{ marginBottom: 4 }}>
        {title}
      </Txt>
      {!!note && (
        <Txt kind="helper" tone="dim">
          {note}
        </Txt>
      )}
      {children}
    </View>
  );
}
function Legend({
  innings,
  setup,
  wickets,
}: {
  innings: InningsAnalysis[];
  setup: Setup;
  wickets?: boolean;
}) {
  const { colors } = useTheme();
  const sides = useSides();
  const item = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 7,
  };
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        rowGap: 4,
        columnGap: 18,
        marginTop: 8,
      }}
    >
      {innings.map((i) => (
        <View key={i.side} style={item}>
          <Swatch color={sides[i.side]} />
          <Txt kind="nav">{setup.teams[i.side].name}</Txt>
        </View>
      ))}
      {wickets && (
        <View style={item}>
          <View
            style={{
              width: 11,
              height: 11,
              borderRadius: 6,
              borderWidth: 2.5,
              borderColor: colors.dim,
            }}
          />
          <Txt kind="nav">Wicket</Txt>
        </View>
      )}
    </View>
  );
}

function Now({
  label,
  value,
  note = "",
}: {
  label: string;
  value: string | number;
  note?: string;
}) {
  return (
    <View accessible accessibilityLabel={`${label} ${value} ${note}`.trim()}>
      <Txt kind="helper" tone="dim">
        {label}
      </Txt>
      <Txt weight="figure" size={33.6}>
        {value}
        {!!note && (
          <Txt kind="helper" tone="dim">
            {" " + note}
          </Txt>
        )}
      </Txt>
    </View>
  );
}

function Stands({
  innings,
  setup,
}: {
  innings: InningsAnalysis;
  setup: Setup;
}) {
  const color = useSides()[innings.side];
  const most = Math.max(1, ...innings.partnerships.map((p) => p.runs));
  return (
    <View style={{ gap: 14, marginTop: 10 }}>
      {innings.partnerships.map((p, n) => {
        const names = p.batters
          .map((b) => setup.teams[innings.side].players[b.slot] + " " + b.runs)
          .join(", ");
        const balls = plural(p.balls, "ball");
        return (
          <View
            key={n}
            accessible
            accessibilityLabel={`${names}. ${p.runs}${p.unbroken ? " not out" : ""}, ${balls}`}
          >
            <View style={{ flexDirection: "row", gap: 14 }}>
              <Txt kind="nav" style={{ flex: 1 }}>
                {names}
              </Txt>
              <Txt kind="nav" weight="bold">
                {p.runs}
                {p.unbroken ? "*" : ""}{" "}
                <Txt kind="helper" tone="dim">
                  ({balls})
                </Txt>
              </Txt>
            </View>
            <View
              style={{
                width: `${(100 * p.runs) / most}%`,
                minWidth: 2,
                height: 8,
                marginTop: 6,
                borderTopRightRadius: 4,
                borderBottomRightRadius: 4,
                backgroundColor: color,
              }}
            />
          </View>
        );
      })}
    </View>
  );
}

export function Analysis({ match }: { match: Match }) {
  const { setup, changes } = match;
  const { innings: all, chase } = useMemo(
    () => analyse(setup, changes),
    [setup, changes],
  );
  const innings = all.filter((i) => i.overs.length);
  if (!innings.length)
    return (
      <Txt kind="note" tone="dim">
        Analysis starts with the first ball.
      </Txt>
    );
  const name = (i: InningsAnalysis) => setup.teams[i.side].name;
  const last = Math.max(1, ...innings.map((i) => i.overs.length));
  const top = Math.max(...innings.flatMap((i) => i.overs.map((o) => o.runs)));
  const projected = innings[0].projected;
  const rated = innings.map((i) => ({
    side: i.side,
    name: name(i),
    points: ratePoints(i),
  }));
  const directions = innings.filter((i) => i.wagon.recorded);
  return (
    <View>
      {(chase || projected !== null) && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            rowGap: 14,
            columnGap: 24,
            marginTop: 24,
          }}
        >
          {chase ? (
            <>
              <Now label="Target" value={chase.target} />
              <Now
                label="Still needed"
                value={chase.needed}
                note={"from " + plural(chase.ballsLeft, "ball")}
              />
              <Now
                label="Required run rate"
                value={chase.required?.toFixed(2) ?? "–"}
              />
            </>
          ) : (
            <Now
              label="Projected score"
              value={projected!}
              note="at the current run rate"
            />
          )}
        </View>
      )}
      <Part title="Score by over" note="Runs scored as each over is bowled.">
        <Legend innings={innings} setup={setup} wickets />
        <Lines
          last={last}
          label={
            "Score progression. " +
            innings
              .map((i) => name(i) + " " + i.runs + " for " + i.wickets)
              .join(", ")
          }
          series={innings.map((i) => ({
            side: i.side,
            name: name(i),
            points: scorePoints(i),
          }))}
        />
      </Part>
      {innings.map((i) => (
        <Part
          key={i.side}
          title={"Runs per over, " + name(i)}
          note="Dots mark wickets."
        >
          <Manhattan
            innings={i}
            name={name(i)}
            field={setup.teams[1 - i.side].players}
            {...{ last, top }}
          />
        </Part>
      ))}
      {rated.some((s) => s.points.length > 1) && (
        <Part title="Run rate" note="Average runs per over after each over.">
          <Legend innings={innings} setup={setup} />
          <Lines
            last={last}
            series={rated}
            label={
              "Run rate. " +
              rated
                .map((s) => s.name + " " + (s.points.at(-1)?.note ?? "none"))
                .join(", ")
            }
          />
        </Part>
      )}
      {innings.map((i) => (
        <Part key={i.side} title={"Partnerships, " + name(i)}>
          <Stands innings={i} setup={setup} />
        </Part>
      ))}
      {directions.map((i) => (
        <Part key={i.side} title={"Shot directions, " + name(i)}>
          <Wagon innings={i} />
        </Part>
      ))}
      {!directions.length && (
        <Part title="Shot directions">
          <Txt kind="helper" tone="dim">
            No shot directions were recorded for this match.
          </Txt>
        </Part>
      )}
      {innings.map((i) => (
        <Part key={i.side} title={"Over summary, " + name(i)}>
          <Table
            caption="Over and bowler"
            columns={[
              ["Runs", 36],
              ["Wkts", 38],
              ["Score", 54],
              ["Rate", 48],
            ]}
            rows={i.overs.map((o) => {
              const bowler = setup.teams[1 - i.side].players[o.bowler];
              return {
                key: String(o.over),
                name: "Over " + o.over + ", " + bowler,
                title: (
                  <Txt kind="caption" weight="strong">
                    {o.over} · {bowler}
                  </Txt>
                ),
                cells: [
                  String(o.runs),
                  String(o.wickets),
                  o.total + "/" + o.fallen,
                  o.legal ? ((o.total * 6) / o.legal).toFixed(2) : "–",
                ],
              };
            })}
          />
        </Part>
      ))}
    </View>
  );
}
