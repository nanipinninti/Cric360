import { useEffect, useRef } from "react";

// A neighbourhood ground drawn from behind the stumps. Colours come from
// home.css, so the light theme plays by day and the dark theme under lights.
const blocks = [
  [-1160, 120, 90],
  [-1020, 84, 134],
  [-920, 130, 100],
  [-770, 76, 150],
  [-680, 116, 92],
  [-540, 90, 126],
  [-430, 120, 84],
  [-290, 80, 142],
  [-196, 104, 104],
  [-76, 66, 124],
  [0, 90, 96],
  [84, 70, 132],
  [150, 110, 84],
  [270, 74, 118],
  [340, 96, 150],
  [446, 64, 92],
  [520, 120, 122],
  [650, 82, 166],
  [724, 104, 104],
  [860, 78, 140],
  [930, 118, 98],
  [1052, 72, 158],
  [1118, 96, 112],
  [1222, 84, 148],
  [1298, 142, 106],
];
const horizon = 430;
const fielders = [
  [905, 462, 0.8],
  [1010, 448, 0.62],
  [1290, 458, 0.75],
  [1395, 480, 0.95],
  [700, 474, 0.9],
];
export type Shot = { id: number; hit: number | "W" };
const flights: Record<string, string> = {
  1: "M1130 560Q1090 530 1012 470",
  2: "M1130 560Q1220 525 1288 480",
  3: "M1130 560Q1010 520 908 484",
  4: "M1130 560Q960 500 770 452",
  6: "M1130 520C1100 200 1000 10 905 330",
};

function Palm({ x, h }: { x: number; h: number }) {
  return (
    <g transform={`translate(${x} ${horizon + 4})`} className="gr-tree">
      <g className="gr-sway">
        <path d={`M-3 0Q4 ${-h / 2} 0 ${-h}L5 ${-h}Q10 ${-h / 2} 5 0Z`} />
        {[-165, -140, -105, -70, -35, -10].map((a) => (
          <path
            key={a}
            transform={`translate(2 ${-h}) rotate(${a})`}
            d="M0 0Q24 -13 46 4Q23 -3 0 3Z"
          />
        ))}
      </g>
    </g>
  );
}
function Tower({ x, top, s }: { x: number; top: number; s: number }) {
  return (
    <g>
      <circle className="gr-glow" cx={x} cy={top + 20} r={210 * s} />
      <path
        className="gr-mast"
        d={`M${x - 5} ${horizon + 8}L${x - 2} ${top + 30}h4L${x + 5} ${horizon + 8}Z`}
      />
      <g transform={`translate(${x} ${top}) scale(${s})`}>
        <rect
          className="gr-mast"
          x="-46"
          y="-4"
          width="92"
          height="48"
          rx="4"
        />
        {[0, 1, 2].flatMap((r) =>
          [0, 1, 2, 3, 4].map((c) => (
            <circle
              key={r + "-" + c}
              className="gr-lamp"
              cx={-34 + c * 17}
              cy={7 + r * 13}
              r="5.4"
            />
          )),
        )}
      </g>
    </g>
  );
}
// Drifts behind the ground on its own layers, so moving it costs little.
export function Sky() {
  return (
    <div className="sky" aria-hidden>
      <i />
      <i />
      {[0, 1, 2, 3].map((n) => (
        <svg key={n} viewBox="0 -14 240 90">
          <path d="M30 74a24 24 0 0 1 2-48 40 40 0 0 1 74-12 32 32 0 0 1 52 14 24 24 0 0 1 46 10 18 18 0 0 1 4 36Z" />
        </svg>
      ))}
    </div>
  );
}
export function Ground({
  shot,
  view = "-2560 0 4000 1620",
}: {
  shot?: Shot;
  view?: string;
}) {
  const motion = useRef<SVGAnimateMotionElement>(null);
  const path = shot && flights[shot.hit];
  useEffect(() => motion.current?.beginElement?.(), [shot?.id]);
  return (
    <svg
      className="ground"
      viewBox={view}
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden
    >
      <defs>
        {/* The field continues well below the pitch, behind the scoring panel. */}
        <linearGradient
          id="gr-grass"
          gradientUnits="userSpaceOnUse"
          x2="0"
          y1={horizon}
          y2="730"
        >
          <stop className="gr-grass1" />
          <stop className="gr-grass2" offset="1" />
        </linearGradient>
        <radialGradient id="gr-light">
          <stop stopColor="#fff" stopOpacity=".85" />
          <stop offset=".16" stopColor="#d6ecff" stopOpacity=".34" />
          <stop offset="1" stopColor="#9fd0ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="gr-fade"
          gradientUnits="userSpaceOnUse"
          x1="620"
          x2="960"
        >
          <stop stopColor="#fff" stopOpacity=".07" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        {/* Distant blocks fade out behind the introduction. */}
        <mask
          id="gr-mask"
          maskUnits="userSpaceOnUse"
          x="-2560"
          width="4000"
          height="720"
        >
          <rect x="-2560" width="4000" height="720" fill="url(#gr-fade)" />
        </mask>
        <clipPath id="gr-field">
          <rect x="-2560" y={horizon} width="4000" height="1200" />
        </clipPath>
      </defs>
      <circle className="gr-sun" cx="1236" cy="150" r="42" />
      <g className="gr-blocks" mask="url(#gr-mask)">
        {blocks.map(([x, w, h], i) => (
          <g key={x} className={i % 2 ? "gr-near" : ""}>
            <rect x={x} y={horizon - h} width={w} height={h + 2} />
            {i % 3 === 0 && (
              <path d={`M${x + 12} ${horizon - h}v-9h-4v-15h26v15h-4v9Z`} />
            )}
            {Array.from({ length: Math.floor(h / 24) - 1 }, (_, r) =>
              Array.from({ length: Math.floor(w / 19) - 1 }, (_, c) => (
                <rect
                  key={r + "-" + c}
                  className={
                    (r * 5 + c * 3 + i) % 4 ? "gr-pane" : "gr-pane gr-lit"
                  }
                  x={x + 13 + c * 19}
                  y={horizon - h + 15 + r * 24}
                  width="8"
                  height="11"
                />
              )),
            )}
          </g>
        ))}
      </g>
      <Palm x={926} h={96} />
      <Palm x={1206} h={82} />
      <path
        className="gr-hedge"
        d="M-2560 440V408Q-2300 398 -2000 410T-1600 406T-1160 412Q-1080 402 -1000 410T-820 406T-640 412T-460 405T-300 411T-140 406T0 412Q40 398 88 410T190 408T300 411T420 406T540 411T660 405T790 411T910 407T1030 411T1160 405T1280 411T1440 404V440H-2560Z"
      />
      <Tower x={968} top={150} s={0.8} />
      <Tower x={1372} top={92} s={1.05} />
      <g clipPath="url(#gr-field)">
        <rect
          x="-2560"
          y={horizon}
          width="4000"
          height="1200"
          fill="url(#gr-grass)"
        />
        {/* Mown strips meet at the far end of the pitch. */}
        {Array.from({ length: 31 }, (_, i) => {
          const near = -9500 + i * 500;
          const at = (x: number, depth: number) => 1130 + (x - 1130) * depth;
          return (
            <path
              key={i}
              className="gr-mow"
              d={`M${at(near, 0.13)} ${horizon}L${at(near, 3.61)} 1630H${at(near + 250, 3.61)}L${at(near + 250, 0.13)} ${horizon}Z`}
            />
          );
        })}
        <ellipse className="gr-rope" cx="1090" cy="640" rx="1010" ry="192" />
        <path className="gr-pitch" d="M1108 466H1152L1663 1630H597Z" />
        <path className="gr-crease" d="M1098 478H1162" />
      </g>
      {fielders.map(([x, y, s]) => (
        <g
          key={x}
          className="gr-player"
          transform={`translate(${x} ${y}) scale(${s})`}
        >
          <g className="gr-walk">
            <circle cx="0" cy="-38" r="4.6" />
            <path d="M-6 -32H6L9 -17 6 -16 5 -22V-13L7 0H2L0 -12 -2 0H-7L-5 -13V-22L-6 -16 -9 -17Z" />
          </g>
        </g>
      ))}
      <g className="gr-far">
        <path d="M1125 478v-24M1130 478v-24M1135 478v-24M1124 454h12" />
      </g>
      <g key={"w" + shot?.id} className={shot?.hit === "W" ? "gr-out" : ""}>
        <ellipse className="gr-shade" cx="1140" cy="614" rx="66" ry="8" />
        {[1096, 1123, 1150].map((x) => (
          <rect
            key={x}
            className="gr-stump"
            x={x}
            y="446"
            width="14"
            height="168"
            rx="5"
          />
        ))}
        <rect
          className="gr-bail gr-bail1"
          x="1097"
          y="439"
          width="32"
          height="7"
          rx="3.5"
        />
        <rect
          className="gr-bail gr-bail2"
          x="1131"
          y="439"
          width="32"
          height="7"
          rx="3.5"
        />
      </g>
      {path && (
        <g key={shot.id} className="gr-shot">
          <path d={path} pathLength="1" />
          <circle r="8">
            <animateMotion
              ref={motion}
              path={path}
              dur=".85s"
              begin="indefinite"
              fill="freeze"
              calcMode="spline"
              keyTimes="0;1"
              keySplines=".2 .7 .4 1"
            />
          </circle>
        </g>
      )}
    </svg>
  );
}
