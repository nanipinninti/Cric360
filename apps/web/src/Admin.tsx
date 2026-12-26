import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  ShieldCheck,
  Users,
  History,
  ChevronRight,
  Search,
  Contact,
  Settings,
} from "lucide-react";
import {
  activity,
  emailKinds,
  emailReason,
  emailState,
  eventRoles,
  healthOf,
  history,
} from "../../../packages/contracts/src/desk";
import { api, type Admin, type Mutate } from "./model";
import {
  Title,
  Loading,
  Notice,
  Card,
  Dialog,
  Field,
  Button,
  Actions,
  DataTable,
  LinkRow,
  Status,
  moveChoice,
} from "./ui";

const tabs = [
  ["Dashboard", LayoutDashboard],
  ["Requests", ShieldCheck],
  ["Accounts", Users],
  ["Audit", History],
] as const;
type Tab = (typeof tabs)[number][0];
type Account = Admin["users"][number];
type Entry = Admin["audit"][number];
function RoleEditor({
  user,
  events,
  save,
}: {
  user: Account;
  events: Admin["events"];
  save: Mutate;
}) {
  const [confirm, set] = useState(false);
  const [event, select] = useState(events[0]?.id || "");
  const [role, choose] = useState("organizer");
  const granted = user.roles.some(
    (r) => r.role === role && r.eventId === event,
  );
  return (
    <div className="roleEditor">
      <h2>Role permissions</h2>
      {user.roles.length ? (
        <DataTable
          caption="Granted permissions"
          columns={["Event", "Role"]}
          rows={user.roles.map((r) => [
            events.find((e) => e.id === r.eventId)?.name,
            r.role,
          ])}
        />
      ) : (
        <p>No event roles assigned.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            "/admin/users/" + user.id,
            { eventId: event, role, grant: !granted },
            "PUT",
            "Role updated.",
          );
        }}
      >
        <div className="cols2">
          <Field label="Event">
            <select
              value={event}
              required
              onChange={(e) => select(e.target.value)}
            >
              {events.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Role">
            <select value={role} onChange={(e) => choose(e.target.value)}>
              {eventRoles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
        </div>
        <Actions>
          <Button
            disabled={!event || (!user.active && !granted)}
            tone="primary"
          >
            {granted ? "Remove role" : "Grant role"}
          </Button>
          <Button
            type="button"
            tone={user.active ? "danger" : "secondary"}
            onClick={() => set(true)}
          >
            {user.active ? "Suspend" : "Reactivate"} account
          </Button>
        </Actions>
      </form>
      {confirm && (
        <Dialog
          title={user.active ? "Suspend this account?" : "Restore access?"}
          eyebrow="Account access"
          onClose={() => set(false)}
        >
          <p>
            {user.name} ·{" "}
            {user.active
              ? "Current sessions will end immediately."
              : "The account will be able to sign in again."}
          </p>
          <Actions>
            <Button onClick={() => set(false)}>Cancel</Button>
            <Button
              tone={user.active ? "danger" : "primary"}
              onClick={async () => {
                if (
                  await save(
                    "/admin/users/" + user.id,
                    { active: !user.active },
                    "PUT",
                    "Account updated.",
                  )
                )
                  set(false);
              }}
            >
              {user.active ? "Confirm suspension" : "Restore access"}
            </Button>
          </Actions>
        </Dialog>
      )}
    </div>
  );
}
function Accounts({
  data,
  save,
  id,
}: {
  data: Admin;
  save: Mutate;
  id: string;
}) {
  const [q, search] = useState(""),
    [filter, show] = useState("All"),
    [active, select] = useState("");
  const list = data.users.filter(
    (u) =>
      (u.name + " " + u.email).toLowerCase().includes(q.trim().toLowerCase()) &&
      (filter === "All" || (u.active ? "Active" : "Suspended") === filter),
  );
  return (
    <section>
      <Title
        label="People"
        title="Accounts & roles"
        detail="Access is scoped to each event."
      />
      <div className="cols2">
        <Field label="Name or email">
          <span className="searchBox">
            <Search size={17} />
            <input
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder="Search name or email"
            />
          </span>
        </Field>
        <Field label="Status">
          <select value={filter} onChange={(e) => show(e.target.value)}>
            {["All", "Active", "Suspended"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
      </div>
      <h2 aria-live="polite" className="spaced">
        Matches · {list.length}
      </h2>
      {!list.length && <p>No matching accounts. Try another filter.</p>}
      {list.map((u) => (
        <div key={u.id}>
          <button
            className="lineBtn"
            aria-expanded={active === u.id}
            onClick={() => select(active === u.id ? "" : u.id)}
          >
            <span>
              {u.name}
              <small>{u.email}</small>
            </span>
            <span className="end">
              {u.admin ? "Super Admin" : u.active ? "Active" : "Suspended"}
              <ChevronRight size={16} />
            </span>
          </button>
          {active === u.id &&
            (id === u.id || u.admin ? (
              <Notice>Administrator access cannot be changed here.</Notice>
            ) : (
              <RoleEditor user={u} events={data.events} save={save} />
            ))}
        </div>
      ))}
    </section>
  );
}
function Decisions({
  data,
  save,
  all,
}: {
  data: Admin;
  save: Mutate;
  all: boolean;
}) {
  const requests = data.applications.filter(
    (a) => all || a.status === "pending",
  );
  return (
    <section>
      <h2>Organizer requests</h2>
      {!requests.length && <p className="empty">No pending requests.</p>}
      {requests.map((a) => (
        <article className="request" key={a.id}>
          <div className="between">
            <b>{a.name}</b>
            <small>{a.status}</small>
          </div>
          <p>{a.reason}</p>
          {a.status === "pending" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const submit = (e.nativeEvent as SubmitEvent)
                  .submitter as HTMLButtonElement | null;
                if (submit)
                  void save(
                    "/admin/applications/" + a.id,
                    {
                      ...Object.fromEntries(new FormData(e.currentTarget)),
                      status: submit.value,
                    },
                    "POST",
                    "Decision recorded.",
                  );
              }}
            >
              <Field label="Event">
                <select required name="eventId">
                  {data.events.map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Decision note (required)">
                <input
                  name="note"
                  pattern={".*\\S.*"}
                  required
                  maxLength={300}
                />
              </Field>
              <Actions>
                <Button tone="primary" value="approved">
                  Approve
                </Button>
                <Button value="rejected">Reject</Button>
              </Actions>
            </form>
          ) : (
            <small>{a.note}</small>
          )}
        </article>
      ))}
    </section>
  );
}
const clock = (date: string) => new Date(date).toLocaleString();
// What does not work right now, and emails that did not leave.
function Health({ data, save }: { data: Admin; save: Mutate }) {
  const [all, show] = useState(false);
  const { emails } = data;
  const some = all ? emails.items : emails.items.slice(0, 3);
  return (
    <Card title="Health">
      {healthOf(data).map((h) => (
        <div key={h.title} className="ruled between">
          <span>
            {h.title}
            <small>{h.detail}</small>
          </span>
          <Status tone={h.tone}>{h.state}</Status>
        </div>
      ))}
      {some.map((e) => (
        <div key={e.id} className="ruled between">
          <span>
            {emailKinds[e.kind]} to {e.address}
            <small>{emailReason(e)}</small>
            <small>
              {emailState(e, emails.ready)} · {clock(e.createdAt)}
            </small>
          </span>
          {e.again && (
            <Button
              aria-label={"Send again to " + e.address}
              onClick={() =>
                void save(
                  "/admin/emails/" + e.id,
                  {},
                  "POST",
                  "The email will be sent again.",
                )
              }
            >
              Send again
            </Button>
          )}
        </div>
      ))}
      {!all && emails.items.length > 3 && (
        <Button onClick={() => show(true)}>
          Show all · {emails.items.length}
        </Button>
      )}
    </Card>
  );
}
function Activity({ data, entry }: { data: Admin; entry: Entry }) {
  const { about, changes } = history(entry, data, clock);
  return (
    <div className="logged">
      {activity(entry.action)}
      {about && <small>{about}</small>}
      {changes.map((c) => (
        <small key={c}>{c}</small>
      ))}
    </div>
  );
}
export function Dashboard({
  save,
  revision,
  id,
}: {
  save: Mutate;
  revision: number;
  id: string;
}) {
  const [data, set] = useState<Admin>(),
    [failed, fail] = useState(false),
    [tab, select] = useState<Tab>("Dashboard"),
    [listed, list] = useState(8),
    [logged, log] = useState(25);
  const events = useRef<HTMLDivElement>(null);
  const expanded = listed > 8;
  useEffect(() => {
    if (expanded)
      events.current?.querySelectorAll<HTMLElement>("a")[8]?.focus();
  }, [expanded]);
  useEffect(() => {
    let current = true;
    api<Admin>("/admin")
      .then((d) => {
        if (current) {
          set(d);
          fail(false);
        }
      })
      .catch(() => {
        if (current) {
          set(undefined);
          fail(true);
        }
      });
    return () => {
      current = false;
    };
  }, [revision]);
  useEffect(() => {
    if (document.activeElement === document.body) {
      const heading = document.querySelector<HTMLElement>(".ops h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
  }, [tab]);
  if (failed)
    return (
      <Notice tone="error">
        Cannot load administration.{" "}
        <button className="text" onClick={() => location.reload()}>
          Retry
        </button>
      </Notice>
    );
  if (!data) return <Loading>Loading dashboard…</Loading>;
  const pending = data.applications.filter(
    (a) => a.status === "pending",
  ).length;
  const roles = ["organizer", "owner", "captain", "scorer", "auctioneer"].map(
    (label) => ({
      label,
      count: data.users.filter(
        (u) => u.active && u.roles.some((r) => r.role === label),
      ).length,
    }),
  );
  const max = Math.max(1, ...roles.map((r) => r.count));
  return (
    <div className="ops">
      <nav onKeyDown={moveChoice} aria-label="Super Admin" className="rail">
        <b>Super Admin</b>
        {tabs.map(([label, Icon]) => (
          <button
            key={label}
            aria-pressed={label === tab}
            onClick={() => select(label)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
        <a href="/guests">
          <Contact size={16} />
          Guests
        </a>
        <a href="/settings">
          <Settings size={16} />
          Settings
        </a>
      </nav>
      <div>
        {tab === "Dashboard" && (
          <>
            <div className="between">
              <h1>Operations</h1>
              <Actions>
                <Button tone="primary" onClick={() => select("Requests")}>
                  Review requests
                </Button>
                <Button onClick={() => select("Audit")}>Audit history</Button>
              </Actions>
            </div>
            <div className="metrics">
              {[
                [data.users.filter((u) => u.active).length, "Active accounts"],
                [data.events.length, "Events"],
                [pending, "Pending requests"],
              ].map(([n, k]) => (
                <div key={k}>
                  <b>{n}</b>
                  {k}
                </div>
              ))}
            </div>
            <Health data={data} save={save} />
            <div className="opsGrid spaced">
              <div>
                <Card title="People by role">
                  <div className="bars" aria-hidden>
                    {roles.map((r) => (
                      <div key={r.label}>
                        <small>{r.count}</small>
                        <i
                          style={{ height: Math.max(2, (r.count / max) * 108) }}
                        />
                        <span>{r.label}</span>
                      </div>
                    ))}
                  </div>
                  <p>Active accounts across all events</p>
                  <details>
                    <summary>Data table</summary>
                    <DataTable
                      caption="People by role"
                      columns={["Role", "People"]}
                      rows={roles.map((r) => [r.label, r.count])}
                    />
                  </details>
                </Card>
                <h2 className="spaced">Events</h2>
                <div ref={events} className="panel">
                  {data.events.slice(0, listed).map((e) => (
                    <LinkRow
                      key={e.id}
                      title={e.name}
                      to={"guests/" + e.id}
                      detail="Guest records"
                    />
                  ))}
                  {data.events.length > listed && (
                    <Button onClick={() => list(data.events.length)}>
                      Show all events · {data.events.length}
                    </Button>
                  )}
                </div>
              </div>
              <div className="panel">
                <Decisions data={data} all={false} save={save} />
                <h2 className="spaced">People</h2>
                <button className="lineBtn" onClick={() => select("Accounts")}>
                  Accounts and roles
                  <ChevronRight size={16} />
                </button>
                <LinkRow to="guests" title="Guest participants" />
                <h2 className="spaced">Recent activity</h2>
                {!data.audit.length && <p>No activity yet.</p>}
                {data.audit.slice(0, 3).map((a, i) => (
                  <div key={i} className="ruled">
                    <Activity data={data} entry={a} />
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
        {tab === "Requests" && (
          <>
            <Title label="Administration" title="Verification" />
            <Decisions all data={data} save={save} />
          </>
        )}
        {tab === "Accounts" && <Accounts data={data} save={save} id={id} />}
        {tab === "Audit" && (
          <>
            <Title label="Administration" title="Activity log" />
            {!data.audit.length ? (
              <p>No activity yet.</p>
            ) : (
              <div className="panel">
                <DataTable
                  caption="Recent administrative activity"
                  columns={["Action", "By", "Time"]}
                  rows={data.audit
                    .slice(0, logged)
                    .map((a) => [
                      <Activity data={data} entry={a} />,
                      data.users.find((u) => u.id === a.actor)?.name ||
                        "Administrator",
                      clock(a.createdAt),
                    ])}
                />
                {/* The button stays mounted so keyboard focus is not lost. */}
                {data.audit.length > 25 && (
                  <Button
                    aria-disabled={logged >= data.audit.length}
                    onClick={() =>
                      log((n) => Math.min(data.audit.length, n + 50))
                    }
                  >
                    {logged < data.audit.length
                      ? "Show more · " + (data.audit.length - logged)
                      : "All activity shown"}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
