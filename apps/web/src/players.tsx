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
import { useEffect, useState } from "react";
import { Camera, Trash2, Minus, Plus, ChevronRight } from "lucide-react";
import {
  api,
  type Guest,
  type Mutate,
  type Photo,
  type Profile,
  type PublicProfile,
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

function PhotoPicker({
  photo,
  path,
  save,
}: {
  photo: Photo;
  path: string;
  save: Mutate;
}) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const [confirm, set] = useState(false);
  return (
    <div className="picture">
      {preview ? (
        <img
          className="preview"
          src={preview}
          alt="Preview of selected photograph"
        />
      ) : (
        <Avatar photo={photo} />
      )}
      <div className="photoTools">
        {file ? (
          <>
            <Button
              tone="primary"
              type="button"
              onClick={async () => {
                const body = new FormData();
                body.append("photo", file);
                if (
                  await save(path + "/photo", body, "POST", "Photograph saved.")
                )
                  setFile(undefined);
              }}
            >
              Upload photo
            </Button>
            <Button type="button" onClick={() => setFile(undefined)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <label className="btn secondary picker">
              <Camera size={18} />
              {photo.photoUrl ? "Replace" : "Choose photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            </label>
            {photo.photoUrl && (
              <Button type="button" tone="danger" onClick={() => set(true)}>
                <Trash2 size={17} />
                Remove
              </Button>
            )}
          </>
        )}
      </div>
      <small>JPEG, PNG or WebP · up to 5 MB</small>
      {confirm && (
        <Dialog
          title="Remove this photograph?"
          eyebrow={photo.name}
          onClose={() => set(false)}
        >
          <p>Initials will replace the photo everywhere it appears.</p>
          <Actions>
            <Button
              tone="danger"
              onClick={() => {
                set(false);
                void save(path + "/photo", {}, "DELETE", "Photograph removed.");
              }}
            >
              Remove photo
            </Button>
            <Button onClick={() => set(false)}>Cancel</Button>
          </Actions>
        </Dialog>
      )}
    </div>
  );
}
function Jersey({ initial }: { initial: string }) {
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
          onClick={() => step(-1)}
        >
          <Minus size={17} />
        </button>
        <input
          id="jersey"
          name="jersey"
          maxLength={3}
          inputMode="numeric"
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <button
          type="button"
          aria-label="Increase jersey number"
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
export function Editor({
  name,
  profile,
  route,
  save,
  id,
}: {
  name: string;
  profile: Profile | null;
  route: string;
  save: Mutate;
  id: string;
}) {
  const [visible, setVisible] = useState(profile?.visible || false);
  const photo = (
    <PhotoPicker
      key={profile?.photoUrl}
      photo={profile!}
      save={save}
      path="/profile"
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
        <Notice title={profile!.photoPublic ? "Public photo" : "Private photo"}>
          Replacing your photo resets permission to display it.
        </Notice>
        <LinkRow to="privacy" title="Profile privacy" />
        <Action to="profile">Back to profile</Action>
      </section>
    );
  const controls = (
    <div className="switches">
      <Switch checked={visible} onChange={(e) => setVisible(e.target.checked)}>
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
      <div className="split">
        <form
          className="profileForm"
          onSubmit={(e) => {
            e.preventDefault();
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
            );
          }}
        >
          <h2>Identity</h2>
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
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                defaultValue={profile?.dob}
              />
            </Field>
          </div>
          <h2>Cricket</h2>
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
          <h2>Privacy</h2>
          {controls}
          <Actions>
            <Button tone="primary">
              {profile ? "Save changes" : "Create profile"}
            </Button>
            <Action to="settings">Cancel</Action>
          </Actions>
        </form>
        <aside>
          <h2>More details</h2>
          {profile ? (
            <>
              <LinkRow
                title="Player photo"
                to="photo"
                detail="Preview or change"
              />
              {photo}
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
export function PublicPlayer({ id }: { id: string }) {
  const [player, setPlayer] = useState<PublicProfile>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    api<PublicProfile>("/players/" + encodeURIComponent(id))
      .then((p) => {
        if (current) setPlayer(p);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [id]);
  if (!player)
    return (
      <p>
        {failed ? "This profile is private or unavailable." : "Loading player…"}
      </p>
    );
  return (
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
    </section>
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
        <Notice title="Organizer access required">
          Ask an administrator for access to your event.
        </Notice>
      </>
    );
  return (
    <>
      <Title
        label="Event roster"
        title="Guest participants"
        detail="Guest records belong to one event. No account required."
      />
      <div className="split">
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
                <div key={g.id}>
                  <button
                    className="lineBtn"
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
                          <Button type="button" onClick={() => expand("")}>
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
              <input name="name" required maxLength={80} />
            </Field>
            <Button tone="primary">Add guest</Button>
          </form>
          <Notice title="Optional photo">
            Select a player to add a photo. Photos start private and need
            permission before sharing.
          </Notice>
        </aside>
      </div>
    </>
  );
}
