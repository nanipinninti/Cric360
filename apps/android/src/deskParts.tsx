import { useState, type ComponentType, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Field } from "./forms";
import { Check, ChevronDown } from "./icons";
import { useAccount } from "./account";
import type { Remote } from "./remote";
import type { Tournament } from "./shared";
import { useSubmit } from "./submit";
import { useTheme } from "./theme";
import { Button, Card, Fold, Notice, Txt } from "./ui";
import { slashes } from "./words";

export type DeskProps = { t: Tournament; refresh: () => Promise<void> };

// The copy on the phone has no entries, so a tournament can be managed only
// after an answer from the server. A failed refresh later keeps open forms.
export function useDesk(cup: Remote<Tournament>) {
  const { owner } = useAccount();
  const [known, know] = useState<string>();
  const now = owner?.id;
  if (cup.data && !cup.stale && known !== now) know(now);
  return !!cup.data?.manager && !!now && known === now;
}

export const useSave = () =>
  useSubmit(
    "Connection lost. It is not known whether this was saved. You can safely try again.",
  );

// One job, in the place of the button that opened it. It stays in the page, so
// the page keeps an open field above the keyboard.
export function Task({
  title,
  about,
  error,
  yes,
  working,
  busy,
  danger = false,
  no = "Cancel",
  onYes,
  close,
  children,
}: {
  title: string;
  about: string;
  error?: string;
  yes?: string;
  working?: string;
  busy: boolean;
  danger?: boolean;
  no?: string;
  onYes?: () => void;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Card style={{ padding: 16, gap: 12, marginVertical: 6 }}>
      <View accessibilityLiveRegion="polite">
        <Txt kind="helper" tone="dim">
          {about}
        </Txt>
        <Txt kind="section">{title}</Txt>
      </View>
      {children}
      {!!error && <Notice>{error}</Notice>}
      <View style={{ gap: 10 }}>
        {yes && onYes && (
          <Button
            tone={danger ? "danger" : "primary"}
            busy={busy}
            onPress={onYes}
          >
            {busy ? (working ?? "Saving…") : yes}
          </Button>
        )}
        <Button busy={busy} onPress={close}>
          {no}
        </Button>
      </View>
    </Card>
  );
}

// One part of the desk that opens and closes.
export function Part({
  icon: Icon,
  title,
  open,
  children,
}: {
  icon?: ComponentType<{ size: number; color: string }>;
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Fold
      label={title}
      open={open}
      head={
        <>
          {Icon && <Icon size={17} color={colors.ink} />}
          <Txt kind="nav" style={{ flexShrink: 1 }}>
            {title}
          </Txt>
        </>
      }
    >
      {children}
    </Fold>
  );
}

export function Select({
  label,
  value,
  options,
  change,
  empty = "Choose",
  busy = false,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  change: (value: string) => void;
  empty?: string;
  busy?: boolean;
}) {
  const { colors } = useTheme();
  const [open, show] = useState(false);
  const chosen = options.find(([key]) => key === value)?.[1];
  return (
    <View style={{ gap: 6, marginBottom: 16 }}>
      <Txt kind="nav">{label}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label + ", " + (chosen ?? empty)}
        accessibilityState={{ expanded: open, disabled: busy }}
        aria-expanded={open}
        disabled={busy}
        onPress={() => show(true)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: colors.dim,
          backgroundColor: colors.surface,
        }}
      >
        <Txt tone={chosen ? "ink" : "dim"} style={{ flex: 1 }}>
          {chosen ?? empty}
        </Txt>
        <ChevronDown size={18} color={colors.dim} />
      </Pressable>
      {open && (
        <Modal
          transparent
          animationType="fade"
          onRequestClose={() => show(false)}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              padding: 20,
              backgroundColor: "#020a18b3",
            }}
          >
            <View
              accessibilityViewIsModal
              style={{
                width: "100%",
                maxWidth: 440,
                maxHeight: "86%",
                alignSelf: "center",
                gap: 12,
                padding: 20,
                borderRadius: 18,
                backgroundColor: colors.surface,
              }}
            >
              <Txt kind="section">{label}</Txt>
              <ScrollView style={{ flexShrink: 1 }}>
                <View accessibilityRole="radiogroup" accessibilityLabel={label}>
                  {options.map(([key, name]) => {
                    const on = key === value;
                    return (
                      <Pressable
                        key={key}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        aria-checked={on}
                        onPress={() => {
                          show(false);
                          if (!on) change(key);
                        }}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          minHeight: 50,
                          paddingVertical: 10,
                          borderBottomWidth: 1,
                          borderBottomColor: colors.line,
                        }}
                      >
                        <Txt style={{ flex: 1 }}>{name}</Txt>
                        {on && <Check size={18} color={colors.accent} />}
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
              <Button onPress={() => show(false)}>Cancel</Button>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

// The number of overs, or nothing when the text is not one the server takes.
export const oversOf = (text: string) =>
  /^\d{1,2}$/.test(text) && +text >= 1 && +text <= 50 ? +text : undefined;
export const oversProblem = "Enter a number of overs from 1 to 50.";
export const Overs = ({
  label = "Overs per side",
  value,
  busy,
  error,
  change,
}: {
  label?: string;
  value: string;
  busy: boolean;
  error?: string;
  change: (value: string) => void;
}) => (
  <Field
    label={label}
    inputMode="numeric"
    maxLength={2}
    editable={!busy}
    value={value}
    error={error}
    onChangeText={(text) => change(text.replace(/\D/g, ""))}
  />
);

// A start in the phone's own time zone, typed as day/month/year and 24 hours.
export type Moment = { date: string; time: string };
const two = (n: number) => String(n).padStart(2, "0");
export function momentOf(iso: string): Moment {
  const d = new Date(iso);
  return {
    date: [two(d.getDate()), two(d.getMonth() + 1), d.getFullYear()].join("/"),
    time: two(d.getHours()) + ":" + two(d.getMinutes()),
  };
}
export function startOf({ date, time }: Moment) {
  const [d, m, y] = date.split("/").map(Number);
  const [h, min] = time.split(":").map(Number);
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(date) || !/^\d{1,2}:\d\d$/.test(time))
    return;
  const at = new Date(y, m - 1, d, h, min);
  // Also refuses an hour that a change of the clocks skips.
  const real =
    at.getFullYear() === y &&
    at.getMonth() === m - 1 &&
    at.getDate() === d &&
    at.getHours() === h &&
    at.getMinutes() === min;
  return real && y >= 2000 && y < 2100 ? at : undefined;
}
export const startProblem =
  "Enter a start like 25/08/2027 and 18:30, in 24-hour time.";
const colon = (text: string) => {
  const typed = text.match(/^(\d{1,2})[:. ](\d{0,2})/);
  if (typed) return typed[1] + ":" + typed[2];
  const n = text.replace(/\D/g, "").slice(0, 4);
  return n.length > 2 ? n.slice(0, 2) + ":" + n.slice(2) : n;
};
export function Start({
  value,
  busy,
  wrong,
  change,
}: {
  value: Moment;
  busy: boolean;
  wrong?: boolean;
  change: (value: Moment) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 4 }}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 3 }}>
          <Field
            label="Start date"
            inputMode="numeric"
            placeholder="DD/MM/YYYY"
            editable={!busy}
            value={value.date}
            onChangeText={(text) =>
              change({ ...value, date: slashes(text, value.date) })
            }
          />
        </View>
        <View style={{ flex: 2 }}>
          <Field
            label="Start time"
            inputMode="numeric"
            placeholder="HH:MM"
            editable={!busy}
            value={value.time}
            onChangeText={(text) => change({ ...value, time: colon(text) })}
          />
        </View>
      </View>
      {wrong && (
        <Txt
          kind="helper"
          color={colors.danger}
          accessibilityLiveRegion="polite"
          style={{ marginTop: -8, marginBottom: 14 }}
        >
          {startProblem}
        </Txt>
      )}
    </View>
  );
}
