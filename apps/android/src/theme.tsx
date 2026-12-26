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

// The website's colours, from its running pages.
const light = {
  page: "#fcfdff",
  surface: "#ffffff",
  soft: "#eff3f8",
  ink: "#101e31",
  dim: "#506075",
  line: "#dbe3ec",
  edge: "#bfc9d4",
  accent: "#0754b3",
  onAccent: "#ffffff",
  live: "#b51d48",
  good: "#00664b",
  danger: "#aa1b3c",
  gold: "#8a4b00",
  nav: "#06203f",
  glass: "#f4f9fff2",
  glassEdge: "#0b2a5226",
};
const dark: typeof light = {
  page: "#090f17",
  surface: "#111b28",
  soft: "#192637",
  ink: "#f5f8fd",
  dim: "#abbcd0",
  line: "#283748",
  edge: "#425263",
  accent: "#70cfff",
  onAccent: "#031729",
  live: "#ff91aa",
  good: "#74e1bc",
  danger: "#ff96a5",
  gold: "#ffce59",
  nav: "#ffffff",
  glass: "#0a1b33f2",
  glassEdge: "#ffffff24",
};
// Scoreboards are dark in both themes.
export const board = {
  ink: "#ffffff",
  dim: "#c9dcf5",
  kicker: "#8fe0ff",
  gold: "#ffce59",
  onGold: "#14203a",
  panel: "#071a38",
  line: "#ffffff30",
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
