import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useId, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { scoreline } from "./scoreline";
import { token, type Ball } from "./shared";
import { board } from "./theme";
import { Mark, Txt } from "./ui";

export function Panel({ children }: { children: ReactNode }) {
  const id = useId();
  const [box, measure] = useState({ width: 0, height: 0 });
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout)}
      style={{
        borderRadius: 20,
        overflow: "hidden",
        backgroundColor: board.back,
      }}
    >
      <Svg
        width={box.width}
        height={box.height}
        style={{ position: "absolute" }}
        aria-hidden
      >
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0.5" y2="1">
            <Stop offset="0" stopColor={board.top} />
            <Stop offset="0.75" stopColor={board.back} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}

export function Balls({ list, dark }: { list: Ball[]; dark?: boolean }) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}
    >
      {list.map((b, i) => {
        const out = b.wicket !== "none";
        const big = !b.kind && b.extra === "none" && b.runs >= 4;
        const extra = b.extra !== "none";
        return (
          <View
            key={i}
            style={{
              minWidth: 32,
              height: 32,
              paddingHorizontal: 7,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor:
                out || big ? "transparent" : dark ? "#3d5e92" : "#8fa3bd",
              backgroundColor: out
                ? "#c4264f"
                : big
                  ? "#27baff"
                  : extra
                    ? "#ffce59"
                    : "transparent",
            }}
          >
            <Txt
              weight="bold"
              size={14}
              allowFontScaling={false}
              color={
                out
                  ? "#ffffff"
                  : big || extra
                    ? "#06203f"
                    : dark
                      ? "#ffffff"
                      : undefined
              }
            >
              {token(b)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

// The score at a glance.
export function ScoreBoard({
  line,
  logos,
  heading,
  live,
  children,
}: {
  line: ReturnType<typeof scoreline>;
  logos: [string | null, string | null] | null;
  heading: string;
  live?: boolean;
  children?: ReactNode;
}) {
  const { batting, other } = line;
  return (
    <Panel>
      <View style={{ padding: 18, gap: 12 }}>
        <View
          accessible
          // Only the score speaks up when it changes.
          accessibilityLiveRegion="polite"
          accessibilityLabel={[
            live ? "Live" : "",
            heading,
            line.phase,
            batting.name + " " + batting.runs.replace("/", " for "),
            batting.overs.replace("ov", "overs"),
            other &&
              other.name +
                " " +
                other.runs.replace("/", " for ") +
                ", " +
                other.overs.replace("ov", "overs"),
            line.text,
            line.freeHit ? "Free hit" : "",
          ]
            .filter(Boolean)
            .join(". ")}
          style={{ gap: 10 }}
        >
          <Txt kind="small" color={board.dim}>
            {live && (
              <Txt kind="small" weight="bold" color="#ff91aa">
                Live{"  "}
              </Txt>
            )}
            {heading}, {line.phase.toLowerCase()}
          </Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Mark name={batting.name} logo={logos?.[batting.side]} size={36} />
            <Txt kind="heading" color={board.ink} style={{ flex: 1 }}>
              {batting.name}
            </Txt>
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "baseline",
              flexWrap: "wrap",
              columnGap: 12,
            }}
          >
            <Txt
              weight="black"
              size={58}
              color={board.ink}
              maxFontSizeMultiplier={1.3}
              style={{ letterSpacing: -1.5 }}
            >
              {batting.runs}
            </Txt>
            <Txt color={board.dim}>{batting.overs}</Txt>
          </View>
          {other && (
            <Txt color={board.dim}>
              {other.name}{" "}
              <Txt weight="bold" color={board.ink}>
                {other.runs}
              </Txt>{" "}
              in {other.overs}
            </Txt>
          )}
          <Txt kind="strong" color={line.ended ? board.gold : board.sky}>
            {line.text}
            {line.freeHit ? ". Free hit" : ""}
          </Txt>
        </View>
        {children}
      </View>
    </Panel>
  );
}
