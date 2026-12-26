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

export function sticker(
  c: Ink,
  art: "heart" | "bow" | "teddy" | "sparkle",
  x: number,
  y: number,
  size: number,
  turn = 0,
) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(size / 100, size / 100);
  c.lineJoin = c.lineCap = "round";
  ({ heart, bow, teddy, sparkle })[art](c);
  c.restore();
}
