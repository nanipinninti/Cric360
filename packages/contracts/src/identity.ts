// Team shields, the same on the website and in the app.
export const crests = [
  "#72dbff",
  "#ffbd63",
  "#9ce5b6",
  "#b8abff",
  "#ffaea4",
  "#8bb9ff",
  "#f5db72",
  "#ffade2",
  "#77e2d7",
  "#ccd5ff",
  "#f4ba95",
  "#c6e07a",
];
// Android phones have no segmenter. Their fallback splits only joined emoji.
const letters =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : undefined;
const first = (word: string) =>
  letters ? [...letters.segment(word)][0].segment : Array.from(word)[0];
export function initials(name: string) {
  return (
    name
      .split(/[\s·]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p.match(/^\d{1,2}/)?.[0] ?? first(p))
      .join("")
      .toLocaleUpperCase() || "•"
  );
}
// A tournament keeps one colour in every list.
export const hue = (id: string) =>
  [...id].reduce((n, c) => n + c.charCodeAt(0), 0);
