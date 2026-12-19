import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  Monitor,
  Moon,
  Sun,
  ShieldCheck,
  Users,
  UserRound,
} from "lucide-react";
import { api, ApiError, type Session, type Me, type Mutate } from "./model";
import { Dashboard, Login, Organizer } from "./access";
import { Editor, Guests, PublicPlayer } from "./players";
import "@fontsource-variable/inter";
import "@fontsource/barlow-condensed/700.css";
import "../../../packages/design-tokens/colors.css";
import "./styles.css";

function Theme() {
  const [theme, set] = useState(
    () => localStorage.getItem("theme") || "system",
  );
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    update();
    media.addEventListener("change", update);
    localStorage.setItem("theme", theme);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  return (
    <label className="appearance" title={"Appearance · " + theme}>
      <Icon size={22} />
      <select
        aria-label="Appearance"
        value={theme}
        onChange={(e) => set(e.target.value)}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

function App() {
  const [route, navigate] = useState(location.hash.slice(1) || "home");
  const [session, setSession] = useState<Session>();
  const [me, setMe] = useState<Me>();
  const [revision, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);
  const guestKeys = useRef(new Map<string, string>());
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  const [offline, setOffline] = useState(!navigator.onLine);
  const user = session?.user;
  const events =
    me?.events.filter(
      (event) =>
        user?.admin ||
        me.roles.some((r) => r.eventId === event.id && r.role === "organizer"),
    ) || [];
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    function change() {
      navigate(location.hash.slice(1) || "home");
      notify("");
      fail("");
      window.scrollTo(0, 0);
      main.current?.focus({ preventScroll: true });
    }
    function invalidate() {
      generation.current++;
      guestKeys.current.clear();
      setSession(undefined);
      setMe(undefined);
      notify("");
      fail("");
      bump((v) => v + 1);
    }
    function storage(e: StorageEvent) {
      if (e.key === "cric-account") invalidate();
    }
    function resume() {
      if (document.visibilityState === "visible") bump((v) => v + 1);
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) invalidate();
    }
    addEventListener("storage", storage);
    addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", resume);
    function network() {
      if (navigator.onLine) resume();
      setOffline(!navigator.onLine);
    }
    addEventListener("hashchange", change);
    addEventListener("online", network);
    addEventListener("offline", network);
    return () => {
      removeEventListener("storage", storage);
      removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", resume);
      removeEventListener("hashchange", change);
      removeEventListener("online", network);
      removeEventListener("offline", network);
    };
  }, []);
  useEffect(() => {
    const epoch = generation.current;
    let current = true;
    async function load() {
      const next = await api<Session>("/session");
      const account = next.user ? await api<Me>("/me") : undefined;
      if (current && epoch === generation.current) {
        setSession(next);
        setMe(account);
      }
    }
    load().catch(() => {
      if (current && epoch === generation.current) {
        setSession(undefined);
        setMe(undefined);
        fail("Could not load your session. Check the server and try again.");
      }
    });
    return () => {
      current = false;
    };
  }, [revision, route]);
  const save: Mutate = async (path, data, method = "POST", success = "") => {
    if (!session || pending.current) return false;
    pending.current = true;
    setBusy(true);
    fail("");
    notify("");
    try {
      const guest = method === "POST" && path.endsWith("/guests");
      const fingerprint = JSON.stringify([user?.id, path, data]);
      if (guest && !guestKeys.current.has(fingerprint))
        guestKeys.current.set(fingerprint, crypto.randomUUID());
      await api(
        path,
        method,
        data,
        session.csrf,
        guestKeys.current.get(fingerprint),
      );
      guestKeys.current.delete(fingerprint);
      if (path === "/logout" || path.startsWith("/auth/")) {
        generation.current++;
        guestKeys.current.clear();
        setMe(undefined);
        setSession(undefined);
        localStorage.setItem("cric-account", crypto.randomUUID());
        location.hash = "home";
      }
      notify(success);
      bump((v) => v + 1);
      return true;
    } catch (err) {
      if (err instanceof ApiError && [401, 403, 409].includes(err.status))
        bump((v) => v + 1);
      fail(
        err instanceof ApiError
          ? err.message
          : "Connection lost. Check your changes before retrying.",
      );
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const name = me?.profile?.name || user?.name;
  const links = [
    ["home", "Home"],
    ["profile", "Player profile"],
    ["organizer", "Organizer"],
  ];
  if (events.length) links.push(["guests", "Guests"]);
  if (user?.admin) links.push(["admin", "Admin"]);
  function content() {
    if (!session) return error ? null : <p role="status">Loading Cric360…</p>;
    if (route.startsWith("player/"))
      return <PublicPlayer key={route} id={route.slice(7)} />;
    if (route === "home")
      return (
        <div className="layout">
          <section>
            <div className="hero">
              <span className="art" />
              <strong>CRIC360 &nbsp; / &nbsp; COMMUNITY CRICKET</strong>
              <h1>
                {name
                  ? "Hi, " + name.split(" ")[0]
                  : "Your cricket.\nYour community."}
              </h1>
              <a href={user ? "#profile" : "#signin"}>
                {user
                  ? me?.profile
                    ? "View my profile"
                    : "Create player profile"
                  : "Sign in to get started"}{" "}
                <ChevronRight size={17} />
              </a>
            </div>
            <h2 className="spaced">Your cricket</h2>
            <a className="line" href="#profile">
              <UserRound />
              <div>
                Player profile<p>Playing style, photograph and privacy</p>
              </div>
              <ChevronRight />
            </a>
            <a className="line" href="#organizer">
              <ShieldCheck />
              <div>
                Organizer verification
                <p>
                  {me?.application?.status ||
                    "Request access to manage an event"}
                </p>
              </div>
              <ChevronRight />
            </a>
            {events.length > 0 && (
              <a className="line" href="#guests">
                <Users />
                Guest participants
                <ChevronRight />
              </a>
            )}
            {user?.admin && (
              <a className="line" href="#admin">
                <ShieldCheck />
                Super Admin dashboard
                <ChevronRight />
              </a>
            )}
          </section>
          <aside>
            <h2>My events</h2>
            <div className="field" />
            {events.length ? (
              events.map((e) => (
                <a className="line" key={e.id} href={"#guests/" + e.id}>
                  {e.name}
                  <ChevronRight />
                </a>
              ))
            ) : (
              <p>
                {user
                  ? "No events to manage yet."
                  : "Sign in to see your events."}
              </p>
            )}
            <h2 className="spaced">Matches</h2>
            <p>No live matches right now.</p>
          </aside>
        </div>
      );
    if (!user || !me) return <Login session={session} save={save} />;
    if (route === "admin")
      return user.admin ? (
        <Dashboard save={save} revision={revision} id={user.id} />
      ) : (
        <p role="alert">Super Admin access required.</p>
      );
    if (route === "organizer") return <Organizer me={me} save={save} />;
    if (
      route.startsWith("guests/") &&
      !events.some((event) => route === "guests/" + event.id)
    ) {
      return <p role="alert">Event unavailable or access denied.</p>;
    }
    if (route === "guests" || route.startsWith("guests/"))
      return (
        <Guests
          key={route + events.map((e) => e.id).join()}
          events={[...events].sort(
            (a, b) =>
              Number(route.endsWith(b.id)) - Number(route.endsWith(a.id)),
          )}
          save={save}
          revision={revision}
        />
      );
    return (
      <Editor
        key={user.id + String(Boolean(me.profile))}
        name={user.name}
        profile={me.profile}
        save={save}
        id={user.id}
      />
    );
  }
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <header>
        <div className="bar">
          <a className="brand" href="#home">
            <span />
            Cric360
          </a>
          <nav>
            {links.map(([path, label]) => (
              <a
                href={"#" + path}
                key={path}
                aria-current={path === route.split("/")[0] ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="controls">
            <Theme />
            {user ? (
              <button disabled={busy} onClick={() => void save("/logout", {})}>
                Sign out
              </button>
            ) : (
              <a href="#signin">Sign in</a>
            )}
          </div>
        </div>
      </header>
      <main id="content" tabIndex={-1} ref={main}>
        {offline && (
          <div role="alert">Offline · Reconnect to save changes.</div>
        )}
        {error && (
          <div className="notice" role="alert">
            {error}{" "}
            <button
              onClick={() => {
                fail("");
                bump((v) => v + 1);
              }}
            >
              Refresh
            </button>
          </div>
        )}
        <div role="status">{busy ? "Saving…" : message}</div>
        <fieldset key={user?.id || "anonymous"} disabled={busy}>
          {content()}
        </fieldset>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
