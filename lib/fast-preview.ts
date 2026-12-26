import type { Seat } from "./protocol";
import { open, seal } from "./client";

// Second choice for restrictive networks. Sampler only runs on a paired
// socket, never stacks encodes, and drops superseded or backlogged frames.
export class FastPreview {
  private socket?: WebSocket;
  private stopped = false;
  private paired = false;
  private busy = false;
  private timer?: number;
  private interval?: number;
  private tries = 0;
  private sequence = 0;
  private lastFrame = 0;

  constructor(
    private seat: Seat,
    private key: CryptoKey,
    private now: () => number,
    private capture: () => Promise<Blob | undefined>,
    private receive: (jpg: Blob) => void,
    private waiting: () => void,
  ) {}

  start() {
    // Plain next dev/start don't implement Vercel's upgrade hook.
    if (process.env.NEXT_PUBLIC_FAST_PREVIEW !== "1" || typeof WebSocket === "undefined") return;
    this.timer = window.setTimeout(this.connect, 850);
  }
  private connect = () => {
    if (this.stopped) return;
    const url = new URL("/api/preview", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      return;
    }
    this.socket = ws;
    this.timer = window.setTimeout(() => ws.close(), 6500);
    ws.onopen = () => {
      if (ws === this.socket && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(this.seat));
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.reset();
      if (!this.stopped) {
        this.tries++;
        this.timer = window.setTimeout(this.connect, this.tries <= 2 ? 1200 : 35000);
      }
    };
    ws.onmessage = ({ data }) => {
      if (this.socket !== ws || typeof data !== "string") return;
      if (data === "paired") {
        if (this.paired) return;
        clearTimeout(this.timer);
        this.paired = true;
        this.tries = 0;
        this.lastFrame = performance.now();
        this.interval = window.setInterval(() => void this.push(ws), 84);
        void this.push(ws);
      } else if (data === "waiting") {
        this.resetPair();
        this.timer = window.setTimeout(() => ws.close(), 6500);
      } else if (this.paired && data.length <= 50000) {
        void this.read(ws, data);
      }
    };
  };

  private async read(ws: WebSocket, data: string) {
    const seq = ++this.sequence;
    const peer = this.seat.role === "host" ? "guest" : "host";
    try {
      const raw = await open(this.key, data, peer + ":socket");
      if (this.socket !== ws || !this.paired || seq !== this.sequence || raw.byteLength <= 8) return;
      const age = this.now() - new DataView(raw).getFloat64(0);
      if (!Number.isFinite(age) || age > 1400) return;
      this.lastFrame = performance.now();
      this.receive(new Blob([raw.slice(8)], { type: "image/jpeg" }));
    } catch {
      /* A bad video frame never interrupts the shutter. */
    }
  }

  private async push(ws: WebSocket) {
    if (this.busy || !this.paired || ws.readyState !== WebSocket.OPEN) return;
    if (performance.now() - this.lastFrame > 3500) {
      ws.close();
      return;
    }
    if (document.hidden || ws.bufferedAmount > 12000) return;
    this.busy = true;
    try {
      const now = this.now();
      const blob = await this.capture();
      if (!blob || blob.size > 37000) return;
      const data = new Uint8Array(8 + blob.size);
      new DataView(data.buffer).setFloat64(0, now);
      data.set(new Uint8Array(await blob.arrayBuffer()), 8);
      const text = await seal(this.key, data.buffer, this.seat.role + ":socket");
      if (
        this.socket === ws &&
        this.paired &&
        ws.readyState === WebSocket.OPEN &&
        ws.bufferedAmount < 12000 &&
        this.now() - now < 250
      )
        ws.send(text);
    } catch {
      /* Dropping an unavailable frame is preferable to queueing one. */
    } finally {
      this.busy = false;
    }
  }
  private resetPair() {
    clearInterval(this.interval);
    this.sequence++;
    if (this.paired) this.waiting();
    this.paired = false;
  }
  private reset() {
    this.socket = undefined;
    clearTimeout(this.timer);
    this.resetPair();
  }
  close() {
    this.stopped = true;
    const socket = this.socket;
    this.reset();
    socket?.close();
  }
}
