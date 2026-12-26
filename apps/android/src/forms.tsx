import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { refresh, signOut, useAccount } from "./account";
import { message } from "./api";
import type { Me } from "./shared";
import { useTheme } from "./theme";
import { Button, Empty, Loading, Notice, Txt } from "./ui";

// Pages about the person's own account.
export function Mine({ children }: { children: (me: Me) => ReactNode }) {
  const { owner, me, error } = useAccount();
  if (!owner)
    return (
      <Empty title="Sign in to see this page.">
        <Button tone="primary" onPress={() => router.navigate("/signin")}>
          Sign in
        </Button>
      </Empty>
    );
  if (me) return children(me);
  return error ? (
    <Empty title={error}>
      <Button onPress={() => void refresh()}>Try again</Button>
    </Empty>
  ) : (
    <Loading label="Loading your account…" />
  );
}

export function SignOut() {
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  return (
    <View style={{ marginTop: 24, gap: 12, alignItems: "flex-start" }}>
      <Button
        busy={busy}
        onPress={() => {
          wait(true);
          fail("");
          signOut()
            .catch((e) => fail("You are still signed in. " + message(e)))
            .finally(() => wait(false));
        }}
      >
        Sign out
      </Button>
      {!!error && <Notice>{error}</Notice>}
    </View>
  );
}

export function Field({
  label,
  error,
  ...input
}: TextInputProps & { label: string; error?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6, marginBottom: 16 }}>
      <Txt kind="nav">{label}</Txt>
      <TextInput
        accessibilityLabel={error ? label + ". " + error : label}
        placeholderTextColor={colors.dim}
        maxLength={80}
        {...input}
        style={{
          minHeight: 48,
          paddingHorizontal: 14,
          paddingVertical: 11,
          borderRadius: 11,
          borderWidth: 1,
          borderColor: error ? colors.danger : colors.dim,
          backgroundColor: colors.surface,
          fontFamily: "GoogleSansFlex_400Regular",
          fontSize: 16,
          color: colors.ink,
        }}
      />
      {!!error && (
        <Txt
          kind="helper"
          color={colors.danger}
          accessibilityLiveRegion="polite"
        >
          {error}
        </Txt>
      )}
    </View>
  );
}

// The whole line can be pressed, not only the small switch.
export function Toggle({
  label,
  value,
  disabled = false,
  change,
}: {
  label: string;
  value: boolean;
  disabled?: boolean;
  change: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      disabled={disabled}
      onPress={() => change(!value)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 56,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.line,
      }}
    >
      <Txt style={{ flex: 1 }} tone={disabled ? "dim" : "ink"}>
        {label}
      </Txt>
      <View
        style={{
          width: 48,
          height: 28,
          padding: 3,
          borderRadius: 14,
          alignItems: value ? "flex-end" : "flex-start",
          backgroundColor: value ? colors.accent : colors.dim,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: colors.surface,
          }}
        />
      </View>
    </Pressable>
  );
}

// One answer from a short list. With `clear`, pressing the answer again takes
// it back.
export function Choice<T extends string | number>({
  label,
  options,
  value,
  change,
  clear,
}: {
  label: string;
  // The third part says why an answer is not possible now.
  options: readonly (readonly [T, string, string?])[];
  value: T | undefined;
  change: (value: T) => void;
  clear?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="nav">{label}</Txt>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
      >
        {options.map(([key, name, not]) => {
          const on = key === value;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityLabel={not ? name + ", " + not : name}
              accessibilityState={{ checked: on, disabled: !!not }}
              aria-checked={on}
              disabled={!!not}
              onPress={() => (on && clear ? clear() : change(key))}
              style={{
                minHeight: 48,
                minWidth: 48,
                paddingHorizontal: 14,
                paddingVertical: 6,
                borderRadius: 11,
                borderWidth: 1,
                alignItems: "center",
                justifyContent: "center",
                borderStyle: not ? "dashed" : "solid",
                borderColor: on ? colors.accent : colors.edge,
                backgroundColor: on ? colors.accent : colors.surface,
              }}
            >
              <Txt
                kind="nav"
                color={on ? colors.onAccent : not ? colors.dim : colors.ink}
              >
                {name}
              </Txt>
              {!!not && (
                <Txt size={12} tone="dim">
                  {not}
                </Txt>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// A page over the page, for one task.
export function Sheet({
  title,
  detail,
  close,
  foot,
  children,
}: {
  title: string;
  detail?: string;
  close: () => void;
  // Buttons that stay in view while the rest scrolls.
  foot?: ReactNode;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      transparent
      animationType="slide"
      onRequestClose={close}
      aria-label={title}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, justifyContent: "flex-end" }}
      >
        <Pressable
          accessibilityLabel="Close"
          accessibilityRole="button"
          onPress={close}
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: "#020a18b3",
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            maxHeight: "88%",
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            overflow: "hidden",
            backgroundColor: colors.surface,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              gap: 18,
              padding: 20,
              paddingBottom: foot ? 20 : insets.bottom + 20,
              width: "100%",
              maxWidth: 620,
              alignSelf: "center",
            }}
          >
            <View>
              {!!detail && (
                <Txt kind="helper" tone="dim">
                  {detail}
                </Txt>
              )}
              <Txt kind="section">{title}</Txt>
            </View>
            {children}
          </ScrollView>
          {foot && (
            <View
              style={{
                gap: 10,
                paddingHorizontal: 20,
                paddingTop: 12,
                paddingBottom: insets.bottom + 14,
                borderTopWidth: 1,
                borderTopColor: colors.line,
              }}
            >
              {foot}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Ask({
  title,
  detail,
  yes,
  no,
  onYes,
  onNo,
}: {
  title: string;
  detail: string;
  yes: string;
  no: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Modal
      transparent
      animationType="fade"
      onRequestClose={onNo}
      aria-label={title}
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
            alignSelf: "center",
            gap: 14,
            padding: 22,
            borderRadius: 18,
            backgroundColor: colors.surface,
          }}
        >
          <Txt kind="section">{title}</Txt>
          <Txt tone="dim">{detail}</Txt>
          <Button onPress={onNo}>{no}</Button>
          <Button tone="danger" onPress={onYes}>
            {yes}
          </Button>
        </View>
      </View>
    </Modal>
  );
}
