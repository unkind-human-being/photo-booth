import type { Role, Seat } from "./protocol";

type Description = {
  type: "offer" | "answer";
  guest: string;
  id: string;
  sdp: string;
  candidates: string[];
};
type Signal = Description | { type: "hello"; guest: string } | { type: "retry"; guest: string; id: string };

function parse(raw: string): Signal | null {
  if (raw.length > 60000) return null;
  try {
    const msg = JSON.parse(raw);
    if (typeof msg?.guest !== "string" || msg.guest.length !== 36) return null;
    if (msg.type === "hello") return msg;
    if (typeof msg.id !== "string" || msg.id.length !== 36) return null;
    if (msg.type === "retry") return msg;
    if (msg.type !== "offer" && msg.type !== "answer") return null;
    if (typeof msg.sdp !== "string" || msg.sdp.match(/^m=\S+/gm)?.join() !== "m=video") return null;
    if (
      !Array.isArray(msg.candidates) ||
      msg.candidates.length > 32 ||
      !msg.candidates.every(
        (c: unknown) => typeof c === "string" && c.length <= 1000 && c.startsWith("candidate:"),
      )
    )
      return null;
    return msg;
  } catch {
    return null;
  }
}

// Only the authenticated seats receive expiring TURN credentials. Direct
// connections and the other previews also work when TURN is unconfigured.
export async function iceConfig(seat: Seat) {
  const servers: RTCIceServer[] = [];
  const urls = process.env.NEXT_PUBLIC_STUN_URL ?? "stun:stun.l.google.com:19302";
  if (/^stuns?:/i.test(urls)) servers.push({ urls });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 3650);
  try {
    const res = await fetch("/api/ice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(seat),
      signal: abort.signal,
      cache: "no-store",
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.iceServers)) servers.push(...data.iceServers);
    }
  } catch {
    /* STUN can still work. */
  } finally {
    clearTimeout(timer);
  }
  return servers;
}

// Bound only the transmitted stream. The full resolution camera track is
// also used by the print renderer and must never be downscaled in place.
async function tune(sender: RTCRtpSender, track: MediaStreamTrack) {
  try {
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) return;
    const { width = 1280, height = 960 } = track.getSettings();
    const scale = Math.max(1, Math.max(width, height) / 640);
    for (const encoding of parameters.encodings) {
      encoding.maxBitrate = 650_000;
      encoding.maxFramerate = 20;
      encoding.scaleResolutionDownBy = scale;
    }
    await sender.setParameters(parameters);
  } catch {
    /* A browser can keep its own bitrate controls. */
  }
}

export class LiveLink {
  private started = false;
  private guest = "";
  private id = "";
  private seenOffers = new Set<string>();
  private pc?: RTCPeerConnection;
  private timer?: number;
  private watch?: number;
  private batch?: number;
  private attempts = 0;
  private generation = 0;
  private remotePending = false;
  private remoteCandidates = new Set<string>();
  private applied = new Set<string>();

  constructor(
    private role: Role,
    private stream: MediaStream,
    private send: (message: string) => void,
    private onRemote: (remote: MediaStream | null) => void,
    private servers: Promise<RTCIceServer[]>,
  ) {}

  start() {
    if (this.started || typeof RTCPeerConnection === "undefined" || !crypto.randomUUID) return;
    this.started = true;
    window.addEventListener("online", this.reconnect);
    this.reconnect();
  }

  private reconnect = () => {
    if (!this.started || this.pc?.connectionState === "connected") return;
    this.attempts = 0;
    if (this.role === "guest") {
      this.release();
      this.guest = crypto.randomUUID();
      this.send(JSON.stringify({ type: "hello", guest: this.guest }));
    } else if (this.guest) void this.negotiate();
  };

  receive(message: string) {
    if (!this.started) return;
    const msg = parse(message);
    if (!msg) return;
    if (this.role === "guest") {
      if (msg.type !== "offer" || msg.guest !== this.guest) return;
      if (!this.seenOffers.has(msg.id)) {
        this.seenOffers.add(msg.id);
        void this.negotiate(msg);
      } else if (msg.id === this.id) this.queue(msg);
      return;
    }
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
    if (msg.type === "answer") {
      this.queue(msg);
      if (!this.remotePending && !pc.remoteDescription) {
        this.remotePending = true;
        void this.setRemote(pc, msg)
          .then(() => {
            const sender = pc.getSenders().find((s) => s.track?.kind === "video");
            if (sender?.track && this.pc === pc) void tune(sender, sender.track);
          })
          .catch(() => this.failed(pc));
      }
    }
  }

  // The server retains the latest message, not an ordered queue. Each message
  // therefore carries all prior candidates so a skipped poll loses nothing.
  private queue(description: Description) {
    for (const c of description.candidates) this.remoteCandidates.add(c);
    if (this.pc?.remoteDescription) this.flush(this.pc);
  }

  private flush(pc: RTCPeerConnection) {
    if (pc !== this.pc || !pc.remoteDescription) return;
    for (const candidate of this.remoteCandidates) {
      if (this.applied.has(candidate)) continue;
      this.applied.add(candidate);
      if (!pc.remoteDescription.sdp.includes("a=" + candidate))
        void pc.addIceCandidate({ candidate, sdpMLineIndex: 0 }).catch(() => {
          /* Other paths can still connect. */
        });
    }
  }

  private async setRemote(pc: RTCPeerConnection, msg: Description) {
    await pc.setRemoteDescription({ type: msg.type, sdp: msg.sdp });
    this.flush(pc);
  }

  private async negotiate(offer?: Description) {
    this.release();
    const epoch = this.generation;
    this.id = offer?.id ?? crypto.randomUUID();
    if (offer) this.queue(offer);
    this.attempts++;
    const track = this.stream.getVideoTracks().find((t) => t.readyState === "live");
    if (!track) return;
    const iceServers = await this.servers;
    if (epoch !== this.generation || !this.started) return;
    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
    } catch {
      try {
        pc = new RTCPeerConnection({ iceServers: iceServers.filter((s) => !s.username) });
      } catch {
        return;
      }
    }
    this.pc = pc;
    this.timer = window.setTimeout(() => this.failed(pc), 15500);
    let remote: MediaStream | null = null;
    let healthy = false;
    const update = () => {
      if (this.pc !== pc) return;
      const connected =
        pc.connectionState === "connected" ||
        (!pc.connectionState &&
          (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed"));
      const video = remote?.getVideoTracks()[0];
      this.onRemote(connected && video && !video.muted && video.readyState === "live" ? remote : null);
      if (connected && !healthy) {
        healthy = true;
        this.attempts = 0;
        window.clearTimeout(this.timer);
        this.monitor(pc);
      } else if (pc.connectionState === "failed" || pc.iceConnectionState === "failed") this.failed(pc);
      else if (healthy && !connected) {
        healthy = false;
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.failed(pc), 3600);
      }
    };
    pc.ontrack = ({ track, receiver }) => {
      if (this.pc !== pc || track.kind !== "video") return;
      remote = new MediaStream([track]);
      // Ask for a small playout buffer on browsers that expose the hint.
      try {
        if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = 25;
      } catch {
        /* Optional browser hint. */
      }
      track.onmute = track.onunmute = update;
      track.onended = () => this.failed(pc);
      update();
    };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = update;

    let description: RTCSessionDescriptionInit | undefined;
    const candidates = new Set<string>();
    const publish = () => {
      if (this.pc !== pc || !description?.sdp) return;
      this.send(
        JSON.stringify({
          type: description.type,
          sdp: description.sdp,
          candidates: [...candidates],
          id: this.id,
          guest: this.guest,
        }),
      );
    };
    pc.onicecandidate = ({ candidate }) => {
      if (this.pc !== pc) return;
      if (candidate?.candidate && candidates.size < 32 && candidate.candidate.length <= 1000)
        candidates.add(candidate.candidate);
      clearTimeout(this.batch);
      this.batch = window.setTimeout(publish, candidate ? 35 : 0);
    };
    try {
      const sender = pc.addTrack(track, this.stream);
      if (offer) await this.setRemote(pc, offer);
      if (this.pc !== pc) return;
      const local = offer ? await pc.createAnswer() : await pc.createOffer();
      await pc.setLocalDescription(local);
      if (this.pc !== pc) return;
      description = local;
      publish();
      if (offer) void tune(sender, track);
    } catch {
      this.failed(pc);
    }
  }

  private monitor(pc: RTCPeerConnection) {
    clearInterval(this.watch);
    let last = -1,
      stalled = 0;
    this.watch = window.setInterval(async () => {
      if (document.hidden || pc !== this.pc || pc.connectionState !== "connected") {
        stalled = 0;
        return;
      }
      try {
        const stats = await pc.getStats();
        if (pc !== this.pc) return;
        let count = 0;
        stats.forEach((s) => {
          if (s.type === "inbound-rtp" && s.kind === "video")
            count += s.framesDecoded ?? s.bytesReceived ?? 0;
        });
        stalled = count === last ? stalled + 1 : 0;
        last = count;
        if (stalled >= 3) this.failed(pc);
      } catch {
        /* Optional stats. */
      }
    }, 1500);
  }

  private failed(pc: RTCPeerConnection) {
    if (this.pc !== pc) return;
    this.release();
    if (this.role === "guest") this.send(JSON.stringify({ type: "retry", guest: this.guest, id: this.id }));
    else
      this.timer = window.setTimeout(
        () => {
          if (this.started) void this.negotiate();
        },
        this.attempts < 3 ? 900 : 45000,
      );
  }
  private release() {
    this.generation++;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.batch);
    window.clearInterval(this.watch);
    const previous = this.pc;
    this.pc = undefined;
    previous?.close();
    this.applied.clear();
    this.remoteCandidates.clear();
    this.remotePending = false;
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
