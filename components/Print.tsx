import { useEffect, useRef } from "react";
import { drawPrint, printBlob, type Pair } from "@/lib/print";
import type { BoothState } from "@/lib/session";
import { COUNTS } from "@/lib/protocol";

function printDate(s: BoothState) {
  const when = s.shots.length ? Math.min(...s.shots.map((shot) => shot.at)) : Date.now();
  return new Date(when + 8 * 3600_000).toISOString().slice(0, 10).replaceAll("-", ".");
}

const fontsReady = () =>
  Promise.all([
    document.fonts.load("400 36px Pacifico"),
    document.fonts.load('900 38px "Nunito Variable"'),
  ]).catch(() => {});

async function sample(): Promise<Pair> {
  const image = new Image();
  image.src = "/mascots.webp";
  await image.decode();
  const cut = (side: number) => {
    const c = document.createElement("canvas");
    c.width = image.width / 2;
    c.height = image.height;
    c.getContext("2d")!.drawImage(image, -c.width * side, 0);
    return c;
  };
  return [cut(0), cut(1)];
}
let mascots: Promise<Pair> | undefined;

export function Print({ s }: { s: BoothState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { settings, pairs } = s;
  const date = printDate(s);
  useEffect(() => {
    let active = true;
    async function render() {
      const shots = pairs.length ? pairs : Array(COUNTS[settings.size]).fill(await (mascots ??= sample()));
      await fontsReady();
      if (active && canvas.current) drawPrint(canvas.current, settings, shots, date);
    }
    void render();
    return () => {
      active = false;
    };
  }, [settings, pairs, date]);
  return <canvas className={"print size" + settings.size} ref={canvas} aria-label="Your photo print" />;
}

export async function downloadPrint(s: BoothState) {
  const c = document.createElement("canvas");
  await fontsReady();
  drawPrint(c, s.settings, s.pairs, printDate(s));
  const url = URL.createObjectURL(await printBlob(c));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "Milina-" + s.settings.size + "-" + printDate(s) + ".png";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
