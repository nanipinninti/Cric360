import { useEffect, useRef, type PointerEvent } from "react";
import { FlipHorizontal2, RotateCw, Undo2, ZoomIn } from "lucide-react";
import { Button } from "./ui";
import "./crop.css";

// Every photo is saved as one square. Positions are measured in frame widths
// from the centre, so the preview and the saved file always agree.
const SIDE = 768;
const CLOSEST = 4;
export type Crop = {
  x: number;
  y: number;
  zoom: number;
  turn: number;
  flip: boolean;
};
// At 1 the shorter side fills the square. A logo can shrink until all of it fits.
const farthest = (image: HTMLImageElement, whole: boolean) =>
  whole
    ? Math.min(image.naturalWidth, image.naturalHeight) /
      Math.max(image.naturalWidth, image.naturalHeight)
    : 1;
export const centred = (image: HTMLImageElement, whole = false): Crop => ({
  x: 0,
  y: 0,
  zoom: farthest(image, whole),
  turn: 0,
  flip: false,
});

const scaleOf = (image: HTMLImageElement, zoom: number) =>
  zoom / Math.min(image.naturalWidth, image.naturalHeight);
const between = (value: number, limit: number) =>
  Math.min(limit, Math.max(-limit, value));

// A photo always covers the frame, so no empty edge can be saved. A side that is
// smaller than the frame stays in the middle.
function fit(image: HTMLImageElement, crop: Crop, least: number): Crop {
  const zoom = Math.min(CLOSEST, Math.max(least, crop.zoom));
  const scale = scaleOf(image, zoom);
  const sides = [image.naturalWidth * scale, image.naturalHeight * scale];
  if (crop.turn % 2) sides.reverse();
  return {
    ...crop,
    zoom,
    x: between(crop.x, Math.max(0, (sides[0] - 1) / 2)),
    y: between(crop.y, Math.max(0, (sides[1] - 1) / 2)),
  };
}

// A photo needs four bytes of memory a pixel. Read its size before decoding it,
// and ask for a smaller one on phones that report little memory.
export async function openImage(file: File) {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const most = memory <= 2 ? 25 : 50;
  const image = new Image();
  const problem = await new Promise<void>((done, stop) => {
    image.onload = () => done();
    image.onerror = stop;
    image.src = URL.createObjectURL(file);
  })
    .then(async () => {
      if (image.naturalWidth * image.naturalHeight > most * 1_000_000)
        return `Choose a smaller image, up to ${most} megapixels.`;
      await image.decode();
      return "";
    })
    .catch(() => "Unable to read this image. Choose another file.");
  return { image, problem };
}

export async function cropped(image: HTMLImageElement, crop: Crop) {
  const scale = scaleOf(image, crop.zoom);
  // A small photo keeps its own size instead of being stretched.
  const side = Math.max(1, Math.min(SIDE, Math.round(1 / scale)));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const draw = canvas.getContext("2d");
  if (!draw) throw new Error("Canvas unavailable");
  draw.imageSmoothingQuality = "high";
  draw.translate((0.5 + crop.x) * side, (0.5 + crop.y) * side);
  draw.rotate((crop.turn * Math.PI) / 2);
  if (crop.flip) draw.scale(-1, 1);
  const width = image.naturalWidth * scale * side,
    height = image.naturalHeight * scale * side;
  draw.drawImage(image, -width / 2, -height / 2, width, height);
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/webp", 0.92),
  );
  if (!blob) throw new Error("Photo could not be prepared");
  return blob;
}

export function Cropper({
  image,
  crop,
  locked,
  whole,
  noun,
  change,
}: {
  image: HTMLImageElement;
  crop: Crop;
  locked: boolean;
  whole: boolean;
  noun: string;
  change: (update: (crop: Crop) => Crop) => void;
}) {
  const least = farthest(image, whole);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const frame = useRef<HTMLDivElement>(null);
  // The page may be scrolled to the buttons when a photo is chosen.
  useEffect(() => {
    // Braces matter: Chrome returns a promise here, and React would call it.
    frame.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, [image]);
  const edit = (update: (crop: Crop) => Crop) =>
    // What is being saved must stay what is shown.
    !locked && change((now) => fit(image, update(now), least));
  const move = (x: number, y: number) =>
    edit((c) => ({ ...c, x: c.x + x, y: c.y + y }));
  const zoomTo = (zoom: number) =>
    edit((c) => {
      const next = Math.min(CLOSEST, Math.max(least, zoom));
      return {
        ...c,
        zoom: next,
        x: (c.x * next) / c.zoom,
        y: (c.y * next) / c.zoom,
      };
    });
  const shape = () => {
    const [a, b = a] = [...fingers.current.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      gap: Math.hypot(a.x - b.x, a.y - b.y),
    };
  };
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.has(e.pointerId)) return;
    // The release can be missed when it happens outside the window.
    if (!e.buttons) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      release(e);
      return;
    }
    const before = shape();
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = shape();
    const box = e.currentTarget.getBoundingClientRect();
    // Where the gesture's midpoint was, and is, inside the frame.
    const from = {
      x: (before.x - box.left) / box.width - 0.5,
      y: (before.y - box.top) / box.height - 0.5,
    };
    const to = {
      x: (after.x - box.left) / box.width - 0.5,
      y: (after.y - box.top) / box.height - 0.5,
    };
    const pinch = before.gap && after.gap ? after.gap / before.gap : 1;
    edit((c) => {
      const zoom = Math.min(CLOSEST, Math.max(least, c.zoom * pinch));
      const grow = zoom / c.zoom;
      return {
        ...c,
        zoom,
        x: to.x + (c.x - from.x) * grow,
        y: to.y + (c.y - from.y) * grow,
      };
    });
  }
  const release = (e: PointerEvent) => fingers.current.delete(e.pointerId);
  const scale = scaleOf(image, crop.zoom);
  return (
    <div className="crop" data-whole={whole || undefined}>
      <div
        ref={frame}
        className="cropFrame"
        role="application"
        tabIndex={0}
        aria-label={`${whole ? "Logo" : "Photo"} position. Use the arrow keys to move the ${noun}.`}
        onPointerDown={(e) => {
          if (e.button || fingers.current.size > 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          const step = {
            ArrowLeft: [-0.02, 0],
            ArrowRight: [0.02, 0],
            ArrowUp: [0, -0.02],
            ArrowDown: [0, 0.02],
          }[e.key];
          if (!step) return;
          e.preventDefault();
          move(step[0], step[1]);
        }}
      >
        <img
          src={image.src}
          alt={
            whole
              ? "Preview of selected logo"
              : "Preview of selected photograph"
          }
          draggable={false}
          style={{
            width: image.naturalWidth * scale * 100 + "%",
            height: image.naturalHeight * scale * 100 + "%",
            left: (0.5 + crop.x) * 100 + "%",
            top: (0.5 + crop.y) * 100 + "%",
            transform: `translate(-50%, -50%) rotate(${crop.turn * 90}deg) scaleX(${crop.flip ? -1 : 1})`,
          }}
        />
      </div>
      <small>
        {whole
          ? "Drag to move. Zoom in to trim the edges."
          : "Drag to move. Lists show the part inside the circle."}
      </small>
      <label className="cropZoom">
        <ZoomIn size={18} aria-hidden />
        <span className="sr">Zoom</span>
        <input
          type="range"
          disabled={locked}
          min={least}
          max={CLOSEST}
          step="any"
          value={crop.zoom}
          aria-valuetext={Math.round(crop.zoom * 100) + "%"}
          onChange={(e) => zoomTo(Number(e.target.value))}
        />
      </label>
      <div className="cropTools">
        <Button
          type="button"
          disabled={locked}
          onClick={() =>
            edit((c) => ({ ...c, turn: (c.turn + 1) % 4, x: -c.y, y: c.x }))
          }
        >
          <RotateCw size={17} aria-hidden />
          Rotate
        </Button>
        <Button
          type="button"
          disabled={locked}
          onClick={() =>
            // Mirrors what is on screen, whichever way the photo is turned.
            edit((c) => ({
              ...c,
              turn: (4 - c.turn) % 4,
              flip: !c.flip,
              x: -c.x,
            }))
          }
        >
          <FlipHorizontal2 size={17} aria-hidden />
          Flip
        </Button>
        <Button
          type="button"
          disabled={locked}
          onClick={() => change(() => centred(image, whole))}
        >
          <Undo2 size={17} aria-hidden />
          Reset
        </Button>
      </div>
    </div>
  );
}
