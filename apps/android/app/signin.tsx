import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { signIn, signInDemo, useAccount } from "../src/account";
import { ApiError } from "../src/api";
import { board } from "../src/theme";
import {
  Brand,
  Button,
  Crumbs,
  Loading,
  Notice,
  Panel,
  Screen,
  Section,
  TextLink,
  Txt,
} from "../src/ui";

const demo = [
  ["player", "Player"],
  ["organizer", "Organizer"],
  ["admin", "Super Admin"],
  ["other", "Other"],
] as const;
// Back to the page that asked, or Home.
const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));

export default function SignIn() {
  const { session, owner, error: unread } = useAccount();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const enter = async (work: () => Promise<boolean | void>) => {
    wait(true);
    fail("");
    try {
      // False when they closed Google's window. Then nothing went wrong.
      if ((await work()) !== false) leave();
    } catch (e) {
      fail(
        e instanceof ApiError
          ? e.message
          : e instanceof Error && /Google/.test(e.message)
            ? e.message
            : "Can't reach Cric360. Check your connection.",
      );
    }
    wait(false);
  };
  return (
    <Screen>
      <Crumbs to="/" label="Back" />
      <Panel style={{ paddingVertical: 30, gap: 12 }}>
        <Brand color={board.ink} />
        <Txt
          accessibilityRole="header"
          weight="figure"
          size={44}
          color={board.ink}
          style={{ marginTop: 26 }}
        >
          Welcome
        </Txt>
        <Txt color={board.dim}>Score, play and follow your club.</Txt>
      </Panel>
      <Section title="Sign in or create an account">
        <Txt tone="dim" style={{ marginBottom: 18 }}>
          Use your Google account. There is no new password.
        </Txt>
        <View style={{ gap: 14 }}>
          {!!(error || (!session && unread)) && (
            <Notice>{error || unread}</Notice>
          )}
          {busy ? (
            <Loading label="Signing in…" />
          ) : owner ? (
            <Button onPress={leave}>{"Continue as " + owner.name}</Button>
          ) : (
            (!session || session.googleClientId) && (
              <GoogleButton onPress={() => void enter(signIn)} />
            )
          )}
        </View>
      </Section>
      {session?.demo && !busy && !owner && (
        <Section title="Local demo accounts">
          <Txt kind="note" tone="dim" style={{ marginBottom: 14 }}>
            Use fictional data only.
          </Txt>
          <View style={{ gap: 10 }}>
            {demo.map(([identity, name]) => (
              <Button
                key={identity}
                onPress={() => void enter(() => signInDemo(identity))}
              >
                {name}
              </Button>
            ))}
          </View>
        </Section>
      )}
      <View style={{ marginTop: 22, alignItems: "center" }}>
        <TextLink onPress={leave}>Watch as guest</TextLink>
        <Txt kind="helper" tone="dim" style={{ textAlign: "center" }}>
          Your email stays off public scorecards.
        </Txt>
      </View>
    </Screen>
  );
}

// Drawn the way Google asks: its own colours on white, in both themes.
function GoogleButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 50,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        borderRadius: 25,
        borderWidth: 1,
        borderColor: "#747775",
        backgroundColor: pressed ? "#eef1f5" : "#ffffff",
      })}
    >
      <Svg width={20} height={20} viewBox="0 0 48 48" aria-hidden>
        <Path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <Path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <Path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <Path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </Svg>
      <Txt kind="button" color="#1f1f1f">
        Continue with Google
      </Txt>
    </Pressable>
  );
}
