import { getAspect } from "./print";
import type { Size } from "./protocol";
import { loadArt, paint, place, type Filter, type Overlay } from "./filters";
import { LOOKS } from "./looks";

export async function cameraStream(facing: "user" | "environment") {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Open this link in a browser using HTTPS or localhost to use your camera.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: 1280 },
        height: { ideal: 960 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "NotAllowedError") {
      throw new Error("Allow camera access in your browser’s site settings, then tap Turn on camera again.");
    }
    if (e instanceof DOMException && e.name === "NotFoundError")
      throw new Error("We couldn’t find a camera on this device.");
    throw new Error(
      "Couldn’t open your camera. Close other camera apps, then try again in Safari or Chrome.",
    );
  }
}

export function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

// Sample this device's full frame at shutter time, never a network preview.
export async function snapshot(
  video: HTMLVideoElement,
  mirror: boolean,
  size: Size,
  small: false | true | "socket" = false,
  overlay?: Overlay,
  filter?: Filter,
) {
  const { videoWidth: w, videoHeight: h } = video;
  if (!w || !h || video.readyState < 2) throw new Error("Your camera is still warming up.");
  const ratio = getAspect(size);
  const height = Math.min(h, w / ratio);
  const width = height * ratio;
  const scale = Math.min(1, (small === "socket" ? 320 : small ? 240 : 1080) / Math.max(height, width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(scale * width);
  canvas.height = Math.round(scale * height);
  const c = canvas.getContext("2d", { alpha: false })!;
  c.save();
  if (mirror) {
    c.translate(canvas.width, 0);
    c.scale(-1, 1);
  }
  c.drawImage(video, (w - width) / 2, (h - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
  c.restore();
  // Freeze the pixels at the scheduled shutter before waiting for any artwork.
  // Repaint the vector at the photo's resolution, using the exact on-screen fit.
  if (overlay) paint(c, overlay);
  else if (!small && filter && filter.id !== "none") {
    const look = LOOKS.find((entry) => entry.id === filter.id);
    if (look) paint(c, { look, art: await loadArt(look), fit: place(look, filter, null, ratio, mirror) });
  }
  const encode = (quality: number) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Couldn’t save this shot."))),
        "image/jpeg",
        quality,
      ),
    );
  let jpeg = await encode(small ? 0.58 : 0.93);
  if (jpeg.size > (small ? 36_000 : 1_100_000)) jpeg = await encode(small ? 0.3 : 0.76);
  return jpeg;
}

export async function loadPhoto(blob: Blob) {
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

// Synthesized shutter clicks and timer beeps. Audio is unlocked by a user gesture.
export class TimerSound {
  private audio?: AudioContext;
  unlock() {
    try {
      if (!window.AudioContext) return;
      this.audio ??= new AudioContext();
      void this.audio.resume().catch(() => {});
    } catch {
      /* Silent mode. */
    }
  }
  play(shutter: boolean) {
    const ac = this.audio;
    if (!ac || ac.state !== "running") return;
    const gain = ac.createGain();
    const t = ac.currentTime;
    gain.gain.setValueAtTime(shutter ? 0.22 : 0.07, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    gain.connect(ac.destination);
    if (shutter) {
      const click = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.12), ac.sampleRate);
      const samples = click.getChannelData(0);
      for (let i = 0; i < samples.length; i++)
        samples[i] =
          (Math.random() * 2 - 1) * (i > samples.length * 0.2 && i < samples.length * 0.45 ? 0 : 1);
      const source = ac.createBufferSource();
      source.buffer = click;
      source.connect(gain);
      source.start();
    } else {
      const osc = ac.createOscillator();
      osc.frequency.value = 740;
      osc.connect(gain);
      osc.start();
      osc.stop(t + 0.13);
    }
  }
  close() {
    void this.audio?.close().catch(() => {});
    this.audio = undefined;
  }
}
