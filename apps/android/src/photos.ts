import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { Platform } from "react-native";

// The same square size as on the website. A large photo is made smaller here,
// so little is sent on a slow connection.
const side = 768;
export type Picked = { uri: string; base64: string };
// A photo of a person fills the square. A logo is kept whole.
export async function choosePicture(whole = false): Promise<Picked | null> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    // Android's own page to move, cut and turn the photo. It would paint the
    // clear parts of some logos black.
    allowsEditing: !whole,
    aspect: [1, 1],
    quality: 1,
    exif: false,
  });
  const photo = picked.assets?.[0];
  if (picked.canceled || !photo) return null;
  const { width, height } = photo;
  const cut = Math.min(width, height);
  const work = ImageManipulator.manipulate(photo.uri);
  if (whole) {
    if (Math.max(width, height) > side)
      work.resize(width > height ? { width: side } : { height: side });
  } else {
    // Not every phone's editor keeps to a square.
    if (width !== height)
      work.crop({
        originX: Math.floor((width - cut) / 2),
        originY: Math.floor((height - cut) / 2),
        width: cut,
        height: cut,
      });
    if (cut > side) work.resize({ width: side, height: side });
  }
  const image = await work.renderAsync();
  const saved = await image.saveAsync({
    format: SaveFormat.WEBP,
    compress: 0.9,
    base64: true,
  });
  drop(photo.uri);
  drop(saved.uri);
  return {
    uri: "data:image/webp;base64," + saved.base64!,
    base64: saved.base64!,
  };
}
// The photo can be private, so no copy of it stays on the phone.
function drop(uri: string) {
  if (Platform.OS === "web" || !uri.startsWith("file:")) return;
  try {
    new File(uri).delete();
  } catch {
    // Android clears this folder by itself.
  }
}
export function pictureForm({ base64 }: Picked) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const data = new FormData();
  if (Platform.OS === "web")
    data.append("photo", new Blob([bytes]), "photo.webp");
  // Expo's fetch sends an object with bytes. It refuses a file address.
  else
    data.append("photo", {
      name: "photo.webp",
      type: "image/webp",
      bytes: async () => bytes,
    } as unknown as Blob);
  return data;
}
