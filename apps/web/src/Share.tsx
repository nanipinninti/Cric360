import { useEffect, useRef, useState } from "react";
import { Download, ImageDown, Share2 } from "lucide-react";
import { Actions, Button, Dialog, Notice, Skeleton } from "./ui";
import "./engage.css";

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
const size = 1080,
  edge = 76;
const figure = '"Barlow Condensed"',
  text = '"Inter Variable"';

function draw(canvas: HTMLCanvasElement, card: ShareCard) {
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  const font = (px: number, family = figure, weight = 700) => {
    c.font = `${weight} ${px}px ${family}, Arial, sans-serif`;
  };
  // Shrink to fit first. Only then shorten a very long name.
  const write = (
    value: string,
    x: number,
    y: number,
    width: number,
    px: number,
    {
      family = figure,
      weight = 700,
      color = "#fff",
      right = false,
      min = 0.5,
    } = {},
  ) => {
    let at = px;
    font(at, family, weight);
    while (c.measureText(value).width > width && at > px * min)
      font(--at, family, weight);
    if (c.measureText(value).width > width) {
      const letters = [...value];
      while (
        letters.length > 1 &&
        c.measureText(letters.join("") + "…").width > width
      )
        letters.pop();
      value = letters.join("").trimEnd() + "…";
    }
    c.fillStyle = color;
    c.textAlign = right ? "right" : "left";
    c.fillText(value, x, y);
    c.textAlign = "left";
  };
  const wrap = (value: string, width: number, px: number, lines: number) => {
    font(px);
    const out: string[] = [];
    for (const word of value.split(/\s+/)) {
      const last = out.at(-1);
      if (last && c.measureText(last + " " + word).width <= width)
        out[out.length - 1] = last + " " + word;
      else out.push(word);
    }
    return out.length > lines
      ? [...out.slice(0, lines - 1), out.slice(lines - 1).join(" ")]
      : out;
  };
  // Night ground: sky, turf and one gold crease line.
  const sky = c.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, "#04122a");
  sky.addColorStop(0.72, "#0c3266");
  sky.addColorStop(1, "#0f4080");
  c.fillStyle = sky;
  c.fillRect(0, 0, size, size);
  c.fillStyle = "#0d5a3c";
  c.beginPath();
  c.ellipse(size / 2, size + 190, 900, 330, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffce59";
  c.save();
  c.transform(1, 0, -0.25, 1, 0, 0);
  c.fillRect(edge + 24, 70, 13, 40);
  c.fillRect(edge + 46, 70, 13, 40);
  c.restore();
  write(card.label, edge + 62, 106, 520, 46, { color: "#ffce59" });
  write("Cric360", size - edge, 106, 260, 46, { right: true });
  write(card.context, edge, 172, size - edge * 2, 32, {
    family: text,
    weight: 500,
    color: "#c9dcf5",
    min: 0.8,
  });
  const width = size - edge * 2;
  const rule = (y: number) => {
    c.fillStyle = "#ffffff30";
    c.fillRect(edge, y, width, 2);
  };
  if (card.kind === "result") {
    let y = 330;
    for (const line of wrap(card.headline, width, 104, 2)) {
      write(line, edge, y, width, 104);
      y += 104;
    }
    y = Math.max(y + 40, 560);
    for (const s of card.sides) {
      rule(y - 88);
      write(s.name, edge, y, 520, 66, { color: s.won ? "#fff" : "#c9dcf5" });
      write(s.score, size - edge - 190, y, 220, 88, {
        right: true,
        color: s.won ? "#ffce59" : "#fff",
      });
      write(s.overs, size - edge, y, 170, 34, {
        right: true,
        family: text,
        weight: 500,
        color: "#c9dcf5",
      });
      y += 136;
    }
    if (card.note)
      write(card.note, edge, y, width, 38, {
        family: text,
        weight: 600,
        min: 0.7,
      });
  } else if (card.kind === "player") {
    let y = 390;
    for (const line of wrap(card.name, width, 148, 2)) {
      write(line, edge, y, width, 148);
      y += 140;
    }
    write(card.team, edge, y - 58, width, 46, { color: "#c9dcf5" });
    const step = width / Math.max(card.figures.length, 2);
    rule(660);
    card.figures.forEach((f, i) => {
      write(f.value, edge + i * step, 790, step - 24, 124, {
        color: "#ffce59",
      });
      write(f.label, edge + i * step, 846, step - 24, 34, {
        family: text,
        weight: 500,
      });
    });
  } else if (card.kind === "sale") {
    let y = 390;
    for (const line of wrap(card.name, width, 148, 2)) {
      write(line, edge, y, width, 148);
      y += 140;
    }
    rule(620);
    write(card.note, edge, 690, 420, 38, {
      family: text,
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
      family: text,
      weight: 500,
    });
  } else if (card.kind === "table") {
    write(card.headline, edge, 280, width, 80);
    const cells = (
      row: string[],
      y: number,
      color: string,
      px: number,
      family = figure,
    ) => {
      const style = { color, family, weight: family === text ? 500 : 700 };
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
    cells(["Team", "Played", "NRR", "Pts"], 350, "#c9dcf5", 28, text);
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
        family: text,
        weight: 500,
        color: "#c9dcf5",
      });
  } else {
    write("Champions", edge, 350, width, 92, { color: "#ffce59" });
    let y = 520;
    for (const line of wrap(card.name, width, 180, 2)) {
      write(line, edge, y, width, 180);
      y += 168;
    }
    write(card.note, edge, y - 50, width, 42, {
      family: text,
      weight: 600,
      min: 0.7,
    });
  }
}

export function ShareDialog({
  card,
  close,
}: {
  card: ShareCard;
  close: () => void;
}) {
  const [image, set] = useState<{ url: string; file: File }>();
  const [error, fail] = useState("");
  const [attempt, again] = useState(0);
  const content = JSON.stringify(card);
  useEffect(() => {
    let live = true,
      url = "";
    set(undefined);
    fail("");
    (async () => {
      // Canvas text falls back silently unless the fonts are ready first.
      await Promise.all([
        document.fonts.load(`700 40px ${figure}`),
        document.fonts.load(`500 40px ${text}`),
      ]).catch(() => {});
      const parsed: ShareCard = JSON.parse(content);
      const canvas = document.createElement("canvas");
      draw(canvas, parsed);
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/png"),
      );
      if (!live) return;
      if (!blob) throw new Error();
      url = URL.createObjectURL(blob);
      set({
        url,
        file: new File([blob], parsed.file + ".png", { type: "image/png" }),
      });
    })().catch(
      () => live && fail("The image could not be created. Try again."),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [content, attempt]);
  const shareable = image && navigator.canShare?.({ files: [image.file] });
  return (
    <Dialog title="Share image" eyebrow={card.label} onClose={close}>
      {image ? (
        <img
          className="en-preview"
          src={image.url}
          alt={summary(card)}
          width={size}
          height={size}
        />
      ) : (
        !error && <Skeleton label="Creating image…" />
      )}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button
            type="button"
            className="text"
            onClick={() => again(attempt + 1)}
          >
            Retry
          </button>
        </Notice>
      )}
      <Actions>
        {shareable && (
          <Button
            tone="primary"
            onClick={() =>
              navigator
                .share({ files: [image.file], title: card.context })
                .catch((e: Error) => {
                  if (e.name !== "AbortError")
                    fail("Sharing did not open. Download the image instead.");
                })
            }
          >
            <Share2 size={17} aria-hidden />
            Share
          </Button>
        )}
        {image && (
          <a
            className={"btn " + (shareable ? "secondary" : "primary")}
            href={image.url}
            download={image.file.name}
          >
            <Download size={17} aria-hidden />
            Download image
          </a>
        )}
      </Actions>
    </Dialog>
  );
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
export function ShareButton({
  card,
  children = "Share image",
  about,
  compact = false,
}: {
  card: () => ShareCard;
  compact?: boolean;
  children?: string;
  about?: string;
}) {
  // Freeze the values when the dialog opens. Reopen it for newer ones.
  const [open, show] = useState<ShareCard>();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={compact ? "icon" : "btn secondary"}
        onClick={() => show(card())}
      >
        <ImageDown size={compact ? 19 : 17} aria-hidden />
        <span className={compact ? "sr" : undefined}>{children}</span>
        {about && <span className="sr"> {about}</span>}
      </button>
      {open && <ShareDialog card={open} close={() => show(undefined)} />}
    </>
  );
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
