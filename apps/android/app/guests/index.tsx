import { router, type Href } from "expo-router";
import { useAccount } from "../../src/account";
import { Mine } from "../../src/forms";
import { managedEvents } from "../../src/shared";
import { Button, Crumbs, Empty, LinkRow, Screen, Title } from "../../src/ui";

export default function Guests() {
  const { session } = useAccount();
  return (
    <Screen>
      <Crumbs to="/settings" label="Back" />
      <Title
        label="Event roster"
        title="Guest participants"
        detail="Choose a tournament to add guests and their photos."
      />
      <Mine>
        {(me) => {
          const events = managedEvents(me, !!session?.user?.admin);
          return events.length ? (
            events.map((e) => (
              <LinkRow
                key={e.id}
                title={e.name}
                onPress={() => router.push(`/guests/${e.id}` as Href)}
              />
            ))
          ) : (
            <Empty title="Organizer access required. Ask an administrator for access to your event.">
              <Button onPress={() => router.navigate("/organizer" as Href)}>
                Organizer access
              </Button>
            </Empty>
          );
        }}
      </Mine>
    </Screen>
  );
}
