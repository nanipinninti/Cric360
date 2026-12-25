import { useEffect, useId, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { centred, cropped, Cropper, openImage, type Crop } from "./crop";
import { Actions, Button, Dialog, Notice } from "./ui";
import type { Mutate, Photo } from "./model";
import "./player-interactions.css";

type Pictured = Pick<Photo, "name" | "photoUrl">;
export function Avatar({ photo }: { photo: Pictured }) {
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
  note = "Private on upload",
  noun = "photo",
  save,
}: {
  photo: Pictured;
  path: string;
  note?: string;
  // A photo of a person fills the square. A logo may be shown whole.
  noun?: "photo" | "logo";
  save: Mutate;
}) {
  const whole = noun === "logo";
  const [selection, choose] = useState<{
    name: string;
    image: HTMLImageElement;
  }>();
  const [crop, adjust] = useState<Crop>();
  const [stage, move] = useState<"" | "opening" | "preparing" | "saving">("");
  const working = stage === "preparing" || stage === "saving";
  const latest = useRef(0);
  const [error, fail] = useState("");
  const [confirm, set] = useState<string | null>(null);
  useEffect(() => {
    if (confirm && confirm !== photo.photoUrl) {
      set(null);
      fail(
        `The ${noun} changed. Review the current ${noun} before removing it.`,
      );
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
    adjust(centred(image, whole));
    choose({ name: file.name, image });
  }
  return (
    <div
      className="picture"
      data-kind={noun}
      data-opening={stage === "opening" || undefined}
      onKeyDown={(e) => {
        if (selection && !working && e.key === "Escape") {
          e.preventDefault();
          clear();
        }
      }}
    >
      {selection && crop ? (
        <Cropper
          image={selection.image}
          crop={crop}
          whole={whole}
          noun={noun}
          locked={working}
          change={(update) => adjust((now) => now && update(now))}
        />
      ) : (
        <Avatar photo={photo} />
      )}
      {selection && (
        <small role="status">
          {selection.name} · {note}
        </small>
      )}
      {stage === "opening" && <small role="status">Opening {noun}…</small>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="photoTools">
        {selection && (
          <button
            ref={upload}
            type="button"
            className="btn primary"
            aria-disabled={!!stage}
            onClick={async () => {
              if (stage || !crop) return;
              const turn = latest.current;
              const body = new FormData();
              move("preparing");
              try {
                body.append("photo", await cropped(selection.image, crop));
              } catch {
                move("");
                fail(
                  `This ${noun} could not be prepared. Choose another file.`,
                );
                return;
              }
              // The page was left while the photo was being prepared.
              if (turn !== latest.current) return;
              move("saving");
              const kept = await save(
                path + "/" + noun,
                body,
                "POST",
                whole ? "Logo saved." : "Photograph saved.",
              );
              if (turn !== latest.current) return;
              move("");
              if (kept) {
                fail("");
                clear();
              }
            }}
          >
            {working ? `Saving ${noun}…` : "Upload " + noun}
          </button>
        )}
        <label className="btn secondary picker">
          <Camera size={18} />
          {selection
            ? "Change file"
            : photo.photoUrl
              ? "Replace"
              : "Choose " + noun}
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
          title={whole ? "Remove this logo?" : "Remove this photograph?"}
          eyebrow={photo.name}
          onClose={() => set(null)}
        >
          <p>Initials will replace the {noun} everywhere it appears.</p>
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
                    path + "/" + noun,
                    {},
                    "DELETE",
                    whole ? "Logo removed." : "Photograph removed.",
                  )
                ) {
                  fail("");
                  set(null);
                  requestAnimationFrame(() => picker.current?.focus());
                }
              }}
            >
              Remove {noun}
            </Button>
          </Actions>
        </Dialog>
      )}
    </div>
  );
}
