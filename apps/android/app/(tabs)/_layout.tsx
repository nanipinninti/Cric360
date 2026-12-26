import { Tabs } from "expo-router";
import { CalendarDays, House, Trophy, User } from "../../src/icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../src/theme";
import { Txt } from "../../src/ui";

const tabs = [
  ["index", "Home", House],
  ["matches", "Matches", CalendarDays],
  ["tournaments", "Tournaments", Trophy],
  ["profile", "Profile", User],
] as const;

export default function TabsLayout() {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      // Back returns to Home first, then leaves the app.
      backBehavior="initialRoute"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.dim,
        tabBarStyle: {
          height: 66 + bottom,
          paddingTop: 6,
          paddingBottom: bottom + 6,
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          elevation: 0,
        },
        sceneStyle: { backgroundColor: colors.page },
      }}
    >
      {tabs.map(([name, title, Icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ color }) => <Icon size={24} color={color} />,
            tabBarLabel: ({ color, focused }) => (
              <Txt
                size={12.5}
                weight={focused ? "bold" : "medium"}
                color={color as string}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
                {title}
              </Txt>
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
