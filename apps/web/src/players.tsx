import { useEffect, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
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
  return (
    <div className="row">
      {preview ? (
        <img
          className="avatar"
          src={preview}
          alt="Preview of selected photograph"
        />
      ) : (
        <Avatar photo={photo} />
      )}
      {file ? (
        <>
          <button
            className="primary"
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
          </button>
          <button type="button" onClick={() => setFile(undefined)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <label className="picker">
            <Camera size={19} />
            {photo.photoUrl ? "Replace" : "Choose photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          </label>
          {photo.photoUrl && (
            <button
              type="button"
              onClick={() => {
                if (confirm("Remove this photograph?"))
                  void save(
                    path + "/photo",
                    {},
                    "DELETE",
                    "Photograph removed.",
                  );
              }}
            >
              <Trash2 size={17} /> Remove
            </button>
          )}
        </>
      )}
    </div>
  );
}
export function Editor({
  profile,
  name,
  save,
  id,
}: {
  profile: Profile | null;
  name: string;
  save: Mutate;
  id: string;
}) {
  const fields = [
    ["name", "Full name"],
    ["nickname", "Nickname"],
    ["location", "Location"],
    ["playingRole", "Playing role"],
    ["batting", "Batting style"],
    ["bowling", "Bowling style"],
    ["jersey", "Jersey number"],
    ["dob", "Date of birth (private)"],
  ] as const;
  const [visible, setVisible] = useState(profile?.visible || false);
  return (
    <div className="layout">
      <section>
        <h1>{profile ? "Edit player profile" : "Create player profile"}</h1>
        <p>Only your name is required. You control what others see.</p>
        <form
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
          <div className="grid">
            {fields.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  name={key}
                  required={key === "name"}
                  defaultValue={profile?.[key] || (key === "name" ? name : "")}
                  type={key === "dob" ? "date" : "text"}
                  max={
                    key === "dob"
                      ? new Date().toISOString().slice(0, 10)
                      : undefined
                  }
                  maxLength={key === "jersey" ? 3 : 80}
                />
              </label>
            ))}
          </div>
          <h2>Privacy</h2>
          <label className="check">
            <input
              type="checkbox"
              checked={visible}
              onChange={(e) => setVisible(e.target.checked)}
            />
            Show my public player profile
          </label>
          {visible && profile?.photoUrl && (
            <label className="check">
              <input
                type="checkbox"
                name="photoPublic"
                key={profile.photoUrl}
                defaultChecked={profile.photoPublic}
              />
              Allow my photo on my public profile
            </label>
          )}
          <button className="primary">
            {profile ? "Save changes" : "Create profile"}
          </button>
        </form>
      </section>
      <aside>
        <h2>Player photograph</h2>
        {profile ? (
          <PhotoPicker photo={profile} path="/profile" save={save} />
        ) : (
          <p>Create your profile first to add an optional photo.</p>
        )}
        <p>
          Use a JPEG, PNG or WebP. Without a photo, your initials appear
          instead.
        </p>
        {profile?.visible && (
          <a href={"#player/" + id}>View public profile →</a>
        )}
      </aside>
    </div>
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
    <section className="hero">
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
  if (!events.length) return <p>You need organizer access to manage guests.</p>;
  return (
    <div className="layout">
      <section>
        <h1>Guest participants</h1>
        <label>
          Event
          <select
            value={event}
            onChange={(e) => {
              setGuests(undefined);
              setEvent(e.target.value);
            }}
          >
            {events.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {failed ? (
          <p role="alert">
            Unable to open this event.{" "}
            <button onClick={() => location.reload()}>Retry</button>
          </p>
        ) : !guests ? (
          <p>Loading participants…</p>
        ) : !guests.length ? (
          <p>No guests yet. Add a player to get started.</p>
        ) : (
          guests.map((g) => (
            <article key={g.id}>
              <h2>{g.name}</h2>
              <PhotoPicker path={path + "/" + g.id} save={save} photo={g} />
              <form
                key={g.name + g.photoPublic + g.photoUrl}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void save(
                    path + "/" + g.id,
                    {
                      name: form.get("name"),
                      photoPublic: form.has("consent"),
                      photoUrl: g.photoUrl,
                    },
                    "PATCH",
                    "Guest updated.",
                  );
                }}
              >
                <label>
                  Guest name
                  <input
                    name="name"
                    required
                    defaultValue={g.name}
                    maxLength={80}
                  />
                </label>
                {g.photoUrl && (
                  <label className="check">
                    <input
                      name="consent"
                      type="checkbox"
                      defaultChecked={g.photoPublic}
                    />
                    I have permission to show this photo publicly
                  </label>
                )}
                <button>Save guest</button>
              </form>
            </article>
          ))
        )}
      </section>
      <aside>
        <h2>Add guest</h2>
        <p>
          No account or photograph required. A guest belongs only to the
          selected event.
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await save(
                path,
                { name: new FormData(form).get("name") },
                "POST",
                "Guest added.",
              )
            )
              form.reset();
          }}
        >
          <label>
            Player name
            <input name="name" required maxLength={80} />
          </label>
          <button className="primary">Add guest</button>
        </form>
      </aside>
    </div>
  );
}
