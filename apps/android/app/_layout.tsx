import { useFonts } from "expo-font";
import { GoogleSansFlex_400Regular } from "@expo-google-fonts/google-sans-flex/400Regular";
import { GoogleSansFlex_500Medium } from "@expo-google-fonts/google-sans-flex/500Medium";
import { GoogleSansFlex_600SemiBold } from "@expo-google-fonts/google-sans-flex/600SemiBold";
import { GoogleSansFlex_700Bold } from "@expo-google-fonts/google-sans-flex/700Bold";
import { GoogleSansFlex_900Black } from "@expo-google-fonts/google-sans-flex/900Black";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { NavigationBar } from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Broken, guarded } from "../src/Crash";
import { restore, useAccountUpdates } from "../src/account";
import { ThemeProvider, useTheme } from "../src/theme";

// For a failure outside the pages, which each have their own.
export function ErrorBoundary({ retry }: { retry: () => Promise<void> }) {
  return (
    <ThemeProvider>
      <Broken again={() => void retry()} />
    </ThemeProvider>
  );
}

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function Layout() {
  const [ready, failed] = useFonts({
    GoogleSansFlex_400Regular,
    GoogleSansFlex_500Medium,
    GoogleSansFlex_600SemiBold,
    GoogleSansFlex_700Bold,
    GoogleSansFlex_900Black,
    GoogleSansFlexCondensed_700Bold: require("../assets/fonts/GoogleSansFlexCondensed-Bold.ttf"),
  });
  const [known, know] = useState(false);
  useEffect(() => void restore().then(() => know(true)), []);
  const shown = known && (ready || !!failed);
  useAccountUpdates(known);
  useEffect(() => {
    if (shown) void SplashScreen.hideAsync().catch(() => {});
  }, [shown]);
  return shown ? (
    <ThemeProvider>
      <Pages />
    </ThemeProvider>
  ) : null;
}
function Pages() {
  const { colors, dark } = useTheme();
  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      <NavigationBar style={dark ? "light" : "dark"} />
      <Stack
        screenLayout={guarded}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.page },
        }}
      />
    </>
  );
}
