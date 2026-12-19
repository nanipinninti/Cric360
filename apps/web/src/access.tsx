import { useEffect, useRef, useState } from "react";
import { api, type Admin, type Me, type Mutate, type Session } from "./model";

type GoogleWindow = Window & {
  google?: {
    accounts: {
      id: {
        initialize: (options: {
          client_id: string;
          callback: (r: { credential: string }) => void;
        }) => void;
        renderButton: (target: HTMLElement, options: object) => void;
      };
    };
  };
};
export function Login({ session, save }: { session: Session; save: Mutate }) {
  const node = useRef<HTMLDivElement>(null);
  const latest = useRef(save);
  latest.current = save;
  const [failed, setFailed] = useState(false);
  const client = session.googleClientId;
  useEffect(() => {
    if (!client) return;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.onload = () => {
      const gis = (window as GoogleWindow).google?.accounts.id;
      if (!gis || !node.current) return setFailed(true);
      gis.initialize({
        client_id: client,
        callback: (r) => {
          if (node.current)
            void latest.current("/auth/google", { credential: r.credential });
        },
      });
      gis.renderButton(node.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
      });
    };
    script.onerror = () => setFailed(true);
    document.head.append(script);
    return () => script.remove();
  }, [client]);
  return (
    <section className="narrow">
      <div className="hero welcome">
        <strong>CRIC360</strong>
        <h1>Sign in to Cric360</h1>
        <p>One account for your teams and events.</p>
      </div>
      <p>
        {session.demo
          ? "Demo mode is separate from your Google account."
          : "Use your Google account to sign in or create an account."}
      </p>
      <div ref={node} />
      {session.demo ? null : !client ? (
        <p>Google Sign-In is not configured on this server.</p>
      ) : (
        failed && (
          <p role="alert">
            Google could not load.{" "}
            <button onClick={() => location.reload()}>Retry</button>
          </p>
        )
      )}
      {session.demo && (
        <article>
          <h2>Local demo accounts</h2>
          <p>Use fictional data only. Changes persist on this computer.</p>
          <div className="grid">
            {["Player", "Organizer", "Admin", "Other"].map((s) => (
              <button
                key={s}
                onClick={() =>
                  void save("/auth/demo", { identity: s.toLowerCase() })
                }
              >
                {s === "Admin" ? "Super Admin" : s}
              </button>
            ))}
          </div>
        </article>
      )}
    </section>
  );
}

export function Organizer({ me, save }: { me: Me; save: Mutate }) {
  const app = me.application;
  return (
    <div className="layout">
      <section>
        <h1>Organizer verification</h1>
        {app && (
          <article>
            <h2>Your request · {app.status}</h2>
            <p>{app.reason}</p>
            {app.note && <p>Review note · {app.note}</p>}
          </article>
        )}
        {(!app || app.status === "rejected") &&
          !me.roles.some((role) => role.role === "organizer") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  "/applications",
                  {
                    reason: Array.from(new FormData(e.currentTarget).values())
                      .map(String)
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .join(" · "),
                  },
                  "POST",
                  "Request submitted.",
                );
              }}
            >
              <div className="grid">
                <label>
                  Organizer or club
                  <input name="club" maxLength={80} />
                </label>
                <label>
                  City
                  <input name="city" maxLength={80} />
                </label>
              </div>
              <label>
                Tell us about your competition
                <textarea
                  name="reason"
                  required
                  minLength={1}
                  maxLength={500}
                  rows={5}
                />
              </label>
              <p>
                A Cric360 administrator reviews each request before granting
                access.
              </p>
              <button className="primary">Request verification</button>
            </form>
          )}
      </section>
      <aside>
        <h2>Your event access</h2>
        {!me.roles.length && <p>No event roles assigned.</p>}
        {me.roles.map((r) => (
          <p key={r.eventId + r.role}>
            {me.events.find((x) => x.id === r.eventId)?.name} · {r.role}
          </p>
        ))}
        {me.roles.some((r) => r.role === "organizer") && (
          <a href="#guests">Manage guests →</a>
        )}
      </aside>
    </div>
  );
}

export function Dashboard({
  id,
  revision,
  save,
}: {
  id: string;
  revision: number;
  save: Mutate;
}) {
  const [data, setData] = useState<Admin>();
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState("Requests");
  useEffect(() => {
    let current = true;
    api<Admin>("/admin")
      .then((d) => {
        if (current) {
          setData(d);
          setFailed(false);
        }
      })
      .catch(() => {
        if (current) {
          setData(undefined);
          setFailed(true);
        }
      });
    return () => {
      current = false;
    };
  }, [revision]);
  if (failed)
    return (
      <p role="alert">
        Cannot load administration.{" "}
        <button onClick={() => location.reload()}>Retry</button>
      </p>
    );
  if (!data) return <p>Loading dashboard…</p>;
  const events = (
    <label>
      Event
      <select required name="eventId">
        {data.events.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
  const pending = data.applications.filter(
    (a) => a.status === "pending",
  ).length;
  return (
    <>
      <h1>Super Admin dashboard</h1>
      <div className="metrics">
        <div>
          <b>{pending}</b> Pending {pending === 1 ? "request" : "requests"}
        </div>
        <div>
          <b>{data.users.length}</b> Accounts
        </div>
        <div>
          <b>{data.events.length}</b> Events
        </div>
      </div>
      <div className="row tabs">
        {["Requests", "Accounts", "Audit"].map((x) => (
          <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="layout">
        <section>
          {tab === "Requests" && (
            <>
              <h2>Organizer verification</h2>
              {!data.applications.length && <p>No requests yet.</p>}
              {data.applications.map((a) => (
                <article key={a.id}>
                  <strong>
                    {a.name} · {a.status}
                  </strong>
                  <p>{a.reason}</p>
                  {a.status === "pending" ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const status = (
                          (e.nativeEvent as SubmitEvent)
                            .submitter as HTMLButtonElement | null
                        )?.value;
                        if (status)
                          void save(
                            "/admin/applications/" + a.id,
                            {
                              ...Object.fromEntries(
                                new FormData(e.currentTarget),
                              ),
                              status,
                            },
                            "POST",
                            "Decision recorded.",
                          );
                      }}
                    >
                      {events}
                      <label>
                        Decision note (required)
                        <input name="note" required maxLength={300} />
                      </label>
                      <div className="row">
                        <button value="approved" className="primary">
                          Approve
                        </button>
                        <button value="rejected">Reject</button>
                      </div>
                    </form>
                  ) : (
                    <p>{a.note}</p>
                  )}
                </article>
              ))}
            </>
          )}
          {tab === "Accounts" && (
            <>
              <h2>Accounts &amp; roles</h2>
              {data.users.map((u) => (
                <article key={u.id}>
                  <strong>
                    {u.name}
                    {u.admin ? " · Super Admin" : ""}
                  </strong>
                  <p>
                    {u.email} · {u.active ? "Active" : "Suspended"}
                  </p>
                  {u.roles.map((r) => (
                    <p key={r.eventId + r.role}>
                      {data.events.find((x) => x.id === r.eventId)?.name} ·{" "}
                      {r.role}
                    </p>
                  ))}
                  {id !== u.id && !u.admin && (
                    <>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const submit = (e.nativeEvent as SubmitEvent)
                            .submitter as HTMLButtonElement | null;
                          if (submit)
                            void save(
                              "/admin/users/" + u.id,
                              {
                                ...Object.fromEntries(
                                  new FormData(e.currentTarget),
                                ),
                                grant: submit.value === "grant",
                              },
                              "PUT",
                              "Role updated.",
                            );
                        }}
                      >
                        <div className="grid">
                          {events}
                          <label>
                            Role
                            <select name="role">
                              {[
                                "organizer",
                                "owner",
                                "auctioneer",
                                "scorer",
                                "captain",
                              ].map((r) => (
                                <option key={r}>{r}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="row">
                          <button value="grant" className="primary">
                            Grant role
                          </button>
                          <button value="remove">Remove role</button>
                        </div>
                      </form>
                      <button
                        className="danger"
                        onClick={() => {
                          if (confirm("Change access for " + u.name + "?"))
                            void save(
                              "/admin/users/" + u.id,
                              { active: !u.active },
                              "PUT",
                              "Account updated.",
                            );
                        }}
                      >
                        {u.active ? "Suspend" : "Reactivate"} account
                      </button>
                    </>
                  )}
                </article>
              ))}
            </>
          )}
          {tab === "Audit" && (
            <>
              <h2>Activity log</h2>
              {!data.audit.length && <p>No activity yet.</p>}
              {data.audit.map((a, j) => (
                <article key={j}>
                  <strong>{a.action}</strong>
                  <p>
                    {data.users.find((u) => u.id === a.actor)?.name ||
                      "Administrator"}{" "}
                    · {new Date(a.createdAt).toLocaleString()}
                  </p>
                </article>
              ))}
            </>
          )}
        </section>
        <aside>
          <h2>Event access</h2>
          {data.events.map((e) => (
            <a className="line" key={e.id} href={"#guests/" + e.id}>
              <div>
                {e.name}
                <p>
                  {
                    data.users.filter(
                      (u) =>
                        u.active &&
                        u.roles.some(
                          (r) => r.role === "organizer" && r.eventId === e.id,
                        ),
                    ).length
                  }{" "}
                  active organizers
                </p>
              </div>
            </a>
          ))}
          <h2 className="spaced">Participants</h2>
          <a href="#guests">Manage guests →</a>
        </aside>
      </div>
    </>
  );
}
