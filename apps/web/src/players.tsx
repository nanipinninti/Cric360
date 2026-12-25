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
import { centred, cropped, Cropper, openImage } from "./crop";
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

export function Avatar({ photo }: { photo: Photo }) {
  const [failed, setFailed] = useState("");
  return photo.photoUrl && failed !== photo.photoUrl ? (
    <img
      className="avatar"
      src={photo.photoUrl}
      alt={photo.name}
      onError={() => setFailed(photo.photoUrl || "")}
    />
  ) : (
    <span className="avatar" aria-hidden="true">
      {photo.name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0])
        .join("")
        .toUpperCase()}
    </span>
  );
}

export function PhotoPicker({
  photo,
  path,
  save,
}: {
  photo: Photo;
  path: string;
  save: Mutate;
}) {
  const [selection, choose] = useState<{
    name: string;
    image: HTMLImageElement;
  }>();
  const [crop, adjust] = useState(centred);
  const [stage, move] = useState<"" | "opening" | "preparing" | "saving">("");
  const working = stage === "preparing" || stage === "saving";
  const latest = useRef(0);
  const [error, fail] = useState("");
  const [confirm, set] = useState<string | null>(null);
  useEffect(() => {
    if (confirm && confirm !== photo.photoUrl) {
      set(null);
      fail("The photo changed. Review the current photo before removing it.");
    }
  }, [confirm, photo.photoUrl]);
  const picker = useRef<HTMLInputElement>(null);
  const upload = useRef<HTMLButtonElement>(null);
  const help = useId();
  const pendingFocus = useRef(false);
  useEffect(() => {
    if (pendingFocus.current) {
      (selection ? upload.current : picker.current)?.focus({
        preventScroll: true,
      });
      pendingFocus.current = false;
    }
    if (selection) return () => URL.revokeObjectURL(selection.image.src);
  }, [selection]);
  useEffect(
    () => () => {
      latest.current++;
    },
    [],
  );
  function clear() {
    latest.current++;
    pendingFocus.current = true;
    move("");
    choose(undefined);
  }
  async function selectFile(file?: File) {
    if (!file || working) return;
    // From here on, a photo that is still opening no longer counts.
    const turn = ++latest.current;
    move("");
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      !file.size ||
      file.size > 20 * 1024 * 1024
    ) {
      fail("Choose a JPEG, PNG or WebP image up to 20 MB.");
      return;
    }
    fail("");
    move("opening");
    const { image, problem } = await openImage(file);
    // A newer choice, or leaving the page, makes this one irrelevant.
    if (problem || turn !== latest.current) {
      URL.revokeObjectURL(image.src);
      if (turn === latest.current) {
        move("");
        fail(problem);
      }
      return;
    }
    move("");
    pendingFocus.current = true;
    adjust(centred);
    choose({ name: file.name, image });
  }
  return (
    <div
      className="picture"
      onKeyDown={(e) => {
        if (selection && !working && e.key === "Escape") {
          e.preventDefault();
          clear();
        }
      }}
    >
      {selection ? (
        <Cropper
          image={selection.image}
          crop={crop}
          locked={working}
          change={adjust}
        />
      ) : (
        <Avatar photo={photo} />
      )}
      {selection && (
        <small role="status">{selection.name} · Private on upload</small>
      )}
      {stage === "opening" && <small role="status">Opening photo…</small>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="photoTools">
        {selection && (
          <button
            ref={upload}
            type="button"
            className="btn primary"
            aria-disabled={!!stage}
            onClick={async () => {
              if (stage) return;
              const turn = latest.current;
              const body = new FormData();
              move("preparing");
              try {
                body.append("photo", await cropped(selection.image, crop));
              } catch {
                move("");
                fail("This photo could not be prepared. Choose another file.");
                return;
              }
              // The page was left while the photo was being prepared.
              if (turn !== latest.current) return;
              move("saving");
              const kept = await save(
                path + "/photo",
                body,
                "POST",
                "Photograph saved.",
              );
              if (turn !== latest.current) return;
              move("");
              if (kept) {
                fail("");
                clear();
              }
            }}
          >
            {working ? "Saving photo…" : "Upload photo"}
          </button>
        )}
        <label className="btn secondary picker">
          <Camera size={18} />
          {selection
            ? "Change file"
            : photo.photoUrl
              ? "Replace"
              : "Choose photo"}
          <input
            ref={picker}
            type="file"
            disabled={working}
            aria-describedby={help}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              void selectFile(e.currentTarget.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
        </label>
        {selection ? (
          <Button
            type="button"
            disabled={working}
            onClick={() => {
              fail("");
              clear();
            }}
          >
            Cancel
          </Button>
        ) : (
          photo.photoUrl && (
            <Button
              type="button"
              tone="danger"
              onClick={() => set(photo.photoUrl)}
            >
              <Trash2 size={17} />
              Remove
            </Button>
          )
        )}
      </div>
      <small id={help}>JPEG, PNG or WebP · up to 20 MB</small>
      {confirm && (
        <Dialog
          title="Remove this photograph?"
          eyebrow={photo.name}
          onClose={() => set(null)}
        >
          <p>Initials will replace the photo everywhere it appears.</p>
          <Actions>
            <Button type="button" onClick={() => set(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              tone="danger"
              onClick={async () => {
                if (confirm !== photo.photoUrl) return;
                if (
                  await save(
                    path + "/photo",
                    {},
                    "DELETE",
                    "Photograph removed.",
                  )
                ) {
                  fail("");
                  set(null);
                  requestAnimationFrame(() => picker.current?.focus());
                }
              }}
            >
              Remove photo
            </Button>
          </Actions>
        </Dialog>
      )}
    </div>
  );
}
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
      if (document.querySelector("main .cropFrame")) return true;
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
  // A photograph upload is saved separately from the identity form.
  useLayoutEffect(() => {
    baseline.current.permission = !!profile?.photoPublic;
  }, [profile?.photoUrl]);
  const [visible, setVisible] = useState(profile?.visible || false);
  const photo = <PhotoPicker photo={profile!} save={save} path="/profile" />;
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
        <Notice title={profile!.photoPublic ? "Public photo" : "Private photo"}>
          Replacing your photo resets permission to display it.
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
      {profile?.photoUrl && (
        <Switch
          key={String(visible) + profile.photoUrl}
          name="photoPublic"
          disabled={!visible}
          defaultChecked={visible && profile.photoPublic}
        >
          Allow my photo on my public profile
        </Switch>
      )}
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
                    photoPublic:
                      visible &&
                      new FormData(e.currentTarget).has("photoPublic"),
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
              detail={profile?.photoPublic ? "Public" : "Private"}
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
            <small>{profile.photoPublic ? "Public" : "Private"}</small>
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
                photoPublic: visible && form.has("photoPublic"),
                photoUrl: profile?.photoUrl || null,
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
                    : profile.visible && profile.photoPublic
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
        detail="Guest records belong to one event. No account required."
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
