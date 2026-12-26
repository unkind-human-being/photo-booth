import { COLORS, COUNTS, type Settings, type Size } from "./protocol";
import { sticker } from "./print-stickers";

export { printBlob } from "./print-png";

export type Pair = [CanvasImageSource | null, CanvasImageSource | null];

const layouts = {
  "2x6": { width: 600, height: 1800, pad: 30, gap: 20, row: 390 },
  "4x6": { width: 1200, height: 1800, pad: 48, gap: 26, row: 506 },
  "2x2": { width: 600, height: 600, pad: 26, gap: 0, row: 458 },
};

/** Width / height of one person's half of each photo. */
export function getAspect(size: Size) {
  const { width, pad, row } = layouts[size];
  return (width / 2 - pad) / row;
}

type Ink = CanvasRenderingContext2D;

function dimensions(image: CanvasImageSource) {
  if ("videoWidth" in image) return [image.videoWidth, image.videoHeight];
  if ("naturalWidth" in image) return [image.naturalWidth, image.naturalHeight];
  if ("displayWidth" in image) return [image.displayWidth, image.displayHeight];
  if (typeof image.width === "number" && typeof image.height === "number") {
    return [image.width, image.height];
  }
  return [Number(image.width), Number(image.height)];
}

function drawHalf(c: Ink, image: CanvasImageSource | null, x: number, y: number, w: number, h: number) {
  if (image) {
    const [iw, ih] = dimensions(image);
    if (iw > 0 && ih > 0) {
      // A centered "cover" crop, identical to object-fit: cover in the live view.
      const scale = Math.min(iw / w, ih / h);
      const sw = w * scale;
      const sh = h * scale;
      c.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
      return;
    }
  }

  // Keep the missing seat visible until its image is received.
  const wash = c.createLinearGradient(x, y, x + w, y + h);
  wash.addColorStop(0, "#ffffffea");
  wash.addColorStop(1, "#ffffff9c");
  c.fillStyle = wash;
  c.fillRect(x, y, w, h);
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.scale(w / 300, w / 300);
  c.fillStyle = "#bf628e4d";
  c.fill(new Path2D("M0 22 C-45 -6 -15 -32 0 -13 C15 -32 45 -6 0 22"));
  c.restore();
}

const inks = {
  blush: "#8a324e",
  cream: "#905237",
  lavender: "#64508e",
  sky: "#34567d",
  mint: "#285c52",
  noir: "#fff2f7",
};

function label(c: Ink, settings: Settings, date: string, top: number) {
  const { width, height } = layouts[settings.size];
  const caption = settings.caption.trim();
  const center = width / 2;
  const room = height - top;
  const maxWidth = width * 0.79;
  c.fillStyle = inks[settings.color];
  c.textAlign = "center";
  c.textBaseline = "alphabetic";

  if (caption) {
    const size = Math.round(room * 0.39);
    c.font = `400 ${size}px Pacifico, "Nunito Variable", sans-serif`;
    const fit = Math.min(1, maxWidth / Math.max(1, c.measureText(caption).width));
    c.font = `400 ${Math.floor(size * fit)}px Pacifico, "Nunito Variable", sans-serif`;
    c.fillText(caption, center, top + room * (0.36 + 0.12 * fit), maxWidth);
  }

  c.font = `900 ${Math.round(room * (caption ? 0.197 : 0.28))}px "Nunito Variable", sans-serif`;
  if ("letterSpacing" in c) c.letterSpacing = `${room * 0.018}px`;
  c.fillText(date, center, top + room * (caption ? 0.82 : 0.6), maxWidth);
}

function decorate(c: Ink, size: Size) {
  switch (size) {
    case "2x6":
      sticker(c, "sparkle", 545, 56, 50, 0.16);
      sticker(c, "sparkle", 512, 83, 23, 0.16);
      sticker(c, "heart", 55, 430, 91, -0.25);
      sticker(c, "sparkle", 99, 396, 35, 0.14);
      sticker(c, "teddy", 541, 840, 99, 0.23);
      sticker(c, "bow", 63, 1250, 108, -0.24);
      sticker(c, "sparkle", 542, 1640, 52, 0.17);
      sticker(c, "sparkle", 574, 1600, 26, 0.17);
      break;
    case "4x6":
      sticker(c, "sparkle", 1112, 80, 84, 0.1);
      sticker(c, "sparkle", 1056, 129, 36, 0.1);
      sticker(c, "bow", 99, 567, 170, -0.26);
      sticker(c, "teddy", 1110, 1099, 152, 0.25);
      sticker(c, "heart", 93, 1580, 143, -0.19);
      sticker(c, "sparkle", 171, 1528, 51, 0.16);
      break;
    case "2x2":
      sticker(c, "heart", 51, 50, 80, -0.16);
      sticker(c, "sparkle", 97, 32, 31, 0.11);
      sticker(c, "teddy", 549, 450, 89, 0.21);
      sticker(c, "sparkle", 45, 467, 50, 0.1);
      sticker(c, "sparkle", 29, 424, 23, 0.1);
      break;
  }
}

/** Pairs always run host then guest, even when the guest saves the print. */
export function drawPrint(
  canvas: HTMLCanvasElement,
  settings: Settings,
  pairs: readonly Pair[],
  date: string,
) {
  const { size, color, stickers } = settings;
  const { width, height, pad, gap, row } = layouts[size];
  const half = width / 2 - pad;
  const count = COUNTS[size];
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Your browser could not open the print canvas.");
  c.imageSmoothingQuality = "high";
  c.fillStyle = COLORS[color];
  c.fillRect(0, 0, width, height);

  if (stickers) {
    c.fillStyle = color === "noir" ? "#ffffff1c" : "#ffffff66";
    const step = width === 600 ? 30 : 50;
    for (let y = 0; y < height; y += step) {
      for (let x = (((y / step) % 2) * step) / 2; x < width; x += step) {
        c.beginPath();
        c.arc(x, y, step / 12, 0, Math.PI * 2);
        c.fill();
      }
    }
  }

  for (let i = 0; i < count; i++) {
    const y = pad + i * (row + gap);
    drawHalf(c, pairs[i]?.[0] ?? null, pad, y, half, row);
    drawHalf(c, pairs[i]?.[1] ?? null, width / 2, y, half, row);
  }
  if (stickers) decorate(c, size);
  label(c, settings, date, pad + count * (row + gap) - gap);
}
