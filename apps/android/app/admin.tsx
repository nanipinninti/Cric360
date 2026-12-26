import { router, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useAccount } from "../src/account";
import { Select, useSave } from "../src/deskParts";
import { Ask, Field, Mine } from "../src/forms";
import { ChevronDown, ChevronUp } from "../src/icons";
import { useRemote } from "../src/remote";
import { activity, eventRoles, type Admin } from "../src/shared";
import { useTheme } from "../src/theme";
import {
  Button,
  Card,
  Chips,
  Crumbs,
  Empty,
  LinkRow,
  Loaded,
  Notice,
  Screen,
  SearchBox,
  Section,
  Table,
  Title,
  Txt,
} from "../src/ui";
import { day } from "../src/words";

const tabs = ["Dashboard", "Requests", "Accounts", "Audit"] as const;
type Tab = (typeof tabs)[number];
type Props = { data: Admin; reload: () => Promise<void> };
type Account = Admin["users"][number];

export default function AdminPage() {
  const { session, owner } = useAccount();
  return owner && session?.user?.admin ? (
    <Office key={owner.id} id={owner.id} />
  ) : (
    <Screen>
      <Crumbs to="/settings" label="Back" />
      <Mine>
        {() => (
          <Empty
            title={
              session
                ? "Super Admin access required."
                : "Administration needs a connection."
            }
          />
        )}
      </Mine>
    </Screen>
  );
}

function Office({ id }: { id: string }) {
  const admin = useRemote<Admin>("/admin", 30_000);
  const [tab, show] = useState<Tab>("Dashboard");
  return (
    <Screen remote={admin}>
      <Crumbs to="/settings" label="Back">
        Super Admin
      </Crumbs>
      <View style={{ marginBottom: 20 }}>
        <Chips
          label="Super Admin"
          options={tabs.map((x) => [x, x] as const)}
          value={tab}
          change={show}
        />
      </View>
      <Loaded remote={admin} what="dashboard">
        {(data) => {
          const props = { data, reload: admin.reload };
          return tab === "Dashboard" ? (
            <Dashboard {...props} show={show} />
          ) : tab === "Requests" ? (
            <>
              <Title
                label="Administration"
                title="Verification"
                detail="Who asked to organize tournaments."
              />
              <Requests {...props} all />
            </>
          ) : tab === "Accounts" ? (
            <Accounts {...props} id={id} />
          ) : (
            <Audit data={data} />
          );
        }}
      </Loaded>
    </Screen>
  );
}

function Dashboard({ show, ...props }: Props & { show: (tab: Tab) => void }) {
  const { colors } = useTheme();
  const { data } = props;
  const [all, more] = useState(false);
  const roles = eventRoles.map((label) => ({
    label,
    count: data.users.filter(
      (u) => u.active && u.roles.some((r) => r.role === label),
    ).length,
  }));
  return (
    <>
      <Txt kind="title" style={{ marginBottom: 14 }}>
        Operations
      </Txt>
      <View style={{ gap: 12 }}>
        <Button tone="primary" onPress={() => show("Requests")}>
          Review requests
        </Button>
        <Button onPress={() => show("Audit")}>Audit history</Button>
      </View>
      <View style={{ flexDirection: "row", gap: 10, marginTop: 20 }}>
        {(
          [
            [data.users.filter((u) => u.active).length, "Active accounts"],
            [data.events.length, "Events"],
            [
              data.applications.filter((a) => a.status === "pending").length,
              "Pending requests",
            ],
          ] as const
        ).map(([n, label]) => (
          <Card key={label} style={{ flex: 1, padding: 12 }}>
            <Txt weight="figure" size={34} color={colors.accent}>
              {n}
            </Txt>
            <Txt kind="caption" tone="dim">
              {label}
            </Txt>
          </Card>
        ))}
      </View>
      <Requests {...props} />
      <Section title="People by role">
        <Table
          caption="Role"
          columns={[["People", 70]]}
          rows={roles.map((r) => ({
            key: r.label,
            name: r.label,
            title: <Txt kind="note">{r.label}</Txt>,
            cells: [String(r.count)],
          }))}
        />
        <Txt kind="helper" tone="dim" style={{ marginTop: 8 }}>
          Active accounts across all events
        </Txt>
      </Section>
      <Section title="Events">
        {data.events.slice(0, all ? undefined : 8).map((e) => (
          <LinkRow
            key={e.id}
            title={e.name}
            detail="Guest records"
            onPress={() => router.push(`/guests/${e.id}` as Href)}
          />
        ))}
        {!all && data.events.length > 8 && (
          <Button style={{ marginTop: 14 }} onPress={() => more(true)}>
            {"Show all events · " + data.events.length}
          </Button>
        )}
      </Section>
      <Section title="People">
        <LinkRow title="Accounts and roles" onPress={() => show("Accounts")} />
        <LinkRow
          title="Guest participants"
          onPress={() => router.push("/guests" as Href)}
        />
      </Section>
      <Section title="Recent activity">
        {!data.audit.length && <Txt tone="dim">No activity yet.</Txt>}
        {data.audit.slice(0, 3).map((a, i) => (
          <Txt key={i} kind="note" style={{ paddingVertical: 8 }}>
            {activity(a.action)}
          </Txt>
        ))}
      </Section>
    </>
  );
}

function Requests({ data, reload, all = false }: Props & { all?: boolean }) {
  const [said, say] = useState("");
  const requests = data.applications.filter(
    (a) => all || a.status === "pending",
  );
  return (
    <Section title="Organizer requests">
      {!!said && <Notice>{said}</Notice>}
      {!requests.length && <Txt tone="dim">No pending requests.</Txt>}
      {requests.map((a) => (
        <Card key={a.id} style={{ padding: 16, gap: 8, marginTop: 12 }}>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Txt kind="card" style={{ flex: 1 }}>
              {a.name}
            </Txt>
            <Txt kind="caption" tone="dim">
              {a.status}
            </Txt>
          </View>
          <Txt>{a.reason}</Txt>
          {a.status === "pending" ? (
            <Decision
              request={a}
              events={data.events}
              reload={reload}
              done={() => {
                say("Decision recorded.");
                void reload();
              }}
            />
          ) : (
            !!a.note && (
              <Txt kind="helper" tone="dim">
                {a.note}
              </Txt>
            )
          )}
        </Card>
      ))}
    </Section>
  );
}
function Decision({
  request,
  events,
  reload,
  done,
}: {
  request: Admin["applications"][number];
  events: Admin["events"];
  reload: () => Promise<void>;
  done: () => void;
}) {
  const { submit, busy, error, fail } = useSave();
  const [event, choose] = useState(events[0]?.id ?? "");
  const [note, type] = useState("");
  const [wrong, point] = useState(false);
  const decide = (status: "approved" | "rejected") => {
    if (!note.trim()) return point(true);
    if (!event) return fail("Choose an event.");
    void submit(
      "/admin/applications/" + request.id,
      { eventId: event, note: note.trim(), status },
      done,
      reload,
    );
  };
  return (
    <View style={{ marginTop: 8 }}>
      <Select
        label="Event"
        busy={busy}
        value={event}
        options={events.map((e) => [e.id, e.name] as const)}
        change={(id) => {
          choose(id);
          fail("");
        }}
      />
      <Field
        label="Decision note (required)"
        maxLength={300}
        editable={!busy}
        value={note}
        error={wrong ? "Write a short note." : undefined}
        onChangeText={(text) => {
          type(text);
          point(false);
          fail("");
        }}
      />
      {!!error && <Notice>{error}</Notice>}
      <View style={{ flexDirection: "row", gap: 12, marginTop: 6 }}>
        <Button
          tone="primary"
          style={{ flex: 1 }}
          label={"Approve " + request.name}
          busy={busy}
          onPress={() => decide("approved")}
        >
          Approve
        </Button>
        <Button
          style={{ flex: 1 }}
          label={"Reject " + request.name}
          busy={busy}
          onPress={() => decide("rejected")}
        >
          Reject
        </Button>
      </View>
    </View>
  );
}

const states = [
  ["all", "All"],
  ["active", "Active"],
  ["suspended", "Suspended"],
] as const;
function Accounts({ data, reload, id }: Props & { id: string }) {
  const { colors } = useTheme();
  const [q, search] = useState("");
  const [state, filter] = useState<(typeof states)[number][0]>("all");
  const [open, select] = useState("");
  const [limit, more] = useState(30);
  const list = data.users.filter(
    (u) =>
      (u.name + " " + u.email).toLowerCase().includes(q.trim().toLowerCase()) &&
      (state === "all" || u.active === (state === "active")),
  );
  return (
    <>
      <Title
        label="People"
        title="Accounts & roles"
        detail="Access is scoped to each event."
      />
      <View style={{ gap: 12 }}>
        <SearchBox label="Search name or email" value={q} change={search} />
        <Chips label="Status" options={states} value={state} change={filter} />
      </View>
      <Section title={"Matches · " + list.length}>
        {!list.length && (
          <Txt tone="dim">No matching accounts. Try another filter.</Txt>
        )}
        {list.slice(0, limit).map((u) => {
          const on = open === u.id;
          const Icon = on ? ChevronUp : ChevronDown;
          const status = u.admin
            ? "Super Admin"
            : u.active
              ? "Active"
              : "Suspended";
          return (
            <View
              key={u.id}
              style={{ borderBottomWidth: 1, borderBottomColor: colors.line }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={[u.name, u.email, status].join(", ")}
                accessibilityState={{ expanded: on }}
                aria-expanded={on}
                onPress={() => select(on ? "" : u.id)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  minHeight: 62,
                  paddingVertical: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Txt kind="nav">{u.name}</Txt>
                  <Txt kind="caption" tone="dim">
                    {u.email}
                  </Txt>
                </View>
                <Txt kind="caption" tone="dim">
                  {status}
                </Txt>
                <Icon size={16} color={colors.ink} />
              </Pressable>
              {on && (
                <View style={{ paddingVertical: 12 }}>
                  {id === u.id || u.admin ? (
                    <Notice>
                      Administrator access cannot be changed here.
                    </Notice>
                  ) : (
                    <Roles user={u} events={data.events} reload={reload} />
                  )}
                </View>
              )}
            </View>
          );
        })}
        {list.length > limit && (
          <Button style={{ marginTop: 14 }} onPress={() => more((n) => n + 50)}>
            {"Show more · " + (list.length - limit)}
          </Button>
        )}
      </Section>
    </>
  );
}
function Roles({
  user,
  events,
  reload,
}: {
  user: Account;
  events: Admin["events"];
  reload: () => Promise<void>;
}) {
  const { submit, busy, error, fail } = useSave();
  const [event, select] = useState(events[0]?.id ?? "");
  const [role, choose] = useState<string>("organizer");
  const [asking, ask] = useState(false);
  const [said, say] = useState("");
  const granted = user.roles.some(
    (r) => r.role === role && r.eventId === event,
  );
  const save = (change: object, done: string) => {
    say("");
    void submit(
      "/admin/users/" + user.id,
      change,
      () => {
        say(done);
        void reload();
      },
      reload,
      "PUT",
    );
  };
  return (
    <View style={{ gap: 12 }}>
      <Txt kind="card">Role permissions</Txt>
      {!user.roles.length && <Txt tone="dim">No event roles assigned.</Txt>}
      {user.roles.map((r) => (
        <View
          key={r.role + r.eventId}
          style={{ flexDirection: "row", gap: 12 }}
        >
          <Txt weight="strong" style={{ flex: 1 }}>
            {events.find((e) => e.id === r.eventId)?.name}
          </Txt>
          <Txt tone="dim">{r.role}</Txt>
        </View>
      ))}
      <View>
        <Select
          label="Event"
          busy={busy}
          value={event}
          options={events.map((e) => [e.id, e.name] as const)}
          change={select}
        />
        <Select
          label="Role"
          busy={busy}
          value={role}
          options={eventRoles.map((r) => [r, r] as const)}
          change={choose}
        />
      </View>
      {!!error && <Notice>{error}</Notice>}
      {!!said && <Notice>{said}</Notice>}
      <Button
        tone="primary"
        busy={busy}
        onPress={() =>
          !event
            ? fail("Choose an event.")
            : !user.active && !granted
              ? fail("Reactivate this account before adding a role.")
              : save({ eventId: event, role, grant: !granted }, "Role updated.")
        }
      >
        {granted ? "Remove role" : "Grant role"}
      </Button>
      <Button
        tone={user.active ? "danger" : "secondary"}
        busy={busy}
        onPress={() => ask(true)}
      >
        {user.active ? "Suspend account" : "Reactivate account"}
      </Button>
      {asking && (
        <Ask
          title={user.active ? "Suspend this account?" : "Restore access?"}
          detail={
            user.name +
            " · " +
            (user.active
              ? "Current sessions will end immediately."
              : "The account will be able to sign in again.")
          }
          no="Cancel"
          yes={user.active ? "Confirm suspension" : "Restore access"}
          onNo={() => ask(false)}
          onYes={() => {
            ask(false);
            save({ active: !user.active }, "Account updated.");
          }}
        />
      )}
    </View>
  );
}

function Audit({ data }: { data: Admin }) {
  const { colors } = useTheme();
  const [limit, more] = useState(25);
  const { audit, users } = data;
  return (
    <>
      <Title
        label="Administration"
        title="Activity log"
        detail="The last changes, newest first."
      />
      {!audit.length && <Txt tone="dim">No activity yet.</Txt>}
      {audit.slice(0, limit).map((a, i) => (
        <View
          key={i}
          style={{
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderBottomColor: colors.line,
          }}
        >
          <Txt kind="nav">{activity(a.action)}</Txt>
          <Txt kind="helper" tone="dim">
            {users.find((u) => u.id === a.actor)?.name ?? "Administrator"} ·{" "}
            {day(a.createdAt)}
          </Txt>
        </View>
      ))}
      {audit.length > limit && (
        <Button style={{ marginTop: 14 }} onPress={() => more((n) => n + 50)}>
          {"Show more · " + (audit.length - limit)}
        </Button>
      )}
    </>
  );
}
