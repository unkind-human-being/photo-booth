import type { StickerKind } from "./stickers";

// Each little die-cut sticker is painted in a 100-unit coordinate system.
// Using vector paths keeps the outlines smooth on a printed strip.
type Ink = CanvasRenderingContext2D;

function shade(c: Ink, top: string, middle: string, bottom: string) {
  const g = c.createLinearGradient(0, -40, 0, 40);
  g.addColorStop(0, top);
  g.addColorStop(0.55, middle);
  g.addColorStop(1, bottom);
  return g;
}

function paint(c: Ink, path: Path2D, fill: string | CanvasGradient, edge = "", weight = 2.5) {
  c.fillStyle = fill;
  c.fill(path);
  if (edge) {
    c.lineWidth = weight;
    c.strokeStyle = edge;
    c.stroke(path);
  }
}

function oval(c: Ink, x: number, y: number, rx: number, ry: number, fill: string, angle = 0) {
  const path = new Path2D();
  path.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  paint(c, path, fill);
}

function backing(c: Ink, shape: Path2D) {
  c.save();
  c.translate(0, 2);
  paint(c, shape, "#72234644", "#72234644", 12);
  c.restore();
  paint(c, shape, "white", "white", 10);
}

function heart(c: Ink) {
  const shape = new Path2D(
    "M0 41 C-10 39 -46 10 -46 -13 C-46 -41 -15 -48 0 -25 C15 -48 46 -41 46 -13 C46 10 10 39 0 41Z",
  );
  backing(c, shape);
  paint(c, shape, shade(c, "#ffb6d2", "#ff709d", "#ee4282"), "#bb436e");
  paint(
    c,
    new Path2D("M-36 -17 Q-25 -37 -12 -28 Q-31 -30 -36 -17 M-27 10 Q-2 36 22 13 Q11 27 0 33 Q-15 25 -27 10"),
    "#ffd9e4",
  );
  oval(c, -25, -21, 9, 5, "#fff", -0.66);
  oval(c, -34, -8, 3.7, 3.7, "#fff");
  oval(c, 24, -25, 6, 3.7, "#fff4fa", 0.5);
}

function teddy(c: Ink) {
  const fur = "#986043";
  const face = new Path2D(
    "M-42 -11 C-64 -32 -32 -53 -18 -30 Q0 -36 18 -30 C32 -53 64 -32 42 -11 C59 20 33 38 0 38 C-33 38 -59 20 -42 -11Z",
  );
  backing(c, face);
  paint(c, face, shade(c, "#ffe4be", "#ffd095", "#edac75"), fur, 3);
  for (const sign of [-1, 1]) {
    oval(c, 34 * sign, -24, 7.5, 7.5, "#ef9e76");
    oval(c, 26 * sign, 9, 7.8, 4.6, "#ff8d86");
    oval(c, 15 * sign, -3, 3.6, 4.8, "#613323");
    oval(c, 15 * sign - 1, -4, 1.2, 1.2, "white");
  }
  oval(c, 0, 10, 15, 11, "#fff1cf");
  oval(c, 0, 5, 5.4, 3.5, "#613323");
  c.strokeStyle = "#613323";
  c.lineWidth = 2.4;
  c.stroke(new Path2D("M0 6V11 M-7 12 Q-4 16 0 11 Q4 16 7 12"));
  oval(c, -7, -26, 6, 2.5, "#fff1cc", -0.25);
}

function bow(c: Ink) {
  const border = "#b94c72";
  const tail = new Path2D("M-5 -3 Q-11 19 -39 24 L-27 30 L-29 42 Q-4 35 4 0Z");
  const loop = new Path2D("M-6 -8 C-44 -50 -51 -26 -44 6 C-42 21 -26 19 -5 7Z");
  for (const shape of [tail, loop]) {
    const mirrored = new Path2D(shape);
    mirrored.addPath(shape, { a: -1, d: 1 });
    backing(c, mirrored);
    paint(c, mirrored, shade(c, "#ffc5db", "#ff83ac", "#eb508a"), border);
  }
  for (let side = 0; side < 2; side++) {
    c.scale(-1, 1);
    paint(c, new Path2D("M-37 -16 Q-35 -32 -19 -14 Q-33 -24 -37 -8"), "white");
    paint(c, new Path2D("M-3 -1 Q-25 -18 -31 -6 Q-24 -10 -6 4"), "#d44675");
    paint(c, new Path2D("M-8 3 Q-24 1 -30 9 Q-21 4 -10 7"), "#ffcedf");
    paint(c, new Path2D("M-13 17 Q-17 26 -24 28 Q-15 28 -11 19"), "#ffe5f2");
  }
  paint(c, new Path2D("M-12 0 Q-12 -13 0 -13 Q12 -13 12 0 Q12 12 0 12 Q-12 12 -12 0"), "#ff95be", border);
  oval(c, -3, -6, 5.5, 2.6, "white", -0.45);
}

function sparkle(c: Ink) {
  const star = new Path2D(
    "M-5 -43 Q0 -54 5 -43 Q10 -10 39 -6 Q53 0 39 6 Q10 10 5 43 Q0 54 -5 43 Q-10 10 -39 6 Q-53 0 -39 -6 Q-10 -10 -5 -43",
  );
  backing(c, star);
  paint(c, star, shade(c, "#fff7af", "#ffdf79", "#ffb74d"), "#e1934e", 4);
  oval(c, -7, -3, 6, 10, "white", 0.8);
}

function smile(c: Ink, y: number, spread: number) {
  for (const d of [-1, 1]) {
    const x = d * spread;
    oval(c, x, y, 2.6, 3.7, "#693d57");
    oval(c, x - 0.55, y - 1.5, 0.88, 0.88, "white");
    oval(c, x * 1.42, y + 5.8, 5.2, 3.1, "#ff889e");
  }
  c.strokeStyle = "#693d57";
  c.lineWidth = 2.2;
  c.beginPath();
  c.arc(0, y + 1, 4.4, 0.24, Math.PI - 0.24);
  c.stroke();
}

function bunny(c: Ink) {
  const face = new Path2D(
    "M-29 -4 C-56 -56 -18 -63 -10 -12 Q0 -15 10 -12 C18 -63 56 -56 29 -4 C58 24 34 44 0 44 C-34 44 -58 24 -29 -4Z",
  );
  backing(c, face);
  paint(c, face, shade(c, "#fffef9", "#fff8f6", "#ffdfec"), "#b0617a", 3);
  for (const d of [-1, 1]) {
    oval(c, d * 24, -25, 5.3, 15, "#ffa9bf", d * 0.36);
    oval(c, d * 22, -28, 1.9, 7, "#ffd7dc", d * 0.36);
  }
  smile(c, 14, 15);
  oval(c, 0, 15, 3.1, 1.9, "#c75773");
  c.save();
  c.translate(24, -8);
  c.rotate(0.29);
  c.scale(0.35, 0.35);
  bow(c);
  c.restore();
}

function cherry(c: Ink) {
  const stems = new Path2D("M-26 3 Q-23 -24 6 -37 Q30 -32 23 -3 L19 -4 Q23 -28 5 -31 Q-19 -19 -21 5Z");
  const leaf = new Path2D("M7 -33 Q20 -53 42 -32 Q22 -22 7 -33Z");
  const fruit = new Path2D("M0 -17 C22 -25 29 12 1 20 C-25 19 -25 -23 0 -17Z");
  const whole = new Path2D(stems);
  whole.addPath(leaf);
  whole.addPath(fruit, { e: 23, f: 12 });
  whole.addPath(fruit, { e: -24, f: 22 });
  backing(c, whole);
  paint(c, stems, "#94ce78", "#568358", 2.2);
  paint(c, leaf, "#97df86", "#568358", 2.2);
  c.strokeStyle = "#568358";
  c.lineWidth = 1.8;
  c.stroke(new Path2D("M7 -33 Q17 -36 29 -33"));
  for (const d of [-1, 1]) {
    c.save();
    c.translate(d < 0 ? -24 : 23, d < 0 ? 22 : 12);
    paint(c, fruit, shade(c, "#ffd5df", "#ff5b7e", "#d42261"), "#9e2448", 2.4);
    oval(c, -8, -9, 5.6, 3.3, "#fff7ed", -0.62);
    oval(c, -12, -2, 1.7, 1.7, "#ffe2ee");
    paint(c, new Path2D("M-8 12 Q2 22 14 4 Q3 15 -8 12"), "#ffabc5");
    c.restore();
  }
}

function blossom(c: Ink) {
  const petal = new Path2D("M0 2 C-45 -28 -10 -60 0 -38 C10 -60 45 -28 0 2Z");
  const silhouette = new Path2D();
  for (let i = 0; i < 5; i++) silhouette.addPath(petal, new DOMMatrix().rotate(i * 72));
  backing(c, silhouette);
  for (let i = 0; i < 5; i++) {
    paint(c, petal, shade(c, "#ffd7ee", "#ff8fbb", "#ee6197"), "#cb5786", 2.2);
    oval(c, -11, -34, 3.4, 7, "#fff2fb", 0.38);
    oval(c, 4, -16, 2.1, 8, "#ffcee5", 0.35);
    c.rotate((2 * Math.PI) / 5);
  }
  const center = new Path2D();
  center.arc(0, 0, 13, 0, 2 * Math.PI);
  paint(c, center, "#ffe278", "#ec923e", 2.3);
  oval(c, -5, -6, 4, 2.4, "#fffbe8", -0.47);
  oval(c, 1, -9, 1.4, 1.4, "#fffbe8");
}

function star(c: Ink) {
  const shape = new Path2D(
    "M-9 -37 Q0 -55 9 -37 L18 -22 L36 -19 Q55 -16 42 -2 L29 12 L31 30 Q34 49 17 41 L0 33 L-17 41 Q-34 49 -31 30 L-29 12 L-42 -2 Q-55 -16 -36 -19 L-18 -22Z",
  );
  backing(c, shape);
  paint(c, shape, shade(c, "#fff8b0", "#ffe387", "#ffbb56"), "#e48a39", 3);
  paint(
    c,
    new Path2D("M-16 -17 L-6 -33 Q1 -42 2 -33 L-7 -17 Q-10 -13 -16 -13 L-32 -10 Q-38 -11 -35 -14Z"),
    "#ffffef",
  );
  oval(c, -26, -6, 2, 2, "#fffbee");
  smile(c, 4, 13);
}

function moon(c: Ink) {
  const shape = new Path2D(
    "M10 -42 C-19 -8 10 24 42 8 Q48 5 46 13 C30 66 -58 46 -43 -12 Q-32 -47 6 -46 Q16 -46 10 -42Z",
  );
  backing(c, shape);
  paint(c, shape, shade(c, "#fff7ac", "#ffe58b", "#ffc05a"), "#dc863a", 3);
  oval(c, -29, -22, 9, 3.5, "#fffdea", -0.88);
  oval(c, -35, -12, 2.5, 2.5, "#fffdea");
  oval(c, -10, 16, 7, 4.5, "#ff9799", 0.37);
  c.strokeStyle = "#80506a";
  c.lineWidth = 2.8;
  c.stroke(new Path2D("M-26 -1 Q-22 8 -13 4 M-22 3 L-25 6 M-10 25 Q-4 30 1 24"));
  c.save();
  c.translate(28, -23);
  c.scale(0.41, 0.41);
  sparkle(c);
  c.restore();
}

function cloud(c: Ink) {
  const shape = new Path2D(
    "M-27 27 C-51 26 -53 -6 -31 -9 C-28 -33 -4 -40 10 -24 Q29 -25 33 -5 C54 1 48 28 28 28Z",
  );
  backing(c, shape);
  paint(c, shape, shade(c, "#ffffff", "#edf9ff", "#9bcefe"), "#7593d6", 3);
  paint(
    c,
    new Path2D("M-39 10 Q-38 25 -17 23 L25 23 Q36 23 38 14 Q32 20 21 19 Q5 12 -13 17 Q-28 20 -39 10Z"),
    "#a6d6fe",
  );
  oval(c, -16, -19, 7, 4, "white", -0.67);
  smile(c, 4, 13);
}

function envelope(c: Ink) {
  const shape = new Path2D(
    "M-43 -17 Q-43 -26 -34 -26 H34 Q43 -26 43 -17 V20 Q43 29 34 29 H-34 Q-43 29 -43 20Z",
  );
  backing(c, shape);
  paint(c, shape, shade(c, "#ffdaee", "#ffadd0", "#ff87b3"), "#c15180", 3);
  paint(
    c,
    new Path2D("M-41 25 L-9 -2 Q0 -11 9 -2 L41 25 Q40 29 33 29 H-33 Q-40 29 -41 25Z"),
    "#ffcee3",
    "#c15180",
  );
  paint(
    c,
    new Path2D("M-41 -23 L-9 2 Q0 9 9 2 L41 -23 Q39 -26 33 -26 H-33 Q-39 -26 -41 -23Z"),
    "#fff4f8",
    "#c15180",
  );
  c.save();
  c.translate(0, 3);
  c.scale(0.37, 0.37);
  heart(c);
  c.restore();
}

function butterfly(c: Ink) {
  const upper = new Path2D("M4 -1 C9 -24 54 -61 44 -14 Q39 4 24 7 L4 5Z");
  const lower = new Path2D("M4 3 C56 -9 38 50 15 36 Q6 31 4 12Z");
  const body = new Path2D("M0 -13 Q10 -13 4 18 Q0 28 -4 18 Q-10 -13 0 -13Z");
  const antennae = new Path2D(
    "M-1 -8 Q-3 -22 -16 -25 L-15 -28 Q-4 -27 0 -16 Q4 -27 15 -28 L16 -25 Q3 -22 1 -8Z",
  );
  const whole = new Path2D(body);
  whole.addPath(antennae);
  for (const wing of [upper, lower]) {
    whole.addPath(wing);
    whole.addPath(wing, { a: -1, d: 1 });
  }
  backing(c, whole);
  for (let i = 0; i < 2; i++) {
    c.scale(-1, 1);
    paint(c, lower, shade(c, "#def3ff", "#ada7ff", "#8b74ed"), "#7f52c6");
    paint(c, upper, shade(c, "#ffcdfd", "#c698ff", "#8956ed"), "#7f52c6");
    oval(c, 29, -12, 6, 13, "#ffe7ff", 0.68);
    oval(c, 35, 0, 3, 3, "white");
    oval(c, 21, 22, 6, 8, "#deb6ff", -0.71);
    oval(c, 24, 21, 2.5, 3.5, "white", -0.58);
    oval(c, 15, -26, 3, 3, "#784c99");
  }
  paint(c, antennae, "#784c99");
  paint(c, body, "#f6c3ed", "#784c99");
}

const designs: Record<StickerKind, (c: Ink) => void> = {
  heart,
  bow,
  teddy,
  sparkle,
  bunny,
  cherry,
  blossom,
  star,
  moon,
  cloud,
  envelope,
  butterfly,
};

export function sticker(c: Ink, art: StickerKind, x: number, y: number, size: number, turn = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(size / 100, size / 100);
  c.lineJoin = c.lineCap = "round";
  designs[art](c);
  c.restore();
}
