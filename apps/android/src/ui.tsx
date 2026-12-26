import { Image } from "expo-image";
import { router } from "expo-router";
import { ArrowLeft, ChevronRight, CircleAlert } from "./icons";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { image } from "./api";
import type { Remote } from "./remote";
import { useTheme } from "./theme";

const weights = {
  regular: "GoogleSansFlex_400Regular",
  medium: "GoogleSansFlex_500Medium",
  bold: "GoogleSansFlex_700Bold",
  black: "GoogleSansFlex_900Black",
};
const sizes = {
  title: [26, 32, "bold"],
  heading: [20, 26, "bold"],
  strong: [16, 22, "bold"],
  body: [16, 23, "regular"],
  label: [15, 21, "medium"],
  small: [13.5, 19, "regular"],
} as const;

export function Txt({
  kind = "body",
  tone = "ink",
  weight,
  color,
  size,
  style,
  ...rest
}: TextProps & {
  kind?: keyof typeof sizes;
  tone?: "ink" | "dim" | "accent" | "live" | "good";
  weight?: keyof typeof weights;
  color?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const [fontSize, lineHeight, usual] = sizes[kind];
  const text: TextStyle = {
    fontFamily: weights[weight ?? usual],
    fontSize: size ?? fontSize,
    lineHeight: size ? Math.round(size * 1.15) : lineHeight,
    color: color ?? colors[tone],
  };
  return (
    <Text
      accessibilityRole={
        kind === "title" || kind === "heading" ? "header" : undefined
      }
      {...rest}
      style={[text, style]}
    />
  );
}

export function Brand({ color }: { color?: string }) {
  const { colors } = useTheme();
  const ink = color ?? colors.ink;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Cric360"
      style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          borderWidth: 6.4,
          borderColor: ink,
          borderRightColor: "transparent",
          transform: [{ rotate: "-8deg" }],
        }}
      >
        <View
          style={{
            position: "absolute",
            top: 2.2,
            left: 9,
            width: 9.4,
            height: 9.4,
            borderRadius: 5,
            backgroundColor: "#27baff",
          }}
        />
      </View>
      <Txt
        weight="black"
        size={24}
        color={ink}
        style={{ fontStyle: "italic", letterSpacing: -1.1, paddingRight: 4 }}
      >
        Cric360
      </Txt>
    </View>
  );
}

// One scrolling page. `remote` adds pull to refresh.
export function Screen({
  title,
  back = false,
  remote,
  children,
}: {
  title?: string;
  back?: boolean;
  remote?: Pick<Remote<unknown>, "reload" | "refreshing">;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingBottom: 6,
          paddingLeft: insets.left + (back ? 6 : 18),
          paddingRight: insets.right + 18,
          minHeight: insets.top + 58,
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        {back && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/")
            }
            android_ripple={{ color: colors.soft, borderless: true }}
            style={{
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ArrowLeft size={24} color={colors.ink} />
          </Pressable>
        )}
        {title ? (
          <Txt kind="heading" numberOfLines={1} style={{ flex: 1 }}>
            {title}
          </Txt>
        ) : (
          <Brand />
        )}
      </View>
      <ScrollView
        contentContainerStyle={{
          padding: 18,
          paddingLeft: insets.left + 18,
          paddingRight: insets.right + 18,
          // Tabs already stand above the system bar.
          paddingBottom: (back ? insets.bottom : 0) + 28,
          gap: 22,
          width: "100%",
          maxWidth: 760,
          alignSelf: "center",
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          remote && (
            <RefreshControl
              refreshing={remote.refreshing}
              onRefresh={() => void remote.reload()}
              colors={[colors.accent]}
              tintColor={colors.accent}
              progressBackgroundColor={colors.surface}
            />
          )
        }
      >
        {children}
      </ScrollView>
    </View>
  );
}

// What to show before there is data, and a note when it may be old.
export function Loaded<T>({
  remote,
  what,
  children,
}: {
  remote: Remote<T>;
  what: string;
  children: (data: T) => ReactNode;
}) {
  const { data, error, stale } = remote;
  if (data === undefined)
    return error ? (
      <Empty title={error}>
        <Button onPress={() => void remote.reload()}>Try again</Button>
      </Empty>
    ) : (
      <Loading label={"Loading " + what + "…"} />
    );
  return (
    <>
      {stale && !!error && (
        <Notice>Showing the last saved update. {error}</Notice>
      )}
      {children(data)}
    </>
  );
}
export function Loading({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={{ paddingVertical: 64, gap: 14, alignItems: "center" }}
    >
      <ActivityIndicator size="large" color={colors.accent} />
      <Txt tone="dim">{label}</Txt>
    </View>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <View style={{ paddingVertical: 36, gap: 14, alignItems: "center" }}>
      <Txt
        tone="dim"
        accessibilityLiveRegion="polite"
        style={{ textAlign: "center" }}
      >
        {title}
      </Txt>
      {children}
    </View>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        gap: 10,
        padding: 13,
        borderRadius: 12,
        backgroundColor: colors.soft,
      }}
    >
      <CircleAlert size={20} color={colors.accent} />
      <Txt kind="small" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
        {children}
      </Txt>
    </View>
  );
}

export function Button({
  children,
  onPress,
  primary = false,
}: {
  children: string;
  onPress: () => void;
  primary?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ borderRadius: 12, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        android_ripple={{ color: colors.line }}
        style={({ pressed }) => ({
          minHeight: 48,
          paddingHorizontal: 20,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 12,
          borderWidth: 1,
          opacity: pressed ? 0.85 : 1,
          borderColor: primary ? colors.accent : colors.line,
          backgroundColor: primary ? colors.accent : colors.surface,
        })}
      >
        <Txt kind="label" color={primary ? colors.onAccent : colors.accent}>
          {children}
        </Txt>
      </Pressable>
    </View>
  );
}

export function Segments<T extends string>({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  change: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        padding: 4,
        borderRadius: 14,
        backgroundColor: colors.soft,
      }}
    >
      {options.map(([key, name]) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            onPress={() => change(key)}
            style={{
              flex: 1,
              minHeight: 44,
              paddingHorizontal: 6,
              borderRadius: 11,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? colors.surface : "transparent",
            }}
          >
            <Txt
              kind="label"
              weight={on ? "bold" : "medium"}
              tone={on ? "ink" : "dim"}
              style={{ textAlign: "center" }}
            >
              {name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 16,
          backgroundColor: colors.surface,
          overflow: "hidden",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function LinkRow({
  onPress,
  label,
  children,
}: {
  onPress: () => void;
  // Read out instead of the separate texts.
  label: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={{ color: colors.soft }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        minHeight: 60,
      }}
    >
      <View style={{ flex: 1, gap: 3 }}>{children}</View>
      <ChevronRight size={20} color={colors.dim} />
    </Pressable>
  );
}

const crests = [
  "#72dbff",
  "#ffbd63",
  "#9ce5b6",
  "#b8abff",
  "#ffaea4",
  "#8bb9ff",
  "#f5db72",
  "#ffade2",
  "#77e2d7",
  "#ccd5ff",
  "#f4ba95",
  "#c6e07a",
];
const initials = (name: string) =>
  name
    .split(/[\s·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.match(/^\d{1,2}/)?.[0] ?? Array.from(word)[0])
    .join("")
    .toUpperCase() || "•";

// Decorative. The name always stands beside it.
export function Mark({
  name,
  index = -1,
  logo,
  size = 32,
  round = false,
}: {
  name: string;
  index?: number;
  logo?: string | null;
  size?: number;
  round?: boolean;
}) {
  const { colors } = useTheme();
  const [bad, fail] = useState<string>();
  const uri = image(logo);
  const shape = {
    width: size,
    height: size,
    borderRadius: round ? size / 2 : size * 0.26,
  };
  if (uri && bad !== uri)
    return (
      <Image
        source={{ uri }}
        accessible={false}
        contentFit={round ? "cover" : "contain"}
        contentPosition="top"
        transition={120}
        onError={() => fail(uri)}
        style={[shape, { backgroundColor: round ? colors.soft : "#ffffff" }]}
      />
    );
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[
        shape,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor:
            index >= 0 ? crests[index % crests.length] : "#d5e4f7",
        },
      ]}
    >
      <Txt
        weight="bold"
        size={size * 0.4}
        color="#08203f"
        allowFontScaling={false}
      >
        {initials(name)}
      </Txt>
    </View>
  );
}

// Numbers in columns of a fixed width. The first column takes what is left.
export function Table({
  caption,
  columns,
  rows,
  strong = 0,
}: {
  caption: string;
  columns: readonly (readonly [name: string, width: number])[];
  rows: { key: string; title: ReactNode; name: string; cells: string[] }[];
  // The column that matters most.
  strong?: number;
}) {
  const { colors } = useTheme();
  // Names grow with the phone's text size. Numbers grow a little, or they
  // would leave no room for the names.
  const most = 1.15;
  const scale = Math.min(useWindowDimensions().fontScale, most);
  const line = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 14,
    paddingVertical: 9,
  };
  const cell = (i: number) => ({
    maxFontSizeMultiplier: most,
    numberOfLines: 1,
    style: { width: columns[i][1] * scale, textAlign: "right" as const },
  });
  return (
    <Card>
      <View
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        style={[line, { backgroundColor: colors.soft }]}
      >
        <Txt kind="small" tone="dim" style={{ flex: 1 }}>
          {caption}
        </Txt>
        {columns.map(([name], i) => (
          <Txt key={name} kind="small" tone="dim" {...cell(i)}>
            {name}
          </Txt>
        ))}
      </View>
      {rows.map((row) => (
        <View
          key={row.key}
          accessible
          accessibilityLabel={
            row.name +
            ", " +
            row.cells.map((v, i) => columns[i][0] + " " + v).join(", ")
          }
          style={[line, { borderTopWidth: 1, borderTopColor: colors.line }]}
        >
          <View style={{ flex: 1, paddingRight: 8 }}>{row.title}</View>
          {row.cells.map((v, i) => (
            <Txt
              key={i}
              kind="label"
              weight={i === strong ? "bold" : "regular"}
              {...cell(i)}
            >
              {v}
            </Txt>
          ))}
        </View>
      ))}
    </Card>
  );
}
