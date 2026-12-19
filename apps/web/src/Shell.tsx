import { useEffect, useState } from "react";
import {
  Bell,
  CalendarDays,
  Home,
  Menu,
  Monitor,
  Moon,
  Search,
  Sun,
  Trophy,
  Users,
  UserRound,
  Settings,
  ShieldCheck,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Flag,
} from "lucide-react";
import {
  Brand,
  Dialog,
  LinkRow,
  Title,
  Actions,
  Action,
  Button,
  Notice,
} from "./ui";
import type { Session, Me, Mutate } from "./model";

export function useTheme() {
  const [theme, set] = useState(
    () => localStorage.getItem("theme") || "system",
  );
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function update() {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    }
    update();
    media.addEventListener("change", update);
    localStorage.setItem("theme", theme);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  return { theme, set };
}
type Appearance = ReturnType<typeof useTheme>;
function ThemePicker({ theme, set }: Appearance) {
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  return (
    <label className="icon appearance" title={"Appearance · " + theme}>
      <Icon size={19} />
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
const routes = [
  ["home", "Home", Home],
  ["matches", "Matches", CalendarDays],
  ["tournaments", "Tournaments", Trophy],
  ["teams", "Teams", Users],
  ["auction", "Auction", Flag],
] as const;
export function Navigation({
  session,
  me,
  route,
  save,
  appearance,
  busy,
}: {
  session?: Session;
  me?: Me;
  route: string;
  save: Mutate;
  appearance: Appearance;
  busy: boolean;
}) {
  const user = session?.user;
  const [menu, open] = useState("");
  const guests = user?.admin || me?.roles.some((r) => r.role === "organizer");
  const name = me?.profile?.name || user?.name || "Account";
  useEffect(() => open(""), [route, user?.id]);
  const signout = (
    <button
      className="signout"
      disabled={busy}
      onClick={() => void save("/logout", {})}
    >
      <LogOut size={17} />
      Sign out
    </button>
  );
  return (
    <>
      <header className="mast">
        <div className="bar">
          <a href="#home" aria-label="Cric360">
            <Brand />
          </a>
          <nav aria-label="Primary">
            {routes.map(([path, label]) => (
              <a
                key={path}
                href={"#" + path}
                aria-current={route === path ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="tools">
            <a className="icon find" aria-label="Search" href="#search">
              <Search size={20} />
            </a>
            <button
              className="icon alerts"
              aria-label="Notifications"
              onClick={() => open("alerts")}
            >
              <Bell size={19} />
            </button>
            {route !== "settings" && <ThemePicker {...appearance} />}
            {user ? (
              <>
                <button
                  className="initials"
                  onClick={() => open("menu")}
                  aria-label={"Open account for " + name}
                >
                  {name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")
                    .toUpperCase()}
                </button>
                <div className="logout">{route !== "account" && signout}</div>
              </>
            ) : (
              <a className="signin" href="#signin">
                Sign in
              </a>
            )}
          </div>
        </div>
      </header>
      <nav className="bottom" aria-label="Mobile navigation">
        {routes.slice(0, 3).map(([path, label, Icon]) => (
          <a
            key={path}
            href={"#" + path}
            aria-current={route === path ? "page" : undefined}
          >
            <Icon size={20} />
            {label}
          </a>
        ))}
        <button
          aria-current={
            routes.slice(0, 3).some(([path]) => path === route)
              ? undefined
              : "page"
          }
          onClick={() => open("menu")}
        >
          <Menu size={21} />
          More
        </button>
      </nav>
      {menu === "menu" && (
        <Dialog
          title={user ? name : "Explore Cric360"}
          eyebrow={user ? "My cricket" : "Menu"}
          onClose={() => open("")}
        >
          <div
            onClick={(e) => {
              if ((e.target as Element).closest("a")) open("");
            }}
          >
            {user ? (
              <>
                <LinkRow icon={UserRound} title="Player profile" to="profile" />
                <LinkRow
                  icon={Settings}
                  title="Account settings"
                  to="settings"
                />
                <LinkRow
                  icon={LockKeyhole}
                  title="Profile privacy"
                  to="privacy"
                />
                <LinkRow
                  icon={ShieldCheck}
                  title="Organizer verification"
                  to="organizer"
                />
                {guests && (
                  <LinkRow
                    icon={Users}
                    title="Guest participants"
                    to="guests"
                  />
                )}
                {user.admin && (
                  <LinkRow
                    icon={LayoutDashboard}
                    title="Super Admin dashboard"
                    to="admin"
                  />
                )}
              </>
            ) : (
              <LinkRow icon={UserRound} to="signin" title="Sign in" />
            )}
            <LinkRow icon={Search} to="search" title="Search teams" />
            <LinkRow icon={Users} to="teams" title="Teams" />
            <LinkRow icon={Flag} to="auction" title="Auction" />
          </div>
          {user && signout}
        </Dialog>
      )}
      {menu === "alerts" && (
        <Dialog title="Notifications" onClose={() => open("")}>
          {me?.application ? (
            <LinkRow
              to="organizer"
              title="Organizer request"
              detail={me.application.status}
            />
          ) : (
            <p>No updates right now.</p>
          )}
        </Dialog>
      )}
    </>
  );
}
export function Preferences({
  session,
  me,
  appearance,
  route,
  save,
}: {
  session: Session;
  me: Me;
  appearance: Appearance;
  route: string;
  save: Mutate;
}) {
  const user = session.user!;
  const name = me.profile?.name || user.name;
  const access = user.admin || me.roles.some((r) => r.role === "organizer");
  if (route === "account")
    return (
      <div className="narrow">
        <Title label="Security" title="Account" detail={name} />
        <h2>Access</h2>
        <p>{session.demo ? "Local demonstration account" : user.email}</p>
        <h2>Event roles</h2>
        {user.admin && <p>Super Admin</p>}
        {!me.roles.length && !user.admin && <p>No event roles assigned.</p>}
        {me.roles.map((r) => (
          <div className="between ruled" key={r.role + r.eventId}>
            <b>{me.events.find((e) => e.id === r.eventId)?.name}</b>
            {r.role}
          </div>
        ))}
        <Actions>
          <Button tone="primary" onClick={() => void save("/logout", {})}>
            Sign out
          </Button>
          <Action to="settings">Back</Action>
        </Actions>
      </div>
    );
  return (
    <>
      <Title
        label="Preferences"
        title="Settings"
        detail={name + " · " + (session.demo ? "Local demo" : "Google account")}
      />
      <div className="split">
        <section>
          <h2>Account</h2>
          <LinkRow
            title="Sign-in and roles"
            detail={(session.demo ? "Demo" : "Google") + " · Active"}
            to="account"
          />
          <LinkRow
            title="Profile privacy"
            detail={me.profile?.visible ? "Public · Limited fields" : "Private"}
            to="privacy"
          />
          <LinkRow
            title="Organizer access"
            detail={me.application?.status || "Apply or check status"}
            to="organizer"
          />
          {access && <LinkRow title="Guest participants" to="guests" />}
          {user.admin && <LinkRow title="Super Admin dashboard" to="admin" />}
          <Actions>
            <Action primary to="profile">
              Edit profile
            </Action>
            <Action to="home">My cricket</Action>
          </Actions>
        </section>
        <aside>
          <h2>Personalize</h2>
          <div className="ruled between">
            <div>
              <b>Appearance</b>
              <small>{appearance.theme}</small>
            </div>
            <ThemePicker {...appearance} />
          </div>
          <LinkRow
            title="Player photo"
            detail={me.profile?.photoUrl ? "Replace or remove" : "Add a photo"}
            to="photo"
          />
          <Notice title="Your privacy">
            Your email and date of birth stay private.
          </Notice>
        </aside>
      </div>
    </>
  );
}
