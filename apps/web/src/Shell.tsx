import { routePath } from "./routes";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  ChartNoAxesColumn,
  CirclePlus,
  CalendarDays,
  Home,
  Menu,
  Search,
  Trophy,
  Users,
  UserRound,
  Settings,
  ShieldCheck,
  LayoutDashboard,
  LockKeyhole,
  KeyRound,
  Camera,
  LogOut,
  Flag,
} from "lucide-react";
import {
  Brand,
  Notifications,
  Dialog,
  LinkRow,
  Title,
  Actions,
  Action,
  Button,
  Notice,
} from "./ui";
import type { Session, Me, Mutate } from "./model";

import { UnreadBell, UpdateList } from "./Updates";
import { useEngage } from "./Follow";
import { ThemePicker, type Appearance } from "./Theme";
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
  offlineDraft,
}: {
  session?: Session;
  me?: Me;
  route: string;
  save: Mutate;
  appearance: Appearance;
  busy: boolean;
  offlineDraft: boolean;
}) {
  const section = /^(tournaments|register)\//.test(route)
    ? "tournaments"
    : route.startsWith("auction/")
      ? "auction"
      : route;
  const user = session?.user;
  const [menu, open] = useState("");
  const { inbox } = useEngage();
  const [top, atTop] = useState(true);
  useEffect(() => {
    const read = () => atTop(scrollY < 24);
    read();
    addEventListener("scroll", read, { passive: true });
    return () => removeEventListener("scroll", read);
  }, []);
  const guests = user?.admin || me?.roles.some((r) => r.role === "organizer");
  const name = me?.profile?.name || user?.name || "Account";
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join("")
    .toUpperCase();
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
      <header
        className="mast"
        data-clear={(route === "home" && top) || undefined}
      >
        <div className="bar">
          <a href="/" aria-label="Cric360">
            <Brand />
          </a>
          <nav aria-label="Primary">
            {routes.map(([path, label]) => (
              <a
                key={path}
                href={routePath(path)}
                aria-current={section === path ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="tools">
            <a className="icon find" aria-label="Search" href="/search">
              <Search size={20} />
            </a>
            <Notifications
              key={route + user?.id}
              unread={inbox?.unread}
              icon={<UnreadBell />}
            >
              {me?.application?.status === "pending" && (
                <LinkRow
                  to="organizer"
                  title="Organizer request"
                  detail={me.application.status}
                />
              )}
              {user ? (
                <>
                  <UpdateList limit={5} />
                  <LinkRow to="updates" title="All updates and choices" />
                </>
              ) : (
                <>
                  <p>Sign in to follow teams, players and tournaments.</p>
                  <LinkRow to="signin" title="Sign in" />
                </>
              )}
            </Notifications>
            {(!user || !["settings", "signin"].includes(route)) && (
              <ThemePicker {...appearance} />
            )}
            {user ? (
              <>
                <button
                  className="initials"
                  onClick={() => open("menu")}
                  aria-label={"Open account for " + name + " · " + initials}
                >
                  {initials}
                </button>
                <div className="logout">{route !== "account" && signout}</div>
              </>
            ) : offlineDraft ? null : (
              <a className="signin" href="/signin">
                <span>
                  Sign in
                  <ArrowRight aria-hidden size={16} strokeWidth={2} />
                </span>
              </a>
            )}
          </div>
        </div>
      </header>
      <nav className="bottom" aria-label="Mobile navigation">
        {routes.slice(0, 3).map(([path, label, Icon]) => (
          <a
            key={path}
            href={routePath(path)}
            aria-current={section === path ? "page" : undefined}
          >
            <Icon size={20} />
            {label}
          </a>
        ))}
        <button
          aria-current={
            routes.slice(0, 3).some(([path]) => path === section)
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
          drawer
          title={user ? name : "Explore Cric360"}
          eyebrow={user ? "My cricket" : "Menu"}
          initials={user ? initials : undefined}
          onClose={() => open("")}
        >
          <div
            onClick={(e) => {
              if ((e.target as Element).closest("a")) open("");
            }}
          >
            {user ? (
              <>
                <LinkRow icon={CirclePlus} title="Quick match" to="quick" />
                <LinkRow icon={Bell} title="Updates" to="updates" />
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
            <LinkRow icon={Search} to="search" title="Search" />
            <LinkRow icon={Users} to="teams" title="Teams" />
            <LinkRow icon={Flag} to="auction" title="Auction" />
          </div>
          {user && signout}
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
        <div className="panel accountCard">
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
        </div>
        <Actions>
          <Button onClick={() => void save("/logout", {})}>Sign out</Button>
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
      <div className="split settings">
        <section>
          <h2>Account</h2>
          <LinkRow
            icon={KeyRound}
            title="Sign-in and roles"
            detail={(session.demo ? "Demo" : "Google") + " · Active"}
            to="account"
          />
          <LinkRow
            icon={LockKeyhole}
            title="Profile privacy"
            detail={me.profile?.visible ? "Public · Limited fields" : "Private"}
            to="privacy"
          />
          <LinkRow
            icon={ChartNoAxesColumn}
            title="My statistics"
            detail="Career figures and player code"
            to={"player/" + user.id}
          />
          <LinkRow
            icon={ShieldCheck}
            title="Organizer access"
            detail={me.application?.status || "Apply or check status"}
            to="organizer"
          />
          <LinkRow
            icon={Bell}
            title="Updates"
            detail="Following, notifications and email"
            to="updates"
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
              <small className="capital">{appearance.theme}</small>
            </div>
            <ThemePicker {...appearance} />
          </div>
          <LinkRow
            icon={Camera}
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
