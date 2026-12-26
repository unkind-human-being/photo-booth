import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Check, Move, Redo2, Sticker, Trash2, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import type { BoothState, Session } from "@/lib/session";
import { sticker } from "@/lib/print-stickers";
import {
  MAX_STICKERS,
  MAX_WIDTH,
  MIN_WIDTH,
  STICKERS,
  STYLES,
  preset,
  type Placement,
  type StickerKind,
} from "@/lib/stickers";
import { Print } from "./Print";
import styles from "./StickerEditor.module.css";

type Props = { s: BoothState; booth: Session; close: () => void };
type History = { past: Placement[][]; items: Placement[]; future: Placement[][] };
const kinds = Object.keys(STICKERS) as StickerKind[];

function StickerArt({ art }: { art: StickerKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, 240, 240);
    sticker(c, art, 120, 120, 200);
  }, [art]);
  return <canvas ref={ref} width={240} height={240} aria-hidden="true" />;
}

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));

export function StickerEditor({ s, booth, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [zoomed, zoom] = useState(false);
  function centerOn(y: number) {
    requestAnimationFrame(() => {
      const box = scroller.current;
      if (box) box.scrollTop = (box.scrollHeight * y) / 1000 - box.clientHeight / 2;
    });
  }
  const drag = useRef<{
    pointer: number;
    index: number;
    x: number;
    y: number;
    item: Placement;
    moved: boolean;
  } | null>(null);
  const slider = useRef<"width" | "turn" | null>(null);
  const { size, decor } = s.settings;
  const [timeline, setTimeline] = useState<History>(() => ({
    past: [],
    items: decor ?? preset(size),
    future: [],
  }));
  const { past, items, future } = timeline;
  const [selected, select] = useState(-1);
  const current = items[selected];
  const full = items.length >= MAX_STICKERS;
  // Keep the expensive print canvas still during pointer moves. Only the
  // independent sticker layers change until the host applies the design.
  const paper = useMemo(() => ({ ...s.settings, stickers: true, decor: [] }), [s.settings]);

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  function commit(next: Placement[], index = -1, coalesce = false) {
    setTimeline((prev) => ({
      past: coalesce ? prev.past : [...prev.past.slice(-39), prev.items],
      items: next,
      future: [],
    }));
    select(index);
  }

  function undo() {
    if (!past.length) return;
    select(-1);
    setTimeline({ past: past.slice(0, -1), items: past[past.length - 1], future: [items, ...future] });
  }
  function redo() {
    if (!future.length) return;
    select(-1);
    setTimeline({ past: [...past, items], items: future[0], future: future.slice(1) });
  }

  function add(art: StickerKind) {
    if (full) return;
    const n = items.length;
    const item: Placement = {
      art,
      x: 500 + ((n % 3) - 1) * 120,
      y: 465 + ((n % 5) - 2) * 60,
      width: size === "2x6" ? 240 : 185,
      turn: 0,
    };
    commit([...items, item], n);
    if (zoomed) centerOn(item.y);
  }

  function remove() {
    if (current) commit(items.filter((_, i) => i !== selected));
  }

  function update(index: number, patch: Partial<Placement>, coalesce = false) {
    commit(
      items.map((piece, i) => (i === index ? { ...piece, ...patch } : piece)),
      index,
      coalesce,
    );
  }

  function begin(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      index,
      x: e.clientX,
      y: e.clientY,
      item: items[index],
      moved: false,
    };
    select(index);
  }

  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer || !stage.current) return;
    const bounds = stage.current.getBoundingClientRect();
    const x = clamp(d.item.x + ((e.clientX - d.x) * 1000) / bounds.width);
    const y = clamp(d.item.y + ((e.clientY - d.y) * 1000) / bounds.height);
    if (x === items[d.index]?.x && y === items[d.index]?.y) return;
    update(d.index, { x, y }, d.moved);
    d.moved = true;
  }

  function nudge(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const item = items[index];
    const step = e.shiftKey ? 25 : 5;
    switch (e.key) {
      case "ArrowUp":
        update(index, { y: clamp(item.y - step) });
        break;
      case "ArrowDown":
        update(index, { y: clamp(item.y + step) });
        break;
      case "ArrowLeft":
        update(index, { x: clamp(item.x - step) });
        break;
      case "ArrowRight":
        update(index, { x: clamp(item.x + step) });
        break;
      case "Delete":
      case "Backspace":
        commit(items.filter((_, i) => i !== index));
        break;
      default:
        return;
    }
    e.preventDefault();
  }

  function control(key: "width" | "turn", name: string, min: number, max: number) {
    const n = current?.[key] ?? (key === "width" ? 170 : 0);
    return (
      <label>
        <span>
          {name} <output>{current ? (key === "width" ? Math.round(n / 10) + "%" : n + "°") : "–"}</output>
        </span>
        <input
          type="range"
          aria-label={"Sticker " + name.toLowerCase()}
          min={min}
          max={max}
          data-testid={key === "width" ? "sticker-size" : "sticker-rotation"}
          disabled={!current}
          value={n}
          onPointerDown={() => {
            slider.current = null;
          }}
          onPointerUp={() => {
            slider.current = null;
          }}
          onPointerCancel={() => {
            slider.current = null;
          }}
          onBlur={() => {
            slider.current = null;
          }}
          onKeyUp={() => {
            slider.current = null;
          }}
          onChange={(e) => {
            update(selected, { [key]: Number(e.currentTarget.value) }, slider.current === key);
            slider.current = key;
          }}
        />
      </label>
    );
  }

  return (
    <dialog
      ref={dialog}
      className={styles.editor}
      aria-labelledby="sticker-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className={styles.sheet}>
        <div className={styles.head}>
          <h2 id="sticker-title">
            <Sticker /> Edit stickers
          </h2>
          <button
            type="button"
            onClick={undo}
            className={styles.icon}
            aria-label="Undo"
            disabled={!past.length}
          >
            <Undo2 />
          </button>
          <button
            type="button"
            onClick={redo}
            className={styles.icon}
            aria-label="Redo"
            disabled={!future.length}
          >
            <Redo2 />
          </button>
          <button type="button" onClick={close} className={styles.icon} aria-label="Cancel edits">
            <X />
          </button>
        </div>
        <div className={styles.content}>
          <div className={styles.preview}>
            <div className={styles.paper}>
              <div className={styles.scroller} ref={scroller} data-zoom={zoomed}>
                <div
                  className={styles.stage}
                  ref={stage}
                  data-size={size}
                  data-testid="sticker-stage"
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) select(-1);
                  }}
                >
                  <Print s={{ ...s, settings: paper }} />
                  {items.map((piece, i) => (
                    <button
                      type="button"
                      key={i}
                      className={styles.piece}
                      data-testid={"placed-" + i}
                      aria-label={STICKERS[piece.art] + " sticker " + (i + 1)}
                      aria-pressed={selected === i}
                      style={{
                        left: piece.x / 10 + "%",
                        top: piece.y / 10 + "%",
                        width: piece.width / 10 + "%",
                        rotate: piece.turn + "deg",
                      }}
                      onClick={() => select(i)}
                      onKeyDown={(e) => nudge(e, i)}
                      onFocus={() => select(i)}
                      onPointerDown={(e) => begin(e, i)}
                      onPointerMove={move}
                      onLostPointerCapture={() => {
                        drag.current = null;
                      }}
                    >
                      <StickerArt art={piece.art} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className={styles.hint}>
              <p>
                <Move /> Drag stickers on the print
              </p>
              {size !== "2x2" && (
                <button
                  type="button"
                  data-testid="zoom-stickers"
                  aria-pressed={zoomed}
                  aria-label={zoomed ? "Fit whole print" : "Zoom in"}
                  onClick={() => {
                    zoom(!zoomed);
                    centerOn(current?.y ?? 500);
                  }}
                >
                  {zoomed ? <ZoomOut /> : <ZoomIn />}
                </button>
              )}
            </div>
          </div>
          <div className={styles.tools}>
            <div className={styles.presets} aria-label="Sticker themes">
              {STYLES.map((theme) => {
                const layout = preset(size, theme);
                return (
                  <button
                    type="button"
                    key={theme}
                    aria-pressed={JSON.stringify(items) === JSON.stringify(layout)}
                    onClick={() => commit(layout)}
                  >
                    {theme}
                  </button>
                );
              })}
            </div>
            <div className={styles.picker}>
              <div className={styles.pickerTitle}>
                <b>{full ? "Remove one to add more" : "Add a sticker"}</b>
                <span aria-live="polite">
                  {items.length} / {MAX_STICKERS}
                </span>
              </div>
              <div className={styles.tray}>
                {kinds.map((art) => (
                  <button
                    type="button"
                    key={art}
                    onClick={() => add(art)}
                    title={STICKERS[art]}
                    disabled={full}
                    aria-label={"Add " + STICKERS[art].toLowerCase()}
                    data-testid={"sticker-" + art}
                  >
                    <StickerArt art={art} />
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.adjust}>
              <div className={styles.adjustTitle}>
                <b>{current ? STICKERS[current.art] : "Select a sticker to edit"}</b>
                <button
                  type="button"
                  onClick={remove}
                  disabled={!current}
                  data-testid="remove-sticker"
                  aria-label="Remove sticker"
                >
                  <Trash2 /> Remove
                </button>
              </div>
              <div className={styles.ranges}>
                {control("width", "Size", MIN_WIDTH, MAX_WIDTH)}
                {control("turn", "Rotation", -180, 180)}
              </div>
            </div>
          </div>
        </div>
        <div className={styles.foot}>
          <button
            type="button"
            data-testid="clear-stickers"
            disabled={!items.length}
            onClick={() => commit([])}
          >
            Clear all
          </button>
          <button
            type="button"
            data-testid="apply-stickers"
            className="mainButton"
            onClick={() => {
              booth.settings({ decor: items, stickers: true });
              close();
            }}
          >
            <Check />
            Apply stickers
          </button>
        </div>
      </div>
    </dialog>
  );
}
