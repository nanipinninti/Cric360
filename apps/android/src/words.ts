import type { Summary } from "./shared";

const formats: Record<Summary["format"], string> = {
  league: "League",
  "round-robin": "Round robin",
  groups: "Groups",
  knockout: "Knockout",
  custom: "Custom",
};
export const plural = (n: number, one: string, many = one + "s") =>
  n + " " + (n === 1 ? one : many);
export const formatOf = (t: Pick<Summary, "format" | "overs">) =>
  formats[t.format] + ", " + plural(t.overs, "over");

const two = (n: number) => String(n).padStart(2, "0");
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
// In the phone's own time zone.
export function when(date: string, now = new Date()) {
  const d = new Date(date);
  const clock =
    (d.getHours() % 12 || 12) +
    ":" +
    two(d.getMinutes()) +
    (d.getHours() < 12 ? " am" : " pm");
  const midnight = (x: Date) =>
    Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const away = Math.round((midnight(d) - midnight(now)) / 86_400_000);
  const day =
    away === 0
      ? "Today"
      : away === 1
        ? "Tomorrow"
        : days[d.getDay()] +
          " " +
          d.getDate() +
          " " +
          months[d.getMonth()] +
          (d.getFullYear() === now.getFullYear() ? "" : " " + d.getFullYear());
  return day + ", " + clock;
}
