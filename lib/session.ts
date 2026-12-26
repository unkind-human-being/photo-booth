import { cameraStream, loadPhoto, snapshot, stopTracks, TimerSound } from "./camera";
import {
  call,
  credentials,
  forget,
  restore,
  makePass,
  mediaKey,
  open,
  type Pass,
  remember,
  RequestError,
  seal,
} from "./client";
import { FastPreview } from "./fast-preview";
import { NO_FILTER, place, readFilter, type Filter, type Overlay, type Tracking } from "./filters";
import { LiveLink, iceConfig } from "./live";
import { INITIAL, type Role, type RoomState, type Settings, type Shot } from "./protocol";
import { getAspect, type Pair } from "./print";

type Modal = "help" | "invite" | "join" | "end" | "preview" | "reset" | null;
type State = {
  role: Role;
  connected: boolean;
  joined: boolean;
  peerOnline: boolean;
  peerCamera: boolean;
  invite: string;
  settings: Settings;
  busy: boolean;
  cameraBusy: boolean;
  cameraSynced: boolean;
  canFlip: boolean;
  modal: Modal;
  error: string;
  offline: boolean;
  camera: MediaStream | null;
  remote: MediaStream | null;
  preview: string;
  fast: boolean;
  retrying: boolean;
  mirror: boolean;
  peerMirror: boolean;
  filter: Filter;
  peerFilter: Filter;
  tracking: Tracking;
  sound: boolean;
  ready: boolean;
  shots: Shot[];
  pairs: Pair[];
  next: number;
  seconds: number;
  flash: boolean;
  delayed: boolean;
};

const initial: State = {
  role: "host",
  connected: false,
  joined: false,
  peerOnline: false,
  peerCamera: false,
  invite: "",
  settings: INITIAL,
  busy: false,
  cameraBusy: false,
  cameraSynced: false,
  canFlip: false,
  modal: null,
  error: "",
  offline: false,
  camera: null,
  remote: null,
  preview: "",
  fast: false,
  retrying: false,
  mirror: true,
  peerMirror: true,
  filter: NO_FILTER,
  peerFilter: NO_FILTER,
  tracking: "loading",
  sound: true,
  ready: false,
  shots: [],
  pairs: [],
  next: -1,
  seconds: 0,
  flash: false,
  delayed: false,
};

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
const other = (role: Role) => (role === "host" ? "guest" : "host");

export const complete = (s: State) =>
  !!s.shots.length &&
  s.shots.every((item, i) => item.host && item.guest && s.pairs[i]?.[0] && s.pairs[i]?.[1]);

/** One instance per mounted booth. Timers and transfers stay outside React's render cycle. */
export class Session {
  private state = initial;
  private listeners = new Set<() => void>();
  get = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  private patch(changes: Partial<State>) {
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((fn) => fn());
  }

  private pass?: Pass;
  private pending?: Pass;
  private key?: CryptoKey;
  private generation = 0;
  private revision = 0;
  private sound = new TimerSound();
  private previewAt = 0;
  private pollTimer?: number;
  private polling = false;
  private wake = false;
  private dirty = false;
  private link?: LiveLink;
  private fast?: FastPreview;
  private servers?: Promise<RTCIceServer[]>;
  private signalAt = 0;
  private peerReceiving = false;
  private refreshTimer?: number;
  private lastPicture = 0;
  private pictureRevision = 0;
  private connectedAt = 0;
  private signaling = "";
  private sent = "";
  private received = "";
  private offset = 0;
  private clockSamples: { offset: number; rtt: number }[] = [];
  private frameTimer?: number;
  private flashUntil = 0;
  private captured = new Set<string>();
  private outbox = new Map<string, Blob>();
  private photos = new Map<string, HTMLImageElement>();
  private transferring = new Set<string>();
  private facing: "user" | "environment" = "user";
  private cameraId = 0;
  private overlay?: Overlay;
  private filterTimer?: number;
  private video: HTMLVideoElement | null = null;
  setVideo(element: HTMLVideoElement | null) {
    this.video = element;
  }

  // The overlay is rendered in the camera's own clock. Do not re-render the
  // entire booth or send messages when only the eye coordinates move.
  position = (overlay?: Overlay, tracking?: Tracking) => {
    this.overlay = overlay;
    if (tracking && this.state.tracking !== tracking) this.patch({ tracking });
  };

  pinFilter = () => {
    const filter = this.state.filter;
    const pinned: Filter = { ...filter, mode: "manual", lift: 0 };
    if (this.overlay) {
      const { look, fit } = this.overlay;
      const size = getAspect(this.state.settings.size);
      const base = place(look, { ...pinned, zoom: 1 }, null, size, false);
      pinned.x = fit.x;
      pinned.y = fit.y;
      pinned.zoom = fit.width / base.width;
      pinned.rotation = (fit.angle * 180) / Math.PI;
    }
    this.changeFilter(pinned);
  };

  changeFilter = (filter: Filter) => {
    const next = readFilter(filter);
    if (next.id !== this.state.filter.id) this.overlay = undefined;
    this.patch({ filter: next });
    window.clearTimeout(this.filterTimer);
    this.filterTimer = window.setTimeout(this.syncSoon, 100);
  };

  mount = () => {
    const saved = restore();
    if (location.hash) history.replaceState(null, "", "/");
    if (saved) void this.connect("resume", saved);
    window.addEventListener("pagehide", this.cameraOff);
    window.addEventListener("online", this.syncSoon);
    document.addEventListener("visibilitychange", this.syncSoon);
    return () => {
      window.removeEventListener("pagehide", this.cameraOff);
      window.removeEventListener("online", this.syncSoon);
      document.removeEventListener("visibilitychange", this.syncSoon);
      this.cleanup();
    };
  };

  private cleanup() {
    this.generation++;
    this.pass = this.pending = this.key = this.servers = undefined;
    clearTimeout(this.refreshTimer);
    clearTimeout(this.filterTimer);
    this.cameraOff();
    this.sound.close();
    this.clearPreview();
    window.clearInterval(this.frameTimer);
    window.clearTimeout(this.pollTimer);
    this.photos.clear();
    this.outbox.clear();
    this.captured.clear();
    this.transferring.clear();
    this.dirty = this.wake = this.polling = false;
    this.clockSamples = [];
    this.flashUntil = this.offset = 0;
    this.facing = "user";
    this.patch({ ...initial, sound: this.state.sound });
  }

  modal = (modal: Modal) => {
    if (this.state.modal === "join" && !modal) {
      this.pending = undefined;
    }
    this.patch({ modal, error: "" });
  };
  error = (error: string) => this.patch({ error });
  settings = (changes: Partial<Settings>) => {
    if (this.state.role !== "host") return;
    this.dirty = true;
    this.patch({ settings: { ...this.state.settings, ...changes } });
    if ("decor" in changes || "stickers" in changes || "size" in changes) this.syncSoon();
  };

  invite = () => {
    if (this.pass) return this.modal("invite");
    void this.connect("create");
  };
  join = (code: string) => {
    if (!/^\d{8}$/.test(code)) return this.error("Enter the 8 digits from your partner.");
    void this.connect("join", this.pending?.code === code ? this.pending : undefined, code);
  };
  private async connect(action: "create" | "join" | "resume", saved?: Pass, code?: string) {
    if (this.state.busy || this.pass) return;
    const generation = this.generation;
    this.patch({ busy: true, error: "" });
    try {
      if (!crypto.subtle) throw new Error("Open the booth over HTTPS or localhost.");
      const pass = saved ?? (await makePass(action === "join" ? "guest" : "host", code));
      if (generation !== this.generation) return;
      const { room, token, role, invite, publicKey } = pass;
      if (action === "create") {
        await call({ action, room, token, invite, publicKey, settings: this.state.settings });
      } else if (action === "join") {
        // Retry a dropped acknowledgement using the very same guest seat.
        this.pending = pass;
        await call({ action, room, token, invite, publicKey });
      }
      if (generation !== this.generation) return;
      remember(pass);
      this.pass = pass;
      this.pending = undefined;
      if (role === "guest") this.dirty = false;
      this.patch({
        role,
        connected: true,
        joined: role === "guest",
        invite: role === "host" ? pass.code : "",
        modal: action === "create" ? "invite" : null,
      });
      this.frameTimer = window.setInterval(this.tick, 40);
      this.syncSoon();
    } catch (e) {
      if (this.generation === generation) this.error(message(e));
    } finally {
      if (this.generation === generation) this.patch({ busy: false });
    }
  }

  end = async () => {
    if (this.state.busy) return;
    const pass = this.pass;
    this.pass = undefined;
    window.clearTimeout(this.pollTimer);
    this.cameraOff();
    this.patch({ busy: true, error: "" });
    let warning = "";
    try {
      if (pass) await call({ ...credentials(pass), action: "end" });
    } catch (e) {
      if (!(e instanceof RequestError && e.status === 410)) {
        warning = "You left the booth. We couldn’t confirm deletion. The room will expire automatically.";
      }
    }
    forget();
    this.cleanup();
    if (warning) this.error(warning);
  };

  toggleSound = () => {
    if (!this.state.sound) this.sound.unlock();
    this.patch({ sound: !this.state.sound });
  };
  mirror = () => {
    this.patch({ mirror: !this.state.mirror });
    this.syncSoon();
  };
  flip = () => {
    this.cameraOff();
    this.facing = this.facing === "user" ? "environment" : "user";
    this.patch({ mirror: this.facing === "user" });
    void this.cameraOn();
  };
  cameraOff = () => {
    this.cameraId++;
    this.overlay = undefined;
    this.clearPreview();
    stopTracks(this.state.camera);
    this.closeLink();
    this.patch({ camera: null, cameraBusy: false, cameraSynced: false, ready: false, tracking: "loading" });
    this.syncSoon();
  };
  cameraOn = async () => {
    if (this.state.cameraBusy || this.state.camera) return;
    if (this.state.sound) this.sound.unlock();
    const id = ++this.cameraId;
    this.patch({ cameraBusy: true, error: "" });
    try {
      const camera = await cameraStream(this.facing);
      if (id !== this.cameraId) return stopTracks(camera);
      camera.getVideoTracks()[0].onended = () => {
        if (id !== this.cameraId) return;
        this.cameraOff();
        this.error("Your camera stopped. Turn it on to continue.");
      };
      this.patch({ camera, cameraBusy: false });
      void navigator.mediaDevices
        .enumerateDevices?.()
        .then((devices) => {
          if (id === this.cameraId)
            this.patch({ canFlip: devices.filter((d) => d.kind === "videoinput").length > 1 });
        })
        .catch(() => {});
      this.syncSoon();
    } catch (e) {
      if (id !== this.cameraId) return;
      this.patch({ cameraBusy: false, error: message(e) });
    }
  };
  toggleReady = () => {
    if (!this.state.camera) return void this.cameraOn();
    if (this.state.sound) this.sound.unlock();
    this.patch({ ready: !this.state.ready, error: "" });
    this.syncSoon();
  };

  private clearPreview() {
    this.pictureRevision++;
    if (this.state.preview) URL.revokeObjectURL(this.state.preview);
    this.previewAt = this.lastPicture = 0;
    if (this.state.preview || this.state.fast) this.patch({ preview: "", fast: false });
  }

  private async display(blob: Blob, fast: boolean) {
    if (this.state.remote || !this.state.camera || !this.state.peerCamera || (!fast && this.state.fast))
      return;
    const seq = ++this.pictureRevision;
    const src = URL.createObjectURL(blob);
    const image = new Image();
    image.src = src;
    try {
      await image.decode();
      if (seq !== this.pictureRevision || this.state.remote || (!fast && this.state.fast)) return;
      const previous = this.state.preview;
      this.lastPicture = performance.now();
      this.patch({ preview: src, fast });
      if (previous) URL.revokeObjectURL(previous);
    } catch {
      /* Use the next fresh preview. */
    } finally {
      if (this.state.preview !== src) URL.revokeObjectURL(src);
    }
  }

  private stopSocket() {
    const fast = this.fast;
    this.fast = undefined;
    fast?.close();
    if (this.state.fast) this.patch({ fast: false });
  }

  private closeLink() {
    const link = this.link;
    this.link = undefined;
    link?.close();
    this.stopSocket();
    this.signaling = this.sent = this.received = "";
    this.signalAt = 0;
    this.peerReceiving = false;
    if (this.state.remote) this.patch({ remote: null });
  }

  retryVideo = () => {
    if (!this.state.camera || !this.state.peerCamera || this.state.retrying) return;
    this.servers = undefined;
    this.closeLink();
    this.patch({ retrying: true });
    clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => this.patch({ retrying: false }), 2600);
    this.syncSoon();
  };

  private async media(state: RoomState, pass: Pass, key: CryptoKey) {
    const local = this.state.camera;
    const peer = other(pass.role);
    if (!state.peerCamera || !local) {
      this.clearPreview();
      this.closeLink();
      return;
    }
    if (!this.link) {
      this.connectedAt = performance.now();
      const link: LiveLink = new LiveLink(
        pass.role,
        local,
        (msg) => {
          if (link !== this.link) return;
          this.signaling = msg;
          this.syncSoon();
        },
        (remote) => {
          if (link !== this.link || this.state.remote === remote) return;
          this.patch({ remote });
          if (remote) {
            this.stopSocket();
            this.clearPreview();
          }
          this.syncSoon();
        },
        (this.servers ??= iceConfig(credentials(pass))),
      );
      this.link = link;
      link.start();
    }
    const link = this.link;
    if (state.signal && state.signal !== this.received) {
      const plain = await open(key, state.signal, peer + ":signal");
      if (link !== this.link) return;
      const msg = JSON.parse(new TextDecoder().decode(plain));
      this.received = state.signal;
      this.signalAt = state.signalAt ?? 0;
      this.peerReceiving = !!msg.receiving;
      const peerFilter = readFilter(msg.filter);
      this.patch({
        peerMirror: !!msg.mirror,
        peerFilter:
          JSON.stringify(peerFilter) === JSON.stringify(this.state.peerFilter)
            ? this.state.peerFilter
            : peerFilter,
      });
      if (msg.rtc) link.receive(msg.rtc);
    }
    if (!this.state.remote && !this.fast) {
      const socket: FastPreview = new FastPreview(
        credentials(pass),
        key,
        () => Date.now() + this.offset,
        async () =>
          this.video && this.video.readyState >= 2
            ? snapshot(this.video, this.state.mirror, this.state.settings.size, "socket", this.overlay)
            : undefined,
        (blob) => {
          if (socket === this.fast) void this.display(blob, true);
        },
        () => {
          if (socket === this.fast) {
            this.patch({ fast: false });
            this.syncSoon();
          }
        },
      );
      this.fast = socket;
      socket.start();
    }
    if (state.preview && state.previewAt && !this.state.remote && !this.state.fast) {
      this.previewAt = state.previewAt;
      const plain = await open(key, state.preview, peer + ":preview");
      if (link !== this.link) return;
      void this.display(new Blob([plain], { type: "image/jpeg" }), false);
    }
    if (this.state.preview && performance.now() - this.lastPicture > 3500) this.clearPreview();
  }

  private syncSoon = () => {
    if (!this.pass) return;
    if (this.polling) {
      this.wake = true;
      return;
    }
    clearTimeout(this.pollTimer);
    this.pollTimer = window.setTimeout(this.sync, 25);
  };
  private clock(start: number, server: number) {
    const end = Date.now();
    const sample = { rtt: end - start, offset: server - (end + start) / 2 };
    this.clockSamples = [...this.clockSamples.slice(-9), sample];
    this.offset = this.clockSamples.reduce((a, b) => (a.rtt < b.rtt ? a : b)).offset;
  }

  private sync = async () => {
    const pass = this.pass,
      key = this.key;
    if (!pass || this.polling) return;
    const cycle = performance.now();
    this.polling = true;
    this.wake = false;
    let delay = 900;
    const { role } = pass;
    const s = this.state;
    const outgoing = this.dirty && role === "host" ? s.settings : undefined;
    const revision = this.revision;
    try {
      let preview: string | undefined;
      if (
        s.camera &&
        s.peerCamera &&
        key &&
        !s.fast &&
        (!s.remote || !this.peerReceiving) &&
        this.video &&
        this.video.readyState >= 2 &&
        !document.hidden
      ) {
        const blob = await snapshot(this.video, s.mirror, s.settings.size, true, this.overlay).catch(
          () => null,
        );
        if (blob && blob.size < 37_000)
          preview = await seal(key, await blob.arrayBuffer(), role + ":preview");
      }
      const signalValue = JSON.stringify({
        mirror: s.mirror,
        filter: s.filter,
        rtc: this.signaling,
        receiving: !!s.remote,
      });
      const signal =
        s.camera && key && s.peerCamera && signalValue !== this.sent
          ? await seal(key, new TextEncoder().encode(signalValue).buffer, role + ":signal")
          : undefined;
      if (this.pass !== pass || s.camera !== this.state.camera) return;
      const start = Date.now();
      const result = await call({
        ...credentials(pass),
        action: "sync",
        camera: !!s.camera,
        ready: s.ready,
        preview,
        signal,
        settings: outgoing,
        since: this.previewAt,
        signalSince: this.signalAt,
      });
      if (this.pass !== pass) return;
      if (result.closed) {
        forget();
        this.cleanup();
        this.error("This booth has ended or expired. You can start a new one.");
        return;
      }
      if (!result.state) return;
      this.clock(start, result.now);
      if (signal && s.camera === this.state.camera) this.sent = signalValue;
      const data = result.state;
      if (!this.key && data.peerKey) {
        const shared = await mediaKey(pass, data.peerKey);
        if (this.pass !== pass) return;
        this.key = shared;
        this.wake = true;
      }
      if (outgoing && this.state.settings === outgoing) this.dirty = false;
      const joinedNow = data.joined && !this.state.joined;
      const current = this.state.settings;
      const sameDesign =
        (Object.keys(current) as (keyof Settings)[]).every(
          (k) => k === "decor" || current[k] === data.settings[k],
        ) && JSON.stringify(current.decor) === JSON.stringify(data.settings.decor);
      this.patch({
        cameraSynced: !!s.camera && this.state.camera === s.camera,
        offline: false,
        joined: data.joined,
        peerOnline: data.peerOnline,
        peerCamera: data.peerCamera,
        ...(role === "host" ? { ready: data.guestReady } : {}),
        ...(joinedNow && this.state.modal === "invite" ? { modal: null } : {}),
        ...(this.dirty || sameDesign || revision !== this.revision ? {} : { settings: data.settings }),
      });
      if (this.revision === revision) this.updateShots(data.shots);
      if (this.key && this.state.camera === s.camera) await this.media(data, pass, this.key);
      // HTTP mode sends only the latest frame. Account for the round-trip
      // already spent and allow only one sync in flight, even on slow Wi-Fi.
      const paired = this.state.camera && data.peerCamera;
      const live = this.state.remote && this.peerReceiving;
      const warming = performance.now() - this.connectedAt < 6000;
      const period = !data.joined
        ? 1300
        : !paired
          ? 650
          : live
            ? 800
            : this.state.fast && !warming
              ? 620
              : 220;
      delay = Math.max(paired && !live ? 30 : 150, period - (performance.now() - cycle));
      if (document.hidden) delay = 2500;
    } catch (e) {
      if (this.pass !== pass) return;
      if (e instanceof RequestError && e.status === 410) {
        forget();
        this.cleanup();
        this.error(e.message);
        return;
      }
      this.patch({ offline: true });
      if (e instanceof RequestError && e.status >= 400) this.error(e.message);
      if (e instanceof DOMException && e.name === "OperationError")
        this.error("Invalid media key. Please start a fresh booth.");
      delay = e instanceof RequestError && e.status === 429 ? 10000 : 2000;
    } finally {
      if (this.pass === pass) {
        this.polling = false;
        this.pollTimer = window.setTimeout(this.sync, this.wake ? 50 : delay);
      }
    }
  };

  start = async (retake?: number) => {
    const pass = this.pass;
    if (!pass || this.state.busy || pass.role !== "host") return;
    if (this.state.sound) this.sound.unlock();
    this.patch({ busy: true, error: "" });
    try {
      const start = Date.now();
      const result = await call({
        ...credentials(pass),
        action: "start",
        settings: this.state.settings,
        retake,
      });
      if (this.pass !== pass || !result.shots) return;
      this.clock(start, result.now);
      this.revision++;
      this.updateShots(result.shots);
    } catch (e) {
      if (this.pass === pass) this.error(message(e));
    } finally {
      if (this.pass === pass) this.patch({ busy: false });
    }
  };

  reset = async () => {
    const pass = this.pass;
    if (!pass || pass.role !== "host" || this.state.busy) return;
    this.patch({ busy: true, error: "" });
    try {
      await call({ ...credentials(pass), action: "reset" });
      if (this.pass !== pass) return;
      this.revision++;
      this.updateShots([]);
      this.patch({ ready: false });
      this.modal(null);
    } catch (e) {
      if (this.pass === pass) this.error(message(e));
    } finally {
      if (this.pass === pass) this.patch({ busy: false });
    }
  };

  private pair = ({ id }: Shot): Pair => [
    this.photos.get(id + ":host") ?? null,
    this.photos.get(id + ":guest") ?? null,
  ];
  private updateShots(shots: Shot[]) {
    const old = this.state.shots;
    const changed = old.length !== shots.length || old.some((shot, i) => shot.id !== shots[i].id);
    if (changed) {
      for (const { id } of old) {
        if (shots.some((shot) => shot.id === id)) continue;
        this.photos.delete(id + ":host");
        this.photos.delete(id + ":guest");
        this.outbox.delete(id);
        this.captured.delete(id);
      }
      this.patch({ delayed: false, error: "", modal: null });
      if (old.length && !shots.length && this.state.role === "guest") {
        this.patch({ ready: false });
        this.syncSoon();
      }
    }
    if (changed || old.some((item, i) => item.host !== shots[i].host || item.guest !== shots[i].guest)) {
      this.patch({ shots, ...(changed ? { pairs: shots.map(this.pair) } : {}) });
    }
    this.tick();
    for (const shot of shots) {
      if (this.outbox.has(shot.id)) void this.upload(shot.id);
      for (const side of ["host", "guest"] as const) {
        const id = shot.id + ":" + side;
        if (shot[side] && !this.photos.has(id) && !this.transferring.has(id))
          void this.download(shot.id, side);
      }
    }
  }

  private tick = () => {
    const s = this.state;
    const now = Date.now() + this.offset;
    if (!s.shots.length && s.next === -1 && !s.flash) return;
    let next = -1;
    let latest = 0;
    for (let i = 0; i < s.shots.length; i++) {
      const shot = s.shots[i];
      latest = Math.max(latest, shot.at);
      if (shot.at > now) {
        if (next === -1) next = i;
      } else if (!this.captured.has(shot.id) && !shot[s.role]) {
        this.captured.add(shot.id);
        if (
          now - shot.at > 1200 ||
          !s.camera ||
          !this.video ||
          document.hidden ||
          (s.role === "guest" && !s.ready)
        )
          continue;
        this.flashUntil = now + 200;
        if (s.sound) this.sound.play(true);
        void this.capture(shot.id, this.video, s.settings, s.mirror);
      }
    }
    const seconds = next < 0 ? 0 : Math.ceil((s.shots[next].at - now) / 1000);
    const flash = now < this.flashUntil;
    const delayed = !!latest && now > latest + 12000 && !complete(s);
    if (s.seconds !== seconds && seconds > 0 && seconds <= s.settings.timer && s.sound)
      this.sound.play(false);
    if (s.seconds !== seconds || s.next !== next || s.flash !== flash || s.delayed !== delayed) {
      this.patch({ seconds, next, flash, delayed });
    }
  };

  private current(id: string) {
    return this.state.shots.some((shot) => shot.id === id);
  }
  private async capture(id: string, video: HTMLVideoElement, settings: Settings, mirror: boolean) {
    try {
      const blob = await snapshot(video, mirror, settings.size, false, this.overlay, this.state.filter);
      if (!this.current(id)) return;
      this.outbox.set(id, blob);
      void this.upload(id);
    } catch (e) {
      if (this.current(id)) this.error(message(e) + " Retake this pose after the countdown.");
    }
  }
  private async upload(id: string) {
    const pass = this.pass,
      key = this.key,
      photo = this.outbox.get(id);
    if (!pass || !key || !photo || this.transferring.has(id)) return;
    this.transferring.add(id);
    try {
      const data = await seal(key, await photo.arrayBuffer(), id + ":" + pass.role);
      if (!this.current(id)) return;
      await call({ ...credentials(pass), action: "upload", shot: id, data });
      this.outbox.delete(id);
      this.syncSoon();
    } catch (e) {
      if (this.current(id) && e instanceof RequestError && e.status === 413) {
        this.outbox.delete(id);
        this.error(e.message);
      }
      // Temporary network failures retry the original frame on the next heartbeat.
    } finally {
      this.transferring.delete(id);
    }
  }
  private async download(shot: string, side: Role) {
    const pass = this.pass,
      key = this.key,
      id = shot + ":" + side;
    if (!pass || !key) return;
    this.transferring.add(id);
    try {
      const result = await call({ ...credentials(pass), action: "photo", shot, side });
      if (!result.data) return;
      const jpeg = await open(key, result.data, id);
      const image = await loadPhoto(new Blob([jpeg], { type: "image/jpeg" }));
      if (!this.current(shot)) return;
      this.photos.set(id, image);
      this.patch({ pairs: this.state.shots.map(this.pair) });
    } catch (e) {
      if (this.current(shot) && !(e instanceof RequestError))
        this.error("Couldn’t read a photo. Try retaking this pose.");
    } finally {
      this.transferring.delete(id);
    }
  }
}

export type BoothState = ReturnType<Session["get"]>;
