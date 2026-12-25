import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  shots,
  type Match,
  type Setup,
  type Shot,
} from "../../../packages/contracts/src/quick";
import {
  analyse,
  type InningsAnalysis,
} from "../../../packages/contracts/src/stats";
import { DataTable } from "./ui";
import "./stats.css";

export const shotNames: Record<Shot, string> = {
  fineLeg: "Fine leg",
  squareLeg: "Square leg",
  midwicket: "Midwicket",
  longOn: "Long on",
  longOff: "Long off",
  cover: "Cover",
  point: "Point",
  third: "Third",
};
const overs = (balls: number) => Math.floor(balls / 6) + "." + (balls % 6);
const plural = (n: number, word: string) =>
  n + " " + word + (n === 1 ? "" : "s");

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, measure] = useState(560);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      measure(Math.max(220, Math.round(entry.contentRect.width))),
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
function ticks(max: number) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  const step = steps.find((s) => max / s <= 5) ?? 1000;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
function marks(last: number, width: number) {
  const room = Math.max(2, Math.floor(width / 44));
  const step = [1, 2, 5, 10].find((s) => last / s <= room) ?? 10;
  return Array.from(
    { length: Math.floor(last / step) },
    (_, i) => step * (i + 1),
  );
}
const box = { top: 14, right: 14, bottom: 34, left: 38 };

function Axes({
  width,
  height,
  yTicks,
  y,
  xs,
}: {
  width: number;
  height: number;
  yTicks: number[];
  y: (v: number) => number;
  xs: { at: number; label: number }[];
}) {
  return (
    <g className="st-axis">
      {yTicks.map((t) => (
        <g key={t}>
          <line
            x1={box.left}
            x2={width - box.right}
            y1={y(t)}
            y2={y(t)}
            data-base={t === 0 || undefined}
          />
          <text x={box.left - 8} y={y(t) + 4} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      {xs.map(({ at, label }) => (
        <text key={label} x={at} y={height - 14} textAnchor="middle">
          {label}
        </text>
      ))}
    </g>
  );
}
type Tip = { x: number; y: number; body: ReactNode };
function Tooltip({ tip, width }: { tip?: Tip; width: number }) {
  if (!tip) return null;
  return (
    <div
      className="st-tip"
      aria-hidden
      style={{
        left: Math.min(width - 84, Math.max(84, tip.x)),
        top: tip.y,
      }}
    >
      {tip.body}
    </div>
  );
}

// A finger always leaves after a tap. Keep the value it asked for.
const leave = (e: PointerEvent) => e.pointerType !== "touch";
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
  const [ref, width] = useWidth();
  const [at, hover] = useState<number>();
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    const value =
      ((e.clientX - left - box.left) / (width - box.left - box.right)) * last;
    hover(
      stops.reduce((a, b) =>
        Math.abs(b - value) < Math.abs(a - value) ? b : a,
      ),
    );
  };
  const height = 260;
  const yTicks = ticks(
    Math.max(1, ...series.flatMap((s) => s.points.map((p) => p.y))),
  );
  const x = (v: number) =>
    box.left + (v / last) * (width - box.left - box.right);
  const y = (v: number) =>
    height -
    box.bottom -
    (v / yTicks.at(-1)!) * (height - box.top - box.bottom);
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
    <div className="st-plot" ref={ref}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(e) => leave(e) && hover(undefined)}
      >
        <Axes
          {...{ width, height, yTicks, y }}
          xs={marks(last, width).map((label) => ({ label, at: x(label) }))}
        />
        {at !== undefined && (
          <line
            className="st-cross"
            x1={x(at)}
            x2={x(at)}
            y1={box.top}
            y2={height - box.bottom}
          />
        )}
        {series.map((s) => (
          <g key={s.side} data-side={s.side} className="st-line">
            <polyline
              points={s.points.map((p) => x(p.x) + "," + y(p.y)).join(" ")}
            />
            {s.points.map(
              (p, i) =>
                p.out && <circle key={i} cx={x(p.x)} cy={y(p.y)} r="4.5" />,
            )}
          </g>
        ))}
        {found.map((s) => (
          <circle
            key={s.side}
            className="st-dot"
            data-side={s.side}
            cx={x(s.point.x)}
            cy={y(s.point.y)}
            r="5"
          />
        ))}
      </svg>
      <Tooltip
        width={width}
        tip={
          found.length
            ? {
                x: x(at!),
                y: Math.min(...found.map((s) => y(s.point.y))),
                body: found.map((s) => (
                  <span key={s.side}>
                    <i data-side={s.side} />
                    {s.name} <b>{s.point.note}</b>
                  </span>
                )),
              }
            : undefined
        }
      />
    </div>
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
  const [ref, width] = useWidth();
  const [at, hover] = useState<number>();
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    hover(Math.ceil((e.clientX - left - box.left) / band));
  };
  const height = 200;
  const yTicks = ticks(top);
  const band = (width - box.left - box.right) / last;
  const bar = Math.min(24, Math.max(2, band - 2));
  const y = (v: number) =>
    height -
    box.bottom -
    (v / yTicks.at(-1)!) * (height - box.top - box.bottom);
  const x = (over: number) => box.left + band * (over - 0.5);
  const active = innings.overs.find((o) => o.over === at);
  return (
    <div className="st-plot" ref={ref}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={
          name +
          " runs per over: " +
          innings.overs.map((o) => o.runs).join(", ")
        }
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(e) => leave(e) && hover(undefined)}
      >
        <Axes
          {...{ width, height, yTicks, y }}
          xs={marks(last, width).map((label) => ({ label, at: x(label) }))}
        />
        {innings.overs.map((o) => {
          const h = y(0) - y(o.runs),
            r = Math.min(4, bar / 2, h);
          const left = x(o.over) - bar / 2;
          return (
            <g key={o.over} data-side={innings.side} className="st-bar">
              <path
                data-active={at === o.over || undefined}
                d={`M${left},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${h - r}z`}
              />
              {Array.from({ length: Math.min(o.wickets, 3) }, (_, i) => (
                <circle
                  key={i}
                  cx={x(o.over)}
                  cy={Math.max(6, y(o.runs) - 8 - i * 10)}
                  r="4"
                />
              ))}
            </g>
          );
        })}
      </svg>
      <Tooltip
        width={width}
        tip={
          active && {
            x: x(active.over),
            y: y(active.runs) - 6,
            body: (
              <>
                <span>
                  Over {active.over} <b>{plural(active.runs, "run")}</b>
                </span>
                <span>
                  {field[active.bowler]}
                  {active.wickets > 0 && (
                    <b>{plural(active.wickets, "wicket")}</b>
                  )}
                </span>
              </>
            ),
          }
        }
      />
    </div>
  );
}

// Seen from behind the bowler's arm, for a right-handed batter.
function Wagon({ innings }: { innings: InningsAnalysis }) {
  const { zones, recorded, possible } = innings.wagon;
  const max = Math.max(1, ...shots.map((s) => zones[s].runs));
  const at = (turn: number, r: number) => {
    const a = ((turn - 90) * Math.PI) / 180;
    return [160 + r * Math.cos(a), 160 + r * Math.sin(a)] as const;
  };
  return (
    <div className="st-wagon">
      <svg
        viewBox="0 0 320 320"
        role="img"
        aria-label={
          "Runs by direction: " +
          shots.map((s) => shotNames[s] + " " + zones[s].runs).join(", ")
        }
      >
        {shots.map((s, i) => {
          const a = at(i * 45, 150),
            b = at((i + 1) * 45, 150),
            c = at((i + 0.5) * 45, 104);
          return (
            <g key={s}>
              <path
                className="st-zone"
                data-side={innings.side}
                d={`M160,160L${a}A150,150 0 0 1 ${b}Z`}
                style={{ fillOpacity: (0.55 * zones[s].runs) / max }}
              >
                <title>
                  {shotNames[s] +
                    ": " +
                    plural(zones[s].runs, "run") +
                    " from " +
                    plural(zones[s].shots, "shot")}
                </title>
              </path>
              <text x={c[0]} y={c[1] - 3} textAnchor="middle">
                {zones[s].runs}
              </text>
              <text
                className="st-place"
                x={c[0]}
                y={c[1] + 13}
                textAnchor="middle"
              >
                {shotNames[s]}
              </text>
            </g>
          );
        })}
        <rect
          className="st-pitch"
          x="154"
          y="142"
          width="12"
          height="36"
          rx="2"
        />
      </svg>
      <p className="qc-meta">
        {recorded} of {plural(possible, "shot")} recorded. Drawn for a
        right-handed batter.
      </p>
    </div>
  );
}

function Panel({
  title,
  note,
  wide = false,
  children,
}: {
  title: string;
  note?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="st-panel" data-wide={wide || undefined}>
      <h3>{title}</h3>
      {note && <p className="qc-meta">{note}</p>}
      {children}
    </section>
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
  return (
    <div className="st-legend">
      {innings.map((i) => (
        <span key={i.side}>
          <i data-side={i.side} />
          {setup.teams[i.side].name}
        </span>
      ))}
      {wickets && (
        <span>
          <i data-wicket />
          Wicket
        </span>
      )}
    </div>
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
    return <p className="qc-meta">Analysis starts with the first ball.</p>;
  const name = (i: InningsAnalysis) => setup.teams[i.side].name;
  const last = Math.max(1, ...innings.map((i) => i.overs.length));
  const top = Math.max(...innings.flatMap((i) => i.overs.map((o) => o.runs)));
  const projected = innings[0].projected;
  const rated = innings.map((i) => ({
    side: i.side,
    name: name(i),
    // The first ball of an over has no fair rate, so use completed totals.
    points: i.overs
      .filter((o) => o.legal > 0)
      .map((o) => {
        const rate = (o.total * 6) / o.legal;
        return { x: o.legal / 6, y: rate, note: rate.toFixed(2) };
      }),
  }));
  const directions = innings.filter((i) => i.wagon.recorded);
  return (
    <div className="st-analysis">
      <h2 className="sr">Match analysis</h2>
      {(chase || projected !== null) && (
        <dl className="st-now">
          {chase ? (
            <>
              <div>
                <dt>Target</dt>
                <dd>{chase.target}</dd>
              </div>
              <div>
                <dt>Still needed</dt>
                <dd>
                  {chase.needed}{" "}
                  <small>from {plural(chase.ballsLeft, "ball")}</small>
                </dd>
              </div>
              <div>
                <dt>Required run rate</dt>
                <dd>{chase.required?.toFixed(2) ?? "–"}</dd>
              </div>
            </>
          ) : (
            <div>
              <dt>Projected score</dt>
              <dd>
                {projected} <small>at the current run rate</small>
              </dd>
            </div>
          )}
        </dl>
      )}
      <div className="st-grid">
        <Panel
          title="Score by over"
          wide
          note="Runs scored as each over is bowled."
        >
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
              points: i.worm.map((p) => ({
                x: p.legal / 6,
                y: p.runs,
                out: p.out,
                note: p.runs + " (" + overs(p.legal) + " ov)",
              })),
            }))}
          />
        </Panel>
        {innings.map((i) => (
          <Panel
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
          </Panel>
        ))}
        {rated.some((s) => s.points.length > 1) && (
          <Panel
            title="Run rate"
            wide
            note="Average runs per over after each over."
          >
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
          </Panel>
        )}
        {innings.map((i) => {
          const most = Math.max(1, ...i.partnerships.map((p) => p.runs));
          return (
            <Panel key={i.side} title={"Partnerships, " + name(i)}>
              <ol className="st-stands">
                {i.partnerships.map((p, n) => (
                  <li key={n}>
                    <div>
                      <span>
                        {p.batters
                          .map(
                            (b) =>
                              setup.teams[i.side].players[b.slot] +
                              " " +
                              b.runs,
                          )
                          .join(", ")}
                      </span>
                      <b>
                        {p.runs}
                        {p.unbroken && (
                          <>
                            <span aria-hidden>*</span>
                            <span className="sr"> not out</span>
                          </>
                        )}{" "}
                        <small>({plural(p.balls, "ball")})</small>
                      </b>
                    </div>
                    <i
                      data-side={i.side}
                      style={{ width: (100 * p.runs) / most + "%" }}
                    />
                  </li>
                ))}
              </ol>
            </Panel>
          );
        })}
        {directions.map((i) => (
          <Panel key={i.side} title={"Shot directions, " + name(i)}>
            <Wagon innings={i} />
          </Panel>
        ))}
        {!directions.length && (
          <Panel title="Shot directions" wide>
            <p className="qc-meta">
              No shot directions were recorded for this match.
            </p>
          </Panel>
        )}
        {innings.map((i) => (
          <Panel key={i.side} title={"Over summary, " + name(i)}>
            <div
              className="st-scroll"
              tabIndex={0}
              role="region"
              aria-label={"Over summary, " + name(i)}
            >
              <DataTable
                caption={name(i) + " over summary"}
                columns={["Over", "Bowler", "Runs", "Wkts", "Score", "Rate"]}
                rows={i.overs.map((o) => [
                  o.over,
                  setup.teams[1 - i.side].players[o.bowler],
                  o.runs,
                  o.wickets,
                  o.total + "/" + o.fallen,
                  o.legal ? ((o.total * 6) / o.legal).toFixed(2) : "–",
                ])}
              />
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
