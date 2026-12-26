import {
  Field,
  Title,
  Button,
  Actions,
  Action,
  LinkRow,
  Dialog,
  Notice,
  Switch,
  Loading,
} from "./ui";
import { Career } from "./Stats";
import { FollowButton } from "./Follow";
import { Avatar, PhotoPicker } from "./photo";
import "./player-interactions.css";
import { useLayoutEffect, useEffect, useState, useRef, useId } from "react";
import {
  ArrowLeft,
  Camera,
  Trash2,
  Minus,
  Plus,
  ChevronRight,
  UserRound,
  Shirt,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  ApiError,
  type Guest,
  type Me,
  type Mutate,
  type Photo,
  type Profile,
  type PublicProfile,
  type Session,
  type Tournament,
} from "./model";

export function Jersey({ initial }: { initial: string }) {
  const [value, set] = useState(initial);
  const step = (n: number) =>
    set(String(Math.min(999, Math.max(0, (parseInt(value) || 0) + n))));
  return (
    <div className="field">
      <label htmlFor="jersey">Jersey number</label>
      <div className="stepper">
        <button
          type="button"
          aria-label="Decrease jersey number"
          disabled={Number(value) <= 0}
          onClick={() => step(-1)}
        >
          <Minus size={17} />
        </button>
        <input
          id="jersey"
          name="jersey"
          maxLength={3}
          inputMode="numeric"
          pattern="[0-9]{1,3}"
          title="Enter up to three digits"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              step(e.key === "ArrowUp" ? 1 : -1);
            }
          }}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <button
          type="button"
          aria-label="Increase jersey number"
          disabled={Number(value) >= 999}
          onClick={() => step(1)}
        >
          <Plus size={17} />
        </button>
      </div>
    </div>
  );
}
const styles = [
  [
    "playingRole",
    "Playing role",
    ["Batter", "Bowler", "All-rounder", "Wicketkeeper"],
  ],
  ["batting", "Batting", ["Right-hand bat", "Left-hand bat"]],
  [
    "bowling",
    "Bowling",
    [
      "Right-arm pace",
      "Right-arm medium",
      "Left-arm pace",
      "Left-arm medium",
      "Off spin",
      "Leg spin",
      "Left-arm spin",
    ],
  ],
] as const;
function snapshot(form: HTMLFormElement) {
  const fields = new FormData(form);
  const permission = fields.has("photoPublic");
  fields.delete("photoPublic");
  return { fields: JSON.stringify([...fields]), permission };
}
export function Editor({
  guard,
  name,
  profile,
  route,
  save,
  id,
}: {
  name: string;
  guard: React.RefObject<() => boolean>;
  profile: Profile | null;
  route: string;
  save: Mutate;
  id: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const baseline = useRef({ fields: "", permission: false });
  useLayoutEffect(() => {
    const form = formRef.current;
    if (form) baseline.current = snapshot(form);
    guard.current = () => {
      if (
        document.querySelector("main :is(.cropFrame, .picture[data-opening])")
      )
        return true;
      if (!form) return false;
      const draft = snapshot(form);
      return (
        draft.fields !== baseline.current.fields ||
        draft.permission !== baseline.current.permission
      );
    };
    return () => {
      guard.current = () => false;
    };
  }, [guard, !!profile]);
  const [visible, setVisible] = useState(profile?.visible ?? true);
  const [sharing, share] = useState(profile?.photoPublic ?? true);
  const shown = !!profile?.visible && profile.photoPublic;
  const photo = (
    <PhotoPicker
      photo={profile!}
      save={save}
      path="/profile"
      note={shown ? "Shown on your public profile" : "Only you can see it"}
    />
  );
  const link = profile?.visible ? (
    <LinkRow
      to={"player/" + id}
      title="View public profile"
      detail="See what spectators can view"
    />
  ) : null;
  if (route !== "profile" && !profile)
    return (
      <section className="narrow">
        <Title
          label="Players"
          title="Create a profile first"
          detail="Only your name is required."
        />
        <Action primary to="profile">
          Create profile
        </Action>
      </section>
    );
  if (route === "photo")
    return (
      <section className="photoPage">
        <Title label="Players" title="Player photo" detail={profile!.name} />
        {photo}
        <Notice title={shown ? "Public photo" : "Private photo"}>
          {shown
            ? "Anyone can see it on your player page, and in tournaments and auctions you join."
            : "Only you can see it. You can change this in profile privacy."}
        </Notice>
        <LinkRow to="privacy" title="Profile privacy" />
        <Action to="profile">Back to profile</Action>
      </section>
    );
  const controls = (
    <div className="switches">
      <Switch
        name="visible"
        checked={visible}
        onChange={(e) => setVisible(e.target.checked)}
      >
        Show my public player profile
      </Switch>
      <Switch
        name="photoPublic"
        disabled={!visible}
        checked={visible && sharing}
        onChange={(e) => share(e.target.checked)}
      >
        Show my photo on my profile, and in tournaments I join
      </Switch>
      <p>
        Organizers can find a public profile and add it to their tournament. You
        are told, and you can leave.
      </p>
    </div>
  );
  if (route === "privacy")
    return (
      <>
        <Title
          label="Account"
          title="Profile privacy"
          detail="Control your public player page."
        />
        <div className="split">
          <section>
            <h2>Public visibility</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  "/profile",
                  {
                    ...profile,
                    visible,
                    photoPublic: sharing,
                  },
                  "PUT",
                  "Privacy settings saved.",
                );
              }}
            >
              {controls}
              <Notice title="Always private">
                Your email and birth date stay hidden. A public profile includes
                your name, nickname, location, jersey number and cricket
                details.
              </Notice>
              <Actions>
                <Button tone="primary">Save visibility</Button>
                <Action to="settings">Back</Action>
              </Actions>
            </form>
          </section>
          <aside>
            <h2>Check visibility</h2>
            {link || <p>Your player page is currently private.</p>}
            <LinkRow
              title="Player photo"
              to="photo"
              detail={shown ? "Public" : "Private"}
            />
          </aside>
        </div>
      </>
    );
  return (
    <>
      <Title
        label="Players"
        title={profile ? "Edit profile" : "Create player profile"}
        detail={profile?.name || "Only your name is required."}
      />
      {profile && (
        <a className="photoShortcut" href="/photo">
          <Avatar photo={profile} />
          <span>
            Player photo
            <small>
              {!profile.photoUrl ? "Add a photo" : shown ? "Public" : "Private"}
            </small>
          </span>
          <Camera size={18} />
        </a>
      )}
      <div className="split profileLayout">
        <form
          ref={formRef}
          className="profileForm"
          onSubmit={(e) => {
            e.preventDefault();
            const submitted = snapshot(e.currentTarget);
            const form = new FormData(e.currentTarget);
            void save(
              "/profile",
              {
                ...Object.fromEntries(form),
                visible,
                photoPublic: sharing,
              },
              "PUT",
              "Player profile saved.",
            ).then((ok) => {
              if (ok) baseline.current = submitted;
            });
          }}
        >
          <h2>
            <UserRound aria-hidden size={18} />
            Identity
          </h2>
          <div className="cols3">
            {(
              [
                ["name", "Full name"],
                ["nickname", "Nickname"],
                ["location", "Location"],
              ] as const
            ).map(([k, l]) => (
              <Field label={l} key={k}>
                <input
                  required={k === "name"}
                  pattern={k === "name" ? ".*\\S.*" : undefined}
                  autoComplete={
                    k === "name"
                      ? "name"
                      : k === "nickname"
                        ? "nickname"
                        : "address-level2"
                  }
                  maxLength={80}
                  name={k}
                  defaultValue={profile?.[k] || (k === "name" ? name : "")}
                />
              </Field>
            ))}
          </div>
          <div className="cols3">
            <Jersey initial={profile?.jersey || ""} />
            <Field label="Date of birth (private)">
              <input
                name="dob"
                autoComplete="bday"
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                defaultValue={profile?.dob}
              />
            </Field>
          </div>
          <h2>
            <Shirt aria-hidden size={18} />
            Cricket
          </h2>
          <div className="cols3">
            {styles.map(([k, l, options]) => (
              <Field key={k} label={l}>
                <select name={k} defaultValue={profile?.[k] || ""}>
                  <option value="">Not specified</option>
                  {Array.from(new Set([...options, profile?.[k]]))
                    .filter(Boolean)
                    .map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                </select>
              </Field>
            ))}
          </div>
          <h2>
            <ShieldCheck aria-hidden size={18} />
            Privacy
          </h2>
          {controls}
          <Actions>
            <Button tone="primary">
              {profile ? "Save changes" : "Create profile"}
            </Button>
            <Action to="settings">Cancel</Action>
          </Actions>
        </form>
        <aside>
          {profile ? (
            <>
              <header className="playerIdentity">
                <div>
                  <span className="kicker">Player card</span>
                  <h2>{profile.name}</h2>
                  {profile.playingRole && <span>{profile.playingRole}</span>}
                </div>
                {profile.jersey && <strong>#{profile.jersey}</strong>}
              </header>
              {photo}
              <LinkRow
                title="Player photo"
                to="photo"
                detail={
                  !profile.photoUrl
                    ? "Initials only"
                    : shown
                      ? "Public photo"
                      : "Private photo"
                }
              />
              <LinkRow
                title="Profile privacy"
                to="privacy"
                detail={profile.visible ? "Public" : "Private"}
              />
              {link}
            </>
          ) : (
            <Notice title="Player photo">
              Save your profile to add an optional photograph.
            </Notice>
          )}
        </aside>
      </div>
    </>
  );
}
export function PublicPlayer({
  id,
  session,
  me,
}: {
  id: string;
  session: Session;
  me?: Me;
}) {
  const own = session.user?.id === id;
  const [found, setPlayer] = useState<PublicProfile>();
  // A private profile stays readable to its owner.
  const player = found ?? (own ? me?.profile : undefined);
  const [failed, setFailed] = useState<"" | "missing" | "offline">("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setFailed("");
    api<PublicProfile>("/players/" + encodeURIComponent(id))
      .then((p) => {
        if (current) setPlayer(p);
      })
      .catch((err) => {
        if (current)
          setFailed(
            err instanceof ApiError && err.status < 500 ? "missing" : "offline",
          );
      });
    return () => {
      current = false;
    };
  }, [id, attempt]);
  if (!player)
    return (
      <p>
        {own && me && !me.profile ? (
          <>
            Create your player profile to collect statistics.{" "}
            <Action to="profile">Create profile</Action>
          </>
        ) : failed === "offline" ? (
          <>
            This profile could not load. Check your connection.{" "}
            <button
              type="button"
              className="text"
              onClick={() => retry(attempt + 1)}
            >
              Retry
            </button>
          </>
        ) : failed && !(own && !me) ? (
          "This profile is private or unavailable."
        ) : (
          "Loading player…"
        )}
      </p>
    );
  return (
    <>
      <section className="playerHero">
        <Avatar photo={player} />
        <h1>{player.name}</h1>
        <p>
          {[
            player.nickname,
            player.location,
            player.playingRole,
            player.jersey && "#" + player.jersey,
            player.batting,
            player.bowling,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {found && <FollowButton kind="player" id={id} name={player.name} />}
      </section>
      <Career id={id} session={session} />
    </>
  );
}
export function Guests({
  events,
  save,
  revision,
}: {
  events: Tournament[];
  save: Mutate;
  revision: number;
}) {
  const [open, expand] = useState("");
  const [event, setEvent] = useState(events[0]?.id || "");
  const [guests, setGuests] = useState<Guest[]>();
  const [failed, setFailed] = useState(false);
  const path = "/events/" + event + "/guests";
  useEffect(() => {
    let current = true;
    setFailed(false);
    if (event)
      api<Guest[]>(path)
        .then((list) => {
          if (current) setGuests(list);
        })
        .catch(() => {
          if (current) {
            setFailed(true);
            setGuests(undefined);
          }
        });
    return () => {
      current = false;
    };
  }, [path, revision, event]);
  if (!events.length)
    return (
      <>
        <Title label="Event" title="Guest participants" />
        <div className="blank">
          <h2>Organizer access required</h2>
          <p>Ask an administrator for access to your event.</p>
          <Action to="organizer">Organizer access</Action>
        </div>
      </>
    );
  return (
    <>
      <div className="cup-bar">
        <a href={"/tournaments/" + event}>
          <ArrowLeft size={16} /> Back to tournament
        </a>
      </div>
      <Title
        label="Event roster"
        title="Guest participants"
        detail="Players who registered with their account show their own public photo. A photo you share here replaces it."
      />
      <div className="split settings">
        <section>
          <Field label="Event">
            <select
              value={event}
              onChange={(e) => {
                expand("");
                setGuests(undefined);
                setEvent(e.target.value);
              }}
            >
              {events.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
          {failed ? (
            <Notice tone="error">
              Unable to open this event.{" "}
              <button className="text" onClick={() => location.reload()}>
                Retry
              </button>
            </Notice>
          ) : !guests ? (
            <Loading>Loading participants…</Loading>
          ) : (
            <>
              <h2 className="spaced">Players · {guests.length}</h2>
              {!guests.length && (
                <p>No guests yet. Add a player to get started.</p>
              )}
              {guests.map((g) => (
                <div key={g.id} className="guestRow">
                  <button
                    className="lineBtn"
                    id={"expand-" + g.id}
                    aria-expanded={open === g.id}
                    onClick={() => expand(open === g.id ? "" : g.id)}
                  >
                    <Avatar photo={g} />
                    <span>
                      {g.name}
                      <small>
                        {g.photoUrl
                          ? g.photoPublic
                            ? "Photo shared"
                            : "Private photo"
                          : "Initials only"}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                  {open === g.id && (
                    <div className="guestEdit">
                      <PhotoPicker
                        path={path + "/" + g.id}
                        save={save}
                        photo={g}
                      />
                      <form
                        key={g.name + String(g.photoPublic) + g.photoUrl}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          void save(
                            path + "/" + g.id,
                            {
                              name: f.get("name"),
                              photoPublic: f.has("consent"),
                              photoUrl: g.photoUrl,
                            },
                            "PATCH",
                            "Guest updated.",
                          );
                        }}
                      >
                        <Field label="Guest name">
                          <input
                            name="name"
                            pattern={".*\\S.*"}
                            required
                            maxLength={80}
                            defaultValue={g.name}
                          />
                        </Field>
                        {g.photoUrl && (
                          <Switch name="consent" defaultChecked={g.photoPublic}>
                            I have permission to show this photo publicly
                          </Switch>
                        )}
                        {g.photoUrl && !g.photoPublic && (
                          <p>
                            The tournament page shows this photo after you turn
                            this on and save.
                          </p>
                        )}
                        <Actions>
                          <Button tone="primary">Save guest</Button>
                          <Button
                            type="button"
                            onClick={() => {
                              expand("");
                              document
                                .getElementById("expand-" + g.id)
                                ?.focus();
                            }}
                          >
                            Close
                          </Button>
                        </Actions>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
        <aside>
          <h2>Add guest</h2>
          <form
            key={event}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              if (
                await save(
                  path,
                  { name: new FormData(f).get("name") },
                  "POST",
                  "Guest added.",
                )
              )
                f.reset();
            }}
          >
            <Field label="Player name">
              <input name="name" pattern={".*\\S.*"} required maxLength={80} />
            </Field>
            <Button tone="primary">Add guest</Button>
          </form>
          <Notice title="Optional photo">
            {!open && "Select a player to add a photo. "}Photos start private
            and need permission before sharing.
          </Notice>
        </aside>
      </div>
    </>
  );
}
