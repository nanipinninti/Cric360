import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import {
  Modal,
  Pressable,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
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
    <Modal transparent animationType="fade" onRequestClose={onNo}>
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
