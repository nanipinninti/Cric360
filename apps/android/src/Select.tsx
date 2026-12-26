import { useState } from "react";
import { Pressable, View } from "react-native";
import { ChevronDown, ChevronUp } from "./icons";
import { useTheme } from "./theme";
import { Txt } from "./ui";

export type Group = {
  title?: string;
  options: { key: string; name: string; disabled?: boolean }[];
};

// A list to choose one from. Names can repeat, their group tells them apart.
export function Options({
  label,
  groups,
  value,
  change,
}: {
  label: string;
  groups: Group[];
  value: string;
  change: (key: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {groups.map((g, i) => (
        <View key={i}>
          {!!g.title && (
            <Txt kind="caption" tone="dim" style={{ marginTop: 10 }}>
              {g.title}
            </Txt>
          )}
          {g.options.map(({ key, name, disabled }) => {
            const on = key === value;
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityLabel={g.title ? name + ", " + g.title : name}
                accessibilityState={{ checked: on, disabled }}
                aria-checked={on}
                disabled={disabled}
                onPress={() => change(key)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  minHeight: 48,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.line,
                  opacity: disabled ? 0.5 : 1,
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    borderWidth: on ? 6 : 1.5,
                    borderColor: on ? colors.accent : colors.dim,
                  }}
                />
                <Txt style={{ flex: 1 }}>{name}</Txt>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

// The chosen option on one line. Pressing it opens the list below.
export function Select({
  label,
  groups,
  value,
  change,
  empty = "",
}: {
  label: string;
  groups: Group[];
  value: string;
  change: (key: string) => void;
  // Shown while nothing is chosen.
  empty?: string;
}) {
  const { colors } = useTheme();
  const [open, toggle] = useState(false);
  const group = groups.find((g) => g.options.some((o) => o.key === value));
  const name = group?.options.find((o) => o.key === value)?.name;
  const shown = name ? name + (group!.title ? ", " + group!.title : "") : empty;
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <View style={{ gap: 6 }}>
      <Txt kind="nav">{label}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ", " + shown}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => toggle(!open)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: colors.dim,
          backgroundColor: colors.surface,
        }}
      >
        <Txt style={{ flex: 1 }}>{shown}</Txt>
        <Icon size={18} color={colors.ink} />
      </Pressable>
      {open && (
        <Options
          {...{ label, groups, value }}
          change={(key) => {
            change(key);
            toggle(false);
          }}
        />
      )}
    </View>
  );
}
