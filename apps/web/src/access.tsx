import {
  ArrowRight,
  ShieldCheck,
  UserRound,
  UsersRound,
  Trophy,
  Eye,
} from "lucide-react";
import {
  Action,
  Actions,
  Brand,
  Button,
  Field,
  LinkRow,
  Notice,
  Title,
} from "./ui";
export { Dashboard } from "./Admin";
import { useEffect, useRef, useState } from "react";
import { api, type Me, type Mutate, type Session } from "./model";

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
const demoAccounts = [
  {
    identity: "player",
    name: "Player",
    detail: "Edit your cricket profile",
    icon: UserRound,
  },
  {
    identity: "organizer",
    name: "Organizer",
    detail: "Request verification",
    icon: Trophy,
  },
  {
    identity: "admin",
    name: "Super Admin",
    detail: "Review access requests",
    icon: ShieldCheck,
  },
  {
    identity: "other",
    name: "Other",
    detail: "Manage guest players",
    icon: UsersRound,
  },
];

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
    <section className="login">
      <div className="welcome">
        <svg
          viewBox="528 110 400 245"
          preserveAspectRatio="xMaxYMin slice"
          className="ground"
          aria-hidden="true"
        >
          <image href="/local-art/hero.png" width="1536" height="1024" />
        </svg>
        <Brand />
        <div className="welcomeCopy">
          <h1>
            Welcome<span className="sr"> · Sign in to Cric360</span>
          </h1>
          <p>Score, play and follow your club.</p>
        </div>
      </div>
      <div className="accessPanel">
        <div ref={node} hidden={!client} />
        {!session.demo && !client && (
          <Notice title="Google Sign-In unavailable">
            Configure a Google client to sign in locally.
          </Notice>
        )}
        {failed && (
          <Notice tone="error">
            Google could not load.{" "}
            <button className="text" onClick={() => location.reload()}>
              Retry
            </button>
          </Notice>
        )}
        {session.demo && (
          <div className="demoBox">
            <span className="kicker">Local demo accounts</span>
            <h2>Choose your role</h2>
            <p>Use fictional data only. Changes stay on this computer.</p>
            <div className="roleChoices">
              {demoAccounts.map(({ identity, name, detail, icon: Icon }) => (
                <Button
                  key={identity}
                  aria-label={name}
                  aria-description={detail}
                  onClick={() => void save("/auth/demo", { identity })}
                >
                  <span className="roleMark">
                    <Icon size={20} />
                  </span>
                  <span>
                    {name}
                    <small>{detail}</small>
                  </span>
                  <ArrowRight size={17} />
                </Button>
              ))}
            </div>
          </div>
        )}
        <div className="guestEntry">
          <Action to="home">
            <Eye size={18} />
            Watch as guest
          </Action>
          <small>Your email stays off public scorecards.</small>
        </div>
      </div>
    </section>
  );
}
export function Organizer({ me, save }: { me: Me; save: Mutate }) {
  const app = me.application;
  const approved = me.roles.some((r) => r.role === "organizer");
  return (
    <section className="narrow">
      <Title
        label="Organizer"
        title={
          approved
            ? "Organizer access"
            : app?.status === "pending"
              ? "Under review"
              : "Organizer request"
        }
        detail="Verified Cric360 organizers"
      />
      {app && (
        <Notice title={"Your request · " + app.status}>
          {app.reason}
          {app.note && <p>Review note · {app.note}</p>}
        </Notice>
      )}
      {!approved && (!app || app.status === "rejected") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void save(
              "/applications",
              {
                reason: Array.from(data.values())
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
          <h2>About the event</h2>
          <div className="cols3">
            {["Organizer", "Community", "City"].map((s) => (
              <Field label={s} key={s}>
                <input name={s} maxLength={80} />
              </Field>
            ))}
          </div>
          <Field label="Event details">
            <textarea
              rows={3}
              name="reason"
              required
              maxLength={500}
              placeholder="Tell us about your competition"
            />
          </Field>
          <Notice title="Who can see this?">
            Only you and Cric360 administrators can view this request.
          </Notice>
          <Actions>
            <Button tone="primary">Request verification</Button>
            <Action to="settings">Cancel</Action>
          </Actions>
        </form>
      )}
      {approved && <LinkRow title="Manage guests" to="guests" />}
      {app?.status === "pending" && <Action to="home">Back to matchday</Action>}
    </section>
  );
}
