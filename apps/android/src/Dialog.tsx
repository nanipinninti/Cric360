import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "./icons";
import { useTheme } from "./theme";
import { Kicker, Txt } from "./ui";

export function Dialog({
  title,
  eyebrow,
  close,
  children,
}: {
  title: string;
  eyebrow?: string;
  close: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      transparent
      animationType="fade"
      accessibilityLabel={title}
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, backgroundColor: "#020a18b3" }}
      >
        {/* The keyboard sets the padding outside, so the edges are kept here. */}
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            paddingHorizontal: 14,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
          }}
        >
          <View
            accessibilityViewIsModal
            style={{
              width: "100%",
              maxWidth: 480,
              maxHeight: "100%",
              alignSelf: "center",
              borderRadius: 18,
              overflow: "hidden",
              backgroundColor: colors.surface,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingTop: 14,
                paddingLeft: 20,
                paddingRight: 8,
              }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                {!!eyebrow && <Kicker>{eyebrow}</Kicker>}
                <Txt kind="section">{title}</Txt>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                style={{
                  width: 48,
                  height: 48,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={20} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView
              style={{ flexGrow: 0 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 14, padding: 20, paddingTop: 12 }}
            >
              {children}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
