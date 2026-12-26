import { useState, type ComponentType } from "react";
import { Pressable, View } from "react-native";
import { ArrowDown, ArrowUp, Check, Plus } from "./icons";
import { playable, type Acquisition } from "./shared";
import { useTheme } from "./theme";
import { Txt } from "./ui";

// Who plays from an auction squad, in batting order, then the bench.
export function Lineup({
  name,
  squad,
  order,
  busy,
  change,
}: {
  name: string;
  squad: Acquisition[];
  order: string[];
  busy: boolean;
  change: (ids: string[]) => void;
}) {
  const { colors } = useTheme();
  const [said, say] = useState("");
  const playing = order.flatMap((id) => squad.find((p) => p.id === id) ?? []);
  const players = [...playing, ...squad.filter((p) => !order.includes(p.id))];
  if (squad.length < 2)
    return (
      <Txt kind="note" color={colors.danger}>
        {name} has {squad.length} auction{" "}
        {squad.length === 1 ? "player" : "players"}. Choose a team with at least
        two sold or retained players.
      </Txt>
    );
  return (
    <View accessibilityLabel={name + " batting order"}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "baseline" }}>
        <Txt kind="card" style={{ flex: 1 }}>
          {name}
        </Txt>
        <Txt kind="helper" tone="dim">
          {order.length} of {squad.length} playing
        </Txt>
      </View>
      {players.map((p, i) => {
        const active = i < playing.length;
        const move = (by: number) => {
          const next = order.filter((id) => id !== p.id);
          next.splice(i + by, 0, p.id);
          change(next);
          say(p.name + " moved to position " + (i + by + 1));
        };
        return (
          <View
            key={p.id}
            style={{
              flexDirection: "row",
              alignItems: "center",
              minHeight: 54,
              borderBottomWidth: 1,
              borderBottomColor: colors.line,
            }}
          >
            <Txt kind="caption" tone="dim" style={{ width: 24 }}>
              {active ? i + 1 : "–"}
            </Txt>
            <View style={{ flex: 1, paddingVertical: 6 }}>
              <Txt kind="nav">{p.name}</Txt>
              <Txt kind="caption" tone="dim">
                {active ? (p.retained ? "Retained" : "Sold") : "Bench"}
              </Txt>
            </View>
            {active && (
              <>
                <Tap
                  icon={ArrowUp}
                  label={"Move " + p.name + " up"}
                  off={busy || i === 0}
                  onPress={() => move(-1)}
                />
                <Tap
                  icon={ArrowDown}
                  label={"Move " + p.name + " down"}
                  off={busy || i === playing.length - 1}
                  onPress={() => move(1)}
                />
              </>
            )}
            <Tap
              icon={active ? Check : Plus}
              label={"Play " + p.name}
              on={active}
              off={busy || (!active && order.length >= 15)}
              onPress={() => {
                change(
                  active ? order.filter((id) => id !== p.id) : [...order, p.id],
                );
                say(
                  p.name +
                    (active
                      ? " moved to bench"
                      : " added at " + (order.length + 1)),
                );
              }}
            />
          </View>
        );
      })}
      {order.length < 2 ? (
        <Txt kind="note" color={colors.danger}>
          Select at least two players for {name}.
        </Txt>
      ) : (
        !playable(playing.map((p) => p.name)) && (
          <Txt kind="note" color={colors.danger}>
            Choose players with different display names for the scorecard.
          </Txt>
        )
      )}
      <Txt kind="helper" tone="dim" accessibilityLiveRegion="polite">
        {said}
      </Txt>
    </View>
  );
}

function Tap({
  icon: Icon,
  label,
  on,
  off,
  onPress,
}: {
  icon: ComponentType<{ size: number; color: string }>;
  label: string;
  on?: boolean;
  off: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={on === undefined ? "button" : "checkbox"}
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: off }}
      aria-checked={on}
      disabled={off}
      onPress={onPress}
      style={{
        width: 48,
        height: 48,
        alignItems: "center",
        justifyContent: "center",
        opacity: off ? 0.3 : 1,
      }}
    >
      <Icon size={18} color={on ? colors.good : colors.accent} />
    </Pressable>
  );
}
