import { useEffect, useRef, useState } from "react";
import { Download, ImageDown, Share2 } from "lucide-react";
import { Actions, Button, Dialog, Notice, Skeleton } from "./ui";
import {
  edge,
  layout,
  size,
  summary,
  type ShareCard,
} from "../../../packages/contracts/src/picture";
import "./engage.css";
export { slug } from "../../../packages/contracts/src/picture";

const figure = '"Google Sans Flex Condensed"',
  text = '"Google Sans Flex Variable"';

function draw(canvas: HTMLCanvasElement, card: ShareCard) {
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  const font = (px: number, family: "figure" | "text", weight: number) => {
    c.font = `${weight} ${px}px ${family === "text" ? text : figure}, Arial, sans-serif`;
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
  const shapes = layout(card, (value, px, family, weight) => {
    font(px, family, weight);
    return c.measureText(value).width;
  });
  for (const shape of shapes) {
    if (shape.kind === "rule") {
      c.fillStyle = "#ffffff30";
      c.fillRect(edge, shape.y, size - edge * 2, 2);
      continue;
    }
    font(shape.px, shape.family, shape.weight);
    c.fillStyle = shape.color;
    c.textAlign = shape.right ? "right" : "left";
    c.fillText(shape.text, shape.x, shape.y);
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
