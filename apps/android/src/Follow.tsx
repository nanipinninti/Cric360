import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { follow, refresh, useAccount } from "./account";
import { ApiError } from "./api";
import { Star } from "./icons";
import type { FollowKind } from "./shared";
import { board as dark, useTheme } from "./theme";
import { Button, Txt } from "./ui";

export function Follow({
  kind,
  id,
  name,
  compact,
  board,
  style,
}: {
  kind: FollowKind;
  id: string;
  name: string;
  // Only the star, beside a link.
  compact?: boolean;
  // On a dark blue panel.
  board?: boolean;
  style?: ViewStyle;
}) {
  const { colors } = useTheme();
  const { owner, follows } = useAccount();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (kind === "player" && id === owner?.id) return null;
  if (!owner)
    return compact ? null : (
      <Button
        tone={board ? "board" : "secondary"}
        style={style}
        onPress={() => router.navigate("/signin")}
      >
        Sign in to follow
      </Button>
    );
  const on = !!follows?.some((f) => f.kind === kind && f.id === id);
  const press = async () => {
    if (busy) return;
    if (!follows) {
      fail("Your follows could not load. Trying again…");
      void refresh();
      return;
    }
    wait(true);
    fail("");
    try {
      await follow(kind, id, !on);
    } catch (e) {
      fail(
        e instanceof ApiError ? e.message : "Not saved. Check your connection.",
      );
    }
    wait(false);
  };
  const problem = !!error && !(follows && error.startsWith("Your follows")) && (
    <Txt
      kind="helper"
      color={board ? dark.ink : colors.danger}
      accessibilityLiveRegion="polite"
      style={{ maxWidth: compact ? 130 : undefined }}
    >
      {error}
    </Txt>
  );
  if (!compact)
    return (
      <View style={[{ gap: 8 }, style]}>
        <Button
          tone={board ? "board" : "secondary"}
          busy={busy}
          label={(on ? "Following " : "Follow ") + name}
          onPress={() => void press()}
        >
          {on ? "★ Following" : "☆ Follow"}
        </Button>
        {problem}
      </View>
    );
  return (
    <>
      {problem}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"Follow " + name}
        accessibilityState={{ selected: on, busy }}
        aria-pressed={on}
        disabled={busy}
        onPress={() => void press()}
        android_ripple={{ color: colors.line, borderless: true, radius: 22 }}
        style={{
          width: 48,
          height: 48,
          alignItems: "center",
          justifyContent: "center",
          opacity: busy ? 0.5 : 1,
        }}
      >
        <Star
          size={19}
          color={on ? colors.gold : colors.dim}
          fill={on ? colors.gold : "none"}
        />
      </Pressable>
    </>
  );
}
