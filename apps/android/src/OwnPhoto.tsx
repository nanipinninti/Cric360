import { useEffect, useState } from "react";
import { ownPhoto } from "./api";
import type { Profile } from "./shared";
import { Avatar } from "./ui";

// A photo that only its owner, or the organizer of a guest, may see for now.
export function OwnPhoto({
  profile,
  size,
}: {
  profile: Pick<Profile, "name" | "photoUrl">;
  size: number;
}) {
  const { photoUrl, name } = profile;
  const [read, set] = useState<{ from: string; photo: string }>();
  useEffect(() => {
    if (!photoUrl) return;
    let live = true;
    ownPhoto(photoUrl).then(
      (photo) => live && set({ from: photoUrl, photo }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [photoUrl]);
  return (
    <Avatar
      name={name}
      photo={photoUrl && read?.from === photoUrl ? read.photo : null}
      size={size}
    />
  );
}
