import { Tabs } from "expo-router";
import { guarded } from "../../src/Crash";
import { useTheme } from "../../src/theme";
import { BottomBar, InTabs } from "../../src/ui";

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <InTabs value>
      <Tabs
        // Back returns to Home first, then leaves the app.
        backBehavior="initialRoute"
        screenLayout={guarded}
        tabBar={() => <BottomBar />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.page },
        }}
      >
        {/* Without their names here, no tab is ever shown. */}
        {["index", "matches", "tournaments", "more"].map((name) => (
          <Tabs.Screen key={name} name={name} />
        ))}
      </Tabs>
    </InTabs>
  );
}
