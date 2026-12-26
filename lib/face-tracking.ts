import type { Eyes, Tracking } from "./filters";

// One worker per page, shared fairly by both video elements. Never queue
// camera frames. Each turn samples a fresh, small copy of the visible crop.
type Source = {
  video: HTMLVideoElement;
  aspect: number;
  update: (eyes: Eyes | null, status: Tracking) => void;
  last: number;
  found: number;
  eyes: Eyes | null;
};
const sources = new Set<Source>();
let worker: Worker | undefined;
let ready = false;
let failed = false;
let timer = 0;
let idle = 0;
let watchdog = 0;
let sequence = 0;
let pending: Source | undefined;
let sample: HTMLCanvasElement | undefined;

function stop() {
  clearTimeout(timer);
  clearTimeout(watchdog);
  clearTimeout(idle);
  worker?.terminate();
  worker = sample = pending = undefined;
  ready = failed = false;
  sequence++;
}

function unavailable() {
  stop();
  failed = true;
  for (const source of sources) source.update(null, "unavailable");
}

function respond(source: Source, eyes: Eyes | null) {
  if (!sources.has(source)) return;
  const now = performance.now();
  if (eyes) {
    const before = source.eyes;
    // Smooth sub-pixel noise and follow deliberate movement quickly.
    if (before && now - source.found < 300) {
      const move = Math.max(...eyes.map((v, i) => Math.abs(before[i] - v)));
      const blend = Math.min(1, 0.36 + move * 12);
      eyes = eyes.map((v, i) => before[i] + (v - before[i]) * blend) as Eyes;
    }
    source.eyes = eyes;
    source.found = now;
  } else if (now - source.found > 550) source.eyes = null;
  source.update(source.eyes, source.eyes ? "tracking" : "searching");
}

function queue(wait: number) {
  clearTimeout(timer);
  if (ready && sources.size && !pending) timer = window.setTimeout(sampleFrame, wait);
}

async function sampleFrame() {
  const current = worker;
  if (!current || !ready || pending || !sources.size) return;
  if (document.hidden) return queue(350);
  const source = [...sources]
    .filter(({ video }) => video.readyState >= 2 && video.videoWidth)
    .sort((a, b) => a.last - b.last)[0];
  if (!source) return queue(80);
  const now = performance.now();
  const wait = 67 - (now - source.last);
  if (wait > 1) return queue(wait);
  source.last = now;
  pending = source;
  const id = ++sequence;
  watchdog = window.setTimeout(unavailable, 4500);
  try {
    const { video, aspect } = source;
    const h = Math.min(video.videoHeight, video.videoWidth / aspect);
    const w = h * aspect;
    sample ??= document.createElement("canvas");
    const sw = Math.round(280 * Math.min(1, aspect));
    const sh = Math.round(sw / aspect);
    if (sample.width !== sw || sample.height !== sh) {
      sample.width = sw;
      sample.height = sh;
    }
    const c = sample.getContext("2d", { alpha: false });
    if (!c) return unavailable();
    c.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, sw, sh);
    const frame = await createImageBitmap(sample);
    if (current !== worker || sequence !== id) return frame.close();
    current.postMessage({ id, frame }, [frame]);
  } catch {
    if (current === worker) unavailable();
  }
}

function start() {
  try {
    if (typeof createImageBitmap !== "function" || typeof Worker !== "function") return unavailable();
    const current = (worker = new Worker("/face-worker.js"));
    watchdog = window.setTimeout(unavailable, 35000);
    current.onerror = () => {
      if (current === worker) unavailable();
    };
    current.onmessage = ({ data }) => {
      if (worker !== current) return;
      if (data.type === "ready") {
        ready = true;
        clearTimeout(watchdog);
      } else if (data.type === "result" && pending && data.id === sequence) {
        clearTimeout(watchdog);
        const source = pending;
        pending = undefined;
        respond(source, data.eyes);
      } else if (data.type === "error") return unavailable();
      queue(0);
    };
  } catch {
    unavailable();
  }
}

export function followFace(video: HTMLVideoElement, aspect: number, update: Source["update"]) {
  clearTimeout(idle);
  const source: Source = { video, aspect, update, last: 0, found: 0, eyes: null };
  sources.add(source);
  if (failed) update(null, "unavailable");
  else if (!worker) start();
  else queue(0);
  return () => {
    sources.delete(source);
    if (!sources.size) {
      clearTimeout(timer);
      idle = window.setTimeout(stop, failed ? 0 : 15000);
    }
  };
}
