import {
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Field } from "../forms";
import { Check, ChevronDown } from "../icons";
import { teamFor, type Room } from "../shared";
import { useTheme } from "../theme";
import { Button, Kicker, Mark, Txt } from "../ui";

// Opening or closing a window puts something else under the finger. A second
// tap within half a second must not press that.
let last = 0;
export const settle = () => void (last = Date.now());
export function calm(work: () => void) {
  if (Date.now() - last < 500) return settle();
  work();
}
export const Act = ({ onPress, ...rest }: ComponentProps<typeof Button>) => (
  <Button {...rest} onPress={() => calm(onPress)} />
);

// A window over the page. It holds no text fields, the keyboard would hide them.
export function Popup({
  title,
  eyebrow,
  onClose,
  children,
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    settle();
    return settle;
  }, []);
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={onClose}
      aria-label={title}
    >
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          paddingHorizontal: 20,
          paddingTop: insets.top + 20,
          paddingBottom: insets.bottom + 20,
          backgroundColor: "#020a18b3",
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: "100%",
            maxWidth: 440,
            maxHeight: "100%",
            alignSelf: "center",
            borderRadius: 18,
            backgroundColor: colors.surface,
          }}
        >
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 14, padding: 22 }}
          >
            {!!eyebrow && <Kicker>{eyebrow}</Kicker>}
            <Txt kind="section">{title}</Txt>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export type Option = { value: string; label: string };
// One of many. The website uses the browser's own list here.
export function Select({
  label,
  options,
  value,
  empty,
  change,
  disabled = false,
}: {
  label: string;
  options: Option[];
  value: string;
  // What it says while nothing is chosen.
  empty: string;
  change: (value: string) => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, show] = useState(false);
  const chosen = options.find((o) => o.value === value)?.label ?? empty;
  const close = () => {
    settle();
    show(false);
  };
  return (
    <View style={{ gap: 6, marginBottom: 16 }}>
      <Txt kind="nav" importantForAccessibility="no" aria-hidden>
        {label}
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ", " + chosen}
        accessibilityState={{ expanded: open, disabled }}
        aria-expanded={open}
        disabled={disabled}
        onPress={() => calm(() => show(true))}
        style={{
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: colors.dim,
          backgroundColor: colors.surface,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Txt numberOfLines={2} style={{ flex: 1 }}>
          {chosen}
        </Txt>
        <ChevronDown size={18} color={colors.dim} />
      </Pressable>
      {open && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={close}
          aria-label={label}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "flex-end",
              paddingTop: insets.top + 60,
              backgroundColor: "#020a18b3",
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={"Close " + label}
              onPress={close}
              style={{ flex: 1, minHeight: 48 }}
            />
            <View
              accessibilityViewIsModal
              style={{
                flexShrink: 1,
                width: "100%",
                maxWidth: 780,
                alignSelf: "center",
                padding: 16,
                paddingBottom: insets.bottom + 12,
                borderTopLeftRadius: 18,
                borderTopRightRadius: 18,
                backgroundColor: colors.surface,
              }}
            >
              <Txt kind="card" accessibilityRole="header">
                {label}
              </Txt>
              <FlatList
                accessibilityRole="radiogroup"
                accessibilityLabel={label}
                style={{ flexGrow: 0, marginTop: 6 }}
                data={options}
                keyExtractor={(o) => o.value}
                initialNumToRender={16}
                renderItem={({ item: o }) => {
                  const on = o.value === value;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      onPress={() => {
                        close();
                        change(o.value);
                      }}
                      android_ripple={{ color: colors.soft }}
                      style={{
                        minHeight: 50,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        paddingVertical: 10,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.line,
                      }}
                    >
                      <Txt
                        tone={on ? "accent" : "ink"}
                        weight={on ? "strong" : undefined}
                        style={{ flex: 1 }}
                      >
                        {o.label}
                      </Txt>
                      {on && <Check size={18} color={colors.accent} />}
                    </Pressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

// Points are whole numbers. "1,500" is accepted, "1.5" is not made into 15.
export const Amount = ({
  label,
  value,
  change,
  error,
  ...rest
}: Omit<TextInputProps, "value"> & {
  ref?: Ref<{ blur(): void }>;
  label: string;
  value: string;
  change: (value: string) => void;
  error?: string;
}) => (
  <Field
    inputMode="numeric"
    autoComplete="off"
    selectTextOnFocus
    maxLength={13}
    {...rest}
    label={label}
    value={value}
    error={error}
    onChangeText={(text) => change(text.replace(/[,\s]/g, ""))}
  />
);
export const pointsError = (value: string, min = 1) => {
  const n = Number(value);
  return value === "" || !Number.isSafeInteger(n) || n < min || n > 100_000_000
    ? `Enter a whole number from ${min} to 100,000,000.`
    : "";
};

export function Crest({
  room,
  id,
  size = 26,
}: {
  room: Room;
  id: string | null;
  size?: number;
}) {
  const team = teamFor(room, id);
  return team ? (
    <Mark
      name={team.name}
      logo={team.logoUrl}
      index={room.teams.indexOf(team)}
      size={size}
    />
  ) : null;
}
// A name on the left and its value on the right.
export function Pair({ name, value }: { name: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "space-between",
        gap: 10,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <Txt kind="note">{name}</Txt>
      <Txt kind="card" tone="accent">
        {value}
      </Txt>
    </View>
  );
}
export function Problem({ children }: { children: string }) {
  const { colors } = useTheme();
  return (
    <Txt kind="helper" color={colors.danger} accessibilityLiveRegion="polite">
      {children}
    </Txt>
  );
}
