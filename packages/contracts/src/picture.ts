// Pictures to share. The website paints them on a canvas, the app as SVG.
import { readScore, type Match } from "./quick.ts";
import { winningSide } from "./stats.ts";
import type { Tournament } from "./tournament.ts";

// Each card is drawn from text the page already shows in public. Photos, email
// addresses and account details are never passed in.
export type ShareCard = {
  file: string;
  label: string;
  context: string;
} & (
  | {
      kind: "result";
      headline: string;
      sides: { name: string; score: string; overs: string; won: boolean }[];
      note?: string;
    }
  | {
      kind: "player";
      name: string;
      team: string;
      figures: { value: string; label: string }[];
    }
  | { kind: "sale"; name: string; team: string; price: string; note: string }
  | {
      kind: "table";
      headline: string;
      rows: { name: string; played: string; points: string; rate: string }[];
    }
  | { kind: "champion"; name: string; note: string }
);
export const size = 1080,
  edge = 76;
// The narrow headline letters, or the letters of the pages.
type Family = "figure" | "text";
export type Letters = {
  kind: "text";
  text: string;
  x: number;
  // The baseline.
  y: number;
  px: number;
  family: Family;
  weight: number;
  color: string;
  // Ends at x instead of starting there.
  right: boolean;
};
export type Shape = Letters | { kind: "rule"; y: number };
export type Measure = (
  text: string,
  px: number,
  family: Family,
  weight: number,
) => number;

// Android's engine has no Segmenter. Keep at least marks with their letter.
const clusters = (text: string) =>
  Intl.Segmenter
    ? Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)
    : (text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? []);

export function layout(card: ShareCard, measure: Measure): Shape[] {
  const shapes: Shape[] = [];
  const width = size - edge * 2;
  // Shrink to fit first. Only then shorten a very long name.
  const write = (
    value: string,
    x: number,
    y: number,
    width: number,
    px: number,
    {
      family = "figure" as Family,
      weight = 700,
      color = "#fff",
      right = false,
      min = 0.5,
    } = {},
  ) => {
    let at = px;
    const wide = (t: string) => measure(t, at, family, weight) > width;
    while (wide(value) && at > px * min) at--;
    if (wide(value)) {
      const letters = [...value];
      while (letters.length > 1 && wide(letters.join("") + "…")) letters.pop();
      value = letters.join("").trimEnd() + "…";
    }
    shapes.push({
      kind: "text",
      text: value,
      x,
      y,
      px: at,
      family,
      weight,
      color,
      right,
    });
  };
  // Use the largest size at which the whole text fits its box. Break inside a
  // word only when the word alone is wider than the box.
  const fit = (value: string, px: number, height: number) => {
    const parts = value.split(/\s+/).filter(Boolean);
    for (; ; px -= 4) {
      const fits = (t: string) => measure(t, px, "figure", 700) <= width;
      const lines: string[] = [];
      let line = "";
      for (const part of parts) {
        const next = line ? line + " " + part : part;
        if (fits(next)) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        line = "";
        for (const segment of clusters(part)) {
          if (!fits(line + segment)) {
            lines.push(line);
            line = "";
          }
          line += segment;
        }
      }
      if (line) lines.push(line);
      const words = parts.every(fits);
      if ((lines.length * px <= height && words) || px <= 44)
        return { lines, px };
      // Unspaced scripts have no words to keep whole.
      if (lines.length * px <= height && px <= 88) return { lines, px };
    }
  };
  // Draw from the top of the box. Return the last baseline.
  const block = (value: string, top: number, px: number, height: number) => {
    const text = fit(value, px, height);
    text.lines.forEach((line, i) =>
      write(line, edge, top + text.px * (0.8 + i * 0.96), width, text.px),
    );
    return top + text.px * (0.8 + (text.lines.length - 1) * 0.96);
  };
  write(card.label, edge + 62, 106, 520, 46, { color: "#ffce59" });
  write("Cric360", size - edge, 106, 260, 46, { right: true });
  write(card.context, edge, 172, size - edge * 2, 32, {
    family: "text",
    weight: 500,
    color: "#c9dcf5",
    min: 0.8,
  });
  const rule = (y: number) => shapes.push({ kind: "rule", y });
  if (card.kind === "result") {
    block(card.headline, 240, 104, 210);
    let y = 560;
    for (const s of card.sides) {
      rule(y - 88);
      write(s.name, edge, y, 520, 66, { color: s.won ? "#fff" : "#c9dcf5" });
      write(s.score, size - edge - 190, y, 220, 88, {
        right: true,
        color: s.won ? "#ffce59" : "#fff",
      });
      write(s.overs, size - edge, y, 170, 34, {
        right: true,
        family: "text",
        weight: 500,
        color: "#c9dcf5",
      });
      y += 136;
    }
    if (card.note)
      write(card.note, edge, y, width, 38, {
        family: "text",
        weight: 600,
        min: 0.7,
      });
  } else if (card.kind === "player") {
    const y = block(card.name, 260, 148, 300);
    write(card.team, edge, y + 74, width, 46, { color: "#c9dcf5" });
    const step = width / Math.max(card.figures.length, 2);
    rule(660);
    card.figures.forEach((f, i) => {
      write(f.value, edge + i * step, 790, step - 24, 124, {
        color: "#ffce59",
      });
      write(f.label, edge + i * step, 846, step - 24, 34, {
        family: "text",
        weight: 500,
      });
    });
  } else if (card.kind === "sale") {
    block(card.name, 250, 148, 320);
    rule(620);
    write(card.note, edge, 690, 420, 38, {
      family: "text",
      weight: 500,
      color: "#c9dcf5",
    });
    write(card.team, edge, 780, 560, 84);
    write(card.price, size - edge, 780, 340, 124, {
      right: true,
      color: "#ffce59",
    });
    write("points", size - edge, 838, 300, 34, {
      right: true,
      family: "text",
      weight: 500,
    });
  } else if (card.kind === "table") {
    write(card.headline, edge, 280, width, 80);
    const cells = (
      row: string[],
      y: number,
      color: string,
      px: number,
      family: Family = "figure",
    ) => {
      const style = { color, family, weight: family === "text" ? 500 : 700 };
      write(row[0], edge, y, 470, px, style);
      // Right edge and width of each figure column.
      [
        [330, 110],
        [130, 180],
        [0, 110],
      ].forEach(([x, room], i) =>
        write(row[i + 1], size - edge - x, y, room, px, {
          ...style,
          right: true,
        }),
      );
    };
    cells(["Team", "Played", "NRR", "Pts"], 350, "#c9dcf5", 28, "text");
    card.rows.slice(0, 7).forEach((r, i) => {
      rule(374 + i * 74);
      cells(
        [r.name, r.played, r.rate, r.points],
        428 + i * 74,
        i ? "#fff" : "#ffce59",
        48,
      );
    });
    if (card.rows.length > 7)
      write(`Top 7 of ${card.rows.length} teams`, edge, 916, width, 28, {
        family: "text",
        weight: 500,
        color: "#c9dcf5",
      });
  } else {
    write("Champions", edge, 350, width, 92, { color: "#ffce59" });
    const y = block(card.name, 390, 180, 350);
    block(card.note, y + 50, 48, 110);
  }
  return shapes;
}

export function summary(card: ShareCard): string {
  const start = card.label + ". " + card.context + ". ";
  switch (card.kind) {
    case "result":
      return (
        start +
        card.headline +
        ". " +
        card.sides.map((s) => s.name + " " + s.score).join(", ") +
        (card.note ? ". " + card.note : "")
      );
    case "player":
      return (
        start +
        card.name +
        ", " +
        card.team +
        ". " +
        card.figures.map((f) => f.value + " " + f.label).join(", ")
      );
    case "sale":
      return start + `${card.name} to ${card.team} for ${card.price} points`;
    case "table":
      return (
        start +
        card.rows.map((r) => r.name + " " + r.points + " points").join(", ")
      );
    case "champion":
      return start + "Champions: " + card.name + ". " + card.note;
  }
}
export const slug = (...parts: string[]) =>
  "cric360-" +
  parts
    .join("-")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

export function resultCard({
  setup,
  changes,
}: Pick<Match, "setup" | "changes">): ShareCard {
  const { innings, result } = readScore(setup, changes);
  const winner = winningSide(setup, changes);
  return {
    kind: "result",
    file: slug(...setup.teams.map((t) => t.name), "result"),
    label: "Result",
    context: setup.overs + (setup.overs === 1 ? " over" : " overs") + " a side",
    headline: result,
    sides: innings.slice(0, 2).map((i) => ({
      name: setup.teams[i.side].name,
      score: i.runs + "/" + i.wickets,
      overs: Math.floor(i.legal / 6) + "." + (i.legal % 6) + " ov",
      won: i.side === winner,
    })),
    note:
      innings.length > 2
        ? "Super Over: " +
          innings
            .slice(2)
            .map((i) => setup.teams[i.side].name + " " + i.runs)
            .join(", ")
        : undefined,
  };
}

type Table = Pick<Tournament, "name" | "teams" | "standings">;
export const standingsCard = (t: Table, stage: string): ShareCard => ({
  kind: "table",
  file: slug(t.name, stage, "standings"),
  label: "Standings",
  context: t.name,
  headline: stage,
  rows: t.standings
    .filter((s) => s.stage === stage)
    .map((s) => ({
      name: t.teams.find((team) => team.id === s.teamId)?.name ?? "",
      played: String(s.played),
      points: String(s.points),
      rate: s.nrr === null ? "–" : s.nrr.toFixed(3),
    })),
});
export const championCard = (
  t: Pick<Tournament, "name">,
  champion: string,
  result: string,
): ShareCard => ({
  kind: "champion",
  file: slug(t.name, "champions"),
  label: "Final",
  context: t.name,
  name: champion,
  note: result,
});
