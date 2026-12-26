import { Image, type ImageProps } from "expo-image";
import { router, usePathname, type Href } from "expo-router";
import {
  createContext,
  useContext,
  useId,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewProps,
  type ScrollViewInstance,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, {
  Defs,
  LinearGradient,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import { useAccount } from "./account";
import { image, site } from "./api";
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  House,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  Trophy,
} from "./icons";
import type { Remote } from "./remote";
import { crests, initials } from "./shared";
import { board, useTheme } from "./theme";

const weights = {
  regular: "GoogleSansFlex_400Regular",
  medium: "GoogleSansFlex_500Medium",
  strong: "GoogleSansFlex_600SemiBold",
  bold: "GoogleSansFlex_700Bold",
  black: "GoogleSansFlex_900Black",
  // The narrow headline and score letters.
  figure: "GoogleSansFlexCondensed_700Bold",
};
// Size, line height, weight and letter spacing on the website at phone width.
const sizes = {
  title: [24, 27, "bold", -0.96],
  section: [20.8, 26, "bold", -0.7],
  card: [16, 21, "strong", -0.2],
  body: [16, 24, "regular", 0],
  nav: [14.8, 19, "medium", 0],
  button: [15, 19, "strong", -0.18],
  note: [14.4, 21.6, "regular", 0],
  helper: [14, 20, "regular", 0],
  caption: [13, 18, "medium", 0],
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
  const [normal, lineHeight, usual, letterSpacing] = sizes[kind];
  // Android closes the app over letters of size zero.
  if (size !== undefined) size = Math.max(8, size);
  const text: TextStyle = {
    fontFamily: weights[weight ?? usual],
    fontSize: size ?? normal,
    lineHeight: size
      ? // Less would cut the tails of letters on Android, as in "ground".
        Math.round(size * (weight === "figure" ? 1.14 : 1.2))
      : lineHeight,
    letterSpacing: size ? 0 : letterSpacing,
    color: color ?? colors[tone],
  };
  return (
    <Text
      accessibilityRole={
        kind === "title" || kind === "section" ? "header" : undefined
      }
      {...rest}
      style={[text, style]}
    />
  );
}

export function Brand({ color }: { color?: string }) {
  const { colors } = useTheme();
  const ink = color ?? colors.nav;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Cric360"
      style={{ flexDirection: "row", alignItems: "center", gap: 7 }}
    >
      <View
        style={{
          width: 22.4,
          height: 22.4,
          borderRadius: 11.2,
          borderWidth: 5.3,
          borderColor: ink,
          borderRightColor: "transparent",
          transform: [{ rotate: "-8deg" }],
        }}
      >
        <View
          style={{
            position: "absolute",
            top: 2,
            left: 8,
            width: 7.8,
            height: 7.8,
            borderRadius: 4,
            backgroundColor: "#27baff",
          }}
        />
      </View>
      <Txt
        weight="black"
        size={20}
        color={ink}
        style={{
          fontStyle: "italic",
          letterSpacing: -1,
          marginRight: -5,
        }}
      >
        {/* Android cuts the slanted 0 without a space after it. */}
        {"Cric360\u00a0"}
      </Txt>
    </View>
  );
}

export const openSite = (path: string) => void Linking.openURL(site + path);

const tabs = [
  ["/", "Home", House],
  ["/matches", "Matches", CalendarDays],
  ["/tournaments", "Tournaments", Trophy],
  ["/more", "More", Menu],
] as const;
export const barHeight = 57;
// The four tabs share one bar. Every other page draws its own.
export const InTabs = createContext(false);
// The same four places on every page, also on a match or a tournament.
export function BottomBar() {
  const { colors, dark } = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const here =
    tabs.find(([to]) =>
      to === "/" ? path === "/" : (path + "/").startsWith(to + "/"),
    ) ?? tabs[3];
  const on = dark ? board.gold : colors.nav;
  return (
    <>
      {/* Phones with three buttons keep them on a calm strip. */}
      {insets.bottom > 30 && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: insets.bottom,
            backgroundColor: colors.page + "f2",
          }}
        />
      )}
      <View
        accessibilityRole="tablist"
        style={{
          position: "absolute",
          left: insets.left + 8,
          right: insets.right + 8,
          bottom: insets.bottom + 6,
          height: barHeight,
          flexDirection: "row",
          justifyContent: "space-around",
          borderRadius: 18,
          borderWidth: 1,
          borderColor: colors.glassEdge,
          backgroundColor: colors.glass,
          boxShadow: dark ? "0 12px 34px #0009" : "0 10px 30px #06203f29",
        }}
      >
        {tabs.map(([to, name, Icon]) => {
          const active = to === here[0];
          const color = active ? on : colors.nav;
          return (
            <Pressable
              key={to}
              accessibilityRole="tab"
              accessibilityLabel={name}
              accessibilityState={{ selected: active }}
              aria-selected={active}
              onPress={() => {
                if (to === path) return;
                // From a match or tournament, go back to the tabs underneath.
                if (tabs.some(([t]) => t === path)) router.navigate(to);
                else router.dismissTo(to);
              }}
              style={{
                minWidth: 72,
                flexShrink: 1,
                paddingTop: 9,
                alignItems: "center",
                gap: 3,
              }}
            >
              {active && (
                <View
                  style={{
                    position: "absolute",
                    top: -1,
                    width: 34,
                    height: 4,
                    backgroundColor: on,
                    transform: [{ skewX: "-19deg" }],
                  }}
                />
              )}
              <Icon size={20} color={color} />
              <Txt
                weight={active ? "bold" : "strong"}
                size={13}
                color={color}
                numberOfLines={1}
                maxFontSizeMultiplier={1.15}
              >
                {name}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const looks = {
  system: ["Same as phone", Monitor, "light"],
  light: ["Light", Sun, "dark"],
  dark: ["Dark", Moon, "system"],
} as const;
function IconButton({
  label,
  icon: Icon,
  count = 0,
  onPress,
}: {
  label: string;
  icon: ComponentType<{ size: number; color: string }>;
  count?: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={{ color: colors.line, borderless: true, radius: 22 }}
      style={{
        width: 44,
        height: 48,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon size={20} color={colors.nav} />
      {count > 0 && (
        <View
          style={{
            position: "absolute",
            top: 4,
            right: 1,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: board.gold,
          }}
        >
          <Txt
            weight="bold"
            size={11}
            color={board.onGold}
            allowFontScaling={false}
          >
            {count > 9 ? "9+" : count}
          </Txt>
        </View>
      )}
    </Pressable>
  );
}
// The account on the right of the top bar, or the way in.
function Entry() {
  const { dark } = useTheme();
  const { owner, me } = useAccount();
  const path = usePathname();
  const name = me?.profile?.name || owner?.name || "";
  if (!owner && path === "/signin") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={owner ? "Open account for " + name : "Sign in"}
      onPress={() => router.navigate(owner ? "/settings" : "/signin")}
      hitSlop={6}
      style={({ pressed }) => ({
        height: 38,
        minWidth: 38,
        marginHorizontal: 4,
        paddingHorizontal: owner ? 0 : 13,
        borderRadius: 19,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: dark ? "#ffffff" : "#06203f",
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Txt
        weight="bold"
        size={14}
        color={dark ? board.panel : "#ffffff"}
        maxFontSizeMultiplier={1.15}
      >
        {owner ? initials(name) : "Sign in"}
      </Txt>
    </Pressable>
  );
}

// One scrolling page under the website's top bar. `remote` adds pull to
// refresh, `lead` runs edge to edge behind the bar.
export function Screen({
  remote,
  lead,
  scroller,
  children,
}: {
  // For a page that has to show something at its top.
  scroller?: Ref<ScrollViewInstance>;
  remote?: Pick<Remote<unknown>, "reload" | "refreshing">;
  lead?: ReactElement;
  children: ReactNode;
}) {
  const { colors, dark, choice, choose } = useTheme();
  const insets = useSafeAreaInsets();
  const inTabs = useContext(InTabs);
  const [top, atTop] = useState(true);
  const bar = insets.top + 54;
  const [look, Look, next] = looks[choice];
  const { owner, inbox } = useAccount();
  const unread = inbox?.unread ?? 0;
  return (
    <View style={{ flex: 1, backgroundColor: colors.page }}>
      {/* The page ends above the keyboard, so the open field stays in view. */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          ref={scroller}
          contentContainerStyle={{
            paddingTop: lead ? 0 : bar + 4,
            paddingBottom: insets.bottom + barHeight + 34,
          }}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32}
          onScroll={(e) => atTop(e.nativeEvent.contentOffset.y < 8)}
          refreshControl={
            remote && (
              <RefreshControl
                refreshing={remote.refreshing}
                onRefresh={() => void remote.reload()}
                progressViewOffset={bar}
                colors={[colors.accent]}
                tintColor={colors.accent}
                progressBackgroundColor={colors.surface}
              />
            )
          }
        >
          {lead}
          <Wrap>{children}</Wrap>
        </ScrollView>
      </KeyboardAvoidingView>
      {/* The bar rests on the page until the first scroll. */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          paddingTop: insets.top,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 6,
          height: bar,
          flexDirection: "row",
          alignItems: "center",
          borderBottomWidth: 1,
          borderBottomColor: top ? "transparent" : colors.glassEdge,
          backgroundColor: top ? "transparent" : colors.glass,
        }}
      >
        <Brand />
        <View style={{ flex: 1 }} />
        <IconButton
          label="Search"
          icon={Search}
          onPress={() => router.navigate("/search")}
        />
        {owner && (
          <IconButton
            label={unread ? `Updates, ${unread} unread` : "Updates"}
            icon={Bell}
            count={unread}
            onPress={() => router.navigate("/updates")}
          />
        )}
        <IconButton
          label={"Appearance: " + look}
          icon={Look}
          onPress={() => choose(next)}
        />
        <Entry />
      </View>
      {!inTabs && <BottomBar />}
    </View>
  );
}
// The website's page edges.
export function Wrap({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        width: "100%",
        maxWidth: 780,
        alignSelf: "center",
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
      }}
    >
      {children}
    </View>
  );
}

// Back on the left, something about the page on the right.
export function Crumbs({
  to,
  label,
  children,
}: {
  to: Href;
  label: string;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: 50,
        gap: 12,
      }}
    >
      <TextLink
        icon={ArrowLeft}
        label={"Back to " + label}
        onPress={() =>
          router.canGoBack() ? router.back() : router.replace(to)
        }
      >
        {label}
      </TextLink>
      {typeof children === "string" ? (
        <Txt kind="nav" color={colors.good}>
          {children}
        </Txt>
      ) : (
        children
      )}
    </View>
  );
}
export function TextLink({
  icon: Icon,
  label,
  onPress,
  children,
}: {
  icon?: ComponentType<{ size: number; color: string }>;
  label?: string;
  onPress: () => void;
  children: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
        minHeight: 48,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {Icon && <Icon size={16} color={colors.accent} />}
      <Txt kind="nav" tone="accent">
        {children}
      </Txt>
    </Pressable>
  );
}

// The two slanted strokes before a small label.
export function Kicker({
  children,
  color,
  spacing = 1.3,
}: {
  children: string;
  color?: string;
  spacing?: number;
}) {
  const { colors } = useTheme();
  const ink = color ?? colors.accent;
  const stroke = {
    width: 4,
    height: 11.5,
    backgroundColor: ink,
    transform: [{ skewX: "-19deg" }],
  };
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View style={[stroke, { marginLeft: 2, marginRight: 2.5 }]} />
      <View style={[stroke, { marginRight: 9 }]} />
      <Txt
        kind="caption"
        weight="bold"
        color={ink}
        style={{
          textTransform: "uppercase",
          letterSpacing: spacing,
          flexShrink: 1,
        }}
      >
        {children}
      </Txt>
    </View>
  );
}
export function Title({
  label,
  title,
  detail,
}: {
  label: string;
  title: string;
  detail?: string;
}) {
  return (
    <View style={{ gap: 6, marginBottom: 18 }}>
      <Kicker>{label}</Kicker>
      <Txt kind="title">{title}</Txt>
      {!!detail && <Txt tone="dim">{detail}</Txt>}
    </View>
  );
}
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={{ marginTop: 32 }}>
      <Txt kind="section" style={{ marginBottom: 12 }}>
        {title}
      </Txt>
      {children}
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
        <View style={{ marginVertical: 14 }}>
          <Notice>Showing the last saved update. {error}</Notice>
        </View>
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
      {/* The label above names it. In a browser it would count as a second one. */}
      <View aria-hidden>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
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
      <Txt kind="helper" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
        {children}
      </Txt>
    </View>
  );
}

const looksOf = (colors: ReturnType<typeof useTheme>["colors"]) => ({
  secondary: [colors.surface, colors.ink, colors.edge],
  primary: [colors.accent, colors.onAccent, colors.accent],
  danger: [colors.surface, colors.danger, colors.danger],
  gold: [board.gold, board.onGold, board.gold],
  navy: ["#06203f", "#ffffff", "#06203f"],
  board: ["#ffffff14", "#ffffff", "#ffffff66"],
});
export function Button({
  children,
  onPress,
  tone = "secondary",
  style,
  hint,
  busy = false,
  disabled = false,
  label,
}: {
  busy?: boolean;
  disabled?: boolean;
  label?: string;
  children: string;
  onPress: () => void;
  tone?: keyof ReturnType<typeof looksOf>;
  style?: ViewStyle;
  hint?: string;
}) {
  const { colors } = useTheme();
  const [backgroundColor, color, borderColor] = looksOf(colors)[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 48,
          paddingHorizontal: 16,
          paddingVertical: 10,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 11,
          borderWidth: 1,
          borderColor,
          backgroundColor,
          opacity: disabled ? 0.55 : pressed || busy ? 0.7 : 1,
        },
        style,
      ]}
    >
      <Txt kind="button" color={color} style={{ textAlign: "center" }}>
        {children}
      </Txt>
    </Pressable>
  );
}

export function Chips<T extends string>({
  label,
  options,
  value,
  change,
  form = false,
}: {
  // One answer in a form, instead of a filter for what is below.
  form?: boolean;
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  change: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole={form ? "radiogroup" : "tablist"}
      accessibilityLabel={label}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
    >
      {options.map(([key, name]) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            {...(form
              ? {
                  accessibilityRole: "radio",
                  accessibilityState: { checked: on },
                  "aria-checked": on,
                }
              : {
                  accessibilityRole: "tab",
                  accessibilityState: { selected: on },
                  "aria-selected": on,
                })}
            onPress={() => change(key)}
            // The website's 44, and Android's 48 to touch.
            hitSlop={{ top: 2, bottom: 2 }}
            style={{
              minHeight: 44,
              paddingHorizontal: 16,
              borderRadius: 22,
              borderWidth: 1,
              alignItems: "center",
              justifyContent: "center",
              borderColor: on ? colors.accent : colors.line,
              backgroundColor: on ? colors.accent : colors.surface,
            }}
          >
            <Txt kind="nav" color={on ? colors.onAccent : colors.dim}>
              {name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
export function SearchBox({
  label,
  value,
  change,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 48,
        paddingHorizontal: 15,
        borderRadius: 11,
        borderWidth: 1,
        borderColor: colors.dim,
        backgroundColor: colors.surface,
      }}
    >
      <Search size={18} color={colors.dim} />
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.dim}
        value={value}
        onChangeText={change}
        maxLength={80}
        autoCorrect={false}
        returnKeyType="search"
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: 11,
          fontFamily: weights.regular,
          fontSize: 16,
          color: colors.ink,
        }}
      />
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
          borderRadius: 14,
          backgroundColor: colors.surface,
          boxShadow: "0 6px 20px #10254608",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
// The dark blue panel behind scores and a tournament's name.
export function Panel({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  const id = useId();
  const [box, measure] = useState({ width: 0, height: 0 });
  return (
    <View
      onLayout={(e) => measure(e.nativeEvent.layout)}
      style={{
        borderRadius: 20,
        overflow: "hidden",
        backgroundColor: "#07162f",
      }}
    >
      <Svg
        width={box.width}
        height={box.height}
        style={{ position: "absolute" }}
        aria-hidden
      >
        <Defs>
          <LinearGradient id={id + "a"} x1="0" y1="0.2" x2="1" y2="0.8">
            <Stop offset="0" stopColor="#07162f" />
            <Stop offset="1" stopColor="#0b2c5a" />
          </LinearGradient>
          <RadialGradient id={id + "b"} cx="92%" cy="0%" rx="82%" ry="88%">
            <Stop offset="0" stopColor="#1a5fae" />
            <Stop offset="1" stopColor="#1a5fae" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id}a)`} />
        <Rect width="100%" height="100%" fill={`url(#${id}b)`} />
        {/* The website's slanted light. */}
        <Polygon
          points={`${box.width * 0.73},0 ${box.width},0 ${box.width},${box.height} ${box.width * 0.67},${box.height}`}
          fill="#ffffff"
          fillOpacity={0.05}
        />
      </Svg>
      <View style={[{ padding: 20 }, style]}>{children}</View>
    </View>
  );
}

// A line that opens and closes what belongs to it.
export function Fold({
  head,
  label,
  open: first = false,
  children,
}: {
  head: ReactNode;
  label: string;
  open?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const [open, toggle] = useState(first);
  // It can open by itself later. What is inside stays as it is.
  const [asked, hear] = useState(first);
  if (asked !== first) {
    hear(first);
    if (first) toggle(true);
  }
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.line }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        onPress={() => toggle(!open)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: 58,
          paddingVertical: 10,
        }}
      >
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          {head}
        </View>
        <Icon size={18} color={colors.ink} />
      </Pressable>
      {open && <View style={{ paddingBottom: 14 }}>{children}</View>}
    </View>
  );
}
export function LinkRow({
  onPress,
  label,
  icon: Icon,
  title,
  detail,
  side,
}: {
  onPress: () => void;
  label?: string;
  icon?: ComponentType<{ size: number; color: string }>;
  title: ReactNode;
  detail?: string;
  // A button of its own beside the link.
  side?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={label}
        onPress={onPress}
        android_ripple={{ color: colors.soft }}
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          minHeight: 58,
          paddingVertical: 10,
        }}
      >
        {Icon && <Icon size={20} color={colors.accent} />}
        <View style={{ flex: 1 }}>
          {typeof title === "string" ? <Txt kind="card">{title}</Txt> : title}
          {!!detail && (
            <Txt kind="helper" tone="dim">
              {detail}
            </Txt>
          )}
        </View>
        <ChevronRight size={17} color={colors.dim} />
      </Pressable>
      {side}
    </View>
  );
}

// Decorative, so a screen reader passes over it.
export function Picture({
  style,
  ...rest
}: Omit<ImageProps, "style"> & { style: ViewStyle }) {
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[{ overflow: "hidden" }, style]}
    >
      <Image {...rest} style={{ width: "100%", height: "100%" }} />
    </View>
  );
}

const shield = [
  [0.5, 0],
  [0.99, 0.1],
  [0.93, 0.72],
  [0.5, 1],
  [0.07, 0.72],
  [0.01, 0.1],
];
// Decorative. The name always stands beside it. Use the team's place in its
// event for the colour. Without an event, leave it neutral.
export function Mark({
  name,
  index,
  logo,
  size = 26,
}: {
  name: string;
  index?: number;
  logo?: string | null;
  size?: number;
}) {
  const [bad, fail] = useState<string>();
  const uri = image(logo);
  const height = size * 1.11;
  if (uri && bad !== uri)
    return (
      <Picture
        source={{ uri }}

        contentFit="contain"
        transition={120}
        onError={() => fail(uri)}
        style={{
          width: height,
          height,
          borderRadius: height * 0.22,
          backgroundColor: "#ffffff",
        }}
      />
    );
  const points = (from: number) =>
    shield
      .map(([x, y]) => [Math.max(x, from) * size, y * height].join())
      .join(" ");
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{
        width: size,
        height,
        alignItems: "center",
        justifyContent: "center",
        paddingBottom: size * 0.09,
      }}
    >
      <Svg width={size} height={height} style={{ position: "absolute" }}>
        <Polygon
          points={points(0)}
          fill={
            index === undefined || index < 0
              ? "#d5e4f7"
              : crests[index % crests.length]
          }
        />
        <Polygon points={points(0.5)} fill="#0e2342" fillOpacity={0.1} />
      </Svg>
      <Txt
        weight="figure"
        size={size * 0.57}
        color="#08172f"
        allowFontScaling={false}
      >
        {initials(name)}
      </Txt>
    </View>
  );
}
export function Avatar({
  name,
  photo,
  size = 40,
}: {
  size?: number;
  name: string;
  photo: string | null;
}) {
  const { colors } = useTheme();
  const [bad, fail] = useState<string>();
  const uri = image(photo);
  const round = {
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: colors.soft,
  };
  if (uri && bad !== uri)
    return (
      <Picture
        source={{ uri }}

        contentFit="cover"
        contentPosition="top"
        transition={120}
        onError={() => fail(uri)}
        style={round}
      />
    );
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[round, { alignItems: "center", justifyContent: "center" }]}
    >
      <Txt
        weight="bold"
        tone="accent"
        size={size * 0.4}
        allowFontScaling={false}
      >
        {Array.from(name.trim())[0]?.toUpperCase()}
      </Txt>
    </View>
  );
}

// Numbers in columns of a fixed width. The first column takes what is left.
// A row without a page is only text. A disabled button would be read out as such.
function Row({ open, ...props }: ViewProps & { open?: () => void }) {
  return open ? (
    <Pressable accessibilityRole="link" onPress={open} {...props} />
  ) : (
    <View accessible {...props} />
  );
}
export function Table({
  caption,
  columns,
  rows,
  strong = -1,
  shaded = false,
}: {
  caption: string;
  columns: readonly (readonly [name: string, width: number])[];
  rows: {
    // Where the row leads, if anywhere.
    open?: () => void;
    key: string;
    title: ReactNode;
    name: string;
    cells: string[];
  }[];
  // The column that matters most.
  strong?: number;
  // A tinted heading, as on scorecards.
  shaded?: boolean;
}) {
  const { colors } = useTheme();
  // Names grow with the phone's text size. Numbers grow a little, or they
  // would leave no room for the names.
  const most = 1.15;
  const scale = Math.min(useWindowDimensions().fontScale, most);
  const line = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 4,
    paddingVertical: 10,
  };
  const cell = (i: number) => ({
    maxFontSizeMultiplier: most,
    numberOfLines: 1,
    style: {
      width: columns[i][1] * scale,
      textAlign: "right" as const,
      fontVariant: ["tabular-nums" as const],
    },
  });
  return (
    <View>
      <View
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        style={[
          line,
          {
            backgroundColor: shaded ? colors.soft : undefined,
            borderBottomWidth: 1,
            borderBottomColor: colors.line,
          },
        ]}
      >
        <Txt kind="caption" weight="strong" tone="dim" style={{ flex: 1 }}>
          {caption}
        </Txt>
        {columns.map(([name], i) => (
          <Txt
            key={name}
            kind="caption"
            weight="strong"
            tone="dim"
            {...cell(i)}
          >
            {name}
          </Txt>
        ))}
      </View>
      {rows.map((row) => (
        <Row
          key={row.key}
          open={row.open}
          accessibilityLabel={
            row.name +
            ", " +
            row.cells.map((v, i) => columns[i][0] + " " + v).join(", ")
          }
          style={[
            line,
            { borderBottomWidth: 1, borderBottomColor: colors.line },
          ]}
        >
          <View style={{ flex: 1, paddingRight: 8 }}>{row.title}</View>
          {row.cells.map((v, i) => (
            <Txt
              key={i}
              kind="caption"
              tone={i === strong ? "accent" : "ink"}
              weight={i === strong ? "bold" : "regular"}
              {...cell(i)}
            >
              {v}
            </Txt>
          ))}
        </Row>
      ))}
    </View>
  );
}
