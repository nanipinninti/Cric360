import { useEffect, useState } from "react";
import { ownPhoto } from "./api";
import type { Profile } from "./shared";
import { Avatar } from "./ui";

// The person's own photo, also while nobody else may see it.
export function OwnPhoto({
  profile,
  size,
}: {
  profile: Profile;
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
