import { router, type Href } from "expo-router";
import { View } from "react-native";
import { useAccount } from "../src/account";
import { Mine, SignOut } from "../src/forms";
import {
  Bell,
  Camera,
  ChartNoAxesColumn,
  ChevronRight,
  LayoutDashboard,
  LockKeyhole,
  ShieldCheck,
  Users,
} from "../src/icons";
import {
  Button,
  Card,
  Crumbs,
  LinkRow,
  Notice,
  Screen,
  Section,
  Title,
  Txt,
} from "../src/ui";

export default function Settings() {
  const { session, owner } = useAccount();
  const user = session?.user;
  return (
    <Screen>
      <Crumbs to="/more" label="Back" />
      <Mine>
        {(me) => (
          <>
            <Title
              label="Preferences"
              title="Settings"
              detail={
                (me.profile?.name || owner!.name) +
                " · " +
                (session?.demo ? "Local demo" : "Google account")
              }
            />
            <Button
              tone="primary"
              style={{ alignSelf: "flex-start", marginBottom: 10 }}
              onPress={() => router.navigate("/profile")}
            >
              {me.profile ? "Edit profile" : "Create player profile"}
            </Button>
            <LinkRow
              icon={Camera}
              title="Player photo"
              detail={
                me.profile?.photoUrl ? "Replace or remove" : "Add a photo"
              }
              onPress={() => router.navigate("/photo")}
            />
            <LinkRow
              icon={LockKeyhole}
              title="Profile privacy"
              detail={
                me.profile?.visible ? "Public · Limited fields" : "Private"
              }
              onPress={() => router.navigate("/privacy")}
            />
            {me.profile?.visible && (
              <LinkRow
                icon={ChevronRight}
                title="View public profile"
                detail="See what spectators can view"
                onPress={() => router.push(`/player/${owner!.id}`)}
              />
            )}
            <LinkRow
              icon={ChartNoAxesColumn}
              title="My statistics"
              detail="Career figures and player code"
              onPress={() => router.push(`/player/${owner!.id}`)}
            />
            <LinkRow
              icon={ShieldCheck}
              title="Organizer access"
              detail={me.application?.status || "Apply or check status"}
              onPress={() => router.navigate("/organizer" as Href)}
            />
            <LinkRow
              icon={Bell}
              title="Updates"
              detail="Following, notifications and email"
              onPress={() => router.navigate("/updates")}
            />
            {(user?.admin || me.roles.some((r) => r.role === "organizer")) && (
              <LinkRow
                icon={Users}
                title="Guest participants"
                onPress={() => router.navigate("/guests" as Href)}
              />
            )}
            {user?.admin && (
              <LinkRow
                icon={LayoutDashboard}
                title="Super Admin dashboard"
                onPress={() => router.navigate("/admin" as Href)}
              />
            )}
            <Section title="Sign-in and roles">
              <Card style={{ padding: 16, gap: 10 }}>
                <Txt>
                  {session?.demo ? "Local demonstration account" : user?.email}
                </Txt>
                {user?.admin && <Txt tone="dim">Super Admin</Txt>}
                {!me.roles.length && !user?.admin && (
                  <Txt tone="dim">No event roles assigned.</Txt>
                )}
                {me.roles.map((r) => (
                  <View
                    key={r.role + r.eventId}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Txt weight="strong" style={{ flex: 1 }}>
                      {me.events.find((e) => e.id === r.eventId)?.name}
                    </Txt>
                    <Txt tone="dim">{r.role}</Txt>
                  </View>
                ))}
              </Card>
            </Section>
            <View style={{ marginTop: 20 }}>
              <Notice>Your email and date of birth stay private.</Notice>
            </View>
          </>
        )}
      </Mine>
      {owner && <SignOut />}
    </Screen>
  );
}
