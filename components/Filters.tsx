import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import { Ban, Check, Move, RotateCcw, ScanFace, SlidersHorizontal, WandSparkles } from "lucide-react";
import { followFace } from "@/lib/face-tracking";
import {
  clamp,
  loadArt,
  NO_FILTER,
  paint,
  place,
  type Eyes,
  type Filter,
  type Tracking,
} from "@/lib/filters";
import { LOOKS } from "@/lib/looks";
import { getAspect } from "@/lib/print";
import type { Session, BoothState } from "@/lib/session";
import styles from "./Filters.module.css";

type Props = { s: BoothState; booth: Session };

type LayerProps = Props & {
  self: boolean;
  video: RefObject<HTMLVideoElement | null>;
  stream: MediaStream;
};

export function FilterLayer({ self, s, booth, video, stream }: LayerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const art = useRef<HTMLImageElement | null>(null);
  const eyes = useRef<Eyes | null>(null);
  const current = useRef<Tracking>("loading");
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const filter = self ? s.filter : s.peerFilter;
  const mirror = self ? s.mirror : s.peerMirror;
  const aspect = getAspect(s.settings.size);
  const look = LOOKS.find((item) => item.id === filter.id);
  const auto = filter.mode === "auto";

  const redraw = useEffectEvent(() => {
    const c = canvas.current?.getContext("2d");
    if (!c || !look || !art.current) return;
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    const fit = place(look, filter, eyes.current, aspect, mirror);
    const overlay = { art: art.current, look, fit };
    paint(c, overlay);
    if (self) booth.position(overlay, auto ? current.current : "manual");
  });

  useLayoutEffect(() => {
    if (!look) return;
    let active = true;
    const node = canvas.current;
    void loadArt(look)
      .then((image) => {
        if (!active) return;
        art.current = image;
        redraw();
      })
      .catch(() => {
        if (active && self) {
          booth.changeFilter(NO_FILTER);
          booth.error("Couldn’t open that accessory. Try a different one.");
        }
      });
    return () => {
      active = false;
      art.current = null;
      if (self) booth.position();
      node?.getContext("2d")?.clearRect(0, 0, node.width, node.height);
    };
  }, [look, booth, self]);

  useEffect(() => {
    eyes.current = null;
    current.current = auto ? "loading" : "manual";
    redraw();
    if (!auto || !video.current) return;
    return followFace(video.current, aspect, (next, tracking) => {
      current.current = tracking;
      eyes.current = next;
      redraw();
    });
  }, [auto, video, stream, aspect]);

  useLayoutEffect(() => {
    redraw();
  }, [filter, mirror, aspect]);

  function position(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !drag.current) return;
    booth.changeFilter({
      ...filter,
      mode: "manual",
      lift: 0,
      x: clamp((event.clientX - bounds.left) / bounds.width - drag.current.x, 0.02, 0.98),
      y: clamp((event.clientY - bounds.top) / bounds.height - drag.current.y, 0.02, 0.98),
    });
  }
  if (!look) return null;
  return (
    <canvas
      ref={canvas}
      width={560}
      height={Math.round(560 / aspect)}
      className={styles.overlay}
      data-edit={self && !auto}
      data-testid={self ? "my-accessory" : "partner-accessory"}
      data-look={look.id}
      tabIndex={self && !auto ? 0 : undefined}
      onKeyDown={(e) => {
        if (!self || auto || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const x = filter.x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0);
        const y = filter.y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
        booth.changeFilter({ ...filter, x, y });
      }}
      aria-label={self && !auto ? look.name + ". Drag or use arrow keys to place it." : look.name}
      onPointerDown={(event) => {
        if (!self || auto || !event.isPrimary || event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - filter.x;
        const y = (event.clientY - rect.top) / rect.height - filter.y;
        const fit = place(look, filter, null, aspect, mirror);
        const inside =
          Math.abs(x) <= fit.width / 2 &&
          Math.abs(y) <= (fit.width * (look.height / look.width) * aspect) / 2;
        drag.current = { id: event.pointerId, x: inside ? x : 0, y: inside ? y : 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
        position(event);
      }}
      onPointerMove={(event) => {
        if (drag.current?.id === event.pointerId) position(event);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
    />
  );
}

const trackingText = {
  loading: "Starting face tracking…",
  searching: "Face out of view · Centered for now",
  tracking: "Following your face",
  unavailable: "Use Adjust → Manual",
  manual: "Drag on your camera to place it",
};

export function FilterBar({ s, booth, review }: Props & { review: boolean }) {
  const [open, setOpen] = useState(false);
  const filter = s.filter;
  const selected = LOOKS.find((look) => look.id === filter.id);
  const auto = filter.mode === "auto";
  const update = (patch: Partial<Filter>) => booth.changeFilter({ ...filter, ...patch });
  const detail = !s.camera ? "Turn on your camera to try it" : trackingText[auto ? s.tracking : "manual"];
  const options = [{ id: "none", name: "No filter", src: "" } as const, ...LOOKS];
  const expanded = selected && open;

  function choose(id: Filter["id"]) {
    if (id === "none") {
      setOpen(false);
      booth.changeFilter(NO_FILTER);
    } else if (filter.id === id) setOpen(!open);
    else update({ id });
  }

  return (
    <div className={styles.strip} data-review={review}>
      <div className={styles.row}>
        <div className={styles.heading}>
          <WandSparkles aria-hidden="true" />
          <span>{review ? "Retake filter" : "My filter"}</span>
        </div>
        <div className={styles.choices} role="group" aria-label="My camera filter">
          {options.map(({ id, name, src }) => (
            <button
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={id === filter.id}
              key={id}
              data-testid={"look-" + id}
              onClick={() => choose(id)}
            >
              {src ? (
                <span className={styles.art} style={{ backgroundImage: "url(" + src + ")" }} />
              ) : (
                <Ban />
              )}
              {id === filter.id && (
                <span className={styles.check}>
                  <Check />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      {selected && (
        <div className={styles.selection}>
          <span aria-live="polite" data-testid="filter-status" data-tracking={s.tracking}>
            <b>{selected.name}</b> <span>{detail}</span>
          </span>
          <button
            type="button"
            data-testid="adjust-look"
            onClick={() => setOpen(!open)}
            aria-expanded={!!expanded}
          >
            <SlidersHorizontal /> Adjust
          </button>
        </div>
      )}
      {expanded && (
        <div className={styles.adjust}>
          <div className={styles.mode}>
            <button
              type="button"
              aria-pressed={auto}
              onClick={() => update({ mode: "auto", lift: 0, rotation: 0, x: 0.5, y: 0.245 })}
              data-testid="auto-look"
            >
              <ScanFace /> Auto
            </button>
            <button
              type="button"
              aria-pressed={!auto}
              onClick={() => {
                if (auto) booth.pinFilter();
              }}
              data-testid="manual-look"
            >
              <Move /> Manual
            </button>
            <button
              type="button"
              aria-label="Reset filter adjustments"
              title="Reset adjustments"
              onClick={() => booth.changeFilter({ ...NO_FILTER, id: filter.id, mode: filter.mode })}
            >
              <RotateCcw />
            </button>
          </div>
          <label>
            Size
            <input
              type="range"
              min="50"
              max="160"
              value={Math.round(filter.zoom * 100)}
              data-testid="look-zoom"
              onChange={(e) => update({ zoom: e.target.valueAsNumber / 100 })}
            />
          </label>
          {auto ? (
            <label>
              Height
              <input
                type="range"
                min="-80"
                max="80"
                value={Math.round(filter.lift * 100)}
                data-testid="look-height"
                onChange={(e) => update({ lift: e.target.valueAsNumber / 100 })}
              />
            </label>
          ) : (
            <label>
              Tilt
              <input
                type="range"
                min="-65"
                max="65"
                value={Math.round(filter.rotation)}
                data-testid="look-tilt"
                onChange={(e) => update({ rotation: e.target.valueAsNumber })}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
