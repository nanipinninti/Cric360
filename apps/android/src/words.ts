export const plural = (n: number, one: string, many = one + "s") =>
  n + " " + (n === 1 ? one : many);
// In the phone's own language and time zone, like the website.
export const when = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
export const day = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
// Android's engine has no words for "ago" of its own.
export function ago(date: string) {
  const minutes = Math.round((Date.now() - new Date(date).getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return plural(minutes, "minute") + " ago";
  if (minutes < 1440) return plural(Math.round(minutes / 60), "hour") + " ago";
  if (minutes < 10_080)
    return minutes < 2160
      ? "yesterday"
      : plural(Math.round(minutes / 1440), "day") + " ago";
  return new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });
}
// A date typed day first gets its strokes by itself. A correction in the middle
// or a removed letter stays as it was typed.
export const slashes = (text: string, before: string) => {
  if (text.length < before.length || !text.startsWith(before))
    return text.replace(/[^\d/]/g, "").slice(0, 10);
  return [/^\d{1,2}/, /^\d{2}(\d{1,2})/, /^\d{4}(\d{1,4})/]
    .map((part) => {
      const found = text.replace(/\D/g, "").match(part);
      return found?.[1] ?? found?.[0];
    })
    .filter(Boolean)
    .join("/");
};
