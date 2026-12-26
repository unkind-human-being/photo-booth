import type { Size } from "./protocol";

export const STICKERS = {
  heart: "Heart",
  bow: "Ribbon",
  teddy: "Teddy bear",
  bunny: "Bunny",
  blossom: "Blossom",
  cherry: "Cherries",
  sparkle: "Sparkle",
  star: "Star",
  moon: "Moon",
  cloud: "Cloud",
  envelope: "Love letter",
  butterfly: "Butterfly",
} as const;

export type StickerKind = keyof typeof STICKERS;
export const MAX_STICKERS = 20;
export const MIN_WIDTH = 30;
export const MAX_WIDTH = 480;

// x and y are the center in thousandths of the paper's width and height.
// Width is in thousandths of paper width. Turn is in clockwise degrees.
export type Placement = { art: StickerKind; x: number; y: number; width: number; turn: number };

export const STYLES = ["Sweet", "Picnic", "Dreamy"] as const;
type Style = (typeof STYLES)[number];

// The main stickers straddle the seams between poses in each print size.
const anchors: Record<Size, [number, number, number, number][]> = {
  "2x6": [
    [898, 34, 126, 10],
    [99, 239, 161, -14],
    [896, 467, 166, 13],
    [105, 695, 182, -14],
    [896, 906, 136, 10],
  ],
  "4x6": [
    [922, 53, 102, 6],
    [83, 315, 145, -15],
    [922, 610, 132, 14],
    [78, 877, 124, -11],
  ],
  "2x2": [
    [86, 90, 135, -10],
    [908, 747, 148, 12],
    [75, 777, 97, 6],
  ],
};

const motifs: Record<Style, Record<Size, StickerKind[]>> = {
  Sweet: {
    "2x6": ["sparkle", "heart", "teddy", "bow", "sparkle"],
    "4x6": ["sparkle", "bow", "teddy", "heart"],
    "2x2": ["heart", "teddy", "sparkle"],
  },
  Picnic: {
    "2x6": ["blossom", "cherry", "bunny", "butterfly", "blossom"],
    "4x6": ["butterfly", "cherry", "bunny", "blossom"],
    "2x2": ["cherry", "bunny", "blossom"],
  },
  Dreamy: {
    "2x6": ["star", "cloud", "moon", "envelope", "star"],
    "4x6": ["moon", "cloud", "envelope", "star"],
    "2x2": ["moon", "cloud", "star"],
  },
};

export function preset(size: Size, theme: Style = "Sweet"): Placement[] {
  const ratio = size === "2x6" ? 1 / 3 : size === "4x6" ? 2 / 3 : 1;
  const pieces: Placement[] = [];
  anchors[size].forEach(([x, y, width, turn], i) => {
    const art = motifs[theme][size][i];
    pieces.push({ art, x, y, width: art === "sparkle" ? Math.round(width * 0.72) : width, turn });
    if (i === 0 || i === anchors[size].length - 1 || (size === "2x6" && i === 1)) {
      pieces.push({
        art: theme === "Picnic" ? "heart" : "sparkle",
        x: Math.round(x + width * (x < 500 ? 0.54 : -0.54)),
        y: Math.round(y + width * ratio * (y < 80 ? 0.39 : -0.39)),
        width: Math.round(width * 0.38),
        turn: 10,
      });
    }
  });
  return pieces;
}
