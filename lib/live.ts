import type { Role } from "./protocol";

type Signal =
  | { type: "hello"; guest: string }
  | { type: "retry"; guest: string; id: string }
  | { type: "offer" | "answer"; guest: string; id: string; sdp: string };

// One video description per mailbox entry, including its ICE candidates.
function parse(raw: string): Signal | null {
  if (raw.length > 32_768) return null;
  try {
    const msg = JSON.parse(raw);
    if (typeof msg?.guest !== "string" || msg.guest.length !== 36) return null;
    if (msg.type === "hello") return msg;
    if (typeof msg.id !== "string" || msg.id.length !== 36) return null;
    if (msg.type === "retry") return msg;
    if (msg.type !== "offer" && msg.type !== "answer") return null;
    if (typeof msg.sdp !== "string" || msg.sdp.match(/^m=\S+/gm)?.join() !== "m=video") return null;
    return msg;
  } catch {
    return null;
  }
}

function gather(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return;
  return new Promise<void>((resolve) => {
    function finish() {
      window.clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      resolve();
    }
    function check() {
      if (pc.iceGatheringState === "complete") finish();
    }
    // A blocked STUN server must not hold up a local-network connection.
    const timer = window.setTimeout(finish, 3000);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

/**
 * Optional camera preview. Start once when both cameras are shared. Pass the
 * latest decrypted peer signal to receive(), including on a fresh mount.
 * Use snapshot previews until onRemote supplies a stream. close() leaves the
 * caller's local camera running. Shutter timing and stills never depend on RTC.
 */
export class LiveLink {
  private started = false;
  private guest = "";
  private id = "";
  private seenOffers = new Set<string>();
  private pc?: RTCPeerConnection;
  private timer?: number;
  private attempts = 0;
  private answered = false;

  constructor(
    private role: Role,
    private stream: MediaStream,
    private send: (message: string) => void,
    private onRemote: (remote: MediaStream | null) => void,
  ) {}

  start() {
    if (this.started || typeof RTCPeerConnection === "undefined" || !crypto.randomUUID) return;
    this.started = true;
    window.addEventListener("online", this.reconnect);
    this.reconnect();
  }

  private reconnect = () => {
    if (this.pc?.connectionState === "connected") return;
    this.attempts = 0;
    if (this.role === "guest") {
      this.release();
      this.guest = crypto.randomUUID();
      this.send(JSON.stringify({ type: "hello", guest: this.guest }));
    } else if (this.guest) {
      void this.negotiate();
    }
  };

  receive(message: string) {
    if (!this.started) return;
    const msg = parse(message);
    if (!msg) return;
    if (this.role === "guest") {
      if (msg.type !== "offer" || msg.guest !== this.guest || this.seenOffers.has(msg.id)) return;
      this.seenOffers.add(msg.id);
      void this.negotiate(msg);
      return;
    }
    // Even an old answer identifies the current guest after the host reloads.
    // Every new host offer has its own ID, so stale answers cannot apply.
    if (msg.type === "offer") return;
    if (msg.guest !== this.guest) {
      if (this.pc?.connectionState === "connected" && msg.type !== "hello") return;
      this.guest = msg.guest;
      this.attempts = 0;
      void this.negotiate();
      return;
    }
    const pc = this.pc;
    if (!pc || msg.type === "hello" || msg.id !== this.id) return;
    if (msg.type === "retry") this.failed(pc);
    if (msg.type === "answer" && !this.answered) {
      this.answered = true;
      pc.setRemoteDescription({ type: "answer", sdp: msg.sdp }).catch(() => this.failed(pc));
    }
  }

  private async negotiate(offer?: { id: string; sdp: string }) {
    this.release();
    this.id = offer?.id ?? crypto.randomUUID();
    this.answered = false;
    this.attempts++;
    const track = this.stream.getVideoTracks().find((t) => t.readyState === "live");
    if (!track) return;
    const urls = process.env.NEXT_PUBLIC_STUN_URL ?? "stun:stun.l.google.com:19302";
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: urls ? [{ urls }] : [] });
    } catch {
      return; // Unsupported browser or invalid optional STUN configuration.
    }
    this.pc = pc;
    this.timer = window.setTimeout(() => this.failed(pc), 24_000);
    let remote: MediaStream | null = null;
    const update = () => {
      if (this.pc !== pc) return;
      const video = remote?.getVideoTracks()[0];
      this.onRemote(
        pc.connectionState === "connected" && video && !video.muted && video.readyState === "live"
          ? remote
          : null,
      );
    };
    pc.ontrack = ({ track }) => {
      if (this.pc !== pc || track.kind !== "video") return;
      remote = new MediaStream([track]);
      track.onmute = track.onunmute = update;
      track.onended = () => this.failed(pc);
      update();
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      update();
      if (pc.connectionState === "connected") {
        window.clearTimeout(this.timer);
        this.attempts = 0;
      } else if (pc.connectionState === "disconnected") {
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.failed(pc), 8000);
      } else if (pc.connectionState === "failed") this.failed(pc);
    };
    try {
      pc.addTrack(track, this.stream);
      if (offer) await pc.setRemoteDescription({ type: "offer", sdp: offer.sdp });
      await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer());
      await gather(pc);
      if (this.pc !== pc || !pc.localDescription) return;
      const { type, sdp } = pc.localDescription;
      this.send(JSON.stringify({ type, sdp, id: this.id, guest: this.guest }));
    } catch {
      this.failed(pc);
    }
  }

  private failed(pc: RTCPeerConnection) {
    if (this.pc !== pc) return;
    this.release();
    if (this.role === "guest") {
      this.send(JSON.stringify({ type: "retry", guest: this.guest, id: this.id }));
    } else if (this.attempts < 3) {
      this.timer = window.setTimeout(() => void this.negotiate(), 1500);
    }
  }

  private release() {
    window.clearTimeout(this.timer);
    const previous = this.pc;
    this.pc = undefined;
    previous?.close();
    this.onRemote(null);
  }

  close() {
    this.started = false;
    window.removeEventListener("online", this.reconnect);
    this.release();
    this.seenOffers.clear();
    this.guest = "";
  }
}
