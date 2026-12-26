import { router, usePathname } from "expo-router";
import { Component, type ReactElement, type ReactNode } from "react";
import { View } from "react-native";
import { dropCopies } from "./saved";
import { Button, Screen, Title } from "./ui";

export function Broken({ again: retry }: { again: () => void }) {
  const path = usePathname();
  const again = () => void dropCopies(path).then(retry);
  return (
    <Screen>
      <View accessibilityRole="alert" style={{ marginTop: 24 }}>
        <Title
          label="Cric360"
          title="Something went wrong on this page"
          detail={
            path.startsWith("/quick/")
              ? "Balls you scored are kept on this phone."
              : "Try again. If it happens again, go to Home."
          }
        />
      </View>
      <View style={{ gap: 12 }}>
        <Button tone="primary" onPress={again}>
          Try again
        </Button>
        <Button
          onPress={() => {
            // Leaving takes the broken page away. Home itself starts again.
            if (path === "/") again();
            else router.dismissTo("/");
          }}
        >
          Home
        </Button>
      </View>
    </Screen>
  );
}

// Around every page, so the other pages and the menu keep working. Balls that
// wait on the phone are never touched.
class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  again = () => this.setState({ failed: false });
  render() {
    return this.state.failed ? (
      <Broken again={this.again} />
    ) : (
      this.props.children
    );
  }
}
export const guarded = ({ children }: { children: ReactElement }) => (
  <Crash>{children}</Crash>
);
