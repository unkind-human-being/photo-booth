import { LOOKS } from "./looks";

export type Look = (typeof LOOKS)[number];
export type Filter = {
  id: Look["id"] | "none";
  mode: "auto" | "manual";
  zoom: number;
  lift: number;
  x: number;
  y: number;
  rotation: number;
};
export const NO_FILTER: Filter = {
  id: "none",
  mode: "auto",
  zoom: 1,
  lift: 0,
  x: 0.5,
  y: 0.245,
  rotation: 0,
};

export const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

// A partner may only choose one of the local illustrations. Never interpret
// input from a signal as an image URL, markup or CSS.
export function readFilter(value: unknown): Filter {
  if (!value || typeof value !== "object") return NO_FILTER;
  const obj = value as Partial<Filter>;
  const look = LOOKS.find((look) => look.id === obj.id);
  if (!look) return NO_FILTER;
  const number = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === "number" && Number.isFinite(n) ? clamp(n, min, max) : fallback;
  return {
    id: look.id,
    mode: obj.mode === "manual" ? "manual" : "auto",
    zoom: number(obj.zoom, 0.5, 1.6, 1),
    lift: number(obj.lift, -0.8, 0.8, 0),
    x: number(obj.x, 0, 1, 0.5),
    y: number(obj.y, 0, 1, 0.245),
    rotation: number(obj.rotation, -65, 65, 0),
  };
}

export type Eyes = [number, number, number, number];
export type Fit = { x: number; y: number; width: number; angle: number };
export type Overlay = { art: HTMLImageElement; fit: Fit; look: Look };
export type Tracking = "loading" | "searching" | "tracking" | "unavailable" | "manual";

const artwork = new Map<string, Promise<HTMLImageElement>>();
export function loadArt(look: Look) {
  const cached = artwork.get(look.id);
  if (cached) return cached;
  const art = new Image();
  art.src = look.src;
  const loading = art
    .decode()
    .then(() => art)
    .catch((error) => {
      artwork.delete(look.id);
      throw error;
    });
  artwork.set(look.id, loading);
  return loading;
}

// Coordinates refer to the visible crop. Uniform lengths are fractions of
// its width, so a rotated accessory keeps its proportions for every print.
export function place(look: Look, filter: Filter, eyes: Eyes | null, aspect: number, mirrored: boolean): Fit {
  const { x, y, zoom, lift } = filter;
  const offset = (filter.rotation * Math.PI) / 180;
  if (!eyes || filter.mode === "manual") {
    const width = Math.min(0.62, (0.48 * look.width) / (look.height * aspect)) * zoom;
    return { x, y: y - lift * 0.16, width, angle: offset };
  }
  const [x1, y1, x2, y2] = eyes;
  const dx = x2 - x1;
  const dy = (y2 - y1) / aspect;
  const gap = clamp(Math.hypot(dx, dy), 0.035, 0.43);
  const angle = (mirrored ? -1 : 1) * Math.atan2(dy, dx);
  const cx = mirrored ? 1 - (x1 + x2) / 2 : (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  // A little headroom compensation helps tall ears fit on a close selfie.
  const room = (cy / aspect - gap * look.offset) / (gap * look.height);
  const scale = gap * clamp(room, 0.81, 1) * zoom;
  const above = gap * (look.offset + lift) + (scale * look.height) / 2;
  return {
    x: cx + Math.sin(angle) * above,
    y: cy - Math.cos(angle) * above * aspect,
    width: scale * look.width,
    angle: angle + offset,
  };
}

export function paint(c: CanvasRenderingContext2D, { art, fit, look }: Overlay) {
  const { width, height } = c.canvas;
  const w = width * fit.width,
    h = (w * look.height) / look.width;
  c.save();
  c.translate(fit.x * width, fit.y * height);
  c.rotate(fit.angle);
  c.drawImage(art, -w / 2, -h / 2, w, h);
  c.restore();
}
