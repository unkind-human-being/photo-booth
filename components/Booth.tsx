import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Download,
  FlipHorizontal2,
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  SwitchCamera,
  Timer,
  Video,
  VideoOff,
} from "lucide-react";
import { getAspect } from "@/lib/print";
import { COUNTS } from "@/lib/protocol";
import { complete, type BoothState, type Session } from "@/lib/session";
import { FilterBar, FilterLayer } from "./Filters";
import { RoomButtons } from "./RoomButtons";
import { CandyHeart } from "./Art";
import { Print, downloadPrint } from "./Print";

type Props = { s: BoothState; booth: Session };

function Feed({ s, booth, side, review }: Props & { side: "host" | "guest"; review: boolean }) {
  const self = side === s.role;
  const ref = useRef<HTMLVideoElement>(null);
  const stream = self ? s.camera : s.remote;
  const fallback = !self && !s.remote && s.preview;
  const enabled = !!(stream || fallback);
  const look = self ? s.filter : s.peerFilter;
  const mirrored = self ? s.mirror : s.peerMirror;
  const canInvite = !self && s.role === "host" && !s.joined;
  useEffect(() => {
    const video = ref.current!;
    if (self) booth.setVideo(video);
    video.srcObject = stream;
    if (stream) void video.play().catch(() => {});
    return () => {
      video.srcObject = null;
      if (self) booth.setVideo(null);
    };
  }, [self, stream, booth]);
  return (
    <div className={"feed " + side + (enabled ? " active" : "")}>
      <div className="viewport">
        {fallback && <div style={{ backgroundImage: 'url("' + fallback + '")' }} className="relay" />}
        <video
          muted
          playsInline
          autoPlay
          ref={ref}
          aria-label={self ? "Your camera" : "Partner camera"}
          className={(stream ? "visible " : "") + (mirrored ? "mirrored" : "")}
        />
        {stream && look.id !== "none" && (
          <FilterLayer s={s} booth={booth} self={self} stream={stream} video={ref} />
        )}
      </div>
      {!review && !self && s.peerCamera && s.camera && (
        <button
          className="badge connection"
          type="button"
          title="Retry live video"
          aria-label="Retry live video"
          data-testid="connection"
          onClick={booth.retryVideo}
          disabled={s.retrying || s.next >= 0}
        >
          <i className={s.remote ? "on" : "slow"} /> Partner
          <span>
            {s.retrying
              ? "Retrying…"
              : s.remote
                ? "Live"
                : s.fast
                  ? "Fast preview"
                  : s.preview
                    ? "Snapshots"
                    : "Connecting"}
          </span>
          <RefreshCw className={s.retrying ? "spin" : ""} />
        </button>
      )}
      {!review && (self || !s.peerCamera || !s.camera) && (
        <div className="badge">
          <i className={enabled ? "on" : ""} />
          {self ? "You" : "Partner"}
        </div>
      )}
      {self && !s.camera && (
        <button
          type="button"
          className="floatAction"
          onClick={booth.cameraOn}
          disabled={s.cameraBusy}
          data-testid="camera-on"
          aria-label="Turn on camera"
        >
          {s.cameraBusy ? <LoaderCircle className="spin" /> : <Video />}
          <span>{s.cameraBusy ? "Opening…" : "Turn on camera"}</span>
        </button>
      )}
      {self && s.camera && (
        <div className="liveActions">
          {!review && s.next < 0 && s.canFlip && (
            <button aria-label="Switch camera" title="Switch camera" onClick={booth.flip}>
              <SwitchCamera />
            </button>
          )}
          <button aria-label="Turn off camera" title="Turn off camera" onClick={booth.cameraOff}>
            <VideoOff />
          </button>
        </div>
      )}
      {canInvite && <RoomButtons s={s} booth={booth} />}
      {!self && !canInvite && !enabled && !review && (
        <span className="floatAction waiting">
          {s.peerOnline ? <CameraOff /> : <LoaderCircle className="spin" />}
          {!s.peerOnline ? "Waiting…" : s.peerCamera ? "Connecting…" : "Camera off"}
        </span>
      )}
    </div>
  );
}

function Controls({ s, booth }: Props) {
  const host = s.role === "host";
  const counting = s.next >= 0;
  const canStart = s.cameraSynced && s.peerCamera && s.ready && !s.busy && !s.offline;
  function takePhotos() {
    if (!s.camera) return void booth.cameraOn();
    if (!s.joined) return booth.invite();
    if (canStart) void booth.start();
  }
  return (
    <div className="controls">
      <label className="tool timer">
        <Timer />
        {s.settings.timer}s<ChevronDown size={14} />
        <select
          value={s.settings.timer}
          aria-label="Countdown timer"
          disabled={!host || !!s.shots.length || s.busy}
          onChange={(e) => booth.settings({ timer: Number(e.target.value) as 3 | 5 | 10 })}
        >
          <option value="3">3 seconds</option>
          <option value="5">5 seconds</option>
          <option value="10">10 seconds</option>
        </select>
      </label>
      {counting ? (
        <div className="mainButton" aria-live="polite">
          <Camera />
          Pose {s.next + 1} of {s.shots.length}
        </div>
      ) : host ? (
        <button
          data-testid="shutter"
          className="mainButton"
          onClick={takePhotos}
          disabled={s.busy || s.cameraBusy || (!!s.camera && s.joined && !canStart)}
        >
          <Camera />
          Take photos
        </button>
      ) : (
        <button
          data-testid="ready"
          className="mainButton"
          aria-pressed={s.ready}
          onClick={booth.toggleReady}
          disabled={!s.camera}
        >
          {s.ready ? <Check /> : <Camera />}
          {s.ready ? "Ready!" : "I’m ready"}
        </button>
      )}
      <button
        type="button"
        className="tool"
        aria-pressed={s.mirror}
        title="Mirror your camera"
        onClick={booth.mirror}
        disabled={counting}
      >
        <FlipHorizontal2 />
        Mirror
      </button>
    </div>
  );
}

function Review({ s, booth }: Props) {
  const host = s.role === "host";
  const [busy, setBusy] = useState(false);
  const ready = complete(s);
  async function download() {
    setBusy(true);
    try {
      await downloadPrint(s);
    } catch {
      booth.error("Couldn’t download your print. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="paper">
        <Print s={s} />
      </div>
      <div className="reviewInfo">
        <h2>{ready ? "Made together!" : s.delayed ? "A pose is missing" : "Finishing up…"}</h2>
        <p>
          {ready
            ? "Save your print before you leave."
            : s.delayed
              ? "Check both cameras, then retake the missing pose."
              : "Collecting both halves of your print."}
        </p>
        <button
          className="mainButton"
          data-testid="download"
          onClick={download}
          disabled={!ready || busy || s.busy}
        >
          {busy || !ready ? <LoaderCircle className="spin" /> : <Download />}Download
        </button>
        {host ? (
          <>
            <div className="retakes">
              Retake
              {s.shots.map((shot, index) => (
                <button
                  key={shot.id}
                  data-testid={"retake-" + index}
                  className={!shot.host || !shot.guest ? "missing" : ""}
                  title={"Retake pose " + (index + 1)}
                  onClick={() => void booth.start(index)}
                  disabled={
                    s.busy ||
                    !s.cameraSynced ||
                    !s.peerCamera ||
                    !s.ready ||
                    s.offline ||
                    (!ready && !s.delayed)
                  }
                >
                  {index + 1}
                </button>
              ))}
            </div>
            <button
              className="textButton"
              onClick={() => booth.modal("reset")}
              data-testid="reset"
              disabled={s.busy}
            >
              <ImagePlus />
              New set
            </button>
          </>
        ) : (
          <button className="textButton" disabled={!s.camera} onClick={booth.toggleReady}>
            {s.ready ? <Check /> : <RefreshCw />}
            {s.ready ? "Ready for retakes" : "Allow retakes"}
          </button>
        )}
      </div>
    </>
  );
}

export function status(s: BoothState) {
  if (s.offline) return "Reconnecting… Keep this tab open.";
  if (s.next >= 0) return "Stay on this screen until the last flash.";
  if (s.shots.length) {
    if (!s.camera || !s.peerCamera) return "Both cameras need to be on for a retake.";
    if (!s.ready)
      return s.role === "guest"
        ? "Tap Allow retakes when you’re ready."
        : "Your partner must allow retakes first.";
    return "Both cameras are still on. End the booth when you’re done.";
  }
  if (!s.connected) return s.camera ? "Invite your partner to take photos together." : "";
  if (!s.joined) return "Waiting for your partner to enter the code…";
  if (!s.peerOnline) return "Waiting for your partner to reconnect…";
  if (!s.camera) return "Turn on your camera to share video with your partner.";
  if (s.role === "guest" && !s.ready) return "Tap “I’m ready” to let your partner start the countdown.";
  if (!s.peerCamera) return "Waiting for your partner to turn on their camera…";
  if (!s.cameraSynced) return "Connecting your camera…";
  if (!s.ready) return "Waiting for your partner to tap “I’m ready”…";
  if (s.role === "guest") return "You’re ready. Your partner can start the countdown.";
  const n = COUNTS[s.settings.size];
  return "You’re both ready for " + n + (n === 1 ? " photo!" : " photos!");
}

export function Booth({ s, booth }: Props) {
  const review = !!s.shots.length && s.next < 0 && !s.flash;
  const aspect = getAspect(s.settings.size);
  return (
    <section className={"console" + (review ? " reviewing" : "")} aria-label="Photo booth">
      <div
        className={"screen" + (s.camera && (s.remote || s.preview) ? " paired" : "")}
        style={{ "--crop": aspect } as CSSProperties}
      >
        <Feed s={s} booth={booth} side="host" review={review} />
        <Feed s={s} booth={booth} side="guest" review={review} />
        {!review && s.next < 0 && <CandyHeart />}
        {!review && s.next >= 0 && !s.flash && (
          <div className="countdown" aria-live="polite">
            {s.seconds > s.settings.timer ? <span>Get ready!</span> : <b key={s.seconds}>{s.seconds}</b>}
          </div>
        )}
        {s.flash && <div className="flash" />}
      </div>
      <FilterBar s={s} booth={booth} review={review} />
      {review ? <Review s={s} booth={booth} /> : <Controls s={s} booth={booth} />}
    </section>
  );
}
