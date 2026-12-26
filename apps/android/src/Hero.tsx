import { router } from "expo-router";
import { useId, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { Undo2 } from "./icons";
import {
  chaseKeys,
  chaseLimit,
  chaseOver,
  chaseStart,
  chaseTarget,
  count,
  play,
  verdict,
  type Hit,
} from "./shared";
import { board, useTheme } from "./theme";
import { Button, openSite, Txt, Wrap, Picture } from "./ui";

const art = {
  light: require("../assets/art/ground-light.webp"),
  dark: require("../assets/art/ground-dark.webp"),
};
const skies = {
  light: ["#5fb0ec", "#b4dcf6", "#fbe8c6"],
  dark: ["#040b1d", "#0d2a57", "#35568a"],
};
const cloud =
  "M30 74a24 24 0 0 1 2-48 40 40 0 0 1 74-12 32 32 0 0 1 52 14 24 24 0 0 1 46 10 18 18 0 0 1 4 36Z";

// The website's opening: the ground, and a chase to play. Nothing is saved.
export function Hero() {
  const { dark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const theme = dark ? "dark" : "light";
  const ink = dark ? "#ffffff" : "#06203f";
  const id = useId();
  const [scene, measure] = useState(0);
  const sky = skies[theme];
  // The picture is 800 wide at phone size. Its right side holds the pitch.
  const wide = Math.max(width, 800);
  return (
    <View style={{ overflow: "hidden", paddingBottom: 28 }}>
      <View
        onLayout={(e) => measure(e.nativeEvent.layout.height)}
        style={{ paddingTop: insets.top + 78, paddingBottom: 260 }}
      >
        <Svg
          width={width}
          height={scene}
          style={{ position: "absolute", top: 0, left: 0 }}
          aria-hidden
        >
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky[0]} />
              <Stop offset={1 - 210 / (scene || 999)} stopColor={sky[1]} />
              <Stop offset={1 - 116 / (scene || 999)} stopColor={sky[2]} />
            </LinearGradient>
          </Defs>
          <Rect width={width} height={scene} fill={`url(#${id})`} />
          {[
            [0.52, 28, 0.44],
            [0.2, 142, 0.35],
            [0.92, 112, 0.35],
          ].map(([x, y, s]) => (
            <Path
              key={x}
              d={cloud}
              fill="#ffffff"
              fillOpacity={dark ? 0.05 : 0.45}
              transform={`translate(${x * width} ${insets.top + y}) scale(${s})`}
            />
          ))}
        </Svg>
        <Picture
          source={art[theme]}

          contentFit="cover"
          contentPosition="bottom"
          style={{
            position: "absolute",
            right: 0,
            bottom: -360 * (wide / 800),
            width: wide,
            height: 648 * (wide / 800),
          }}
        />
        <Wrap>
          <Txt
            accessibilityRole="header"
            weight="figure"
            size={Math.min(51, Math.max(38.4, width * 0.114))}
            color={ink}
            maxFontSizeMultiplier={1.2}
            // Three even lines, as on the website.
            style={{ letterSpacing: -1, maxWidth: width * 0.74 }}
          >
            Big-match cricket for your local ground
          </Txt>
          <Txt
            weight="medium"
            color={ink}
            style={{ marginTop: 12, marginBottom: 18 }}
          >
            Score every ball, run the tournament and auction the squads.
            Everyone follows live from one link.
          </Txt>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            <Button
              tone="gold"
              style={{ flexGrow: 1, flexBasis: 140 }}
              hint="Opens the website"
              onPress={() => openSite("/quick")}
            >
              Score a match
            </Button>
            <Button
              tone="navy"
              style={{ flexGrow: 1, flexBasis: 140 }}
              onPress={() => router.navigate("/tournaments")}
            >
              Find a tournament
            </Button>
          </View>
        </Wrap>
      </View>
      <View style={{ marginTop: -92 }}>
        <Wrap>
          <Chase />
        </Wrap>
      </View>
    </View>
  );
}

function Chase() {
  const { dark } = useTheme();
  const [past, record] = useState([chaseStart]);
  const s = past[past.length - 1];
  const done = chaseOver(s);
  const quiet = "#c4d6ef";
  const line = { padding: 16, paddingVertical: 12 };
  const rule = { borderTopWidth: 1, borderTopColor: "#ffffff24" };
  return (
    <View
      role="group"
      accessibilityLabel="Play the chase"
      style={{
        borderRadius: 6,
        borderBottomRightRadius: 26,
        backgroundColor: board.panel,
        borderWidth: dark ? 1 : 0,
        borderColor: "#2b4672",
        boxShadow: "0 24px 60px #04102452",
      }}
    >
      <View
        accessible
        accessibilityLabel={`Practice. Home side ${s.runs} for ${s.wickets}, ${Math.floor(s.balls / 6)}.${s.balls % 6} overs. Visitors 104 for 6`}
        style={[line, { flexDirection: "row", alignItems: "center", gap: 14 }]}
      >
        <View style={{ flex: 1, gap: 10 }}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <Txt weight="strong" color={board.ink}>
              Home side
            </Txt>
            <View
              style={{
                paddingHorizontal: 9,
                paddingVertical: 2,
                borderRadius: 4,
                backgroundColor: "#ffffff24",
              }}
            >
              <Txt kind="caption" color={board.ink}>
                Practice
              </Txt>
            </View>
          </View>
          <View
            style={{ flexDirection: "row", justifyContent: "space-between" }}
          >
            <Txt weight="strong" color={quiet}>
              Visitors
            </Txt>
            <Txt weight="strong" color={quiet}>
              104/6
            </Txt>
          </View>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Txt
            weight="figure"
            size={48}
            color={board.ink}
            maxFontSizeMultiplier={1.2}
          >
            {s.runs}/{s.wickets}
          </Txt>
          <Txt kind="note" color={quiet}>
            {Math.floor(s.balls / 6)}.{s.balls % 6} ov
          </Txt>
        </View>
      </View>
      <View style={[line, rule]}>
        <Txt
          weight="strong"
          size={17}
          color={board.gold}
          accessibilityLiveRegion="polite"
        >
          {done
            ? verdict(s, "Home side", "Visitors")
            : count(chaseTarget - s.runs, "run") +
              " needed from " +
              count(chaseLimit - s.balls, "ball")}
        </Txt>
        <View
          role="group"
          accessible
          accessibilityLabel={
            "This over: " +
            (s.over.map((b) => (b === "W" ? "wicket" : b)).join(", ") ||
              "no balls yet")
          }
          style={{ flexDirection: "row", gap: 7, marginVertical: 10 }}
        >
          {Array.from({ length: 6 }, (_, i) => {
            const b = s.over[i];
            return (
              <View
                key={i}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: 1.5,
                  borderColor: b === undefined ? "#ffffff4d" : "transparent",
                  backgroundColor:
                    b === undefined
                      ? "transparent"
                      : b === "W"
                        ? "#ff6262"
                        : b === 4 || b === 6
                          ? "#70cfff"
                          : "#ffffff26",
                }}
              >
                <Txt
                  weight="figure"
                  size={19}
                  allowFontScaling={false}
                  color={
                    b === "W" || b === 4 || b === 6 ? "#04162e" : board.ink
                  }
                >
                  {b === 0 ? "•" : b}
                </Txt>
              </View>
            );
          })}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 24 }}>
          {s.crease.map((b, i) => {
            const on = !done && s.facing === i;
            return (
              <View
                key={i}
                accessible
                accessibilityLabel={`${b.name}${on ? " on strike" : ""}, ${b.runs} from ${b.balls}`}
                style={{
                  flexGrow: 1,
                  flexBasis: 130,
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 5,
                }}
              >
                {on && (
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      marginRight: 8,
                      borderRadius: 4,
                      backgroundColor: board.gold,
                    }}
                  />
                )}
                <Txt
                  weight={on ? "bold" : "regular"}
                  color={on ? board.ink : quiet}
                  style={{ flex: 1 }}
                >
                  {b.name}
                </Txt>
                <Txt
                  weight={on ? "bold" : "regular"}
                  color={on ? board.ink : quiet}
                >
                  {b.runs}{" "}
                  <Txt kind="note" color={quiet}>
                    ({b.balls})
                  </Txt>
                </Txt>
              </View>
            );
          })}
        </View>
      </View>
      <View style={[line, rule, { gap: 12 }]}>
        {done ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => record([chaseStart])}
            style={{ minHeight: 48, justifyContent: "center" }}
          >
            <Txt kind="button" color="#9adcff">
              Play again
            </Txt>
          </Pressable>
        ) : (
          <Txt
            weight="medium"
            color={board.ink}
            style={{ minHeight: 48, textAlignVertical: "center" }}
          >
            Tap what happens next ball.
          </Txt>
        )}
        {[chaseKeys.slice(0, 4), [...chaseKeys.slice(4), "undo" as const]].map(
          (row, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 8 }}>
              {row.map((k) => (
                <Key
                  key={k}
                  k={k}
                  off={k === "undo" ? past.length === 1 : done}
                  press={() =>
                    record(
                      k === "undo" ? past.slice(0, -1) : [...past, play(s, k)],
                    )
                  }
                />
              ))}
            </View>
          ),
        )}
      </View>
    </View>
  );
}
function Key({
  k,
  off,
  press,
}: {
  k: Hit | "undo";
  off: boolean;
  press: () => void;
}) {
  const bright = k === 4 || k === 6 || k === "W";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        k === "undo" ? "Undo last ball" : k === "W" ? "Wicket" : count(k, "run")
      }
      disabled={off}
      onPress={press}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 50,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
        borderWidth: k === "undo" ? 1.5 : 0,
        borderColor: "#ffffff59",
        backgroundColor:
          k === "undo"
            ? "transparent"
            : k === "W"
              ? "#ff7a7a"
              : bright
                ? "#70cfff"
                : "#1b3967",
        opacity: off ? 0.45 : pressed ? 0.75 : 1,
      })}
    >
      {k === "undo" ? (
        <Undo2 size={20} color={board.ink} />
      ) : (
        <Txt
          weight="figure"
          size={24}
          color={bright ? "#04162e" : board.ink}
          maxFontSizeMultiplier={1.3}
        >
          {k}
        </Txt>
      )}
    </Pressable>
  );
}
