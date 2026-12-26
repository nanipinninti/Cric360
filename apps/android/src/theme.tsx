import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SystemUI from "expo-system-ui";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useColorScheme } from "react-native";

// The website's colours.
const light = {
  page: "#fcfdff",
  surface: "#ffffff",
  soft: "#eaf1fb",
  ink: "#08203f",
  dim: "#506580",
  line: "#d8e2ee",
  accent: "#0b55b8",
  onAccent: "#ffffff",
  live: "#b51d48",
  good: "#00696e",
  badge: "#fbe9ee",
};
const dark: typeof light = {
  page: "#090f17",
  surface: "#111b28",
  soft: "#1a2a3f",
  ink: "#f2f7ff",
  dim: "#a4b9d3",
  line: "#24364d",
  accent: "#81c6ff",
  onAccent: "#06203f",
  live: "#ff91aa",
  good: "#66decf",
  badge: "#34202c",
};
// Scoreboards are dark in both themes.
export const board = {
  top: "#0f4a9c",
  back: "#071a36",
  ink: "#ffffff",
  dim: "#b9cbe4",
  sky: "#8fdcff",
  gold: "#ffce59",
  line: "#27426d",
};
export type Colors = typeof light;
export type Choice = "system" | "light" | "dark";
const Context = createContext({
  colors: light,
  dark: false,
  choice: "system" as Choice,
  choose: (_: Choice) => {},
});
export const useTheme = () => useContext(Context);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [choice, set] = useState<Choice>("system");
  useEffect(() => {
    AsyncStorage.getItem("theme")
      .then((v) => (v === "light" || v === "dark") && set(v))
      .catch(() => {});
  }, []);
  const isDark = (choice === "system" ? system : choice) === "dark";
  const colors = isDark ? dark : light;
  // Behind the keyboard and between screens.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.page).catch(() => {});
  }, [colors]);
  return (
    <Context.Provider
      value={{
        colors,
        dark: isDark,
        choice,
        choose(next) {
          set(next);
          void AsyncStorage.setItem("theme", next).catch(() => {});
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
