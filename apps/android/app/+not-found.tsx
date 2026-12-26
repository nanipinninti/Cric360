import { router } from "expo-router";
import { Button, Empty, Screen } from "../src/ui";

export default function Missing() {
  return (
    <Screen title="Not found" back>
      <Empty title="This page does not exist in the app.">
        <Button onPress={() => router.replace("/")}>Go to Home</Button>
      </Empty>
    </Screen>
  );
}
